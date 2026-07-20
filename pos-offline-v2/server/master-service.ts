import bcrypt from 'bcryptjs';
import type Database from 'better-sqlite3';
import { AppError, AuthService, asBoolean, normalizeText, type UserContext } from './core.js';

type MasterName = 'CATEGORY' | 'UNIT' | 'PRODUCT' | 'CUSTOMER' | 'SUPPLIER' | 'USER' | 'ROLE';

export class MasterService {
  constructor(
    private readonly getDb: () => Database.Database,
    private readonly auth: AuthService,
  ) {}

  getSettings() {
    const rows = this.getDb().prepare('SELECT key,value FROM settings').all() as Array<{ key: string; value: string }>;
    return Object.fromEntries(rows.map((row) => [row.key, JSON.parse(row.value) as unknown]));
  }

  updateSettings(user: UserContext, input: Record<string, unknown>) {
    this.auth.require(user, 'settings.manage');
    const allowed = new Set(['storeName', 'storeAddress', 'storePhone', 'receiptFooter', 'paperSize', 'allowNegativeStock']);
    const before = this.getSettings();
    this.getDb().transaction(() => {
      const statement = this.getDb().prepare(
        `INSERT INTO settings(key,value) VALUES(?,?)
         ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=CURRENT_TIMESTAMP`,
      );
      Object.entries(input).forEach(([key, value]) => {
        if (!allowed.has(key)) throw new AppError(`Cài đặt không được hỗ trợ: ${key}`, 422);
        statement.run(key, JSON.stringify(value));
      });
      this.auth.audit(user.id, 'UPDATE', 'SETTINGS', null, before, input);
    })();
    return this.getSettings();
  }

  listRoles() {
    return (this.getDb().prepare('SELECT id,name,permissions,is_system isSystem,created_at createdAt FROM roles ORDER BY name').all() as Array<Record<string, unknown>>)
      .map((row) => ({ ...row, isSystem: asBoolean(row.isSystem), permissions: JSON.parse(String(row.permissions)) as string[] }));
  }

  saveRole(user: UserContext, input: { id?: number; name: string; permissions: string[] }) {
    this.auth.require(user, 'users.manage');
    const name = normalizeText(input.name);
    if (input.permissions.includes('*') && !user.permissions.includes('*')) throw new AppError('Không được cấp quyền cao hơn chính mình', 403);
    return this.getDb().transaction(() => {
      if (input.id) {
        const before = this.getDb().prepare('SELECT * FROM roles WHERE id=?').get(input.id);
        if (!before) throw new AppError('Không tìm thấy vai trò', 404);
        this.getDb().prepare('UPDATE roles SET name=?,permissions=?,updated_at=CURRENT_TIMESTAMP WHERE id=?')
          .run(name, JSON.stringify([...new Set(input.permissions)]), input.id);
        this.auth.audit(user.id, 'UPDATE', 'ROLE', String(input.id), before, input);
        return input.id;
      }
      const result = this.getDb().prepare('INSERT INTO roles(name,permissions) VALUES(?,?)')
        .run(name, JSON.stringify([...new Set(input.permissions)]));
      const id = Number(result.lastInsertRowid);
      this.auth.audit(user.id, 'CREATE', 'ROLE', String(id), null, input);
      return id;
    })();
  }

  deleteRole(user: UserContext, id: number) {
    this.auth.require(user, 'users.manage');
    const role = this.getDb().prepare('SELECT * FROM roles WHERE id=?').get(id) as { is_system: number } | undefined;
    if (!role) throw new AppError('Không tìm thấy vai trò', 404);
    if (role.is_system) throw new AppError('Không thể xóa vai trò hệ thống', 409);
    const used = this.getDb().prepare('SELECT COUNT(*) FROM users WHERE role_id=?').pluck().get(id) as number;
    if (used) throw new AppError('Vai trò đang được người dùng sử dụng', 409);
    this.getDb().prepare('DELETE FROM roles WHERE id=?').run(id);
    this.auth.audit(user.id, 'DELETE', 'ROLE', String(id), role, null);
  }

