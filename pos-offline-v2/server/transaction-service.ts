import type Database from 'better-sqlite3';
import { allocateInteger, AppError, AuthService, roundMoney, type UserContext } from './core.js';
import type { DatabaseManager } from './db.js';

export interface DocumentLineInput {
  productId: number;
  quantity: number;
  unitPrice?: number;
  discount?: number;
}

export interface PaymentInput {
  accountId: number;
  method: 'CASH' | 'TRANSFER' | 'CARD';
  amount: number;
  referenceCode?: string;
}

interface ProductRow {
  id: number;
  code: string;
  name: string;
  sell_price: number;
  avg_cost: number;
  unit_name: string;
  is_active: number;
}

interface PreparedLine {
  productId: number;
  productName: string;
  unitName: string;
  quantity: number;
  unitPrice: number;
  grossTotal: number;
  lineDiscount: number;
  allocatedDiscount: number;
  netTotal: number;
  unitCost: number;
  costTotal: number;
}

interface DocumentRow {
  id: number;
  code: string;
  status: 'DRAFT' | 'COMPLETED' | 'CANCELLED';
  customer_id?: number | null;
  supplier_id?: number;
  final_amount: number;
  debt_amount: number;
  idempotency_key?: string | null;
}

export class TransactionService {
  constructor(
    private readonly manager: DatabaseManager,
    private readonly auth: AuthService,
  ) {}

  private get db() { return this.manager.db; }

  stock(productId: number) {
    return Number(this.db.prepare('SELECT COALESCE(SUM(quantity),0) FROM stock_movements WHERE product_id=?').pluck().get(productId));
  }

  customerDebt(customerId: number) {
    return Number(this.db.prepare('SELECT COALESCE(SUM(amount),0) FROM customer_ledger WHERE customer_id=?').pluck().get(customerId));
  }

  supplierDebt(supplierId: number) {
    return Number(this.db.prepare('SELECT COALESCE(SUM(amount),0) FROM supplier_ledger WHERE supplier_id=?').pluck().get(supplierId));
  }

  listAccounts() {
    return this.db.prepare(
      `SELECT a.id,a.code,a.name,a.type,a.is_active isActive,
              COALESCE(SUM(CASE WHEN t.direction='IN' THEN t.amount ELSE -t.amount END),0) balance
       FROM cash_accounts a LEFT JOIN cash_transactions t ON t.account_id=a.id
       GROUP BY a.id ORDER BY a.id`,
    ).all();
  }

  listDocuments(kind: 'sale' | 'purchase', search = '') {
    const isSale = kind === 'sale';
    const table = isSale ? 'sales' : 'purchases';
    const partnerTable = isSale ? 'customers' : 'suppliers';
    const partnerKey = isSale ? 'customer_id' : 'supplier_id';
    const like = `%${search.trim()}%`;
    return this.db.prepare(
      `SELECT d.id,d.code,d.status,d.gross_amount grossAmount,d.line_discount lineDiscount,
              d.order_discount orderDiscount,d.final_amount finalAmount,d.paid_amount paidAmount,
              d.debt_amount debtAmount,d.note,d.created_at createdAt,d.completed_at completedAt,
              p.name partnerName,u.full_name userName
       FROM ${table} d LEFT JOIN ${partnerTable} p ON p.id=d.${partnerKey}
       JOIN users u ON u.id=d.user_id
       WHERE d.code LIKE ? OR COALESCE(p.name,'') LIKE ?
       ORDER BY d.id DESC LIMIT 500`,
    ).all(like, like);
  }

  getDocument(kind: 'sale' | 'purchase', id: number) {
    const table = kind === 'sale' ? 'sales' : 'purchases';
    const itemTable = kind === 'sale' ? 'sale_items' : 'purchase_items';
    const paymentTable = kind === 'sale' ? 'sale_payments' : 'purchase_payments';
    const document = this.db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(id);
    if (!document) throw new AppError('Không tìm thấy chứng từ', 404);
    return {
      ...document as object,
      items: this.db.prepare(`SELECT * FROM ${itemTable} WHERE ${kind}_id=? ORDER BY id`).all(id),
      payments: this.db.prepare(`SELECT * FROM ${paymentTable} WHERE ${kind}_id=? ORDER BY id`).all(id),
    };
  }

  saveSaleDraft(user: UserContext, input: { id?: number; customerId?: number | null; orderDiscount?: number; note?: string; items: DocumentLineInput[] }) {
    this.auth.require(user, 'sales.create');
    return this.saveDraft('sale', user, input);
  }

  savePurchaseDraft(user: UserContext, input: { id?: number; supplierId: number; orderDiscount?: number; note?: string; items: DocumentLineInput[] }) {
    this.auth.require(user, 'purchases.manage');
    return this.saveDraft('purchase', user, input);
  }

  deleteDraft(kind: 'sale' | 'purchase', user: UserContext, id: number) {
    this.auth.require(user, kind === 'sale' ? 'sales.create' : 'purchases.manage');
    const table = kind === 'sale' ? 'sales' : 'purchases';
    const row = this.db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(id) as DocumentRow | undefined;
    if (!row) throw new AppError('Không tìm thấy chứng từ', 404);
    if (row.status !== 'DRAFT') throw new AppError('Chỉ được xóa chứng từ nháp', 409);
    this.db.prepare(`DELETE FROM ${table} WHERE id=?`).run(id);
    this.auth.audit(user.id, 'DELETE_DRAFT', kind.toUpperCase(), String(id), row, null);
  }

