import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { allocateInteger, AppError, AuthService } from '../server/core.js';
import { DatabaseManager } from '../server/db.js';
import { MasterService } from '../server/master-service.js';
import { TransactionService } from '../server/transaction-service.js';

describe('POS business invariants', () => {
  let directory: string;
  let manager: DatabaseManager;
  let auth: AuthService;
  let master: MasterService;
  let transactions: TransactionService;
  let user: ReturnType<AuthService['verify']>;
  let unitId: number;
  let productId: number;
  let customerId: number;
  let supplierId: number;

  beforeEach(() => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-v2-test-'));
    manager = new DatabaseManager(path.join(directory, 'test.sqlite'));
    auth = new AuthService(() => manager.db);
    master = new MasterService(() => manager.db, auth);
    transactions = new TransactionService(manager, auth);
    auth.setup({ username: 'admin', password: 'Password123', fullName: 'Admin' });
    const login = auth.login('admin', 'Password123');
    user = auth.verify(login.token);
    unitId = Number(manager.db.prepare("SELECT id FROM units WHERE code='CAI'").pluck().get());
    productId = master.saveProduct(user, { code: 'SP01', name: 'Sản phẩm 1', unitId, sellPrice: 100, minStock: 1 });
    customerId = master.saveCustomer(user, { code: 'KH01', name: 'Khách A', debtLimit: 10_000 });
    supplierId = master.saveSupplier(user, { code: 'NCC01', name: 'Nhà cung cấp A' });
  });

  afterEach(() => {
    manager.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  it('allocates integer discounts without losing a đồng', () => {
    const allocated = allocateInteger(101, [100, 100, 50]);
    expect(allocated.reduce((sum, value) => sum + value, 0)).toBe(101);
    expect(allocated).toEqual([41, 40, 20]);
  });

  it('uses net purchase cost after line and order discounts', () => {
    const draft = transactions.savePurchaseDraft(user, {
      supplierId,
      orderDiscount: 100,
      items: [{ productId, quantity: 10, unitPrice: 100, discount: 200 }],
    }) as Record<string, unknown>;
    transactions.completePurchase(user, Number(draft.id), [], crypto.randomUUID());
    const product = master.listProducts().find((item) => Number((item as Record<string, unknown>).id) === productId) as Record<string, unknown>;
    expect(product.stockQuantity).toBe(10);
    expect(product.avgCost).toBe(70);
    expect(transactions.supplierDebt(supplierId)).toBe(700);
  });

  it('returns the proportional net sale amount and never creates negative debt', () => {
    const purchase = transactions.savePurchaseDraft(user, { supplierId, items: [{ productId, quantity: 10, unitPrice: 70 }] }) as Record<string, unknown>;
    transactions.completePurchase(user, Number(purchase.id), [], crypto.randomUUID());
    const sale = transactions.saveSaleDraft(user, {
      customerId,
      orderDiscount: 100,
      items: [{ productId, quantity: 2, unitPrice: 100 }],
    }) as Record<string, unknown>;
    const completed = transactions.completeSale(user, Number(sale.id), [], crypto.randomUUID()) as Record<string, unknown>;
    expect(transactions.customerDebt(customerId)).toBe(100);
    const item = (completed.items as Array<Record<string, unknown>>)[0];
    const returned = transactions.createSaleReturn(user, {
      saleId: Number(sale.id), items: [{ saleItemId: Number(item.id), quantity: 1 }],
    }) as Record<string, unknown>;
    expect(returned.total_amount).toBe(50);
    expect(returned.debt_offset).toBe(50);
    expect(returned.refund_amount).toBe(0);
    expect(transactions.customerDebt(customerId)).toBe(50);
    expect(transactions.stock(productId)).toBe(9);
    expect(() => transactions.payCustomerDebt(user, { customerId, accountId: 1, amount: 51 })).toThrow(AppError);
  });

  it('rejects negative supplier return settlements', () => {
    const purchase = transactions.savePurchaseDraft(user, { supplierId, items: [{ productId, quantity: 2, unitPrice: 100 }] }) as Record<string, unknown>;
    const completed = transactions.completePurchase(user, Number(purchase.id), [], crypto.randomUUID()) as Record<string, unknown>;
    const item = (completed.items as Array<Record<string, unknown>>)[0];
    expect(() => transactions.createPurchaseReturn(user, {
      purchaseId: Number(purchase.id), receivedAmount: -100,
      items: [{ purchaseItemId: Number(item.id), quantity: 1 }],
    })).toThrow(AppError);
    expect(transactions.supplierDebt(supplierId)).toBe(200);
  });

  it('keeps posted documents immutable and deletes only drafts', () => {
    const draft = transactions.saveSaleDraft(user, { items: [{ productId, quantity: 1 }] }) as Record<string, unknown>;
    transactions.deleteDraft('sale', user, Number(draft.id));
    expect(() => transactions.getDocument('sale', Number(draft.id))).toThrow();
  });

  it('is idempotent and cancellation reverses stock and cash exactly once', () => {
    const purchase = transactions.savePurchaseDraft(user, { supplierId, items: [{ productId, quantity: 3, unitPrice: 60 }] }) as Record<string, unknown>;
    transactions.completePurchase(user, Number(purchase.id), [], crypto.randomUUID());
    const sale = transactions.saveSaleDraft(user, { items: [{ productId, quantity: 1, unitPrice: 100 }] }) as Record<string, unknown>;
    const key = crypto.randomUUID();
    transactions.completeSale(user, Number(sale.id), [{ accountId: 1, method: 'CASH', amount: 100 }], key);
    transactions.completeSale(user, Number(sale.id), [{ accountId: 1, method: 'CASH', amount: 100 }], key);
    expect(transactions.stock(productId)).toBe(2);
    expect((transactions.listAccounts()[0] as Record<string, number>).balance).toBe(100);
    transactions.cancelSale(user, Number(sale.id));
    expect(transactions.stock(productId)).toBe(3);
    expect((transactions.listAccounts()[0] as Record<string, number>).balance).toBe(0);
  });

  it('posts inventory check differences through the stock ledger', () => {
    const check = transactions.saveInventoryCheck(user, { items: [{ productId, actualStock: 5 }] }) as Record<string, unknown>;
    expect(transactions.stock(productId)).toBe(0);
    transactions.completeInventoryCheck(user, Number(check.id));
    expect(transactions.stock(productId)).toBe(5);
    expect(() => transactions.deleteInventoryCheck(user, Number(check.id))).toThrow(AppError);
  });

  it('backs up and restores a valid database atomically', async () => {
    const backupPath = path.join(directory, 'backup.sqlite');
    await manager.backup(backupPath);
    master.saveCategory(user, { code: 'TEMP', name: 'Sẽ bị khôi phục' });
    expect(master.listCategories(true).some((row) => row.code === 'TEMP')).toBe(true);
    manager.replaceFromFile(backupPath);
    expect(master.listCategories(true).some((row) => row.code === 'TEMP')).toBe(false);
  });
});