  listUsers() {
    return (this.getDb().prepare(
      `SELECT u.id,u.username,u.full_name fullName,u.role_id roleId,r.name roleName,
              u.is_active isActive,u.created_at createdAt
       FROM users u JOIN roles r ON r.id=u.role_id ORDER BY u.id DESC`,
    ).all() as Array<Record<string, unknown>>).map((row) => ({ ...row, isActive: asBoolean(row.isActive) }));
  }

  saveUser(user: UserContext, input: { id?: number; username: string; fullName: string; roleId: number; password?: string; isActive?: boolean }) {
    this.auth.require(user, 'users.manage');
    const db = this.getDb();
    const username = normalizeText(input.username);
    const fullName = normalizeText(input.fullName);
    return db.transaction(() => {
      const role = db.prepare('SELECT permissions FROM roles WHERE id=?').get(input.roleId) as { permissions: string } | undefined;
      if (!role) throw new AppError('Vai trò không tồn tại', 422);
      if ((JSON.parse(role.permissions) as string[]).includes('*') && !user.permissions.includes('*')) {
        throw new AppError('Không được cấp quyền cao hơn chính mình', 403);
      }
      if (input.id) {
        const before = db.prepare('SELECT id,username,full_name,role_id,is_active FROM users WHERE id=?').get(input.id) as Record<string, unknown> | undefined;
        if (!before) throw new AppError('Không tìm thấy người dùng', 404);
        if (input.id === user.id && input.isActive === false) throw new AppError('Không thể tự khóa tài khoản đang đăng nhập', 409);
        this.ensureLastAdmin(input.id, input.roleId, input.isActive ?? Boolean(before.is_active));
        db.prepare('UPDATE users SET username=?,full_name=?,role_id=?,is_active=?,updated_at=CURRENT_TIMESTAMP WHERE id=?')
          .run(username, fullName, input.roleId, input.isActive === false ? 0 : 1, input.id);
        if (input.password) db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(bcrypt.hashSync(input.password, 12), input.id);
        db.prepare('DELETE FROM sessions WHERE user_id=? AND user_id<>?').run(input.id, user.id);
        this.auth.audit(user.id, 'UPDATE', 'USER', String(input.id), before, { ...input, password: input.password ? '[CHANGED]' : undefined });
        return input.id;
      }
      if (!input.password) throw new AppError('Mật khẩu là bắt buộc', 422);
      const result = db.prepare('INSERT INTO users(username,password_hash,full_name,role_id,is_active) VALUES(?,?,?,?,?)')
        .run(username, bcrypt.hashSync(input.password, 12), fullName, input.roleId, input.isActive === false ? 0 : 1);
      const id = Number(result.lastInsertRowid);
      this.auth.audit(user.id, 'CREATE', 'USER', String(id), null, { username, fullName, roleId: input.roleId });
      return id;
    })();
  }