  completeSale(user: UserContext, id: number, payments: PaymentInput[], idempotencyKey: string) {
    this.auth.require(user, 'sales.create');
    return this.db.transaction(() => {
      const sale = this.db.prepare('SELECT * FROM sales WHERE id=?').get(id) as DocumentRow | undefined;
      if (!sale) throw new AppError('Không tìm thấy đơn bán', 404);
      if (sale.status === 'COMPLETED' && sale.idempotency_key === idempotencyKey) return this.getDocument('sale', id);
      if (sale.status !== 'DRAFT') throw new AppError('Đơn bán không còn ở trạng thái nháp', 409);
      const items = this.db.prepare('SELECT * FROM sale_items WHERE sale_id=? ORDER BY id').all(id) as Array<Record<string, number>>;
      if (!items.length) throw new AppError('Đơn bán chưa có sản phẩm', 422);
      const paid = this.validatePayments(payments, sale.final_amount);
      const debt = sale.final_amount - paid;
      const customerId = sale.customer_id ?? null;
      if (debt > 0) {
        if (!customerId) throw new AppError('Bán nợ phải chọn khách hàng', 422);
        const customer = this.db.prepare('SELECT debt_limit,is_system FROM customers WHERE id=? AND is_active=1').get(customerId) as { debt_limit: number; is_system: number } | undefined;
        if (!customer || customer.is_system) throw new AppError('Không thể ghi nợ cho khách lẻ', 422);
        const nextDebt = this.customerDebt(customerId) + debt;
        if (customer.debt_limit > 0 && nextDebt > customer.debt_limit) throw new AppError('Vượt hạn mức công nợ khách hàng', 409);
      }

      for (const item of items) {
        const product = this.getProduct(item.product_id);
        const available = this.stock(item.product_id);
        if (available < item.quantity) throw new AppError(`${product.name} chỉ còn ${available}`, 409, 'INSUFFICIENT_STOCK');
        const costTotal = roundMoney(product.avg_cost * item.quantity);
        this.db.prepare('UPDATE sale_items SET unit_cost=?,cost_total=? WHERE id=?').run(product.avg_cost, costTotal, item.id);
        this.stockEntry(item.product_id, 'SALE', id, item.id, -item.quantity, product.avg_cost, user.id, `Bán ${sale.code}`);
      }

      if (debt > 0 && customerId) this.customerEntry(customerId, 'SALE', id, debt, user.id, sale.code);
      payments.forEach((payment) => {
        const result = this.db.prepare(
          'INSERT INTO sale_payments(sale_id,account_id,method,amount,reference_code) VALUES(?,?,?,?,?)',
        ).run(id, payment.accountId, payment.method, payment.amount, payment.referenceCode?.trim() || null);
        const paymentId = Number(result.lastInsertRowid);
        this.cashEntry(payment.accountId, 'IN', payment.amount, 'SALE_PAYMENT', paymentId, `Thu tiền ${sale.code}`, user.id);
      });
      this.db.prepare(
        `UPDATE sales SET status='COMPLETED',paid_amount=?,debt_amount=?,idempotency_key=?,completed_at=CURRENT_TIMESTAMP WHERE id=?`,
      ).run(paid, debt, idempotencyKey, id);
      this.auth.audit(user.id, 'COMPLETE', 'SALE', String(id), null, { paid, debt });
      return this.getDocument('sale', id);
    })();
  }

