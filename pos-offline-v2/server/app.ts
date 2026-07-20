import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z, ZodError } from 'zod';
import { AppError, AuthService, type UserContext } from './core.js';
import type { DatabaseManager } from './db.js';
import { MasterService } from './master-service.js';
import { TransactionService } from './transaction-service.js';

declare global {
  namespace Express {
    interface Request { user?: UserContext; token?: string }
  }
}

const idSchema = z.coerce.number().int().positive();
const optionalText = z.string().max(1000).optional();
const passwordSchema = z.string().min(8).max(128);
const lineSchema = z.object({
  productId: idSchema,
  quantity: z.number().positive().max(1_000_000),
  unitPrice: z.number().int().nonnegative().max(1_000_000_000).optional(),
  discount: z.number().int().nonnegative().max(1_000_000_000).optional(),
});
const paymentSchema = z.object({
  accountId: idSchema,
  method: z.enum(['CASH', 'TRANSFER', 'CARD']),
  amount: z.number().int().positive().max(1_000_000_000_000),
  referenceCode: z.string().max(100).optional(),
});

const asyncRoute = (handler: (req: Request, res: Response) => unknown | Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) => Promise.resolve(handler(req, res)).catch(next);

const ok = (res: Response, data: unknown = null, status = 200) => res.status(status).json({ success: true, data });