  deactivateUser(user: UserContext, id: number) {
    this.auth.require(user, 'users.manage');
    if (id === user.id) throw new AppError('Không thể tự khóa tài khoản đang đăng nhập', 409);
    const row = this.getDb().prepare('SELECT * FROM users WHERE id=?').get(id) as { role_id: number } | undefined;
    if (!row) throw new AppError('Không tìm thấy người dùng', 404);
    this.ensureLastAdmin(id, row.role_id, false);
    this.getDb().transaction(() => {
      this.getDb().prepare('UPDATE users SET is_active=0,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(id);
      this.getDb().prepare('DELETE FROM sessions WHERE user_id=?').run(id);
      this.auth.audit(user.id, 'DEACTIVATE', 'USER', String(id), row, null);
    })();
  }

  listCategories(includeInactive = false) {
    return this.boolRows(this.getDb().prepare(
      `SELECT id,code,name,description,is_active isActive,created_at createdAt FROM categories
       ${includeInactive ? '' : 'WHERE is_active=1'} ORDER BY name`,
    ).all());
  }

  saveCategory(user: UserContext, input: { id?: number; code?: string | null; name: string; description?: string; isActive?: boolean }) {
    this.auth.require(user, 'products.manage');
    return this.saveSimple(user, 'CATEGORY', 'categories', input.id, {
      code: input.code ? normalizeText(input.code).toUpperCase() : null,
      name: normalizeText(input.name),
      description: input.description?.trim() || null,
      is_active: input.isActive === false ? 0 : 1,
    });
  }

  deleteCategory(user: UserContext, id: number) {
    this.auth.require(user, 'products.manage');
    this.deleteOrDeactivate(user, 'CATEGORY', 'categories', id, 'SELECT COUNT(*) FROM products WHERE category_id=?');
  }

  listUnits(includeInactive = false) {
    return this.boolRows(this.getDb().prepare(
      `SELECT id,code,name,is_active isActive,created_at createdAt FROM units
       ${includeInactive ? '' : 'WHERE is_active=1'} ORDER BY name`,
    ).all());
  }

  saveUnit(user: UserContext, input: { id?: number; code: string; name: string; isActive?: boolean }) {
    this.auth.require(user, 'products.manage');
    return this.saveSimple(user, 'UNIT', 'units', input.id, {
      code: normalizeText(input.code).toUpperCase(), name: normalizeText(input.name),
      is_active: input.isActive === false ? 0 : 1,
    });
  }

  deleteUnit(user: UserContext, id: number) {
    this.auth.require(user, 'products.manage');
    this.deleteOrDeactivate(user, 'UNIT', 'units', id, 'SELECT COUNT(*) FROM products WHERE unit_id=?');
  }

  listProducts(search = '', includeInactive = false) {
    const like = `%${search.trim()}%`;
    const rows = this.getDb().prepare(
      `SELECT p.id,p.code,p.name,p.category_id categoryId,c.name categoryName,
              p.unit_id unitId,u.name unitName,p.sell_price sellPrice,p.avg_cost avgCost,
              p.min_stock minStock,p.description,p.image_path imagePath,p.is_active isActive,
              COALESCE(SUM(sm.quantity),0) stockQuantity,p.created_at createdAt
       FROM products p LEFT JOIN categories c ON c.id=p.category_id JOIN units u ON u.id=p.unit_id
       LEFT JOIN stock_movements sm ON sm.product_id=p.id
       WHERE (p.code LIKE ? OR p.name LIKE ? OR EXISTS(
          SELECT 1 FROM product_barcodes b WHERE b.product_id=p.id AND b.barcode LIKE ?))
         AND (?=1 OR p.is_active=1)
       GROUP BY p.id ORDER BY p.name LIMIT 500`,
    ).all(like, like, like, includeInactive ? 1 : 0) as Array<Record<string, unknown>>;
    const barcodeQuery = this.getDb().prepare('SELECT barcode FROM product_barcodes WHERE product_id=? ORDER BY id');
    return rows.map((row) => ({
      ...row, isActive: asBoolean(row.isActive),
      barcodes: (barcodeQuery.all(row.id) as Array<{ barcode: string }>).map((item) => item.barcode),
    }));
  }

  getProductByLookup(value: string) {
    const row = this.getDb().prepare(
      `SELECT p.id FROM products p LEFT JOIN product_barcodes b ON b.product_id=p.id
       WHERE p.is_active=1 AND (p.code=? COLLATE NOCASE OR b.barcode=? COLLATE NOCASE) LIMIT 1`,
    ).get(value.trim(), value.trim()) as { id: number } | undefined;
    if (!row) throw new AppError('Không tìm thấy sản phẩm', 404);
    const products = this.listProducts('', true) as Array<Record<string, unknown>>;
    return products.find((product) => Number(product.id) === row.id);
  }

  saveProduct(user: UserContext, input: {
    id?: number; code: string; name: string; categoryId?: number | null; unitId: number;
    sellPrice: number; minStock?: number; description?: string; imagePath?: string; barcodes?: string[]; isActive?: boolean;
  }) {
    this.auth.require(user, 'products.manage');
    const db = this.getDb();
    return db.transaction(() => {
      const payload = {
        code: normalizeText(input.code).toUpperCase(), name: normalizeText(input.name),
        category_id: input.categoryId || null, unit_id: input.unitId,
        sell_price: input.sellPrice, min_stock: input.minStock ?? 0,
        description: input.description?.trim() || null, image_path: input.imagePath?.trim() || null,
        is_active: input.isActive === false ? 0 : 1,
      };
      let id = input.id;
      const before = id ? db.prepare('SELECT * FROM products WHERE id=?').get(id) : null;
      if (id && !before) throw new AppError('Không tìm thấy sản phẩm', 404);
      if (id) {
        const assignments = Object.keys(payload).map((key) => `${key}=@${key}`).join(',');
        db.prepare(`UPDATE products SET ${assignments},updated_at=CURRENT_TIMESTAMP WHERE id=@id`).run({ ...payload, id });
        db.prepare('DELETE FROM product_barcodes WHERE product_id=?').run(id);
      } else {
        const result = db.prepare(
          `INSERT INTO products(code,name,category_id,unit_id,sell_price,min_stock,description,image_path,is_active)
           VALUES(@code,@name,@category_id,@unit_id,@sell_price,@min_stock,@description,@image_path,@is_active)`,
        ).run(payload);
        id = Number(result.lastInsertRowid);
      }
      const barcodes = [...new Set((input.barcodes ?? []).map((barcode) => barcode.trim()).filter(Boolean))];
      const insert = db.prepare('INSERT INTO product_barcodes(product_id,barcode) VALUES(?,?)');
      barcodes.forEach((barcode) => insert.run(id, barcode));
      this.auth.audit(user.id, input.id ? 'UPDATE' : 'CREATE', 'PRODUCT', String(id), before, { ...payload, barcodes });
      return id;
    })();
  }

  deleteProduct(user: UserContext, id: number) {
    this.auth.require(user, 'products.manage');
    this.deleteOrDeactivate(user, 'PRODUCT', 'products', id,
      `SELECT (SELECT COUNT(*) FROM stock_movements WHERE product_id=?) +
              (SELECT COUNT(*) FROM sale_items WHERE product_id=?) +
              (SELECT COUNT(*) FROM purchase_items WHERE product_id=?)`, [id, id, id]);
  }

  listCustomers(includeInactive = false) {
    return this.boolRows(this.getDb().prepare(
      `SELECT c.id,c.code,c.name,c.phone,c.address,c.tax_id taxId,c.debt_limit debtLimit,c.note,
              c.is_system isSystem,c.is_active isActive,c.created_at createdAt,
              COALESCE((SELECT SUM(amount) FROM customer_ledger l WHERE l.customer_id=c.id),0) debt
       FROM customers c WHERE (?=1 OR c.is_active=1) ORDER BY c.is_system DESC,c.name`,
    ).all(includeInactive ? 1 : 0), ['isActive', 'isSystem']);
  }

  saveCustomer(user: UserContext, input: { id?: number; code: string; name: string; phone?: string; address?: string; taxId?: string; debtLimit?: number; note?: string; isActive?: boolean }) {
    this.auth.require(user, input.id ? 'customers.update' : 'customers.create');
    return this.saveSimple(user, 'CUSTOMER', 'customers', input.id, {
      code: normalizeText(input.code).toUpperCase(), name: normalizeText(input.name),
      phone: input.phone?.trim() || null, address: input.address?.trim() || null,
      tax_id: input.taxId?.trim() || null, debt_limit: input.debtLimit ?? 0,
      note: input.note?.trim() || null, is_active: input.isActive === false ? 0 : 1,
    }, 'is_system=0');
  }

  deleteCustomer(user: UserContext, id: number) {
    this.auth.require(user, 'customers.update');
    const row = this.getDb().prepare('SELECT is_system FROM customers WHERE id=?').get(id) as { is_system: number } | undefined;
    if (row?.is_system) throw new AppError('Không thể xóa khách lẻ hệ thống', 409);
    this.deleteOrDeactivate(user, 'CUSTOMER', 'customers', id, 'SELECT COUNT(*) FROM sales WHERE customer_id=?');
  }

  listSuppliers(includeInactive = false) {
    return this.boolRows(this.getDb().prepare(
      `SELECT s.id,s.code,s.name,s.phone,s.address,s.tax_id taxId,s.contact_person contactPerson,
              s.bank_account bankAccount,s.note,s.is_active isActive,s.created_at createdAt,
              COALESCE((SELECT SUM(amount) FROM supplier_ledger l WHERE l.supplier_id=s.id),0) debt
       FROM suppliers s WHERE (?=1 OR s.is_active=1) ORDER BY s.name`,
    ).all(includeInactive ? 1 : 0));
  }

  saveSupplier(user: UserContext, input: { id?: number; code: string; name: string; phone?: string; address?: string; taxId?: string; contactPerson?: string; bankAccount?: string; note?: string; isActive?: boolean }) {
    this.auth.require(user, 'suppliers.manage');
    return this.saveSimple(user, 'SUPPLIER', 'suppliers', input.id, {
      code: normalizeText(input.code).toUpperCase(), name: normalizeText(input.name),
      phone: input.phone?.trim() || null, address: input.address?.trim() || null,
      tax_id: input.taxId?.trim() || null, contact_person: input.contactPerson?.trim() || null,
      bank_account: input.bankAccount?.trim() || null, note: input.note?.trim() || null,
      is_active: input.isActive === false ? 0 : 1,
    });
  }

  deleteSupplier(user: UserContext, id: number) {
    this.auth.require(user, 'suppliers.manage');
    this.deleteOrDeactivate(user, 'SUPPLIER', 'suppliers', id, 'SELECT COUNT(*) FROM purchases WHERE supplier_id=?');
  }

  private ensureLastAdmin(userId: number, newRoleId: number, newActive: boolean) {
    const db = this.getDb();
    const admin = db.prepare("SELECT id FROM roles WHERE permissions LIKE '%\"*\"%'").get() as { id: number } | undefined;
    if (!admin) return;
    const current = db.prepare('SELECT role_id,is_active FROM users WHERE id=?').get(userId) as { role_id: number; is_active: number };
    if (current.role_id === admin.id && current.is_active && (newRoleId !== admin.id || !newActive)) {
      const count = db.prepare('SELECT COUNT(*) FROM users WHERE role_id=? AND is_active=1 AND id<>?').pluck().get(admin.id, userId) as number;
      if (!count) throw new AppError('Phải còn ít nhất một quản trị viên hoạt động', 409, 'LAST_ADMIN');
    }
  }

  private saveSimple(
    user: UserContext, resource: MasterName, table: string, id: number | undefined,
    data: Record<string, unknown>, extraUpdateWhere = '1=1',
  ) {
    const db = this.getDb();
    return db.transaction(() => {
      const before = id ? db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(id) : null;
      if (id && !before) throw new AppError('Không tìm thấy dữ liệu', 404);
      if (id) {
        const assignments = Object.keys(data).map((key) => `${key}=@${key}`).join(',');
        const result = db.prepare(`UPDATE ${table} SET ${assignments},updated_at=CURRENT_TIMESTAMP WHERE id=@id AND ${extraUpdateWhere}`)
          .run({ ...data, id });
        if (!result.changes) throw new AppError('Không được sửa dữ liệu hệ thống', 409);
        this.auth.audit(user.id, 'UPDATE', resource, String(id), before, data);
        return id;
      }
      const keys = Object.keys(data);
      const result = db.prepare(`INSERT INTO ${table}(${keys.join(',')}) VALUES(${keys.map((key) => `@${key}`).join(',')})`).run(data);
      const newId = Number(result.lastInsertRowid);
      this.auth.audit(user.id, 'CREATE', resource, String(newId), null, data);
      return newId;
    })();
  }

  private deleteOrDeactivate(user: UserContext, resource: MasterName, table: string, id: number, referenceQuery: string, referenceParams: unknown[] = [id]) {
    const db = this.getDb();
    db.transaction(() => {
      const before = db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(id);
      if (!before) throw new AppError('Không tìm thấy dữ liệu', 404);
      const used = db.prepare(referenceQuery).pluck().get(...referenceParams) as number;
      if (used) {
        db.prepare(`UPDATE ${table} SET is_active=0,updated_at=CURRENT_TIMESTAMP WHERE id=?`).run(id);
        this.auth.audit(user.id, 'DEACTIVATE', resource, String(id), before, null);
      } else {
        db.prepare(`DELETE FROM ${table} WHERE id=?`).run(id);
        this.auth.audit(user.id, 'DELETE', resource, String(id), before, null);
      }
    })();
  }

  private boolRows(rows: unknown[], fields = ['isActive']) {
    return (rows as Array<Record<string, unknown>>).map((row) => {
      const mapped = { ...row };
      fields.forEach((field) => { if (field in mapped) mapped[field] = asBoolean(mapped[field]); });
      return mapped;
    });
  }
}