  completePurchase(user: UserContext, id: number, payments: PaymentInput[], idempotencyKey: string) {
    this.auth.require(user, 'purchases.manage');
    return this.db.transaction(() => {
      const purchase = this.db.prepare('SELECT * FROM purchases WHERE id=?').get(id) as DocumentRow | undefined;
      if (!purchase) throw new AppError('Không tìm thấy phiếu nhập', 404);
      if (purchase.status === 'COMPLETED' && purchase.idempotency_key === idempotencyKey) return this.getDocument('purchase', id);
      if (purchase.status !== 'DRAFT') throw new AppError('Phiếu nhập không còn ở trạng thái nháp', 409);
      const items = this.db.prepare('SELECT * FROM purchase_items WHERE purchase_id=? ORDER BY id').all(id) as Array<Record<string, number>>;
      if (!items.length) throw new AppError('Phiếu nhập chưa có sản phẩm', 422);
      const paid = this.validatePayments(payments, purchase.final_amount);
      const debt = purchase.final_amount - paid;

      for (const item of items) {
        const product = this.getProduct(item.product_id);
        const currentStock = this.stock(item.product_id);
        const totalValue = currentStock * product.avg_cost + item.net_total;
        const nextStock = currentStock + item.quantity;
        const nextAverage = nextStock > 0 ? totalValue / nextStock : item.effective_unit_cost;
        this.db.prepare('UPDATE products SET avg_cost=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(nextAverage, item.product_id);
        this.stockEntry(item.product_id, 'PURCHASE', id, item.id, item.quantity, item.effective_unit_cost, user.id, `Nhập ${purchase.code}`);
      }
      if (debt > 0) this.supplierEntry(Number(purchase.supplier_id), 'PURCHASE', id, debt, user.id, purchase.code);
      payments.forEach((payment) => {
        const result = this.db.prepare(
          'INSERT INTO purchase_payments(purchase_id,account_id,method,amount,reference_code) VALUES(?,?,?,?,?)',
        ).run(id, payment.accountId, payment.method, payment.amount, payment.referenceCode?.trim() || null);
        const paymentId = Number(result.lastInsertRowid);
        this.cashEntry(payment.accountId, 'OUT', payment.amount, 'PURCHASE_PAYMENT', paymentId, `Chi tiền ${purchase.code}`, user.id);
      });
      this.db.prepare(
        `UPDATE purchases SET status='COMPLETED',paid_amount=?,debt_amount=?,idempotency_key=?,completed_at=CURRENT_TIMESTAMP WHERE id=?`,
      ).run(paid, debt, idempotencyKey, id);
      this.auth.audit(user.id, 'COMPLETE', 'PURCHASE', String(id), null, { paid, debt });
      return this.getDocument('purchase', id);
    })();
  }

  cancelSale(user: UserContext, id: number) {
    this.auth.require(user, 'sales.cancel');
    return this.db.transaction(() => {
      const sale = this.db.prepare('SELECT * FROM sales WHERE id=?').get(id) as DocumentRow | undefined;
      if (!sale || sale.status !== 'COMPLETED') throw new AppError('Chỉ hủy được đơn đã hoàn tất', 409);
      const returns = Number(this.db.prepare("SELECT COUNT(*) FROM sale_returns WHERE sale_id=? AND status='COMPLETED'").pluck().get(id));
      if (returns) throw new AppError('Đơn đã có trả hàng; hãy xử lý bằng chứng từ điều chỉnh', 409);
      if (sale.customer_id && sale.debt_amount > 0 && this.customerDebt(sale.customer_id) < sale.debt_amount) {
        throw new AppError('Khách đã thanh toán công nợ của đơn; không thể hủy trực tiếp', 409);
      }
      const items = this.db.prepare('SELECT * FROM sale_items WHERE sale_id=?').all(id) as Array<Record<string, number>>;
      items.forEach((item) => {
        this.addAtCost(item.product_id, item.quantity, item.unit_cost);
        this.stockEntry(item.product_id, 'SALE_CANCEL', id, item.id, item.quantity, item.unit_cost, user.id, `Hủy ${sale.code}`);
      });
      if (sale.customer_id && sale.debt_amount > 0) this.customerEntry(sale.customer_id, 'SALE_CANCEL', id, -sale.debt_amount, user.id, sale.code);
      this.reversePayments('sale', id, user);
      this.db.prepare("UPDATE sales SET status='CANCELLED',cancelled_at=CURRENT_TIMESTAMP WHERE id=?").run(id);
      this.auth.audit(user.id, 'CANCEL', 'SALE', String(id), sale, null);
      return this.getDocument('sale', id);
    })();
  }

  cancelPurchase(user: UserContext, id: number) {
    this.auth.require(user, 'purchases.manage');
    return this.db.transaction(() => {
      const purchase = this.db.prepare('SELECT * FROM purchases WHERE id=?').get(id) as DocumentRow | undefined;
      if (!purchase || purchase.status !== 'COMPLETED') throw new AppError('Chỉ hủy được phiếu đã hoàn tất', 409);
      const returns = Number(this.db.prepare("SELECT COUNT(*) FROM purchase_returns WHERE purchase_id=? AND status='COMPLETED'").pluck().get(id));
      if (returns) throw new AppError('Phiếu đã có trả hàng nhà cung cấp', 409);
      if (this.supplierDebt(Number(purchase.supplier_id)) < purchase.debt_amount) throw new AppError('Công nợ phiếu đã được thanh toán; không thể hủy trực tiếp', 409);
      const items = this.db.prepare('SELECT * FROM purchase_items WHERE purchase_id=?').all(id) as Array<Record<string, number>>;
      for (const item of items) {
        if (this.stock(item.product_id) < item.quantity) throw new AppError('Tồn kho không đủ để đảo phiếu nhập', 409);
        this.removeAtCost(item.product_id, item.quantity, item.effective_unit_cost);
        this.stockEntry(item.product_id, 'PURCHASE_CANCEL', id, item.id, -item.quantity, item.effective_unit_cost, user.id, `Hủy ${purchase.code}`);
      }
      if (purchase.debt_amount > 0) this.supplierEntry(Number(purchase.supplier_id), 'PURCHASE_CANCEL', id, -purchase.debt_amount, user.id, purchase.code);
      this.reversePayments('purchase', id, user);
      this.db.prepare("UPDATE purchases SET status='CANCELLED',cancelled_at=CURRENT_TIMESTAMP WHERE id=?").run(id);
      this.auth.audit(user.id, 'CANCEL', 'PURCHASE', String(id), purchase, null);
      return this.getDocument('purchase', id);
    })();
  }

  createSaleReturn(user: UserContext, input: { saleId: number; accountId?: number; note?: string; items: Array<{ saleItemId: number; quantity: number; restock?: boolean }> }) {
    this.auth.require(user, 'sales.return');
    return this.db.transaction(() => {
      const sale = this.db.prepare("SELECT * FROM sales WHERE id=? AND status='COMPLETED'").get(input.saleId) as DocumentRow | undefined;
      if (!sale) throw new AppError('Không tìm thấy đơn bán có thể trả', 404);
      if (!input.items.length) throw new AppError('Chưa chọn hàng trả', 422);
      const code = this.manager.nextCode('sale_return', 'THB');
      const created = this.db.prepare(
        `INSERT INTO sale_returns(code,sale_id,user_id,note) VALUES(?,?,?,?)`,
      ).run(code, input.saleId, user.id, input.note?.trim() || null);
      const returnId = Number(created.lastInsertRowid);
      let total = 0;
      for (const request of input.items) {
        const item = this.db.prepare('SELECT * FROM sale_items WHERE id=? AND sale_id=?').get(request.saleItemId, input.saleId) as Record<string, number> | undefined;
        if (!item || request.quantity <= 0) throw new AppError('Dòng trả hàng không hợp lệ', 422);
        const returned = this.db.prepare(
          `SELECT COALESCE(SUM(i.quantity),0) quantity,COALESCE(SUM(i.net_total),0) net,
                  COALESCE(SUM(i.cost_total),0) cost
           FROM sale_return_items i JOIN sale_returns r ON r.id=i.return_id
           WHERE i.sale_item_id=? AND r.status='COMPLETED'`,
        ).get(request.saleItemId) as { quantity: number; net: number; cost: number };
        if (returned.quantity + request.quantity > item.quantity + 1e-9) throw new AppError('Số lượng trả vượt số có thể trả', 409);
        const isFinal = Math.abs(returned.quantity + request.quantity - item.quantity) < 1e-9;
        const net = isFinal ? item.net_total - returned.net : roundMoney(item.net_total * request.quantity / item.quantity);
        const cost = isFinal ? item.cost_total - returned.cost : roundMoney(item.cost_total * request.quantity / item.quantity);
        const lineResult = this.db.prepare(
          `INSERT INTO sale_return_items(return_id,sale_item_id,product_id,quantity,net_total,cost_total,restock)
           VALUES(?,?,?,?,?,?,?)`,
        ).run(returnId, request.saleItemId, item.product_id, request.quantity, net, cost, request.restock === false ? 0 : 1);
        if (request.restock !== false) {
          this.addAtCost(item.product_id, request.quantity, item.unit_cost);
          this.stockEntry(item.product_id, 'SALE_RETURN', returnId, Number(lineResult.lastInsertRowid), request.quantity, item.unit_cost, user.id, code);
        }
        total += net;
      }
      const debtOffset = sale.customer_id ? Math.min(total, Math.max(0, this.customerDebt(sale.customer_id))) : 0;
      const refund = total - debtOffset;
      if (debtOffset > 0 && sale.customer_id) this.customerEntry(sale.customer_id, 'SALE_RETURN', returnId, -debtOffset, user.id, code);
      if (refund > 0) {
        if (!input.accountId) throw new AppError('Phải chọn tài khoản hoàn tiền', 422);
        this.cashEntry(input.accountId, 'OUT', refund, 'SALE_RETURN', returnId, code, user.id);
      }
      this.db.prepare('UPDATE sale_returns SET total_amount=?,debt_offset=?,refund_amount=?,account_id=? WHERE id=?')
        .run(total, debtOffset, refund, input.accountId ?? null, returnId);
      this.auth.audit(user.id, 'CREATE', 'SALE_RETURN', String(returnId), null, { total, debtOffset, refund });
      return this.getReturn('sale', returnId);
    })();
  }

  createPurchaseReturn(user: UserContext, input: { purchaseId: number; receivedAmount: number; accountId?: number; note?: string; items: Array<{ purchaseItemId: number; quantity: number }> }) {
    this.auth.require(user, 'purchases.manage');
    return this.db.transaction(() => {
      const purchase = this.db.prepare("SELECT * FROM purchases WHERE id=? AND status='COMPLETED'").get(input.purchaseId) as DocumentRow | undefined;
      if (!purchase) throw new AppError('Không tìm thấy phiếu nhập có thể trả', 404);
      if (!input.items.length || input.receivedAmount < 0) throw new AppError('Dữ liệu trả hàng không hợp lệ', 422);
      const code = this.manager.nextCode('purchase_return', 'THN');
      const created = this.db.prepare('INSERT INTO purchase_returns(code,purchase_id,user_id,note) VALUES(?,?,?,?)')
        .run(code, input.purchaseId, user.id, input.note?.trim() || null);
      const returnId = Number(created.lastInsertRowid);
      let total = 0;
      for (const request of input.items) {
        const item = this.db.prepare('SELECT * FROM purchase_items WHERE id=? AND purchase_id=?').get(request.purchaseItemId, input.purchaseId) as Record<string, number> | undefined;
        if (!item || request.quantity <= 0) throw new AppError('Dòng trả hàng không hợp lệ', 422);
        const returned = this.db.prepare(
          `SELECT COALESCE(SUM(i.quantity),0) quantity,COALESCE(SUM(i.net_total),0) net
           FROM purchase_return_items i JOIN purchase_returns r ON r.id=i.return_id
           WHERE i.purchase_item_id=? AND r.status='COMPLETED'`,
        ).get(request.purchaseItemId) as { quantity: number; net: number };
        if (returned.quantity + request.quantity > item.quantity + 1e-9) throw new AppError('Số lượng trả vượt số đã nhập', 409);
        if (this.stock(item.product_id) < request.quantity) throw new AppError('Tồn kho không đủ để trả nhà cung cấp', 409);
        const isFinal = Math.abs(returned.quantity + request.quantity - item.quantity) < 1e-9;
        const net = isFinal ? item.net_total - returned.net : roundMoney(item.net_total * request.quantity / item.quantity);
        const cost = roundMoney(item.effective_unit_cost * request.quantity);
        const line = this.db.prepare(
          `INSERT INTO purchase_return_items(return_id,purchase_item_id,product_id,quantity,net_total,cost_total)
           VALUES(?,?,?,?,?,?)`,
        ).run(returnId, request.purchaseItemId, item.product_id, request.quantity, net, cost);
        this.removeAtCost(item.product_id, request.quantity, item.effective_unit_cost);
        this.stockEntry(item.product_id, 'PURCHASE_RETURN', returnId, Number(line.lastInsertRowid), -request.quantity, item.effective_unit_cost, user.id, code);
        total += net;
      }
      if (input.receivedAmount > total) throw new AppError('Số tiền nhận không được vượt tổng trả', 422);
      const debtOffset = total - input.receivedAmount;
      const supplierId = Number(purchase.supplier_id);
      if (debtOffset > this.supplierDebt(supplierId)) throw new AppError('Phần giảm công nợ vượt số nợ hiện tại', 409);
      if (debtOffset > 0) this.supplierEntry(supplierId, 'PURCHASE_RETURN', returnId, -debtOffset, user.id, code);
      if (input.receivedAmount > 0) {
        if (!input.accountId) throw new AppError('Phải chọn tài khoản nhận tiền', 422);
        this.cashEntry(input.accountId, 'IN', input.receivedAmount, 'PURCHASE_RETURN', returnId, code, user.id);
      }
      this.db.prepare('UPDATE purchase_returns SET total_amount=?,debt_offset=?,received_amount=?,account_id=? WHERE id=?')
        .run(total, debtOffset, input.receivedAmount, input.accountId ?? null, returnId);
      this.auth.audit(user.id, 'CREATE', 'PURCHASE_RETURN', String(returnId), null, { total, debtOffset, received: input.receivedAmount });
      return this.getReturn('purchase', returnId);
    })();
  }

  listReturns(kind: 'sale' | 'purchase') {
    const table = kind === 'sale' ? 'sale_returns' : 'purchase_returns';
    const documentTable = kind === 'sale' ? 'sales' : 'purchases';
    const fk = kind === 'sale' ? 'sale_id' : 'purchase_id';
    return this.db.prepare(
      `SELECT r.*,d.code documentCode,u.full_name userName FROM ${table} r
       JOIN ${documentTable} d ON d.id=r.${fk} JOIN users u ON u.id=r.user_id ORDER BY r.id DESC`,
    ).all();
  }

  payCustomerDebt(user: UserContext, input: { customerId: number; accountId: number; amount: number; note?: string }) {
    this.auth.require(user, 'customers.update');
    return this.payDebt('customer', user, input.customerId, input.accountId, input.amount, input.note);
  }

  paySupplierDebt(user: UserContext, input: { supplierId: number; accountId: number; amount: number; note?: string }) {
    this.auth.require(user, 'suppliers.manage');
    return this.payDebt('supplier', user, input.supplierId, input.accountId, input.amount, input.note);
  }

  inventory() {
    return this.db.prepare(
      `SELECT p.id,p.code,p.name,u.name unitName,p.avg_cost avgCost,p.min_stock minStock,
              COALESCE(SUM(sm.quantity),0) stockQuantity,
              ROUND(COALESCE(SUM(sm.quantity),0)*p.avg_cost) stockValue
       FROM products p JOIN units u ON u.id=p.unit_id LEFT JOIN stock_movements sm ON sm.product_id=p.id
       GROUP BY p.id ORDER BY p.name`,
    ).all();
  }

  stockCard(productId: number) {
    const product = this.db.prepare('SELECT id,code,name FROM products WHERE id=?').get(productId);
    if (!product) throw new AppError('Không tìm thấy sản phẩm', 404);
    const rows = this.db.prepare(
      `SELECT id,source_type sourceType,source_id sourceId,quantity,unit_cost unitCost,note,occurred_at occurredAt
       FROM stock_movements WHERE product_id=? ORDER BY occurred_at,id`,
    ).all(productId) as Array<Record<string, unknown>>;
    let balance = 0;
    return { product, rows: rows.map((row) => ({ ...row, balance: balance += Number(row.quantity) })) };
  }

  saveInventoryCheck(user: UserContext, input: { id?: number; note?: string; items: Array<{ productId: number; actualStock: number }> }) {
    this.auth.require(user, 'inventory.manage');
    return this.db.transaction(() => {
      let id = input.id;
      if (id) {
        const row = this.db.prepare('SELECT status FROM inventory_checks WHERE id=?').get(id) as { status: string } | undefined;
        if (!row || row.status !== 'DRAFT') throw new AppError('Chỉ sửa được phiếu kiểm kho nháp', 409);
        this.db.prepare('UPDATE inventory_checks SET note=? WHERE id=?').run(input.note?.trim() || null, id);
        this.db.prepare('DELETE FROM inventory_check_items WHERE check_id=?').run(id);
      } else {
        const code = this.manager.nextCode('inventory_check', 'KK');
        const result = this.db.prepare('INSERT INTO inventory_checks(code,note,created_by) VALUES(?,?,?)')
          .run(code, input.note?.trim() || null, user.id);
        id = Number(result.lastInsertRowid);
      }
      const insert = this.db.prepare(
        `INSERT INTO inventory_check_items(check_id,product_id,system_stock,actual_stock,difference,unit_cost)
         VALUES(?,?,?,?,?,?)`,
      );
      input.items.forEach((item) => {
        const product = this.getProduct(item.productId);
        const system = this.stock(item.productId);
        insert.run(id, item.productId, system, item.actualStock, item.actualStock - system, product.avg_cost);
      });
      this.auth.audit(user.id, input.id ? 'UPDATE_DRAFT' : 'CREATE_DRAFT', 'INVENTORY_CHECK', String(id), null, input);
      return this.getInventoryCheck(id);
    })();
  }

  completeInventoryCheck(user: UserContext, id: number) {
    this.auth.require(user, 'inventory.manage');
    return this.db.transaction(() => {
      const check = this.db.prepare("SELECT * FROM inventory_checks WHERE id=? AND status='DRAFT'").get(id) as { code: string } | undefined;
      if (!check) throw new AppError('Không tìm thấy phiếu nháp', 404);
      const items = this.db.prepare('SELECT * FROM inventory_check_items WHERE check_id=?').all(id) as Array<Record<string, number>>;
      items.forEach((item) => {
        const current = this.stock(item.product_id);
        const difference = item.actual_stock - current;
        this.db.prepare('UPDATE inventory_check_items SET system_stock=?,difference=? WHERE id=?').run(current, difference, item.id);
        if (difference !== 0) this.stockEntry(item.product_id, 'INVENTORY_CHECK', id, item.id, difference, item.unit_cost, user.id, check.code);
      });
      this.db.prepare("UPDATE inventory_checks SET status='COMPLETED',completed_at=CURRENT_TIMESTAMP WHERE id=?").run(id);
      this.auth.audit(user.id, 'COMPLETE', 'INVENTORY_CHECK', String(id), null, null);
      return this.getInventoryCheck(id);
    })();
  }

  listInventoryChecks() {
    return this.db.prepare(
      `SELECT c.id,c.code,c.status,c.note,c.created_at createdAt,c.completed_at completedAt,u.full_name userName,
              COUNT(i.id) itemCount FROM inventory_checks c JOIN users u ON u.id=c.created_by
       LEFT JOIN inventory_check_items i ON i.check_id=c.id GROUP BY c.id ORDER BY c.id DESC`,
    ).all();
  }

  deleteInventoryCheck(user: UserContext, id: number) {
    this.auth.require(user, 'inventory.manage');
    const result = this.db.prepare("DELETE FROM inventory_checks WHERE id=? AND status='DRAFT'").run(id);
    if (!result.changes) throw new AppError('Chỉ xóa được phiếu nháp', 409);
    this.auth.audit(user.id, 'DELETE_DRAFT', 'INVENTORY_CHECK', String(id), null, null);
  }

  postManualCash(user: UserContext, input: { accountId: number; direction: 'IN' | 'OUT'; amount: number; reason: string }) {
    this.auth.require(user, 'cash.manage');
    return this.db.transaction(() => {
      const code = this.manager.nextCode('manual_cash', input.direction === 'IN' ? 'PT' : 'PC');
      const result = this.db.prepare(
        'INSERT INTO manual_cash_documents(code,account_id,direction,amount,reason,created_by) VALUES(?,?,?,?,?,?)',
      ).run(code, input.accountId, input.direction, input.amount, input.reason.trim(), user.id);
      const id = Number(result.lastInsertRowid);
      this.cashEntry(input.accountId, input.direction, input.amount, 'MANUAL', id, input.reason, user.id);
      this.auth.audit(user.id, 'POST', 'MANUAL_CASH', String(id), null, input);
      return { id, code };
    })();
  }

  cancelManualCash(user: UserContext, id: number) {
    this.auth.require(user, 'cash.manage');
    return this.db.transaction(() => {
      const document = this.db.prepare("SELECT * FROM manual_cash_documents WHERE id=? AND status='POSTED'").get(id) as Record<string, unknown> | undefined;
      if (!document) throw new AppError('Không tìm thấy phiếu có thể hủy', 404);
      const direction = document.direction === 'IN' ? 'OUT' : 'IN';
      this.cashEntry(Number(document.account_id), direction, Number(document.amount), 'MANUAL_CANCEL', id, `Hủy ${String(document.code)}`, user.id);
      this.db.prepare("UPDATE manual_cash_documents SET status='CANCELLED',cancelled_at=CURRENT_TIMESTAMP WHERE id=?").run(id);
      this.db.prepare("UPDATE cash_transactions SET status='REVERSED' WHERE source_type='MANUAL' AND source_id=?").run(id);
      this.auth.audit(user.id, 'CANCEL', 'MANUAL_CASH', String(id), document, null);
      return { id };
    })();
  }

  listCash() {
    return this.db.prepare(
      `SELECT t.id,t.direction,t.amount,t.source_type sourceType,t.source_id sourceId,t.reason,t.status,
              t.created_at createdAt,a.name accountName,u.full_name userName
       FROM cash_transactions t JOIN cash_accounts a ON a.id=t.account_id
       JOIN users u ON u.id=t.created_by ORDER BY t.id DESC LIMIT 1000`,
    ).all();
  }

  openShift(user: UserContext, startingCash: number, note?: string) {
    this.auth.require(user, 'shifts.manage');
    const existing = this.db.prepare("SELECT id FROM cash_shifts WHERE user_id=? AND status='OPEN'").get(user.id);
    if (existing) throw new AppError('Bạn đang có một ca chưa đóng', 409);
    const result = this.db.prepare('INSERT INTO cash_shifts(user_id,starting_cash,note) VALUES(?,?,?)')
      .run(user.id, startingCash, note?.trim() || null);
    return { id: Number(result.lastInsertRowid) };
  }

  closeShift(user: UserContext, id: number, actualCash: number, note?: string) {
    this.auth.require(user, 'shifts.manage');
    return this.db.transaction(() => {
      const shift = this.db.prepare("SELECT * FROM cash_shifts WHERE id=? AND user_id=? AND status='OPEN'").get(id, user.id) as { starting_cash: number } | undefined;
      if (!shift) throw new AppError('Không tìm thấy ca đang mở', 404);
      const movement = Number(this.db.prepare(
        `SELECT COALESCE(SUM(CASE WHEN direction='IN' THEN amount ELSE -amount END),0)
         FROM cash_transactions WHERE shift_id=?`,
      ).pluck().get(id));
      const expected = shift.starting_cash + movement;
      this.db.prepare(
        `UPDATE cash_shifts SET status='CLOSED',expected_cash=?,actual_cash=?,discrepancy=?,note=?,closed_at=CURRENT_TIMESTAMP WHERE id=?`,
      ).run(expected, actualCash, actualCash - expected, note?.trim() || null, id);
      this.auth.audit(user.id, 'CLOSE', 'CASH_SHIFT', String(id), null, { expected, actualCash });
      return { id, expected, actualCash, discrepancy: actualCash - expected };
    })();
  }

  listShifts() {
    return this.db.prepare(
      `SELECT s.id,s.status,s.starting_cash startingCash,s.expected_cash expectedCash,
              s.actual_cash actualCash,s.discrepancy,s.note,s.opened_at openedAt,s.closed_at closedAt,
              u.full_name userName FROM cash_shifts s JOIN users u ON u.id=s.user_id ORDER BY s.id DESC`,
    ).all();
  }

  dashboard(from?: string, to?: string) {
    const start = from || new Date().toISOString().slice(0, 10);
    const end = to || start;
    const normalizedStart = start.length === 10 ? `${start} 00:00:00` : start.replace('T', ' ').replace('Z', '');
    const normalizedEnd = end.length === 10 ? `${end} 23:59:59` : end.replace('T', ' ').replace('Z', '');
    const sale = this.db.prepare(
      `SELECT COALESCE(SUM(final_amount),0) revenue,COUNT(*) orders,
              COALESCE(SUM((SELECT SUM(cost_total) FROM sale_items i WHERE i.sale_id=s.id)),0) cogs
       FROM sales s WHERE status='COMPLETED' AND completed_at BETWEEN ? AND ?`,
    ).get(normalizedStart, normalizedEnd) as { revenue: number; orders: number; cogs: number };
    const returns = this.db.prepare(
      `SELECT COALESCE(SUM(total_amount),0) amount,COALESCE(SUM((SELECT SUM(cost_total) FROM sale_return_items i WHERE i.return_id=r.id)),0) cost
       FROM sale_returns r WHERE status='COMPLETED' AND created_at BETWEEN ? AND ?`,
    ).get(normalizedStart, normalizedEnd) as { amount: number; cost: number };
    const customerDebt = Number(this.db.prepare('SELECT COALESCE(SUM(amount),0) FROM customer_ledger').pluck().get());
    const supplierDebt = Number(this.db.prepare('SELECT COALESCE(SUM(amount),0) FROM supplier_ledger').pluck().get());
    const stockValue = Number(this.db.prepare(
      `SELECT COALESCE(SUM(stock*avg_cost),0) FROM (
         SELECT p.avg_cost,COALESCE(SUM(sm.quantity),0) stock FROM products p LEFT JOIN stock_movements sm ON sm.product_id=p.id GROUP BY p.id
       )`,
    ).pluck().get());
    return {
      revenue: sale.revenue - returns.amount,
      grossProfit: sale.revenue - returns.amount - (sale.cogs - returns.cost),
      orders: sale.orders,
      customerDebt, supplierDebt, stockValue: roundMoney(stockValue),
      lowStock: this.db.prepare(
        `SELECT p.id,p.code,p.name,p.min_stock minStock,COALESCE(SUM(sm.quantity),0) stock
         FROM products p LEFT JOIN stock_movements sm ON sm.product_id=p.id WHERE p.is_active=1
         GROUP BY p.id HAVING stock<=p.min_stock ORDER BY stock LIMIT 20`,
      ).all(),
      daily: this.db.prepare(
        `SELECT substr(completed_at,1,10) day,SUM(final_amount) revenue,COUNT(*) orders
         FROM sales WHERE status='COMPLETED' AND completed_at BETWEEN ? AND ? GROUP BY day ORDER BY day`,
      ).all(normalizedStart, normalizedEnd),
    };
  }

  report(type: string, from?: string, to?: string) {
    if (type === 'inventory') return this.inventory();
    if (type === 'customer-debt') return this.db.prepare(
      `SELECT c.id,c.code,c.name,c.phone,COALESCE(SUM(l.amount),0) debt FROM customers c
       LEFT JOIN customer_ledger l ON l.customer_id=c.id GROUP BY c.id HAVING debt<>0 ORDER BY debt DESC`,
    ).all();
    if (type === 'supplier-debt') return this.db.prepare(
      `SELECT s.id,s.code,s.name,s.phone,COALESCE(SUM(l.amount),0) debt FROM suppliers s
       LEFT JOIN supplier_ledger l ON l.supplier_id=s.id GROUP BY s.id HAVING debt<>0 ORDER BY debt DESC`,
    ).all();
    if (type === 'cash') return this.listCash();
    if (type === 'sales') return this.listDocuments('sale');
    if (type === 'purchases') return this.listDocuments('purchase');
    return this.dashboard(from, to);
  }

  private saveDraft(kind: 'sale' | 'purchase', user: UserContext, input: { id?: number; customerId?: number | null; supplierId?: number; orderDiscount?: number; note?: string; items: DocumentLineInput[] }) {
    const prepared = this.prepareLines(kind, input.items, input.orderDiscount ?? 0);
    const table = kind === 'sale' ? 'sales' : 'purchases';
    const itemTable = kind === 'sale' ? 'sale_items' : 'purchase_items';
    const foreignKey = `${kind}_id`;
    return this.db.transaction(() => {
      let id = input.id;
      const totals = {
        gross: prepared.reduce((sum, item) => sum + item.grossTotal, 0),
        lineDiscount: prepared.reduce((sum, item) => sum + item.lineDiscount, 0),
        orderDiscount: input.orderDiscount ?? 0,
        final: prepared.reduce((sum, item) => sum + item.netTotal, 0),
      };
      if (id) {
        const row = this.db.prepare(`SELECT status FROM ${table} WHERE id=?`).get(id) as { status: string } | undefined;
        if (!row || row.status !== 'DRAFT') throw new AppError('Chỉ sửa được chứng từ nháp', 409);
        if (kind === 'sale') this.db.prepare(
          `UPDATE sales SET customer_id=?,gross_amount=?,line_discount=?,order_discount=?,final_amount=?,note=? WHERE id=?`,
        ).run(input.customerId ?? null, totals.gross, totals.lineDiscount, totals.orderDiscount, totals.final, input.note?.trim() || null, id);
        else this.db.prepare(
          `UPDATE purchases SET supplier_id=?,gross_amount=?,line_discount=?,order_discount=?,final_amount=?,note=? WHERE id=?`,
        ).run(input.supplierId, totals.gross, totals.lineDiscount, totals.orderDiscount, totals.final, input.note?.trim() || null, id);
        this.db.prepare(`DELETE FROM ${itemTable} WHERE ${foreignKey}=?`).run(id);
      } else {
        const code = this.manager.nextCode(kind, kind === 'sale' ? 'HD' : 'PN');
        if (kind === 'sale') {
          const result = this.db.prepare(
            `INSERT INTO sales(code,customer_id,user_id,gross_amount,line_discount,order_discount,final_amount,note)
             VALUES(?,?,?,?,?,?,?,?)`,
          ).run(code, input.customerId ?? null, user.id, totals.gross, totals.lineDiscount, totals.orderDiscount, totals.final, input.note?.trim() || null);
          id = Number(result.lastInsertRowid);
        } else {
          if (!input.supplierId) throw new AppError('Phải chọn nhà cung cấp', 422);
          const result = this.db.prepare(
            `INSERT INTO purchases(code,supplier_id,user_id,gross_amount,line_discount,order_discount,final_amount,note)
             VALUES(?,?,?,?,?,?,?,?)`,
          ).run(code, input.supplierId, user.id, totals.gross, totals.lineDiscount, totals.orderDiscount, totals.final, input.note?.trim() || null);
          id = Number(result.lastInsertRowid);
        }
      }
      if (!id) throw new AppError('Không thể lưu chứng từ', 500);
      prepared.forEach((item) => {
        if (kind === 'sale') this.db.prepare(
          `INSERT INTO sale_items(sale_id,product_id,product_name,unit_name,quantity,unit_price,gross_total,line_discount,allocated_discount,net_total,unit_cost,cost_total)
           VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
        ).run(id, item.productId, item.productName, item.unitName, item.quantity, item.unitPrice, item.grossTotal, item.lineDiscount, item.allocatedDiscount, item.netTotal, item.unitCost, item.costTotal);
        else this.db.prepare(
          `INSERT INTO purchase_items(purchase_id,product_id,product_name,unit_name,quantity,unit_price,gross_total,line_discount,allocated_discount,net_total,effective_unit_cost)
           VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
        ).run(id, item.productId, item.productName, item.unitName, item.quantity, item.unitPrice, item.grossTotal, item.lineDiscount, item.allocatedDiscount, item.netTotal, item.netTotal / item.quantity);
      });
      this.auth.audit(user.id, input.id ? 'UPDATE_DRAFT' : 'CREATE_DRAFT', kind.toUpperCase(), String(id), null, input);
      return this.getDocument(kind, id);
    })();
  }

  private prepareLines(kind: 'sale' | 'purchase', lines: DocumentLineInput[], orderDiscount: number) {
    if (!lines.length) throw new AppError('Chứng từ phải có ít nhất một sản phẩm', 422);
    const prepared = lines.map((line): PreparedLine => {
      const product = this.getProduct(line.productId);
      if (!product.is_active) throw new AppError(`${product.name} đã ngừng hoạt động`, 409);
      if (line.quantity <= 0) throw new AppError('Số lượng phải lớn hơn 0', 422);
      const unitPrice = kind === 'sale' ? (line.unitPrice ?? product.sell_price) : line.unitPrice;
      if (unitPrice == null || unitPrice < 0) throw new AppError('Đơn giá không hợp lệ', 422);
      const grossTotal = roundMoney(unitPrice * line.quantity);
      const lineDiscount = line.discount ?? 0;
      if (lineDiscount < 0 || lineDiscount > grossTotal) throw new AppError('Chiết khấu dòng không hợp lệ', 422);
      return {
        productId: product.id, productName: product.name, unitName: product.unit_name,
        quantity: line.quantity, unitPrice, grossTotal, lineDiscount,
        allocatedDiscount: 0, netTotal: grossTotal - lineDiscount,
        unitCost: product.avg_cost, costTotal: roundMoney(product.avg_cost * line.quantity),
      };
    });
    const weights = prepared.map((item) => item.netTotal);
    if (orderDiscount < 0 || orderDiscount > weights.reduce((a, b) => a + b, 0)) throw new AppError('Chiết khấu toàn đơn không hợp lệ', 422);
    const allocated = allocateInteger(orderDiscount, weights);
    prepared.forEach((item, index) => {
      item.allocatedDiscount = allocated[index];
      item.netTotal -= allocated[index];
    });
    return prepared;
  }

  private validatePayments(payments: PaymentInput[], finalAmount: number) {
    let total = 0;
    payments.forEach((payment) => {
      if (!Number.isInteger(payment.amount) || payment.amount <= 0) throw new AppError('Khoản thanh toán không hợp lệ', 422);
      const account = this.db.prepare('SELECT type,is_active FROM cash_accounts WHERE id=?').get(payment.accountId) as { type: string; is_active: number } | undefined;
      if (!account?.is_active) throw new AppError('Tài khoản thanh toán không hoạt động', 422);
      if (payment.method === 'CASH' && account.type !== 'CASH') throw new AppError('Tiền mặt phải vào tài khoản tiền mặt', 422);
      if (payment.method !== 'CASH' && account.type !== 'BANK') throw new AppError('Chuyển khoản/thẻ phải dùng tài khoản ngân hàng', 422);
      total += payment.amount;
    });
    if (total > finalAmount) throw new AppError('Tổng thanh toán vượt giá trị chứng từ', 422);
    return total;
  }

  private getProduct(id: number) {
    const row = this.db.prepare(
      `SELECT p.id,p.code,p.name,p.sell_price,p.avg_cost,p.is_active,u.name unit_name
       FROM products p JOIN units u ON u.id=p.unit_id WHERE p.id=?`,
    ).get(id) as ProductRow | undefined;
    if (!row) throw new AppError('Sản phẩm không tồn tại', 404);
    return row;
  }

  private stockEntry(productId: number, sourceType: string, sourceId: number, sourceLineId: number, quantity: number, unitCost: number, userId: number, note: string) {
    if (quantity === 0) return;
    this.db.prepare(
      `INSERT INTO stock_movements(product_id,source_type,source_id,source_line_id,quantity,unit_cost,note,created_by)
       VALUES(?,?,?,?,?,?,?,?)`,
    ).run(productId, sourceType, sourceId, sourceLineId, quantity, unitCost, note, userId);
  }

  private customerEntry(customerId: number, sourceType: string, sourceId: number, amount: number, userId: number, note: string) {
    this.db.prepare(
      'INSERT INTO customer_ledger(customer_id,source_type,source_id,amount,note,created_by) VALUES(?,?,?,?,?,?)',
    ).run(customerId, sourceType, sourceId, amount, note, userId);
  }

  private supplierEntry(supplierId: number, sourceType: string, sourceId: number, amount: number, userId: number, note: string) {
    this.db.prepare(
      'INSERT INTO supplier_ledger(supplier_id,source_type,source_id,amount,note,created_by) VALUES(?,?,?,?,?,?)',
    ).run(supplierId, sourceType, sourceId, amount, note, userId);
  }

  private cashEntry(accountId: number, direction: 'IN' | 'OUT', amount: number, sourceType: string, sourceId: number, reason: string, userId: number) {
    const account = this.db.prepare('SELECT type,is_active FROM cash_accounts WHERE id=?').get(accountId) as { type: string; is_active: number } | undefined;
    if (!account?.is_active) throw new AppError('Tài khoản tiền không hoạt động', 422);
    const shift = account.type === 'CASH' ? this.db.prepare(
      "SELECT id FROM cash_shifts WHERE user_id=? AND status='OPEN' ORDER BY id DESC LIMIT 1",
    ).get(userId) as { id: number } | undefined : undefined;
    this.db.prepare(
      `INSERT INTO cash_transactions(account_id,shift_id,direction,amount,source_type,source_id,reason,created_by)
       VALUES(?,?,?,?,?,?,?,?)`,
    ).run(accountId, shift?.id ?? null, direction, amount, sourceType, sourceId, reason, userId);
  }

  private reversePayments(kind: 'sale' | 'purchase', documentId: number, user: UserContext) {
    const table = kind === 'sale' ? 'sale_payments' : 'purchase_payments';
    const fk = `${kind}_id`;
    const direction = kind === 'sale' ? 'OUT' : 'IN';
    const payments = this.db.prepare(`SELECT id,account_id,amount FROM ${table} WHERE ${fk}=?`).all(documentId) as Array<{ id: number; account_id: number; amount: number }>;
    payments.forEach((payment) => this.cashEntry(payment.account_id, direction, payment.amount, `${kind.toUpperCase()}_CANCEL`, payment.id, `Hủy ${kind}`, user.id));
  }

  private removeAtCost(productId: number, quantity: number, removalCost: number) {
    const product = this.getProduct(productId);
    const currentStock = this.stock(productId);
    const nextStock = currentStock - quantity;
    const value = currentStock * product.avg_cost - quantity * removalCost;
    const nextAverage = nextStock > 0 ? Math.max(0, value / nextStock) : 0;
    this.db.prepare('UPDATE products SET avg_cost=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(nextAverage, productId);
  }

  private addAtCost(productId: number, quantity: number, additionCost: number) {
    const product = this.getProduct(productId);
    const currentStock = this.stock(productId);
    const nextStock = currentStock + quantity;
    const nextAverage = nextStock > 0 ? (currentStock * product.avg_cost + quantity * additionCost) / nextStock : additionCost;
    this.db.prepare('UPDATE products SET avg_cost=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(Math.max(0, nextAverage), productId);
  }

  private getReturn(kind: 'sale' | 'purchase', id: number) {
    const table = kind === 'sale' ? 'sale_returns' : 'purchase_returns';
    const itemTable = kind === 'sale' ? 'sale_return_items' : 'purchase_return_items';
    const row = this.db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(id);
    return { ...row as object, items: this.db.prepare(`SELECT * FROM ${itemTable} WHERE return_id=?`).all(id) };
  }

  private payDebt(kind: 'customer' | 'supplier', user: UserContext, partyId: number, accountId: number, amount: number, note?: string) {
    if (!Number.isInteger(amount) || amount <= 0) throw new AppError('Số tiền phải lớn hơn 0', 422);
    return this.db.transaction(() => {
      const balance = kind === 'customer' ? this.customerDebt(partyId) : this.supplierDebt(partyId);
      if (amount > balance) throw new AppError('Số tiền vượt công nợ hiện tại', 409);
      const result = this.db.prepare(
        'INSERT INTO debt_payments(party_type,party_id,account_id,amount,note,created_by) VALUES(?,?,?,?,?,?)',
      ).run(kind.toUpperCase(), partyId, accountId, amount, note?.trim() || null, user.id);
      const id = Number(result.lastInsertRowid);
      if (kind === 'customer') {
        this.customerEntry(partyId, 'DEBT_PAYMENT', id, -amount, user.id, note || 'Thu nợ khách hàng');
        this.cashEntry(accountId, 'IN', amount, 'CUSTOMER_DEBT_PAYMENT', id, note || 'Thu nợ khách hàng', user.id);
      } else {
        this.supplierEntry(partyId, 'DEBT_PAYMENT', id, -amount, user.id, note || 'Trả nợ nhà cung cấp');
        this.cashEntry(accountId, 'OUT', amount, 'SUPPLIER_DEBT_PAYMENT', id, note || 'Trả nợ nhà cung cấp', user.id);
      }
      this.auth.audit(user.id, 'PAY_DEBT', kind.toUpperCase(), String(partyId), null, { amount, paymentId: id });
      return { id, balance: balance - amount };
    })();
  }

  private getInventoryCheck(id: number | undefined) {
    const row = this.db.prepare('SELECT * FROM inventory_checks WHERE id=?').get(id);
    if (!row) throw new AppError('Không tìm thấy phiếu kiểm kho', 404);
    return { ...row as object, items: this.db.prepare('SELECT * FROM inventory_check_items WHERE check_id=?').all(id) };
  }
}