export function createApp(manager: DatabaseManager) {
  const app = express();
  const auth = new AuthService(() => manager.db);
  const master = new MasterService(() => manager.db, auth);
  const transactions = new TransactionService(manager, auth);

  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' ws:; font-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'");
    next();
  });
  app.use(express.json({ limit: '2mb' }));

  const requireAuth = (req: Request, _res: Response, next: NextFunction) => {
    try {
      const header = req.header('authorization');
      if (!header?.startsWith('Bearer ')) throw new AppError('Cần đăng nhập', 401, 'UNAUTHORIZED');
      req.token = header.slice(7);
      req.user = auth.verify(req.token);
      next();
    } catch (error) { next(error); }
  };

  app.get('/api/ping', (_req, res) => ok(res, { status: 'ok', schemaVersion: 1 }));
  app.get('/api/auth/first-run', (_req, res) => ok(res, auth.isFirstRun()));
  app.post('/api/auth/setup', (req, res, next) => {
    try {
      const input = z.object({ username: z.string().min(3).max(50), password: passwordSchema, fullName: z.string().min(2).max(100) }).parse(req.body);
      ok(res, { userId: auth.setup(input) }, 201);
    } catch (error) { next(error); }
  });
  app.post('/api/auth/login', (req, res, next) => {
    try {
      const input = z.object({ username: z.string().min(1).max(50), password: z.string().min(1).max(128) }).parse(req.body);
      ok(res, auth.login(input.username, input.password));
    } catch (error) { next(error); }
  });
  app.get('/api/auth/me', requireAuth, (req, res) => ok(res, req.user));
  app.post('/api/auth/logout', requireAuth, (req, res) => { if (req.token) auth.logout(req.token); ok(res); });
  app.post('/api/auth/change-password', requireAuth, (req, res, next) => {
    try {
      const input = z.object({ oldPassword: z.string().min(1), newPassword: passwordSchema }).parse(req.body);
      auth.changePassword(req.user!.id, input.oldPassword, input.newPassword);
      ok(res);
    } catch (error) { next(error); }
  });

  const permit = (permission: string) => (req: Request, _res: Response, next: NextFunction) => {
    try { auth.require(req.user!, permission); next(); } catch (error) { next(error); }
  };
  app.use('/api/users', requireAuth, permit('users.manage'));
  app.use('/api/roles', requireAuth, permit('users.manage'));
  app.use('/api/categories', requireAuth, permit('products.read'));
  app.use('/api/units', requireAuth, permit('products.read'));
  app.use('/api/products', requireAuth, permit('products.read'));
  app.use('/api/customers', requireAuth, permit('customers.read'));
  app.use('/api/suppliers', requireAuth, permit('suppliers.manage'));
  app.use('/api/purchases', requireAuth, permit('purchases.manage'));
  app.use('/api/purchase-returns', requireAuth, permit('purchases.manage'));
  app.use('/api/sales', requireAuth, permit('sales.read'));
  app.use('/api/sale-returns', requireAuth, permit('sales.return'));
  app.use('/api/inventory', requireAuth, permit('inventory.read'));
  app.use('/api/inventory-checks', requireAuth, permit('inventory.read'));
  app.use('/api/cash', requireAuth, permit('cash.read'));
  app.use('/api/dashboard', requireAuth, permit('dashboard.read'));
  app.use('/api/reports', requireAuth, permit('reports.read'));
  app.use('/api/system', requireAuth, permit('settings.manage'));

  app.get('/api/settings', requireAuth, (_req, res) => ok(res, master.getSettings()));
  app.put('/api/settings', requireAuth, (req, res, next) => {
    try {
      const input = z.object({
        storeName: z.string().min(1).max(150).optional(), storeAddress: z.string().max(500).optional(),
        storePhone: z.string().max(30).optional(), receiptFooter: z.string().max(500).optional(),
        paperSize: z.enum(['58', '80', 'A4']).optional(), allowNegativeStock: z.boolean().optional(),
      }).strict().parse(req.body);
      ok(res, master.updateSettings(req.user!, input));
    }
    catch (error) { next(error); }
  });

  app.get('/api/roles', requireAuth, (_req, res) => ok(res, master.listRoles()));
  app.post('/api/roles', requireAuth, (req, res, next) => {
    try { ok(res, { id: master.saveRole(req.user!, z.object({ name: z.string().min(2).max(80), permissions: z.array(z.string().min(1)).max(100) }).parse(req.body)) }, 201); }
    catch (error) { next(error); }
  });
  app.put('/api/roles/:id', requireAuth, (req, res, next) => {
    try { const input = z.object({ name: z.string().min(2).max(80), permissions: z.array(z.string().min(1)).max(100) }).parse(req.body); ok(res, { id: master.saveRole(req.user!, { ...input, id: idSchema.parse(req.params.id) }) }); }
    catch (error) { next(error); }
  });
  app.delete('/api/roles/:id', requireAuth, (req, res, next) => {
    try { master.deleteRole(req.user!, idSchema.parse(req.params.id)); ok(res); } catch (error) { next(error); }
  });

  const userBody = z.object({
    username: z.string().min(3).max(50), fullName: z.string().min(2).max(100), roleId: idSchema,
    password: passwordSchema.optional(), isActive: z.boolean().optional(),
  });
  app.get('/api/users', requireAuth, (req, res, next) => {
    try { auth.require(req.user!, 'users.manage'); ok(res, master.listUsers()); } catch (error) { next(error); }
  });
  app.post('/api/users', requireAuth, (req, res, next) => {
    try { ok(res, { id: master.saveUser(req.user!, userBody.parse(req.body)) }, 201); } catch (error) { next(error); }
  });
  app.put('/api/users/:id', requireAuth, (req, res, next) => {
    try { ok(res, { id: master.saveUser(req.user!, { ...userBody.parse(req.body), id: idSchema.parse(req.params.id) }) }); } catch (error) { next(error); }
  });
  app.delete('/api/users/:id', requireAuth, (req, res, next) => {
    try { master.deactivateUser(req.user!, idSchema.parse(req.params.id)); ok(res); } catch (error) { next(error); }
  });

  const categoryBody = z.object({ code: z.string().max(30).nullish(), name: z.string().min(1).max(100), description: optionalText, isActive: z.boolean().optional() });
  app.get('/api/categories', requireAuth, (req, res) => ok(res, master.listCategories(req.query.includeInactive === 'true')));
  app.post('/api/categories', requireAuth, (req, res, next) => { try { ok(res, { id: master.saveCategory(req.user!, categoryBody.parse(req.body)) }, 201); } catch (error) { next(error); } });
  app.put('/api/categories/:id', requireAuth, (req, res, next) => { try { ok(res, { id: master.saveCategory(req.user!, { ...categoryBody.parse(req.body), id: idSchema.parse(req.params.id) }) }); } catch (error) { next(error); } });
  app.delete('/api/categories/:id', requireAuth, (req, res, next) => { try { master.deleteCategory(req.user!, idSchema.parse(req.params.id)); ok(res); } catch (error) { next(error); } });

  const unitBody = z.object({ code: z.string().min(1).max(20), name: z.string().min(1).max(80), isActive: z.boolean().optional() });
  app.get('/api/units', requireAuth, (req, res) => ok(res, master.listUnits(req.query.includeInactive === 'true')));
  app.post('/api/units', requireAuth, (req, res, next) => { try { ok(res, { id: master.saveUnit(req.user!, unitBody.parse(req.body)) }, 201); } catch (error) { next(error); } });
  app.put('/api/units/:id', requireAuth, (req, res, next) => { try { ok(res, { id: master.saveUnit(req.user!, { ...unitBody.parse(req.body), id: idSchema.parse(req.params.id) }) }); } catch (error) { next(error); } });
  app.delete('/api/units/:id', requireAuth, (req, res, next) => { try { master.deleteUnit(req.user!, idSchema.parse(req.params.id)); ok(res); } catch (error) { next(error); } });

  const productBody = z.object({
    code: z.string().min(1).max(50), name: z.string().min(1).max(200), categoryId: idSchema.nullish(), unitId: idSchema,
    sellPrice: z.number().int().nonnegative().max(1_000_000_000), minStock: z.number().nonnegative().max(1_000_000).optional(),
    description: optionalText, imagePath: z.string().max(500).optional(), barcodes: z.array(z.string().min(1).max(100)).max(20).optional(), isActive: z.boolean().optional(),
  });
  app.get('/api/products', requireAuth, (req, res) => ok(res, master.listProducts(String(req.query.search ?? ''), req.query.includeInactive === 'true')));
  app.get('/api/products/lookup/:value', requireAuth, (req, res, next) => { try { ok(res, master.getProductByLookup(String(req.params.value))); } catch (error) { next(error); } });
  app.post('/api/products', requireAuth, (req, res, next) => { try { ok(res, { id: master.saveProduct(req.user!, productBody.parse(req.body)) }, 201); } catch (error) { next(error); } });
  app.put('/api/products/:id', requireAuth, (req, res, next) => { try { ok(res, { id: master.saveProduct(req.user!, { ...productBody.parse(req.body), id: idSchema.parse(req.params.id) }) }); } catch (error) { next(error); } });
  app.delete('/api/products/:id', requireAuth, (req, res, next) => { try { master.deleteProduct(req.user!, idSchema.parse(req.params.id)); ok(res); } catch (error) { next(error); } });

  const customerBody = z.object({
    code: z.string().min(1).max(50), name: z.string().min(1).max(200), phone: z.string().max(30).optional(), address: z.string().max(500).optional(),
    taxId: z.string().max(50).optional(), debtLimit: z.number().int().nonnegative().max(1_000_000_000_000).optional(), note: optionalText, isActive: z.boolean().optional(),
  });
  app.get('/api/customers', requireAuth, (req, res) => ok(res, master.listCustomers(req.query.includeInactive === 'true')));
  app.post('/api/customers', requireAuth, (req, res, next) => { try { ok(res, { id: master.saveCustomer(req.user!, customerBody.parse(req.body)) }, 201); } catch (error) { next(error); } });
  app.put('/api/customers/:id', requireAuth, (req, res, next) => { try { ok(res, { id: master.saveCustomer(req.user!, { ...customerBody.parse(req.body), id: idSchema.parse(req.params.id) }) }); } catch (error) { next(error); } });
  app.delete('/api/customers/:id', requireAuth, (req, res, next) => { try { master.deleteCustomer(req.user!, idSchema.parse(req.params.id)); ok(res); } catch (error) { next(error); } });

  const supplierBody = z.object({
    code: z.string().min(1).max(50), name: z.string().min(1).max(200), phone: z.string().max(30).optional(), address: z.string().max(500).optional(),
    taxId: z.string().max(50).optional(), contactPerson: z.string().max(100).optional(), bankAccount: z.string().max(100).optional(), note: optionalText, isActive: z.boolean().optional(),
  });
  app.get('/api/suppliers', requireAuth, (req, res) => ok(res, master.listSuppliers(req.query.includeInactive === 'true')));
  app.post('/api/suppliers', requireAuth, (req, res, next) => { try { ok(res, { id: master.saveSupplier(req.user!, supplierBody.parse(req.body)) }, 201); } catch (error) { next(error); } });
  app.put('/api/suppliers/:id', requireAuth, (req, res, next) => { try { ok(res, { id: master.saveSupplier(req.user!, { ...supplierBody.parse(req.body), id: idSchema.parse(req.params.id) }) }); } catch (error) { next(error); } });
  app.delete('/api/suppliers/:id', requireAuth, (req, res, next) => { try { master.deleteSupplier(req.user!, idSchema.parse(req.params.id)); ok(res); } catch (error) { next(error); } });

  const saleDraft = z.object({ customerId: idSchema.nullish(), orderDiscount: z.number().int().nonnegative().optional(), note: optionalText, items: z.array(lineSchema).min(1).max(200) });
  const purchaseDraft = z.object({ supplierId: idSchema, orderDiscount: z.number().int().nonnegative().optional(), note: optionalText, items: z.array(lineSchema.extend({ unitPrice: z.number().int().nonnegative() })).min(1).max(200) });
  app.get('/api/sales', requireAuth, (req, res) => ok(res, transactions.listDocuments('sale', String(req.query.search ?? ''))));
  app.get('/api/sales/:id', requireAuth, (req, res, next) => { try { ok(res, transactions.getDocument('sale', idSchema.parse(req.params.id))); } catch (error) { next(error); } });
  app.post('/api/sales/drafts', requireAuth, (req, res, next) => { try { ok(res, transactions.saveSaleDraft(req.user!, saleDraft.parse(req.body)), 201); } catch (error) { next(error); } });
  app.put('/api/sales/drafts/:id', requireAuth, (req, res, next) => { try { ok(res, transactions.saveSaleDraft(req.user!, { ...saleDraft.parse(req.body), id: idSchema.parse(req.params.id) })); } catch (error) { next(error); } });
  app.delete('/api/sales/drafts/:id', requireAuth, (req, res, next) => { try { transactions.deleteDraft('sale', req.user!, idSchema.parse(req.params.id)); ok(res); } catch (error) { next(error); } });
  app.post('/api/sales/:id/complete', requireAuth, (req, res, next) => { try { const input = z.object({ payments: z.array(paymentSchema).max(10), idempotencyKey: z.string().uuid() }).parse(req.body); ok(res, transactions.completeSale(req.user!, idSchema.parse(req.params.id), input.payments, input.idempotencyKey)); } catch (error) { next(error); } });
  app.post('/api/sales/:id/cancel', requireAuth, (req, res, next) => { try { ok(res, transactions.cancelSale(req.user!, idSchema.parse(req.params.id))); } catch (error) { next(error); } });

  app.get('/api/purchases', requireAuth, (req, res) => ok(res, transactions.listDocuments('purchase', String(req.query.search ?? ''))));
  app.get('/api/purchases/:id', requireAuth, (req, res, next) => { try { ok(res, transactions.getDocument('purchase', idSchema.parse(req.params.id))); } catch (error) { next(error); } });
  app.post('/api/purchases/drafts', requireAuth, (req, res, next) => { try { ok(res, transactions.savePurchaseDraft(req.user!, purchaseDraft.parse(req.body)), 201); } catch (error) { next(error); } });
  app.put('/api/purchases/drafts/:id', requireAuth, (req, res, next) => { try { ok(res, transactions.savePurchaseDraft(req.user!, { ...purchaseDraft.parse(req.body), id: idSchema.parse(req.params.id) })); } catch (error) { next(error); } });
  app.delete('/api/purchases/drafts/:id', requireAuth, (req, res, next) => { try { transactions.deleteDraft('purchase', req.user!, idSchema.parse(req.params.id)); ok(res); } catch (error) { next(error); } });
  app.post('/api/purchases/:id/complete', requireAuth, (req, res, next) => { try { const input = z.object({ payments: z.array(paymentSchema).max(10), idempotencyKey: z.string().uuid() }).parse(req.body); ok(res, transactions.completePurchase(req.user!, idSchema.parse(req.params.id), input.payments, input.idempotencyKey)); } catch (error) { next(error); } });
  app.post('/api/purchases/:id/cancel', requireAuth, (req, res, next) => { try { ok(res, transactions.cancelPurchase(req.user!, idSchema.parse(req.params.id))); } catch (error) { next(error); } });

  const saleReturnBody = z.object({ saleId: idSchema, accountId: idSchema.optional(), note: optionalText, items: z.array(z.object({ saleItemId: idSchema, quantity: z.number().positive(), restock: z.boolean().optional() })).min(1) });
  const purchaseReturnBody = z.object({ purchaseId: idSchema, receivedAmount: z.number().int().nonnegative(), accountId: idSchema.optional(), note: optionalText, items: z.array(z.object({ purchaseItemId: idSchema, quantity: z.number().positive() })).min(1) });
  app.get('/api/sale-returns', requireAuth, (_req, res) => ok(res, transactions.listReturns('sale')));
  app.post('/api/sale-returns', requireAuth, (req, res, next) => { try { ok(res, transactions.createSaleReturn(req.user!, saleReturnBody.parse(req.body)), 201); } catch (error) { next(error); } });
  app.get('/api/purchase-returns', requireAuth, (_req, res) => ok(res, transactions.listReturns('purchase')));
  app.post('/api/purchase-returns', requireAuth, (req, res, next) => { try { ok(res, transactions.createPurchaseReturn(req.user!, purchaseReturnBody.parse(req.body)), 201); } catch (error) { next(error); } });

  const debtPayment = z.object({ accountId: idSchema, amount: z.number().int().positive(), note: optionalText });
  app.post('/api/customers/:id/pay-debt', requireAuth, (req, res, next) => { try { ok(res, transactions.payCustomerDebt(req.user!, { customerId: idSchema.parse(req.params.id), ...debtPayment.parse(req.body) })); } catch (error) { next(error); } });
  app.post('/api/suppliers/:id/pay-debt', requireAuth, (req, res, next) => { try { ok(res, transactions.paySupplierDebt(req.user!, { supplierId: idSchema.parse(req.params.id), ...debtPayment.parse(req.body) })); } catch (error) { next(error); } });

  app.get('/api/inventory', requireAuth, (_req, res) => ok(res, transactions.inventory()));
  app.get('/api/inventory/:id/card', requireAuth, (req, res, next) => { try { ok(res, transactions.stockCard(idSchema.parse(req.params.id))); } catch (error) { next(error); } });
  const checkBody = z.object({ note: optionalText, items: z.array(z.object({ productId: idSchema, actualStock: z.number().nonnegative() })).min(1) });
  app.get('/api/inventory-checks', requireAuth, (_req, res) => ok(res, transactions.listInventoryChecks()));
  app.post('/api/inventory-checks', requireAuth, (req, res, next) => { try { ok(res, transactions.saveInventoryCheck(req.user!, checkBody.parse(req.body)), 201); } catch (error) { next(error); } });
  app.put('/api/inventory-checks/:id', requireAuth, (req, res, next) => { try { ok(res, transactions.saveInventoryCheck(req.user!, { ...checkBody.parse(req.body), id: idSchema.parse(req.params.id) })); } catch (error) { next(error); } });
  app.post('/api/inventory-checks/:id/complete', requireAuth, (req, res, next) => { try { ok(res, transactions.completeInventoryCheck(req.user!, idSchema.parse(req.params.id))); } catch (error) { next(error); } });
  app.delete('/api/inventory-checks/:id', requireAuth, (req, res, next) => { try { transactions.deleteInventoryCheck(req.user!, idSchema.parse(req.params.id)); ok(res); } catch (error) { next(error); } });

  app.get('/api/cash/accounts', requireAuth, (_req, res) => ok(res, transactions.listAccounts()));
  app.get('/api/cash/transactions', requireAuth, (_req, res) => ok(res, transactions.listCash()));
  app.post('/api/cash/manual', requireAuth, (req, res, next) => { try { const input = z.object({ accountId: idSchema, direction: z.enum(['IN', 'OUT']), amount: z.number().int().positive(), reason: z.string().min(2).max(500) }).parse(req.body); ok(res, transactions.postManualCash(req.user!, input), 201); } catch (error) { next(error); } });
  app.post('/api/cash/manual/:id/cancel', requireAuth, (req, res, next) => { try { ok(res, transactions.cancelManualCash(req.user!, idSchema.parse(req.params.id))); } catch (error) { next(error); } });
  app.get('/api/cash/shifts', requireAuth, (_req, res) => ok(res, transactions.listShifts()));
  app.post('/api/cash/shifts/open', requireAuth, (req, res, next) => { try { const input = z.object({ startingCash: z.number().int().nonnegative(), note: optionalText }).parse(req.body); ok(res, transactions.openShift(req.user!, input.startingCash, input.note), 201); } catch (error) { next(error); } });
  app.post('/api/cash/shifts/:id/close', requireAuth, (req, res, next) => { try { const input = z.object({ actualCash: z.number().int().nonnegative(), note: optionalText }).parse(req.body); ok(res, transactions.closeShift(req.user!, idSchema.parse(req.params.id), input.actualCash, input.note)); } catch (error) { next(error); } });

  app.get('/api/dashboard', requireAuth, (req, res) => ok(res, transactions.dashboard(String(req.query.from ?? ''), String(req.query.to ?? ''))));
  app.get('/api/reports/:type', requireAuth, (req, res) => ok(res, transactions.report(String(req.params.type), String(req.query.from ?? ''), String(req.query.to ?? ''))));

  app.get('/api/system/backup', requireAuth, asyncRoute(async (req, res) => {
    auth.require(req.user!, 'settings.manage');
    const target = path.join(os.tmpdir(), `pos-backup-${Date.now()}.sqlite`);
    await manager.backup(target);
    res.download(target, `pos-backup-${new Date().toISOString().slice(0, 10)}.sqlite`, () => fs.rmSync(target, { force: true }));
  }));
  app.post('/api/system/restore', requireAuth, express.raw({ type: 'application/octet-stream', limit: '100mb' }), (req, res, next) => {
    const target = path.join(os.tmpdir(), `pos-restore-${Date.now()}.sqlite`);
    try {
      auth.require(req.user!, 'settings.manage');
      if (!Buffer.isBuffer(req.body) || req.body.length < 100) throw new AppError('Tệp khôi phục không hợp lệ', 422);
      fs.writeFileSync(target, req.body);
      manager.replaceFromFile(target);
      manager.db.prepare('DELETE FROM sessions').run();
      ok(res, { restored: true });
    } catch (error) { next(error); }
    finally { fs.rmSync(target, { force: true }); }
  });

  app.use('/api', (_req, _res, next) => next(new AppError('API không tồn tại', 404, 'NOT_FOUND')));
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof ZodError) return res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Dữ liệu không hợp lệ', details: error.issues } });
    if (error instanceof AppError) return res.status(error.status).json({ success: false, error: { code: error.code, message: error.message } });
    const message = error instanceof Error ? error.message : 'Lỗi không xác định';
    if (message.includes('UNIQUE constraint failed')) return res.status(409).json({ success: false, error: { code: 'DUPLICATE', message: 'Mã hoặc tên đã tồn tại' } });
    if (message.includes('FOREIGN KEY constraint failed')) return res.status(409).json({ success: false, error: { code: 'IN_USE', message: 'Dữ liệu đang được sử dụng' } });
    console.error(error);
    return res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Lỗi hệ thống' } });
  });
  return app;
}
