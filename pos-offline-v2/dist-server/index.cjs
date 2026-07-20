"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// server/index.ts
var import_node_path3 = __toESM(require("node:path"), 1);
var import_express2 = __toESM(require("express"), 1);
var import_vite = require("vite");

// server/app.ts
var import_express = __toESM(require("express"), 1);
var import_node_fs = __toESM(require("node:fs"), 1);
var import_node_os = __toESM(require("node:os"), 1);
var import_node_path = __toESM(require("node:path"), 1);
var import_zod = require("zod");

// server/core.ts
var import_bcryptjs = __toESM(require("bcryptjs"), 1);
var import_node_crypto = __toESM(require("node:crypto"), 1);
var AppError = class extends Error {
  constructor(message, status = 400, code = "BAD_REQUEST") {
    super(message);
    this.status = status;
    this.code = code;
  }
};
var tokenHash = (token) => import_node_crypto.default.createHash("sha256").update(token).digest("hex");
var AuthService = class {
  constructor(getDb) {
    this.getDb = getDb;
  }
  isFirstRun() {
    return this.getDb().prepare("SELECT COUNT(*) FROM users").pluck().get() === 0;
  }
  setup(input) {
    const db = this.getDb();
    const create = db.transaction(() => {
      if (!this.isFirstRun()) throw new AppError("H\u1EC7 th\u1ED1ng \u0111\xE3 \u0111\u01B0\u1EE3c thi\u1EBFt l\u1EADp", 409, "ALREADY_SETUP");
      const role = db.prepare("SELECT id FROM roles WHERE name='Qu\u1EA3n tr\u1ECB vi\xEAn'").get();
      const passwordHash = import_bcryptjs.default.hashSync(input.password, 12);
      const result = db.prepare(
        "INSERT INTO users(username,password_hash,full_name,role_id) VALUES(?,?,?,?)"
      ).run(input.username.trim(), passwordHash, input.fullName.trim(), role.id);
      this.audit(Number(result.lastInsertRowid), "SETUP", "USER", String(result.lastInsertRowid), null, {
        username: input.username.trim(),
        fullName: input.fullName.trim(),
        roleId: role.id
      });
      return Number(result.lastInsertRowid);
    });
    return create();
  }
  login(username, password) {
    const db = this.getDb();
    const row = db.prepare(
      `SELECT u.id,u.username,u.full_name,u.role_id,u.password_hash,u.is_active,
              r.name role_name,r.permissions
       FROM users u JOIN roles r ON r.id=u.role_id WHERE u.username=? COLLATE NOCASE`
    ).get(username.trim());
    if (!row || !row.is_active || !import_bcryptjs.default.compareSync(password, row.password_hash)) {
      throw new AppError("T\xEAn \u0111\u0103ng nh\u1EADp ho\u1EB7c m\u1EADt kh\u1EA9u kh\xF4ng \u0111\xFAng", 401, "INVALID_CREDENTIALS");
    }
    const token = import_node_crypto.default.randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + 12 * 60 * 60 * 1e3).toISOString();
    db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run((/* @__PURE__ */ new Date()).toISOString());
    db.prepare("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)").run(tokenHash(token), row.id, expiresAt);
    this.audit(row.id, "LOGIN", "SESSION", null, null, null);
    return { token, expiresAt, user: this.toUser(row) };
  }
  verify(token) {
    const row = this.getDb().prepare(
      `SELECT u.id,u.username,u.full_name,u.role_id,u.is_active,r.name role_name,r.permissions,s.expires_at
       FROM sessions s JOIN users u ON u.id=s.user_id JOIN roles r ON r.id=u.role_id
       WHERE s.token_hash=?`
    ).get(tokenHash(token));
    if (!row || !row.is_active || row.expires_at <= (/* @__PURE__ */ new Date()).toISOString()) {
      if (row) this.getDb().prepare("DELETE FROM sessions WHERE token_hash=?").run(tokenHash(token));
      throw new AppError("Phi\xEAn \u0111\u0103ng nh\u1EADp \u0111\xE3 h\u1EBFt h\u1EA1n", 401, "SESSION_EXPIRED");
    }
    return this.toUser(row);
  }
  logout(token) {
    this.getDb().prepare("DELETE FROM sessions WHERE token_hash=?").run(tokenHash(token));
  }
  changePassword(userId, oldPassword, newPassword) {
    const row = this.getDb().prepare("SELECT password_hash FROM users WHERE id=?").get(userId);
    if (!import_bcryptjs.default.compareSync(oldPassword, row.password_hash)) {
      throw new AppError("M\u1EADt kh\u1EA9u hi\u1EC7n t\u1EA1i kh\xF4ng \u0111\xFAng", 422, "WRONG_PASSWORD");
    }
    this.getDb().transaction(() => {
      this.getDb().prepare("UPDATE users SET password_hash=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").run(import_bcryptjs.default.hashSync(newPassword, 12), userId);
      this.getDb().prepare("DELETE FROM sessions WHERE user_id=?").run(userId);
      this.audit(userId, "CHANGE_PASSWORD", "USER", String(userId), null, null);
    })();
  }
  require(user, permission) {
    if (!user.permissions.includes("*") && !user.permissions.includes(permission)) {
      throw new AppError("B\u1EA1n kh\xF4ng c\xF3 quy\u1EC1n th\u1EF1c hi\u1EC7n thao t\xE1c n\xE0y", 403, "FORBIDDEN");
    }
  }
  audit(userId, action, resourceType, resourceId, oldData, newData) {
    this.getDb().prepare(
      "INSERT INTO audit_logs(user_id,action,resource_type,resource_id,old_data,new_data) VALUES(?,?,?,?,?,?)"
    ).run(userId, action, resourceType, resourceId, oldData == null ? null : JSON.stringify(oldData), newData == null ? null : JSON.stringify(newData));
  }
  toUser(row) {
    return {
      id: row.id,
      username: row.username,
      fullName: row.full_name,
      roleId: row.role_id,
      roleName: row.role_name,
      permissions: JSON.parse(row.permissions)
    };
  }
};
function allocateInteger(total, weights) {
  if (total < 0 || !Number.isInteger(total)) throw new AppError("Kho\u1EA3n ph\xE2n b\u1ED5 kh\xF4ng h\u1EE3p l\u1EC7");
  const sum = weights.reduce((value, item) => value + item, 0);
  if (sum <= 0) return weights.map(() => 0);
  const raw = weights.map((weight) => total * weight / sum);
  const result = raw.map(Math.floor);
  let remainder = total - result.reduce((value, item) => value + item, 0);
  const order = raw.map((value, index) => ({ index, fraction: value - Math.floor(value) })).sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  for (let i = 0; i < remainder; i += 1) result[order[i % order.length].index] += 1;
  return result;
}
var normalizeText = (value) => value.trim().replace(/\s+/g, " ");
var asBoolean = (value) => Boolean(Number(value));
function roundMoney(value) {
  if (!Number.isFinite(value)) throw new AppError("S\u1ED1 ti\u1EC1n kh\xF4ng h\u1EE3p l\u1EC7");
  return Math.round(value);
}

// server/master-service.ts
var import_bcryptjs2 = __toESM(require("bcryptjs"), 1);
var MasterService = class {
  constructor(getDb, auth) {
    this.getDb = getDb;
    this.auth = auth;
  }
  getSettings() {
    const rows = this.getDb().prepare("SELECT key,value FROM settings").all();
    return Object.fromEntries(rows.map((row) => [row.key, JSON.parse(row.value)]));
  }
  updateSettings(user, input) {
    this.auth.require(user, "settings.manage");
    const allowed = /* @__PURE__ */ new Set(["storeName", "storeAddress", "storePhone", "receiptFooter", "paperSize", "allowNegativeStock"]);
    const before = this.getSettings();
    this.getDb().transaction(() => {
      const statement = this.getDb().prepare(
        `INSERT INTO settings(key,value) VALUES(?,?)
         ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=CURRENT_TIMESTAMP`
      );
      Object.entries(input).forEach(([key, value]) => {
        if (!allowed.has(key)) throw new AppError(`C\xE0i \u0111\u1EB7t kh\xF4ng \u0111\u01B0\u1EE3c h\u1ED7 tr\u1EE3: ${key}`, 422);
        statement.run(key, JSON.stringify(value));
      });
      this.auth.audit(user.id, "UPDATE", "SETTINGS", null, before, input);
    })();
    return this.getSettings();
  }
  listRoles() {
    return this.getDb().prepare("SELECT id,name,permissions,is_system isSystem,created_at createdAt FROM roles ORDER BY name").all().map((row) => ({ ...row, isSystem: asBoolean(row.isSystem), permissions: JSON.parse(String(row.permissions)) }));
  }
  saveRole(user, input) {
    this.auth.require(user, "users.manage");
    const name = normalizeText(input.name);
    if (input.permissions.includes("*") && !user.permissions.includes("*")) throw new AppError("Kh\xF4ng \u0111\u01B0\u1EE3c c\u1EA5p quy\u1EC1n cao h\u01A1n ch\xEDnh m\xECnh", 403);
    return this.getDb().transaction(() => {
      if (input.id) {
        const before = this.getDb().prepare("SELECT * FROM roles WHERE id=?").get(input.id);
        if (!before) throw new AppError("Kh\xF4ng t\xECm th\u1EA5y vai tr\xF2", 404);
        this.getDb().prepare("UPDATE roles SET name=?,permissions=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").run(name, JSON.stringify([...new Set(input.permissions)]), input.id);
        this.auth.audit(user.id, "UPDATE", "ROLE", String(input.id), before, input);
        return input.id;
      }
      const result = this.getDb().prepare("INSERT INTO roles(name,permissions) VALUES(?,?)").run(name, JSON.stringify([...new Set(input.permissions)]));
      const id = Number(result.lastInsertRowid);
      this.auth.audit(user.id, "CREATE", "ROLE", String(id), null, input);
      return id;
    })();
  }
  deleteRole(user, id) {
    this.auth.require(user, "users.manage");
    const role = this.getDb().prepare("SELECT * FROM roles WHERE id=?").get(id);
    if (!role) throw new AppError("Kh\xF4ng t\xECm th\u1EA5y vai tr\xF2", 404);
    if (role.is_system) throw new AppError("Kh\xF4ng th\u1EC3 x\xF3a vai tr\xF2 h\u1EC7 th\u1ED1ng", 409);
    const used = this.getDb().prepare("SELECT COUNT(*) FROM users WHERE role_id=?").pluck().get(id);
    if (used) throw new AppError("Vai tr\xF2 \u0111ang \u0111\u01B0\u1EE3c ng\u01B0\u1EDDi d\xF9ng s\u1EED d\u1EE5ng", 409);
    this.getDb().prepare("DELETE FROM roles WHERE id=?").run(id);
    this.auth.audit(user.id, "DELETE", "ROLE", String(id), role, null);
  }
  listUsers() {
    return this.getDb().prepare(
      `SELECT u.id,u.username,u.full_name fullName,u.role_id roleId,r.name roleName,
              u.is_active isActive,u.created_at createdAt
       FROM users u JOIN roles r ON r.id=u.role_id ORDER BY u.id DESC`
    ).all().map((row) => ({ ...row, isActive: asBoolean(row.isActive) }));
  }
  saveUser(user, input) {
    this.auth.require(user, "users.manage");
    const db = this.getDb();
    const username = normalizeText(input.username);
    const fullName = normalizeText(input.fullName);
    return db.transaction(() => {
      const role = db.prepare("SELECT permissions FROM roles WHERE id=?").get(input.roleId);
      if (!role) throw new AppError("Vai tr\xF2 kh\xF4ng t\u1ED3n t\u1EA1i", 422);
      if (JSON.parse(role.permissions).includes("*") && !user.permissions.includes("*")) {
        throw new AppError("Kh\xF4ng \u0111\u01B0\u1EE3c c\u1EA5p quy\u1EC1n cao h\u01A1n ch\xEDnh m\xECnh", 403);
      }
      if (input.id) {
        const before = db.prepare("SELECT id,username,full_name,role_id,is_active FROM users WHERE id=?").get(input.id);
        if (!before) throw new AppError("Kh\xF4ng t\xECm th\u1EA5y ng\u01B0\u1EDDi d\xF9ng", 404);
        if (input.id === user.id && input.isActive === false) throw new AppError("Kh\xF4ng th\u1EC3 t\u1EF1 kh\xF3a t\xE0i kho\u1EA3n \u0111ang \u0111\u0103ng nh\u1EADp", 409);
        this.ensureLastAdmin(input.id, input.roleId, input.isActive ?? Boolean(before.is_active));
        db.prepare("UPDATE users SET username=?,full_name=?,role_id=?,is_active=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").run(username, fullName, input.roleId, input.isActive === false ? 0 : 1, input.id);
        if (input.password) db.prepare("UPDATE users SET password_hash=? WHERE id=?").run(import_bcryptjs2.default.hashSync(input.password, 12), input.id);
        db.prepare("DELETE FROM sessions WHERE user_id=? AND user_id<>?").run(input.id, user.id);
        this.auth.audit(user.id, "UPDATE", "USER", String(input.id), before, { ...input, password: input.password ? "[CHANGED]" : void 0 });
        return input.id;
      }
      if (!input.password) throw new AppError("M\u1EADt kh\u1EA9u l\xE0 b\u1EAFt bu\u1ED9c", 422);
      const result = db.prepare("INSERT INTO users(username,password_hash,full_name,role_id,is_active) VALUES(?,?,?,?,?)").run(username, import_bcryptjs2.default.hashSync(input.password, 12), fullName, input.roleId, input.isActive === false ? 0 : 1);
      const id = Number(result.lastInsertRowid);
      this.auth.audit(user.id, "CREATE", "USER", String(id), null, { username, fullName, roleId: input.roleId });
      return id;
    })();
  }
  deactivateUser(user, id) {
    this.auth.require(user, "users.manage");
    if (id === user.id) throw new AppError("Kh\xF4ng th\u1EC3 t\u1EF1 kh\xF3a t\xE0i kho\u1EA3n \u0111ang \u0111\u0103ng nh\u1EADp", 409);
    const row = this.getDb().prepare("SELECT * FROM users WHERE id=?").get(id);
    if (!row) throw new AppError("Kh\xF4ng t\xECm th\u1EA5y ng\u01B0\u1EDDi d\xF9ng", 404);
    this.ensureLastAdmin(id, row.role_id, false);
    this.getDb().transaction(() => {
      this.getDb().prepare("UPDATE users SET is_active=0,updated_at=CURRENT_TIMESTAMP WHERE id=?").run(id);
      this.getDb().prepare("DELETE FROM sessions WHERE user_id=?").run(id);
      this.auth.audit(user.id, "DEACTIVATE", "USER", String(id), row, null);
    })();
  }
  listCategories(includeInactive = false) {
    return this.boolRows(this.getDb().prepare(
      `SELECT id,code,name,description,is_active isActive,created_at createdAt FROM categories
       ${includeInactive ? "" : "WHERE is_active=1"} ORDER BY name`
    ).all());
  }
  saveCategory(user, input) {
    this.auth.require(user, "products.manage");
    return this.saveSimple(user, "CATEGORY", "categories", input.id, {
      code: input.code ? normalizeText(input.code).toUpperCase() : null,
      name: normalizeText(input.name),
      description: input.description?.trim() || null,
      is_active: input.isActive === false ? 0 : 1
    });
  }
  deleteCategory(user, id) {
    this.auth.require(user, "products.manage");
    this.deleteOrDeactivate(user, "CATEGORY", "categories", id, "SELECT COUNT(*) FROM products WHERE category_id=?");
  }
  listUnits(includeInactive = false) {
    return this.boolRows(this.getDb().prepare(
      `SELECT id,code,name,is_active isActive,created_at createdAt FROM units
       ${includeInactive ? "" : "WHERE is_active=1"} ORDER BY name`
    ).all());
  }
  saveUnit(user, input) {
    this.auth.require(user, "products.manage");
    return this.saveSimple(user, "UNIT", "units", input.id, {
      code: normalizeText(input.code).toUpperCase(),
      name: normalizeText(input.name),
      is_active: input.isActive === false ? 0 : 1
    });
  }
  deleteUnit(user, id) {
    this.auth.require(user, "products.manage");
    this.deleteOrDeactivate(user, "UNIT", "units", id, "SELECT COUNT(*) FROM products WHERE unit_id=?");
  }
  listProducts(search = "", includeInactive = false) {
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
       GROUP BY p.id ORDER BY p.name LIMIT 500`
    ).all(like, like, like, includeInactive ? 1 : 0);
    const barcodeQuery = this.getDb().prepare("SELECT barcode FROM product_barcodes WHERE product_id=? ORDER BY id");
    return rows.map((row) => ({
      ...row,
      isActive: asBoolean(row.isActive),
      barcodes: barcodeQuery.all(row.id).map((item) => item.barcode)
    }));
  }
  getProductByLookup(value) {
    const row = this.getDb().prepare(
      `SELECT p.id FROM products p LEFT JOIN product_barcodes b ON b.product_id=p.id
       WHERE p.is_active=1 AND (p.code=? COLLATE NOCASE OR b.barcode=? COLLATE NOCASE) LIMIT 1`
    ).get(value.trim(), value.trim());
    if (!row) throw new AppError("Kh\xF4ng t\xECm th\u1EA5y s\u1EA3n ph\u1EA9m", 404);
    const products = this.listProducts("", true);
    return products.find((product) => Number(product.id) === row.id);
  }
  saveProduct(user, input) {
    this.auth.require(user, "products.manage");
    const db = this.getDb();
    return db.transaction(() => {
      const payload = {
        code: normalizeText(input.code).toUpperCase(),
        name: normalizeText(input.name),
        category_id: input.categoryId || null,
        unit_id: input.unitId,
        sell_price: input.sellPrice,
        min_stock: input.minStock ?? 0,
        description: input.description?.trim() || null,
        image_path: input.imagePath?.trim() || null,
        is_active: input.isActive === false ? 0 : 1
      };
      let id = input.id;
      const before = id ? db.prepare("SELECT * FROM products WHERE id=?").get(id) : null;
      if (id && !before) throw new AppError("Kh\xF4ng t\xECm th\u1EA5y s\u1EA3n ph\u1EA9m", 404);
      if (id) {
        const assignments = Object.keys(payload).map((key) => `${key}=@${key}`).join(",");
        db.prepare(`UPDATE products SET ${assignments},updated_at=CURRENT_TIMESTAMP WHERE id=@id`).run({ ...payload, id });
        db.prepare("DELETE FROM product_barcodes WHERE product_id=?").run(id);
      } else {
        const result = db.prepare(
          `INSERT INTO products(code,name,category_id,unit_id,sell_price,min_stock,description,image_path,is_active)
           VALUES(@code,@name,@category_id,@unit_id,@sell_price,@min_stock,@description,@image_path,@is_active)`
        ).run(payload);
        id = Number(result.lastInsertRowid);
      }
      const barcodes = [...new Set((input.barcodes ?? []).map((barcode) => barcode.trim()).filter(Boolean))];
      const insert = db.prepare("INSERT INTO product_barcodes(product_id,barcode) VALUES(?,?)");
      barcodes.forEach((barcode) => insert.run(id, barcode));
      this.auth.audit(user.id, input.id ? "UPDATE" : "CREATE", "PRODUCT", String(id), before, { ...payload, barcodes });
      return id;
    })();
  }
  deleteProduct(user, id) {
    this.auth.require(user, "products.manage");
    this.deleteOrDeactivate(
      user,
      "PRODUCT",
      "products",
      id,
      `SELECT (SELECT COUNT(*) FROM stock_movements WHERE product_id=?) +
              (SELECT COUNT(*) FROM sale_items WHERE product_id=?) +
              (SELECT COUNT(*) FROM purchase_items WHERE product_id=?)`,
      [id, id, id]
    );
  }
  listCustomers(includeInactive = false) {
    return this.boolRows(this.getDb().prepare(
      `SELECT c.id,c.code,c.name,c.phone,c.address,c.tax_id taxId,c.debt_limit debtLimit,c.note,
              c.is_system isSystem,c.is_active isActive,c.created_at createdAt,
              COALESCE((SELECT SUM(amount) FROM customer_ledger l WHERE l.customer_id=c.id),0) debt
       FROM customers c WHERE (?=1 OR c.is_active=1) ORDER BY c.is_system DESC,c.name`
    ).all(includeInactive ? 1 : 0), ["isActive", "isSystem"]);
  }
  saveCustomer(user, input) {
    this.auth.require(user, input.id ? "customers.update" : "customers.create");
    return this.saveSimple(user, "CUSTOMER", "customers", input.id, {
      code: normalizeText(input.code).toUpperCase(),
      name: normalizeText(input.name),
      phone: input.phone?.trim() || null,
      address: input.address?.trim() || null,
      tax_id: input.taxId?.trim() || null,
      debt_limit: input.debtLimit ?? 0,
      note: input.note?.trim() || null,
      is_active: input.isActive === false ? 0 : 1
    }, "is_system=0");
  }
  deleteCustomer(user, id) {
    this.auth.require(user, "customers.update");
    const row = this.getDb().prepare("SELECT is_system FROM customers WHERE id=?").get(id);
    if (row?.is_system) throw new AppError("Kh\xF4ng th\u1EC3 x\xF3a kh\xE1ch l\u1EBB h\u1EC7 th\u1ED1ng", 409);
    this.deleteOrDeactivate(user, "CUSTOMER", "customers", id, "SELECT COUNT(*) FROM sales WHERE customer_id=?");
  }
  listSuppliers(includeInactive = false) {
    return this.boolRows(this.getDb().prepare(
      `SELECT s.id,s.code,s.name,s.phone,s.address,s.tax_id taxId,s.contact_person contactPerson,
              s.bank_account bankAccount,s.note,s.is_active isActive,s.created_at createdAt,
              COALESCE((SELECT SUM(amount) FROM supplier_ledger l WHERE l.supplier_id=s.id),0) debt
       FROM suppliers s WHERE (?=1 OR s.is_active=1) ORDER BY s.name`
    ).all(includeInactive ? 1 : 0));
  }
  saveSupplier(user, input) {
    this.auth.require(user, "suppliers.manage");
    return this.saveSimple(user, "SUPPLIER", "suppliers", input.id, {
      code: normalizeText(input.code).toUpperCase(),
      name: normalizeText(input.name),
      phone: input.phone?.trim() || null,
      address: input.address?.trim() || null,
      tax_id: input.taxId?.trim() || null,
      contact_person: input.contactPerson?.trim() || null,
      bank_account: input.bankAccount?.trim() || null,
      note: input.note?.trim() || null,
      is_active: input.isActive === false ? 0 : 1
    });
  }
  deleteSupplier(user, id) {
    this.auth.require(user, "suppliers.manage");
    this.deleteOrDeactivate(user, "SUPPLIER", "suppliers", id, "SELECT COUNT(*) FROM purchases WHERE supplier_id=?");
  }
  ensureLastAdmin(userId, newRoleId, newActive) {
    const db = this.getDb();
    const admin = db.prepare(`SELECT id FROM roles WHERE permissions LIKE '%"*"%'`).get();
    if (!admin) return;
    const current = db.prepare("SELECT role_id,is_active FROM users WHERE id=?").get(userId);
    if (current.role_id === admin.id && current.is_active && (newRoleId !== admin.id || !newActive)) {
      const count = db.prepare("SELECT COUNT(*) FROM users WHERE role_id=? AND is_active=1 AND id<>?").pluck().get(admin.id, userId);
      if (!count) throw new AppError("Ph\u1EA3i c\xF2n \xEDt nh\u1EA5t m\u1ED9t qu\u1EA3n tr\u1ECB vi\xEAn ho\u1EA1t \u0111\u1ED9ng", 409, "LAST_ADMIN");
    }
  }
  saveSimple(user, resource, table, id, data, extraUpdateWhere = "1=1") {
    const db = this.getDb();
    return db.transaction(() => {
      const before = id ? db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(id) : null;
      if (id && !before) throw new AppError("Kh\xF4ng t\xECm th\u1EA5y d\u1EEF li\u1EC7u", 404);
      if (id) {
        const assignments = Object.keys(data).map((key) => `${key}=@${key}`).join(",");
        const result2 = db.prepare(`UPDATE ${table} SET ${assignments},updated_at=CURRENT_TIMESTAMP WHERE id=@id AND ${extraUpdateWhere}`).run({ ...data, id });
        if (!result2.changes) throw new AppError("Kh\xF4ng \u0111\u01B0\u1EE3c s\u1EEDa d\u1EEF li\u1EC7u h\u1EC7 th\u1ED1ng", 409);
        this.auth.audit(user.id, "UPDATE", resource, String(id), before, data);
        return id;
      }
      const keys = Object.keys(data);
      const result = db.prepare(`INSERT INTO ${table}(${keys.join(",")}) VALUES(${keys.map((key) => `@${key}`).join(",")})`).run(data);
      const newId = Number(result.lastInsertRowid);
      this.auth.audit(user.id, "CREATE", resource, String(newId), null, data);
      return newId;
    })();
  }
  deleteOrDeactivate(user, resource, table, id, referenceQuery, referenceParams = [id]) {
    const db = this.getDb();
    db.transaction(() => {
      const before = db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(id);
      if (!before) throw new AppError("Kh\xF4ng t\xECm th\u1EA5y d\u1EEF li\u1EC7u", 404);
      const used = db.prepare(referenceQuery).pluck().get(...referenceParams);
      if (used) {
        db.prepare(`UPDATE ${table} SET is_active=0,updated_at=CURRENT_TIMESTAMP WHERE id=?`).run(id);
        this.auth.audit(user.id, "DEACTIVATE", resource, String(id), before, null);
      } else {
        db.prepare(`DELETE FROM ${table} WHERE id=?`).run(id);
        this.auth.audit(user.id, "DELETE", resource, String(id), before, null);
      }
    })();
  }
  boolRows(rows, fields = ["isActive"]) {
    return rows.map((row) => {
      const mapped = { ...row };
      fields.forEach((field) => {
        if (field in mapped) mapped[field] = asBoolean(mapped[field]);
      });
      return mapped;
    });
  }
};

// server/transaction-service.ts
var TransactionService = class {
  constructor(manager, auth) {
    this.manager = manager;
    this.auth = auth;
  }
  get db() {
    return this.manager.db;
  }
  stock(productId) {
    return Number(this.db.prepare("SELECT COALESCE(SUM(quantity),0) FROM stock_movements WHERE product_id=?").pluck().get(productId));
  }
  customerDebt(customerId) {
    return Number(this.db.prepare("SELECT COALESCE(SUM(amount),0) FROM customer_ledger WHERE customer_id=?").pluck().get(customerId));
  }
  supplierDebt(supplierId) {
    return Number(this.db.prepare("SELECT COALESCE(SUM(amount),0) FROM supplier_ledger WHERE supplier_id=?").pluck().get(supplierId));
  }
  listAccounts() {
    return this.db.prepare(
      `SELECT a.id,a.code,a.name,a.type,a.is_active isActive,
              COALESCE(SUM(CASE WHEN t.direction='IN' THEN t.amount ELSE -t.amount END),0) balance
       FROM cash_accounts a LEFT JOIN cash_transactions t ON t.account_id=a.id
       GROUP BY a.id ORDER BY a.id`
    ).all();
  }
  listDocuments(kind, search = "") {
    const isSale = kind === "sale";
    const table = isSale ? "sales" : "purchases";
    const partnerTable = isSale ? "customers" : "suppliers";
    const partnerKey = isSale ? "customer_id" : "supplier_id";
    const like = `%${search.trim()}%`;
    return this.db.prepare(
      `SELECT d.id,d.code,d.status,d.gross_amount grossAmount,d.line_discount lineDiscount,
              d.order_discount orderDiscount,d.final_amount finalAmount,d.paid_amount paidAmount,
              d.debt_amount debtAmount,d.note,d.created_at createdAt,d.completed_at completedAt,
              p.name partnerName,u.full_name userName
       FROM ${table} d LEFT JOIN ${partnerTable} p ON p.id=d.${partnerKey}
       JOIN users u ON u.id=d.user_id
       WHERE d.code LIKE ? OR COALESCE(p.name,'') LIKE ?
       ORDER BY d.id DESC LIMIT 500`
    ).all(like, like);
  }
  getDocument(kind, id) {
    const table = kind === "sale" ? "sales" : "purchases";
    const itemTable = kind === "sale" ? "sale_items" : "purchase_items";
    const paymentTable = kind === "sale" ? "sale_payments" : "purchase_payments";
    const document = this.db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(id);
    if (!document) throw new AppError("Kh\xF4ng t\xECm th\u1EA5y ch\u1EE9ng t\u1EEB", 404);
    return {
      ...document,
      items: this.db.prepare(`SELECT * FROM ${itemTable} WHERE ${kind}_id=? ORDER BY id`).all(id),
      payments: this.db.prepare(`SELECT * FROM ${paymentTable} WHERE ${kind}_id=? ORDER BY id`).all(id)
    };
  }
  saveSaleDraft(user, input) {
    this.auth.require(user, "sales.create");
    return this.saveDraft("sale", user, input);
  }
  savePurchaseDraft(user, input) {
    this.auth.require(user, "purchases.manage");
    return this.saveDraft("purchase", user, input);
  }
  deleteDraft(kind, user, id) {
    this.auth.require(user, kind === "sale" ? "sales.create" : "purchases.manage");
    const table = kind === "sale" ? "sales" : "purchases";
    const row = this.db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(id);
    if (!row) throw new AppError("Kh\xF4ng t\xECm th\u1EA5y ch\u1EE9ng t\u1EEB", 404);
    if (row.status !== "DRAFT") throw new AppError("Ch\u1EC9 \u0111\u01B0\u1EE3c x\xF3a ch\u1EE9ng t\u1EEB nh\xE1p", 409);
    this.db.prepare(`DELETE FROM ${table} WHERE id=?`).run(id);
    this.auth.audit(user.id, "DELETE_DRAFT", kind.toUpperCase(), String(id), row, null);
  }
  completeSale(user, id, payments, idempotencyKey) {
    this.auth.require(user, "sales.create");
    return this.db.transaction(() => {
      const sale = this.db.prepare("SELECT * FROM sales WHERE id=?").get(id);
      if (!sale) throw new AppError("Kh\xF4ng t\xECm th\u1EA5y \u0111\u01A1n b\xE1n", 404);
      if (sale.status === "COMPLETED" && sale.idempotency_key === idempotencyKey) return this.getDocument("sale", id);
      if (sale.status !== "DRAFT") throw new AppError("\u0110\u01A1n b\xE1n kh\xF4ng c\xF2n \u1EDF tr\u1EA1ng th\xE1i nh\xE1p", 409);
      const items = this.db.prepare("SELECT * FROM sale_items WHERE sale_id=? ORDER BY id").all(id);
      if (!items.length) throw new AppError("\u0110\u01A1n b\xE1n ch\u01B0a c\xF3 s\u1EA3n ph\u1EA9m", 422);
      const paid = this.validatePayments(payments, sale.final_amount);
      const debt = sale.final_amount - paid;
      const customerId = sale.customer_id ?? null;
      if (debt > 0) {
        if (!customerId) throw new AppError("B\xE1n n\u1EE3 ph\u1EA3i ch\u1ECDn kh\xE1ch h\xE0ng", 422);
        const customer = this.db.prepare("SELECT debt_limit,is_system FROM customers WHERE id=? AND is_active=1").get(customerId);
        if (!customer || customer.is_system) throw new AppError("Kh\xF4ng th\u1EC3 ghi n\u1EE3 cho kh\xE1ch l\u1EBB", 422);
        const nextDebt = this.customerDebt(customerId) + debt;
        if (customer.debt_limit > 0 && nextDebt > customer.debt_limit) throw new AppError("V\u01B0\u1EE3t h\u1EA1n m\u1EE9c c\xF4ng n\u1EE3 kh\xE1ch h\xE0ng", 409);
      }
      for (const item of items) {
        const product = this.getProduct(item.product_id);
        const available = this.stock(item.product_id);
        if (available < item.quantity) throw new AppError(`${product.name} ch\u1EC9 c\xF2n ${available}`, 409, "INSUFFICIENT_STOCK");
        const costTotal = roundMoney(product.avg_cost * item.quantity);
        this.db.prepare("UPDATE sale_items SET unit_cost=?,cost_total=? WHERE id=?").run(product.avg_cost, costTotal, item.id);
        this.stockEntry(item.product_id, "SALE", id, item.id, -item.quantity, product.avg_cost, user.id, `B\xE1n ${sale.code}`);
      }
      if (debt > 0 && customerId) this.customerEntry(customerId, "SALE", id, debt, user.id, sale.code);
      payments.forEach((payment) => {
        const result = this.db.prepare(
          "INSERT INTO sale_payments(sale_id,account_id,method,amount,reference_code) VALUES(?,?,?,?,?)"
        ).run(id, payment.accountId, payment.method, payment.amount, payment.referenceCode?.trim() || null);
        const paymentId = Number(result.lastInsertRowid);
        this.cashEntry(payment.accountId, "IN", payment.amount, "SALE_PAYMENT", paymentId, `Thu ti\u1EC1n ${sale.code}`, user.id);
      });
      this.db.prepare(
        `UPDATE sales SET status='COMPLETED',paid_amount=?,debt_amount=?,idempotency_key=?,completed_at=CURRENT_TIMESTAMP WHERE id=?`
      ).run(paid, debt, idempotencyKey, id);
      this.auth.audit(user.id, "COMPLETE", "SALE", String(id), null, { paid, debt });
      return this.getDocument("sale", id);
    })();
  }
  completePurchase(user, id, payments, idempotencyKey) {
    this.auth.require(user, "purchases.manage");
    return this.db.transaction(() => {
      const purchase = this.db.prepare("SELECT * FROM purchases WHERE id=?").get(id);
      if (!purchase) throw new AppError("Kh\xF4ng t\xECm th\u1EA5y phi\u1EBFu nh\u1EADp", 404);
      if (purchase.status === "COMPLETED" && purchase.idempotency_key === idempotencyKey) return this.getDocument("purchase", id);
      if (purchase.status !== "DRAFT") throw new AppError("Phi\u1EBFu nh\u1EADp kh\xF4ng c\xF2n \u1EDF tr\u1EA1ng th\xE1i nh\xE1p", 409);
      const items = this.db.prepare("SELECT * FROM purchase_items WHERE purchase_id=? ORDER BY id").all(id);
      if (!items.length) throw new AppError("Phi\u1EBFu nh\u1EADp ch\u01B0a c\xF3 s\u1EA3n ph\u1EA9m", 422);
      const paid = this.validatePayments(payments, purchase.final_amount);
      const debt = purchase.final_amount - paid;
      for (const item of items) {
        const product = this.getProduct(item.product_id);
        const currentStock = this.stock(item.product_id);
        const totalValue = currentStock * product.avg_cost + item.net_total;
        const nextStock = currentStock + item.quantity;
        const nextAverage = nextStock > 0 ? totalValue / nextStock : item.effective_unit_cost;
        this.db.prepare("UPDATE products SET avg_cost=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").run(nextAverage, item.product_id);
        this.stockEntry(item.product_id, "PURCHASE", id, item.id, item.quantity, item.effective_unit_cost, user.id, `Nh\u1EADp ${purchase.code}`);
      }
      if (debt > 0) this.supplierEntry(Number(purchase.supplier_id), "PURCHASE", id, debt, user.id, purchase.code);
      payments.forEach((payment) => {
        const result = this.db.prepare(
          "INSERT INTO purchase_payments(purchase_id,account_id,method,amount,reference_code) VALUES(?,?,?,?,?)"
        ).run(id, payment.accountId, payment.method, payment.amount, payment.referenceCode?.trim() || null);
        const paymentId = Number(result.lastInsertRowid);
        this.cashEntry(payment.accountId, "OUT", payment.amount, "PURCHASE_PAYMENT", paymentId, `Chi ti\u1EC1n ${purchase.code}`, user.id);
      });
      this.db.prepare(
        `UPDATE purchases SET status='COMPLETED',paid_amount=?,debt_amount=?,idempotency_key=?,completed_at=CURRENT_TIMESTAMP WHERE id=?`
      ).run(paid, debt, idempotencyKey, id);
      this.auth.audit(user.id, "COMPLETE", "PURCHASE", String(id), null, { paid, debt });
      return this.getDocument("purchase", id);
    })();
  }
  cancelSale(user, id) {
    this.auth.require(user, "sales.cancel");
    return this.db.transaction(() => {
      const sale = this.db.prepare("SELECT * FROM sales WHERE id=?").get(id);
      if (!sale || sale.status !== "COMPLETED") throw new AppError("Ch\u1EC9 h\u1EE7y \u0111\u01B0\u1EE3c \u0111\u01A1n \u0111\xE3 ho\xE0n t\u1EA5t", 409);
      const returns = Number(this.db.prepare("SELECT COUNT(*) FROM sale_returns WHERE sale_id=? AND status='COMPLETED'").pluck().get(id));
      if (returns) throw new AppError("\u0110\u01A1n \u0111\xE3 c\xF3 tr\u1EA3 h\xE0ng; h\xE3y x\u1EED l\xFD b\u1EB1ng ch\u1EE9ng t\u1EEB \u0111i\u1EC1u ch\u1EC9nh", 409);
      if (sale.customer_id && sale.debt_amount > 0 && this.customerDebt(sale.customer_id) < sale.debt_amount) {
        throw new AppError("Kh\xE1ch \u0111\xE3 thanh to\xE1n c\xF4ng n\u1EE3 c\u1EE7a \u0111\u01A1n; kh\xF4ng th\u1EC3 h\u1EE7y tr\u1EF1c ti\u1EBFp", 409);
      }
      const items = this.db.prepare("SELECT * FROM sale_items WHERE sale_id=?").all(id);
      items.forEach((item) => {
        this.addAtCost(item.product_id, item.quantity, item.unit_cost);
        this.stockEntry(item.product_id, "SALE_CANCEL", id, item.id, item.quantity, item.unit_cost, user.id, `H\u1EE7y ${sale.code}`);
      });
      if (sale.customer_id && sale.debt_amount > 0) this.customerEntry(sale.customer_id, "SALE_CANCEL", id, -sale.debt_amount, user.id, sale.code);
      this.reversePayments("sale", id, user);
      this.db.prepare("UPDATE sales SET status='CANCELLED',cancelled_at=CURRENT_TIMESTAMP WHERE id=?").run(id);
      this.auth.audit(user.id, "CANCEL", "SALE", String(id), sale, null);
      return this.getDocument("sale", id);
    })();
  }
  cancelPurchase(user, id) {
    this.auth.require(user, "purchases.manage");
    return this.db.transaction(() => {
      const purchase = this.db.prepare("SELECT * FROM purchases WHERE id=?").get(id);
      if (!purchase || purchase.status !== "COMPLETED") throw new AppError("Ch\u1EC9 h\u1EE7y \u0111\u01B0\u1EE3c phi\u1EBFu \u0111\xE3 ho\xE0n t\u1EA5t", 409);
      const returns = Number(this.db.prepare("SELECT COUNT(*) FROM purchase_returns WHERE purchase_id=? AND status='COMPLETED'").pluck().get(id));
      if (returns) throw new AppError("Phi\u1EBFu \u0111\xE3 c\xF3 tr\u1EA3 h\xE0ng nh\xE0 cung c\u1EA5p", 409);
      if (this.supplierDebt(Number(purchase.supplier_id)) < purchase.debt_amount) throw new AppError("C\xF4ng n\u1EE3 phi\u1EBFu \u0111\xE3 \u0111\u01B0\u1EE3c thanh to\xE1n; kh\xF4ng th\u1EC3 h\u1EE7y tr\u1EF1c ti\u1EBFp", 409);
      const items = this.db.prepare("SELECT * FROM purchase_items WHERE purchase_id=?").all(id);
      for (const item of items) {
        if (this.stock(item.product_id) < item.quantity) throw new AppError("T\u1ED3n kho kh\xF4ng \u0111\u1EE7 \u0111\u1EC3 \u0111\u1EA3o phi\u1EBFu nh\u1EADp", 409);
        this.removeAtCost(item.product_id, item.quantity, item.effective_unit_cost);
        this.stockEntry(item.product_id, "PURCHASE_CANCEL", id, item.id, -item.quantity, item.effective_unit_cost, user.id, `H\u1EE7y ${purchase.code}`);
      }
      if (purchase.debt_amount > 0) this.supplierEntry(Number(purchase.supplier_id), "PURCHASE_CANCEL", id, -purchase.debt_amount, user.id, purchase.code);
      this.reversePayments("purchase", id, user);
      this.db.prepare("UPDATE purchases SET status='CANCELLED',cancelled_at=CURRENT_TIMESTAMP WHERE id=?").run(id);
      this.auth.audit(user.id, "CANCEL", "PURCHASE", String(id), purchase, null);
      return this.getDocument("purchase", id);
    })();
  }
  createSaleReturn(user, input) {
    this.auth.require(user, "sales.return");
    return this.db.transaction(() => {
      const sale = this.db.prepare("SELECT * FROM sales WHERE id=? AND status='COMPLETED'").get(input.saleId);
      if (!sale) throw new AppError("Kh\xF4ng t\xECm th\u1EA5y \u0111\u01A1n b\xE1n c\xF3 th\u1EC3 tr\u1EA3", 404);
      if (!input.items.length) throw new AppError("Ch\u01B0a ch\u1ECDn h\xE0ng tr\u1EA3", 422);
      const code = this.manager.nextCode("sale_return", "THB");
      const created = this.db.prepare(
        `INSERT INTO sale_returns(code,sale_id,user_id,note) VALUES(?,?,?,?)`
      ).run(code, input.saleId, user.id, input.note?.trim() || null);
      const returnId = Number(created.lastInsertRowid);
      let total = 0;
      for (const request of input.items) {
        const item = this.db.prepare("SELECT * FROM sale_items WHERE id=? AND sale_id=?").get(request.saleItemId, input.saleId);
        if (!item || request.quantity <= 0) throw new AppError("D\xF2ng tr\u1EA3 h\xE0ng kh\xF4ng h\u1EE3p l\u1EC7", 422);
        const returned = this.db.prepare(
          `SELECT COALESCE(SUM(i.quantity),0) quantity,COALESCE(SUM(i.net_total),0) net,
                  COALESCE(SUM(i.cost_total),0) cost
           FROM sale_return_items i JOIN sale_returns r ON r.id=i.return_id
           WHERE i.sale_item_id=? AND r.status='COMPLETED'`
        ).get(request.saleItemId);
        if (returned.quantity + request.quantity > item.quantity + 1e-9) throw new AppError("S\u1ED1 l\u01B0\u1EE3ng tr\u1EA3 v\u01B0\u1EE3t s\u1ED1 c\xF3 th\u1EC3 tr\u1EA3", 409);
        const isFinal = Math.abs(returned.quantity + request.quantity - item.quantity) < 1e-9;
        const net = isFinal ? item.net_total - returned.net : roundMoney(item.net_total * request.quantity / item.quantity);
        const cost = isFinal ? item.cost_total - returned.cost : roundMoney(item.cost_total * request.quantity / item.quantity);
        const lineResult = this.db.prepare(
          `INSERT INTO sale_return_items(return_id,sale_item_id,product_id,quantity,net_total,cost_total,restock)
           VALUES(?,?,?,?,?,?,?)`
        ).run(returnId, request.saleItemId, item.product_id, request.quantity, net, cost, request.restock === false ? 0 : 1);
        if (request.restock !== false) {
          this.addAtCost(item.product_id, request.quantity, item.unit_cost);
          this.stockEntry(item.product_id, "SALE_RETURN", returnId, Number(lineResult.lastInsertRowid), request.quantity, item.unit_cost, user.id, code);
        }
        total += net;
      }
      const debtOffset = sale.customer_id ? Math.min(total, Math.max(0, this.customerDebt(sale.customer_id))) : 0;
      const refund = total - debtOffset;
      if (debtOffset > 0 && sale.customer_id) this.customerEntry(sale.customer_id, "SALE_RETURN", returnId, -debtOffset, user.id, code);
      if (refund > 0) {
        if (!input.accountId) throw new AppError("Ph\u1EA3i ch\u1ECDn t\xE0i kho\u1EA3n ho\xE0n ti\u1EC1n", 422);
        this.cashEntry(input.accountId, "OUT", refund, "SALE_RETURN", returnId, code, user.id);
      }
      this.db.prepare("UPDATE sale_returns SET total_amount=?,debt_offset=?,refund_amount=?,account_id=? WHERE id=?").run(total, debtOffset, refund, input.accountId ?? null, returnId);
      this.auth.audit(user.id, "CREATE", "SALE_RETURN", String(returnId), null, { total, debtOffset, refund });
      return this.getReturn("sale", returnId);
    })();
  }
  createPurchaseReturn(user, input) {
    this.auth.require(user, "purchases.manage");
    return this.db.transaction(() => {
      const purchase = this.db.prepare("SELECT * FROM purchases WHERE id=? AND status='COMPLETED'").get(input.purchaseId);
      if (!purchase) throw new AppError("Kh\xF4ng t\xECm th\u1EA5y phi\u1EBFu nh\u1EADp c\xF3 th\u1EC3 tr\u1EA3", 404);
      if (!input.items.length || input.receivedAmount < 0) throw new AppError("D\u1EEF li\u1EC7u tr\u1EA3 h\xE0ng kh\xF4ng h\u1EE3p l\u1EC7", 422);
      const code = this.manager.nextCode("purchase_return", "THN");
      const created = this.db.prepare("INSERT INTO purchase_returns(code,purchase_id,user_id,note) VALUES(?,?,?,?)").run(code, input.purchaseId, user.id, input.note?.trim() || null);
      const returnId = Number(created.lastInsertRowid);
      let total = 0;
      for (const request of input.items) {
        const item = this.db.prepare("SELECT * FROM purchase_items WHERE id=? AND purchase_id=?").get(request.purchaseItemId, input.purchaseId);
        if (!item || request.quantity <= 0) throw new AppError("D\xF2ng tr\u1EA3 h\xE0ng kh\xF4ng h\u1EE3p l\u1EC7", 422);
        const returned = this.db.prepare(
          `SELECT COALESCE(SUM(i.quantity),0) quantity,COALESCE(SUM(i.net_total),0) net
           FROM purchase_return_items i JOIN purchase_returns r ON r.id=i.return_id
           WHERE i.purchase_item_id=? AND r.status='COMPLETED'`
        ).get(request.purchaseItemId);
        if (returned.quantity + request.quantity > item.quantity + 1e-9) throw new AppError("S\u1ED1 l\u01B0\u1EE3ng tr\u1EA3 v\u01B0\u1EE3t s\u1ED1 \u0111\xE3 nh\u1EADp", 409);
        if (this.stock(item.product_id) < request.quantity) throw new AppError("T\u1ED3n kho kh\xF4ng \u0111\u1EE7 \u0111\u1EC3 tr\u1EA3 nh\xE0 cung c\u1EA5p", 409);
        const isFinal = Math.abs(returned.quantity + request.quantity - item.quantity) < 1e-9;
        const net = isFinal ? item.net_total - returned.net : roundMoney(item.net_total * request.quantity / item.quantity);
        const cost = roundMoney(item.effective_unit_cost * request.quantity);
        const line = this.db.prepare(
          `INSERT INTO purchase_return_items(return_id,purchase_item_id,product_id,quantity,net_total,cost_total)
           VALUES(?,?,?,?,?,?)`
        ).run(returnId, request.purchaseItemId, item.product_id, request.quantity, net, cost);
        this.removeAtCost(item.product_id, request.quantity, item.effective_unit_cost);
        this.stockEntry(item.product_id, "PURCHASE_RETURN", returnId, Number(line.lastInsertRowid), -request.quantity, item.effective_unit_cost, user.id, code);
        total += net;
      }
      if (input.receivedAmount > total) throw new AppError("S\u1ED1 ti\u1EC1n nh\u1EADn kh\xF4ng \u0111\u01B0\u1EE3c v\u01B0\u1EE3t t\u1ED5ng tr\u1EA3", 422);
      const debtOffset = total - input.receivedAmount;
      const supplierId = Number(purchase.supplier_id);
      if (debtOffset > this.supplierDebt(supplierId)) throw new AppError("Ph\u1EA7n gi\u1EA3m c\xF4ng n\u1EE3 v\u01B0\u1EE3t s\u1ED1 n\u1EE3 hi\u1EC7n t\u1EA1i", 409);
      if (debtOffset > 0) this.supplierEntry(supplierId, "PURCHASE_RETURN", returnId, -debtOffset, user.id, code);
      if (input.receivedAmount > 0) {
        if (!input.accountId) throw new AppError("Ph\u1EA3i ch\u1ECDn t\xE0i kho\u1EA3n nh\u1EADn ti\u1EC1n", 422);
        this.cashEntry(input.accountId, "IN", input.receivedAmount, "PURCHASE_RETURN", returnId, code, user.id);
      }
      this.db.prepare("UPDATE purchase_returns SET total_amount=?,debt_offset=?,received_amount=?,account_id=? WHERE id=?").run(total, debtOffset, input.receivedAmount, input.accountId ?? null, returnId);
      this.auth.audit(user.id, "CREATE", "PURCHASE_RETURN", String(returnId), null, { total, debtOffset, received: input.receivedAmount });
      return this.getReturn("purchase", returnId);
    })();
  }
  listReturns(kind) {
    const table = kind === "sale" ? "sale_returns" : "purchase_returns";
    const documentTable = kind === "sale" ? "sales" : "purchases";
    const fk = kind === "sale" ? "sale_id" : "purchase_id";
    return this.db.prepare(
      `SELECT r.*,d.code documentCode,u.full_name userName FROM ${table} r
       JOIN ${documentTable} d ON d.id=r.${fk} JOIN users u ON u.id=r.user_id ORDER BY r.id DESC`
    ).all();
  }
  payCustomerDebt(user, input) {
    this.auth.require(user, "customers.update");
    return this.payDebt("customer", user, input.customerId, input.accountId, input.amount, input.note);
  }
  paySupplierDebt(user, input) {
    this.auth.require(user, "suppliers.manage");
    return this.payDebt("supplier", user, input.supplierId, input.accountId, input.amount, input.note);
  }
  inventory() {
    return this.db.prepare(
      `SELECT p.id,p.code,p.name,u.name unitName,p.avg_cost avgCost,p.min_stock minStock,
              COALESCE(SUM(sm.quantity),0) stockQuantity,
              ROUND(COALESCE(SUM(sm.quantity),0)*p.avg_cost) stockValue
       FROM products p JOIN units u ON u.id=p.unit_id LEFT JOIN stock_movements sm ON sm.product_id=p.id
       GROUP BY p.id ORDER BY p.name`
    ).all();
  }
  stockCard(productId) {
    const product = this.db.prepare("SELECT id,code,name FROM products WHERE id=?").get(productId);
    if (!product) throw new AppError("Kh\xF4ng t\xECm th\u1EA5y s\u1EA3n ph\u1EA9m", 404);
    const rows = this.db.prepare(
      `SELECT id,source_type sourceType,source_id sourceId,quantity,unit_cost unitCost,note,occurred_at occurredAt
       FROM stock_movements WHERE product_id=? ORDER BY occurred_at,id`
    ).all(productId);
    let balance = 0;
    return { product, rows: rows.map((row) => ({ ...row, balance: balance += Number(row.quantity) })) };
  }
  saveInventoryCheck(user, input) {
    this.auth.require(user, "inventory.manage");
    return this.db.transaction(() => {
      let id = input.id;
      if (id) {
        const row = this.db.prepare("SELECT status FROM inventory_checks WHERE id=?").get(id);
        if (!row || row.status !== "DRAFT") throw new AppError("Ch\u1EC9 s\u1EEDa \u0111\u01B0\u1EE3c phi\u1EBFu ki\u1EC3m kho nh\xE1p", 409);
        this.db.prepare("UPDATE inventory_checks SET note=? WHERE id=?").run(input.note?.trim() || null, id);
        this.db.prepare("DELETE FROM inventory_check_items WHERE check_id=?").run(id);
      } else {
        const code = this.manager.nextCode("inventory_check", "KK");
        const result = this.db.prepare("INSERT INTO inventory_checks(code,note,created_by) VALUES(?,?,?)").run(code, input.note?.trim() || null, user.id);
        id = Number(result.lastInsertRowid);
      }
      const insert = this.db.prepare(
        `INSERT INTO inventory_check_items(check_id,product_id,system_stock,actual_stock,difference,unit_cost)
         VALUES(?,?,?,?,?,?)`
      );
      input.items.forEach((item) => {
        const product = this.getProduct(item.productId);
        const system = this.stock(item.productId);
        insert.run(id, item.productId, system, item.actualStock, item.actualStock - system, product.avg_cost);
      });
      this.auth.audit(user.id, input.id ? "UPDATE_DRAFT" : "CREATE_DRAFT", "INVENTORY_CHECK", String(id), null, input);
      return this.getInventoryCheck(id);
    })();
  }
  completeInventoryCheck(user, id) {
    this.auth.require(user, "inventory.manage");
    return this.db.transaction(() => {
      const check = this.db.prepare("SELECT * FROM inventory_checks WHERE id=? AND status='DRAFT'").get(id);
      if (!check) throw new AppError("Kh\xF4ng t\xECm th\u1EA5y phi\u1EBFu nh\xE1p", 404);
      const items = this.db.prepare("SELECT * FROM inventory_check_items WHERE check_id=?").all(id);
      items.forEach((item) => {
        const current = this.stock(item.product_id);
        const difference = item.actual_stock - current;
        this.db.prepare("UPDATE inventory_check_items SET system_stock=?,difference=? WHERE id=?").run(current, difference, item.id);
        if (difference !== 0) this.stockEntry(item.product_id, "INVENTORY_CHECK", id, item.id, difference, item.unit_cost, user.id, check.code);
      });
      this.db.prepare("UPDATE inventory_checks SET status='COMPLETED',completed_at=CURRENT_TIMESTAMP WHERE id=?").run(id);
      this.auth.audit(user.id, "COMPLETE", "INVENTORY_CHECK", String(id), null, null);
      return this.getInventoryCheck(id);
    })();
  }
  listInventoryChecks() {
    return this.db.prepare(
      `SELECT c.id,c.code,c.status,c.note,c.created_at createdAt,c.completed_at completedAt,u.full_name userName,
              COUNT(i.id) itemCount FROM inventory_checks c JOIN users u ON u.id=c.created_by
       LEFT JOIN inventory_check_items i ON i.check_id=c.id GROUP BY c.id ORDER BY c.id DESC`
    ).all();
  }
  deleteInventoryCheck(user, id) {
    this.auth.require(user, "inventory.manage");
    const result = this.db.prepare("DELETE FROM inventory_checks WHERE id=? AND status='DRAFT'").run(id);
    if (!result.changes) throw new AppError("Ch\u1EC9 x\xF3a \u0111\u01B0\u1EE3c phi\u1EBFu nh\xE1p", 409);
    this.auth.audit(user.id, "DELETE_DRAFT", "INVENTORY_CHECK", String(id), null, null);
  }
  postManualCash(user, input) {
    this.auth.require(user, "cash.manage");
    return this.db.transaction(() => {
      const code = this.manager.nextCode("manual_cash", input.direction === "IN" ? "PT" : "PC");
      const result = this.db.prepare(
        "INSERT INTO manual_cash_documents(code,account_id,direction,amount,reason,created_by) VALUES(?,?,?,?,?,?)"
      ).run(code, input.accountId, input.direction, input.amount, input.reason.trim(), user.id);
      const id = Number(result.lastInsertRowid);
      this.cashEntry(input.accountId, input.direction, input.amount, "MANUAL", id, input.reason, user.id);
      this.auth.audit(user.id, "POST", "MANUAL_CASH", String(id), null, input);
      return { id, code };
    })();
  }
  cancelManualCash(user, id) {
    this.auth.require(user, "cash.manage");
    return this.db.transaction(() => {
      const document = this.db.prepare("SELECT * FROM manual_cash_documents WHERE id=? AND status='POSTED'").get(id);
      if (!document) throw new AppError("Kh\xF4ng t\xECm th\u1EA5y phi\u1EBFu c\xF3 th\u1EC3 h\u1EE7y", 404);
      const direction = document.direction === "IN" ? "OUT" : "IN";
      this.cashEntry(Number(document.account_id), direction, Number(document.amount), "MANUAL_CANCEL", id, `H\u1EE7y ${String(document.code)}`, user.id);
      this.db.prepare("UPDATE manual_cash_documents SET status='CANCELLED',cancelled_at=CURRENT_TIMESTAMP WHERE id=?").run(id);
      this.db.prepare("UPDATE cash_transactions SET status='REVERSED' WHERE source_type='MANUAL' AND source_id=?").run(id);
      this.auth.audit(user.id, "CANCEL", "MANUAL_CASH", String(id), document, null);
      return { id };
    })();
  }
  listCash() {
    return this.db.prepare(
      `SELECT t.id,t.direction,t.amount,t.source_type sourceType,t.source_id sourceId,t.reason,t.status,
              t.created_at createdAt,a.name accountName,u.full_name userName
       FROM cash_transactions t JOIN cash_accounts a ON a.id=t.account_id
       JOIN users u ON u.id=t.created_by ORDER BY t.id DESC LIMIT 1000`
    ).all();
  }
  openShift(user, startingCash, note) {
    this.auth.require(user, "shifts.manage");
    const existing = this.db.prepare("SELECT id FROM cash_shifts WHERE user_id=? AND status='OPEN'").get(user.id);
    if (existing) throw new AppError("B\u1EA1n \u0111ang c\xF3 m\u1ED9t ca ch\u01B0a \u0111\xF3ng", 409);
    const result = this.db.prepare("INSERT INTO cash_shifts(user_id,starting_cash,note) VALUES(?,?,?)").run(user.id, startingCash, note?.trim() || null);
    return { id: Number(result.lastInsertRowid) };
  }
  closeShift(user, id, actualCash, note) {
    this.auth.require(user, "shifts.manage");
    return this.db.transaction(() => {
      const shift = this.db.prepare("SELECT * FROM cash_shifts WHERE id=? AND user_id=? AND status='OPEN'").get(id, user.id);
      if (!shift) throw new AppError("Kh\xF4ng t\xECm th\u1EA5y ca \u0111ang m\u1EDF", 404);
      const movement = Number(this.db.prepare(
        `SELECT COALESCE(SUM(CASE WHEN direction='IN' THEN amount ELSE -amount END),0)
         FROM cash_transactions WHERE shift_id=?`
      ).pluck().get(id));
      const expected = shift.starting_cash + movement;
      this.db.prepare(
        `UPDATE cash_shifts SET status='CLOSED',expected_cash=?,actual_cash=?,discrepancy=?,note=?,closed_at=CURRENT_TIMESTAMP WHERE id=?`
      ).run(expected, actualCash, actualCash - expected, note?.trim() || null, id);
      this.auth.audit(user.id, "CLOSE", "CASH_SHIFT", String(id), null, { expected, actualCash });
      return { id, expected, actualCash, discrepancy: actualCash - expected };
    })();
  }
  listShifts() {
    return this.db.prepare(
      `SELECT s.id,s.status,s.starting_cash startingCash,s.expected_cash expectedCash,
              s.actual_cash actualCash,s.discrepancy,s.note,s.opened_at openedAt,s.closed_at closedAt,
              u.full_name userName FROM cash_shifts s JOIN users u ON u.id=s.user_id ORDER BY s.id DESC`
    ).all();
  }
  dashboard(from, to) {
    const start = from || (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
    const end = to || start;
    const normalizedStart = start.length === 10 ? `${start} 00:00:00` : start.replace("T", " ").replace("Z", "");
    const normalizedEnd = end.length === 10 ? `${end} 23:59:59` : end.replace("T", " ").replace("Z", "");
    const sale = this.db.prepare(
      `SELECT COALESCE(SUM(final_amount),0) revenue,COUNT(*) orders,
              COALESCE(SUM((SELECT SUM(cost_total) FROM sale_items i WHERE i.sale_id=s.id)),0) cogs
       FROM sales s WHERE status='COMPLETED' AND completed_at BETWEEN ? AND ?`
    ).get(normalizedStart, normalizedEnd);
    const returns = this.db.prepare(
      `SELECT COALESCE(SUM(total_amount),0) amount,COALESCE(SUM((SELECT SUM(cost_total) FROM sale_return_items i WHERE i.return_id=r.id)),0) cost
       FROM sale_returns r WHERE status='COMPLETED' AND created_at BETWEEN ? AND ?`
    ).get(normalizedStart, normalizedEnd);
    const customerDebt = Number(this.db.prepare("SELECT COALESCE(SUM(amount),0) FROM customer_ledger").pluck().get());
    const supplierDebt = Number(this.db.prepare("SELECT COALESCE(SUM(amount),0) FROM supplier_ledger").pluck().get());
    const stockValue = Number(this.db.prepare(
      `SELECT COALESCE(SUM(stock*avg_cost),0) FROM (
         SELECT p.avg_cost,COALESCE(SUM(sm.quantity),0) stock FROM products p LEFT JOIN stock_movements sm ON sm.product_id=p.id GROUP BY p.id
       )`
    ).pluck().get());
    return {
      revenue: sale.revenue - returns.amount,
      grossProfit: sale.revenue - returns.amount - (sale.cogs - returns.cost),
      orders: sale.orders,
      customerDebt,
      supplierDebt,
      stockValue: roundMoney(stockValue),
      lowStock: this.db.prepare(
        `SELECT p.id,p.code,p.name,p.min_stock minStock,COALESCE(SUM(sm.quantity),0) stock
         FROM products p LEFT JOIN stock_movements sm ON sm.product_id=p.id WHERE p.is_active=1
         GROUP BY p.id HAVING stock<=p.min_stock ORDER BY stock LIMIT 20`
      ).all(),
      daily: this.db.prepare(
        `SELECT substr(completed_at,1,10) day,SUM(final_amount) revenue,COUNT(*) orders
         FROM sales WHERE status='COMPLETED' AND completed_at BETWEEN ? AND ? GROUP BY day ORDER BY day`
      ).all(normalizedStart, normalizedEnd)
    };
  }
  report(type, from, to) {
    if (type === "inventory") return this.inventory();
    if (type === "customer-debt") return this.db.prepare(
      `SELECT c.id,c.code,c.name,c.phone,COALESCE(SUM(l.amount),0) debt FROM customers c
       LEFT JOIN customer_ledger l ON l.customer_id=c.id GROUP BY c.id HAVING debt<>0 ORDER BY debt DESC`
    ).all();
    if (type === "supplier-debt") return this.db.prepare(
      `SELECT s.id,s.code,s.name,s.phone,COALESCE(SUM(l.amount),0) debt FROM suppliers s
       LEFT JOIN supplier_ledger l ON l.supplier_id=s.id GROUP BY s.id HAVING debt<>0 ORDER BY debt DESC`
    ).all();
    if (type === "cash") return this.listCash();
    if (type === "sales") return this.listDocuments("sale");
    if (type === "purchases") return this.listDocuments("purchase");
    return this.dashboard(from, to);
  }
  saveDraft(kind, user, input) {
    const prepared = this.prepareLines(kind, input.items, input.orderDiscount ?? 0);
    const table = kind === "sale" ? "sales" : "purchases";
    const itemTable = kind === "sale" ? "sale_items" : "purchase_items";
    const foreignKey = `${kind}_id`;
    return this.db.transaction(() => {
      let id = input.id;
      const totals = {
        gross: prepared.reduce((sum, item) => sum + item.grossTotal, 0),
        lineDiscount: prepared.reduce((sum, item) => sum + item.lineDiscount, 0),
        orderDiscount: input.orderDiscount ?? 0,
        final: prepared.reduce((sum, item) => sum + item.netTotal, 0)
      };
      if (id) {
        const row = this.db.prepare(`SELECT status FROM ${table} WHERE id=?`).get(id);
        if (!row || row.status !== "DRAFT") throw new AppError("Ch\u1EC9 s\u1EEDa \u0111\u01B0\u1EE3c ch\u1EE9ng t\u1EEB nh\xE1p", 409);
        if (kind === "sale") this.db.prepare(
          `UPDATE sales SET customer_id=?,gross_amount=?,line_discount=?,order_discount=?,final_amount=?,note=? WHERE id=?`
        ).run(input.customerId ?? null, totals.gross, totals.lineDiscount, totals.orderDiscount, totals.final, input.note?.trim() || null, id);
        else this.db.prepare(
          `UPDATE purchases SET supplier_id=?,gross_amount=?,line_discount=?,order_discount=?,final_amount=?,note=? WHERE id=?`
        ).run(input.supplierId, totals.gross, totals.lineDiscount, totals.orderDiscount, totals.final, input.note?.trim() || null, id);
        this.db.prepare(`DELETE FROM ${itemTable} WHERE ${foreignKey}=?`).run(id);
      } else {
        const code = this.manager.nextCode(kind, kind === "sale" ? "HD" : "PN");
        if (kind === "sale") {
          const result = this.db.prepare(
            `INSERT INTO sales(code,customer_id,user_id,gross_amount,line_discount,order_discount,final_amount,note)
             VALUES(?,?,?,?,?,?,?,?)`
          ).run(code, input.customerId ?? null, user.id, totals.gross, totals.lineDiscount, totals.orderDiscount, totals.final, input.note?.trim() || null);
          id = Number(result.lastInsertRowid);
        } else {
          if (!input.supplierId) throw new AppError("Ph\u1EA3i ch\u1ECDn nh\xE0 cung c\u1EA5p", 422);
          const result = this.db.prepare(
            `INSERT INTO purchases(code,supplier_id,user_id,gross_amount,line_discount,order_discount,final_amount,note)
             VALUES(?,?,?,?,?,?,?,?)`
          ).run(code, input.supplierId, user.id, totals.gross, totals.lineDiscount, totals.orderDiscount, totals.final, input.note?.trim() || null);
          id = Number(result.lastInsertRowid);
        }
      }
      if (!id) throw new AppError("Kh\xF4ng th\u1EC3 l\u01B0u ch\u1EE9ng t\u1EEB", 500);
      prepared.forEach((item) => {
        if (kind === "sale") this.db.prepare(
          `INSERT INTO sale_items(sale_id,product_id,product_name,unit_name,quantity,unit_price,gross_total,line_discount,allocated_discount,net_total,unit_cost,cost_total)
           VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`
        ).run(id, item.productId, item.productName, item.unitName, item.quantity, item.unitPrice, item.grossTotal, item.lineDiscount, item.allocatedDiscount, item.netTotal, item.unitCost, item.costTotal);
        else this.db.prepare(
          `INSERT INTO purchase_items(purchase_id,product_id,product_name,unit_name,quantity,unit_price,gross_total,line_discount,allocated_discount,net_total,effective_unit_cost)
           VALUES(?,?,?,?,?,?,?,?,?,?,?)`
        ).run(id, item.productId, item.productName, item.unitName, item.quantity, item.unitPrice, item.grossTotal, item.lineDiscount, item.allocatedDiscount, item.netTotal, item.netTotal / item.quantity);
      });
      this.auth.audit(user.id, input.id ? "UPDATE_DRAFT" : "CREATE_DRAFT", kind.toUpperCase(), String(id), null, input);
      return this.getDocument(kind, id);
    })();
  }
  prepareLines(kind, lines, orderDiscount) {
    if (!lines.length) throw new AppError("Ch\u1EE9ng t\u1EEB ph\u1EA3i c\xF3 \xEDt nh\u1EA5t m\u1ED9t s\u1EA3n ph\u1EA9m", 422);
    const prepared = lines.map((line) => {
      const product = this.getProduct(line.productId);
      if (!product.is_active) throw new AppError(`${product.name} \u0111\xE3 ng\u1EEBng ho\u1EA1t \u0111\u1ED9ng`, 409);
      if (line.quantity <= 0) throw new AppError("S\u1ED1 l\u01B0\u1EE3ng ph\u1EA3i l\u1EDBn h\u01A1n 0", 422);
      const unitPrice = kind === "sale" ? line.unitPrice ?? product.sell_price : line.unitPrice;
      if (unitPrice == null || unitPrice < 0) throw new AppError("\u0110\u01A1n gi\xE1 kh\xF4ng h\u1EE3p l\u1EC7", 422);
      const grossTotal = roundMoney(unitPrice * line.quantity);
      const lineDiscount = line.discount ?? 0;
      if (lineDiscount < 0 || lineDiscount > grossTotal) throw new AppError("Chi\u1EBFt kh\u1EA5u d\xF2ng kh\xF4ng h\u1EE3p l\u1EC7", 422);
      return {
        productId: product.id,
        productName: product.name,
        unitName: product.unit_name,
        quantity: line.quantity,
        unitPrice,
        grossTotal,
        lineDiscount,
        allocatedDiscount: 0,
        netTotal: grossTotal - lineDiscount,
        unitCost: product.avg_cost,
        costTotal: roundMoney(product.avg_cost * line.quantity)
      };
    });
    const weights = prepared.map((item) => item.netTotal);
    if (orderDiscount < 0 || orderDiscount > weights.reduce((a, b) => a + b, 0)) throw new AppError("Chi\u1EBFt kh\u1EA5u to\xE0n \u0111\u01A1n kh\xF4ng h\u1EE3p l\u1EC7", 422);
    const allocated = allocateInteger(orderDiscount, weights);
    prepared.forEach((item, index) => {
      item.allocatedDiscount = allocated[index];
      item.netTotal -= allocated[index];
    });
    return prepared;
  }
  validatePayments(payments, finalAmount) {
    let total = 0;
    payments.forEach((payment) => {
      if (!Number.isInteger(payment.amount) || payment.amount <= 0) throw new AppError("Kho\u1EA3n thanh to\xE1n kh\xF4ng h\u1EE3p l\u1EC7", 422);
      const account = this.db.prepare("SELECT type,is_active FROM cash_accounts WHERE id=?").get(payment.accountId);
      if (!account?.is_active) throw new AppError("T\xE0i kho\u1EA3n thanh to\xE1n kh\xF4ng ho\u1EA1t \u0111\u1ED9ng", 422);
      if (payment.method === "CASH" && account.type !== "CASH") throw new AppError("Ti\u1EC1n m\u1EB7t ph\u1EA3i v\xE0o t\xE0i kho\u1EA3n ti\u1EC1n m\u1EB7t", 422);
      if (payment.method !== "CASH" && account.type !== "BANK") throw new AppError("Chuy\u1EC3n kho\u1EA3n/th\u1EBB ph\u1EA3i d\xF9ng t\xE0i kho\u1EA3n ng\xE2n h\xE0ng", 422);
      total += payment.amount;
    });
    if (total > finalAmount) throw new AppError("T\u1ED5ng thanh to\xE1n v\u01B0\u1EE3t gi\xE1 tr\u1ECB ch\u1EE9ng t\u1EEB", 422);
    return total;
  }
  getProduct(id) {
    const row = this.db.prepare(
      `SELECT p.id,p.code,p.name,p.sell_price,p.avg_cost,p.is_active,u.name unit_name
       FROM products p JOIN units u ON u.id=p.unit_id WHERE p.id=?`
    ).get(id);
    if (!row) throw new AppError("S\u1EA3n ph\u1EA9m kh\xF4ng t\u1ED3n t\u1EA1i", 404);
    return row;
  }
  stockEntry(productId, sourceType, sourceId, sourceLineId, quantity, unitCost, userId, note) {
    if (quantity === 0) return;
    this.db.prepare(
      `INSERT INTO stock_movements(product_id,source_type,source_id,source_line_id,quantity,unit_cost,note,created_by)
       VALUES(?,?,?,?,?,?,?,?)`
    ).run(productId, sourceType, sourceId, sourceLineId, quantity, unitCost, note, userId);
  }
  customerEntry(customerId, sourceType, sourceId, amount, userId, note) {
    this.db.prepare(
      "INSERT INTO customer_ledger(customer_id,source_type,source_id,amount,note,created_by) VALUES(?,?,?,?,?,?)"
    ).run(customerId, sourceType, sourceId, amount, note, userId);
  }
  supplierEntry(supplierId, sourceType, sourceId, amount, userId, note) {
    this.db.prepare(
      "INSERT INTO supplier_ledger(supplier_id,source_type,source_id,amount,note,created_by) VALUES(?,?,?,?,?,?)"
    ).run(supplierId, sourceType, sourceId, amount, note, userId);
  }
  cashEntry(accountId, direction, amount, sourceType, sourceId, reason, userId) {
    const account = this.db.prepare("SELECT type,is_active FROM cash_accounts WHERE id=?").get(accountId);
    if (!account?.is_active) throw new AppError("T\xE0i kho\u1EA3n ti\u1EC1n kh\xF4ng ho\u1EA1t \u0111\u1ED9ng", 422);
    const shift = account.type === "CASH" ? this.db.prepare(
      "SELECT id FROM cash_shifts WHERE user_id=? AND status='OPEN' ORDER BY id DESC LIMIT 1"
    ).get(userId) : void 0;
    this.db.prepare(
      `INSERT INTO cash_transactions(account_id,shift_id,direction,amount,source_type,source_id,reason,created_by)
       VALUES(?,?,?,?,?,?,?,?)`
    ).run(accountId, shift?.id ?? null, direction, amount, sourceType, sourceId, reason, userId);
  }
  reversePayments(kind, documentId, user) {
    const table = kind === "sale" ? "sale_payments" : "purchase_payments";
    const fk = `${kind}_id`;
    const direction = kind === "sale" ? "OUT" : "IN";
    const payments = this.db.prepare(`SELECT id,account_id,amount FROM ${table} WHERE ${fk}=?`).all(documentId);
    payments.forEach((payment) => this.cashEntry(payment.account_id, direction, payment.amount, `${kind.toUpperCase()}_CANCEL`, payment.id, `H\u1EE7y ${kind}`, user.id));
  }
  removeAtCost(productId, quantity, removalCost) {
    const product = this.getProduct(productId);
    const currentStock = this.stock(productId);
    const nextStock = currentStock - quantity;
    const value = currentStock * product.avg_cost - quantity * removalCost;
    const nextAverage = nextStock > 0 ? Math.max(0, value / nextStock) : 0;
    this.db.prepare("UPDATE products SET avg_cost=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").run(nextAverage, productId);
  }
  addAtCost(productId, quantity, additionCost) {
    const product = this.getProduct(productId);
    const currentStock = this.stock(productId);
    const nextStock = currentStock + quantity;
    const nextAverage = nextStock > 0 ? (currentStock * product.avg_cost + quantity * additionCost) / nextStock : additionCost;
    this.db.prepare("UPDATE products SET avg_cost=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").run(Math.max(0, nextAverage), productId);
  }
  getReturn(kind, id) {
    const table = kind === "sale" ? "sale_returns" : "purchase_returns";
    const itemTable = kind === "sale" ? "sale_return_items" : "purchase_return_items";
    const row = this.db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(id);
    return { ...row, items: this.db.prepare(`SELECT * FROM ${itemTable} WHERE return_id=?`).all(id) };
  }
  payDebt(kind, user, partyId, accountId, amount, note) {
    if (!Number.isInteger(amount) || amount <= 0) throw new AppError("S\u1ED1 ti\u1EC1n ph\u1EA3i l\u1EDBn h\u01A1n 0", 422);
    return this.db.transaction(() => {
      const balance = kind === "customer" ? this.customerDebt(partyId) : this.supplierDebt(partyId);
      if (amount > balance) throw new AppError("S\u1ED1 ti\u1EC1n v\u01B0\u1EE3t c\xF4ng n\u1EE3 hi\u1EC7n t\u1EA1i", 409);
      const result = this.db.prepare(
        "INSERT INTO debt_payments(party_type,party_id,account_id,amount,note,created_by) VALUES(?,?,?,?,?,?)"
      ).run(kind.toUpperCase(), partyId, accountId, amount, note?.trim() || null, user.id);
      const id = Number(result.lastInsertRowid);
      if (kind === "customer") {
        this.customerEntry(partyId, "DEBT_PAYMENT", id, -amount, user.id, note || "Thu n\u1EE3 kh\xE1ch h\xE0ng");
        this.cashEntry(accountId, "IN", amount, "CUSTOMER_DEBT_PAYMENT", id, note || "Thu n\u1EE3 kh\xE1ch h\xE0ng", user.id);
      } else {
        this.supplierEntry(partyId, "DEBT_PAYMENT", id, -amount, user.id, note || "Tr\u1EA3 n\u1EE3 nh\xE0 cung c\u1EA5p");
        this.cashEntry(accountId, "OUT", amount, "SUPPLIER_DEBT_PAYMENT", id, note || "Tr\u1EA3 n\u1EE3 nh\xE0 cung c\u1EA5p", user.id);
      }
      this.auth.audit(user.id, "PAY_DEBT", kind.toUpperCase(), String(partyId), null, { amount, paymentId: id });
      return { id, balance: balance - amount };
    })();
  }
  getInventoryCheck(id) {
    const row = this.db.prepare("SELECT * FROM inventory_checks WHERE id=?").get(id);
    if (!row) throw new AppError("Kh\xF4ng t\xECm th\u1EA5y phi\u1EBFu ki\u1EC3m kho", 404);
    return { ...row, items: this.db.prepare("SELECT * FROM inventory_check_items WHERE check_id=?").all(id) };
  }
};

// server/app.ts
var idSchema = import_zod.z.coerce.number().int().positive();
var optionalText = import_zod.z.string().max(1e3).optional();
var passwordSchema = import_zod.z.string().min(8).max(128);
var lineSchema = import_zod.z.object({
  productId: idSchema,
  quantity: import_zod.z.number().positive().max(1e6),
  unitPrice: import_zod.z.number().int().nonnegative().max(1e9).optional(),
  discount: import_zod.z.number().int().nonnegative().max(1e9).optional()
});
var paymentSchema = import_zod.z.object({
  accountId: idSchema,
  method: import_zod.z.enum(["CASH", "TRANSFER", "CARD"]),
  amount: import_zod.z.number().int().positive().max(1e12),
  referenceCode: import_zod.z.string().max(100).optional()
});
var asyncRoute = (handler) => (req, res, next) => Promise.resolve(handler(req, res)).catch(next);
var ok = (res, data = null, status = 200) => res.status(status).json({ success: true, data });
function createApp(manager) {
  const app = (0, import_express.default)();
  const auth = new AuthService(() => manager.db);
  const master = new MasterService(() => manager.db, auth);
  const transactions = new TransactionService(manager, auth);
  app.disable("x-powered-by");
  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' ws:; font-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'");
    next();
  });
  app.use(import_express.default.json({ limit: "2mb" }));
  const requireAuth = (req, _res, next) => {
    try {
      const header = req.header("authorization");
      if (!header?.startsWith("Bearer ")) throw new AppError("C\u1EA7n \u0111\u0103ng nh\u1EADp", 401, "UNAUTHORIZED");
      req.token = header.slice(7);
      req.user = auth.verify(req.token);
      next();
    } catch (error) {
      next(error);
    }
  };
  app.get("/api/ping", (_req, res) => ok(res, { status: "ok", schemaVersion: 1 }));
  app.get("/api/auth/first-run", (_req, res) => ok(res, auth.isFirstRun()));
  app.post("/api/auth/setup", (req, res, next) => {
    try {
      const input = import_zod.z.object({ username: import_zod.z.string().min(3).max(50), password: passwordSchema, fullName: import_zod.z.string().min(2).max(100) }).parse(req.body);
      ok(res, { userId: auth.setup(input) }, 201);
    } catch (error) {
      next(error);
    }
  });
  app.post("/api/auth/login", (req, res, next) => {
    try {
      const input = import_zod.z.object({ username: import_zod.z.string().min(1).max(50), password: import_zod.z.string().min(1).max(128) }).parse(req.body);
      ok(res, auth.login(input.username, input.password));
    } catch (error) {
      next(error);
    }
  });
  app.get("/api/auth/me", requireAuth, (req, res) => ok(res, req.user));
  app.post("/api/auth/logout", requireAuth, (req, res) => {
    if (req.token) auth.logout(req.token);
    ok(res);
  });
  app.post("/api/auth/change-password", requireAuth, (req, res, next) => {
    try {
      const input = import_zod.z.object({ oldPassword: import_zod.z.string().min(1), newPassword: passwordSchema }).parse(req.body);
      auth.changePassword(req.user.id, input.oldPassword, input.newPassword);
      ok(res);
    } catch (error) {
      next(error);
    }
  });
  const permit = (permission) => (req, _res, next) => {
    try {
      auth.require(req.user, permission);
      next();
    } catch (error) {
      next(error);
    }
  };
  app.use("/api/users", requireAuth, permit("users.manage"));
  app.use("/api/roles", requireAuth, permit("users.manage"));
  app.use("/api/categories", requireAuth, permit("products.read"));
  app.use("/api/units", requireAuth, permit("products.read"));
  app.use("/api/products", requireAuth, permit("products.read"));
  app.use("/api/customers", requireAuth, permit("customers.read"));
  app.use("/api/suppliers", requireAuth, permit("suppliers.manage"));
  app.use("/api/purchases", requireAuth, permit("purchases.manage"));
  app.use("/api/purchase-returns", requireAuth, permit("purchases.manage"));
  app.use("/api/sales", requireAuth, permit("sales.read"));
  app.use("/api/sale-returns", requireAuth, permit("sales.return"));
  app.use("/api/inventory", requireAuth, permit("inventory.read"));
  app.use("/api/inventory-checks", requireAuth, permit("inventory.read"));
  app.use("/api/cash", requireAuth, permit("cash.read"));
  app.use("/api/dashboard", requireAuth, permit("dashboard.read"));
  app.use("/api/reports", requireAuth, permit("reports.read"));
  app.use("/api/system", requireAuth, permit("settings.manage"));
  app.get("/api/settings", requireAuth, (_req, res) => ok(res, master.getSettings()));
  app.put("/api/settings", requireAuth, (req, res, next) => {
    try {
      const input = import_zod.z.object({
        storeName: import_zod.z.string().min(1).max(150).optional(),
        storeAddress: import_zod.z.string().max(500).optional(),
        storePhone: import_zod.z.string().max(30).optional(),
        receiptFooter: import_zod.z.string().max(500).optional(),
        paperSize: import_zod.z.enum(["58", "80", "A4"]).optional(),
        allowNegativeStock: import_zod.z.boolean().optional()
      }).strict().parse(req.body);
      ok(res, master.updateSettings(req.user, input));
    } catch (error) {
      next(error);
    }
  });
  app.get("/api/roles", requireAuth, (_req, res) => ok(res, master.listRoles()));
  app.post("/api/roles", requireAuth, (req, res, next) => {
    try {
      ok(res, { id: master.saveRole(req.user, import_zod.z.object({ name: import_zod.z.string().min(2).max(80), permissions: import_zod.z.array(import_zod.z.string().min(1)).max(100) }).parse(req.body)) }, 201);
    } catch (error) {
      next(error);
    }
  });
  app.put("/api/roles/:id", requireAuth, (req, res, next) => {
    try {
      const input = import_zod.z.object({ name: import_zod.z.string().min(2).max(80), permissions: import_zod.z.array(import_zod.z.string().min(1)).max(100) }).parse(req.body);
      ok(res, { id: master.saveRole(req.user, { ...input, id: idSchema.parse(req.params.id) }) });
    } catch (error) {
      next(error);
    }
  });
  app.delete("/api/roles/:id", requireAuth, (req, res, next) => {
    try {
      master.deleteRole(req.user, idSchema.parse(req.params.id));
      ok(res);
    } catch (error) {
      next(error);
    }
  });
  const userBody = import_zod.z.object({
    username: import_zod.z.string().min(3).max(50),
    fullName: import_zod.z.string().min(2).max(100),
    roleId: idSchema,
    password: passwordSchema.optional(),
    isActive: import_zod.z.boolean().optional()
  });
  app.get("/api/users", requireAuth, (req, res, next) => {
    try {
      auth.require(req.user, "users.manage");
      ok(res, master.listUsers());
    } catch (error) {
      next(error);
    }
  });
  app.post("/api/users", requireAuth, (req, res, next) => {
    try {
      ok(res, { id: master.saveUser(req.user, userBody.parse(req.body)) }, 201);
    } catch (error) {
      next(error);
    }
  });
  app.put("/api/users/:id", requireAuth, (req, res, next) => {
    try {
      ok(res, { id: master.saveUser(req.user, { ...userBody.parse(req.body), id: idSchema.parse(req.params.id) }) });
    } catch (error) {
      next(error);
    }
  });
  app.delete("/api/users/:id", requireAuth, (req, res, next) => {
    try {
      master.deactivateUser(req.user, idSchema.parse(req.params.id));
      ok(res);
    } catch (error) {
      next(error);
    }
  });
  const categoryBody = import_zod.z.object({ code: import_zod.z.string().max(30).nullish(), name: import_zod.z.string().min(1).max(100), description: optionalText, isActive: import_zod.z.boolean().optional() });
  app.get("/api/categories", requireAuth, (req, res) => ok(res, master.listCategories(req.query.includeInactive === "true")));
  app.post("/api/categories", requireAuth, (req, res, next) => {
    try {
      ok(res, { id: master.saveCategory(req.user, categoryBody.parse(req.body)) }, 201);
    } catch (error) {
      next(error);
    }
  });
  app.put("/api/categories/:id", requireAuth, (req, res, next) => {
    try {
      ok(res, { id: master.saveCategory(req.user, { ...categoryBody.parse(req.body), id: idSchema.parse(req.params.id) }) });
    } catch (error) {
      next(error);
    }
  });
  app.delete("/api/categories/:id", requireAuth, (req, res, next) => {
    try {
      master.deleteCategory(req.user, idSchema.parse(req.params.id));
      ok(res);
    } catch (error) {
      next(error);
    }
  });
  const unitBody = import_zod.z.object({ code: import_zod.z.string().min(1).max(20), name: import_zod.z.string().min(1).max(80), isActive: import_zod.z.boolean().optional() });
  app.get("/api/units", requireAuth, (req, res) => ok(res, master.listUnits(req.query.includeInactive === "true")));
  app.post("/api/units", requireAuth, (req, res, next) => {
    try {
      ok(res, { id: master.saveUnit(req.user, unitBody.parse(req.body)) }, 201);
    } catch (error) {
      next(error);
    }
  });
  app.put("/api/units/:id", requireAuth, (req, res, next) => {
    try {
      ok(res, { id: master.saveUnit(req.user, { ...unitBody.parse(req.body), id: idSchema.parse(req.params.id) }) });
    } catch (error) {
      next(error);
    }
  });
  app.delete("/api/units/:id", requireAuth, (req, res, next) => {
    try {
      master.deleteUnit(req.user, idSchema.parse(req.params.id));
      ok(res);
    } catch (error) {
      next(error);
    }
  });
  const productBody = import_zod.z.object({
    code: import_zod.z.string().min(1).max(50),
    name: import_zod.z.string().min(1).max(200),
    categoryId: idSchema.nullish(),
    unitId: idSchema,
    sellPrice: import_zod.z.number().int().nonnegative().max(1e9),
    minStock: import_zod.z.number().nonnegative().max(1e6).optional(),
    description: optionalText,
    imagePath: import_zod.z.string().max(500).optional(),
    barcodes: import_zod.z.array(import_zod.z.string().min(1).max(100)).max(20).optional(),
    isActive: import_zod.z.boolean().optional()
  });
  app.get("/api/products", requireAuth, (req, res) => ok(res, master.listProducts(String(req.query.search ?? ""), req.query.includeInactive === "true")));
  app.get("/api/products/lookup/:value", requireAuth, (req, res, next) => {
    try {
      ok(res, master.getProductByLookup(String(req.params.value)));
    } catch (error) {
      next(error);
    }
  });
  app.post("/api/products", requireAuth, (req, res, next) => {
    try {
      ok(res, { id: master.saveProduct(req.user, productBody.parse(req.body)) }, 201);
    } catch (error) {
      next(error);
    }
  });
  app.put("/api/products/:id", requireAuth, (req, res, next) => {
    try {
      ok(res, { id: master.saveProduct(req.user, { ...productBody.parse(req.body), id: idSchema.parse(req.params.id) }) });
    } catch (error) {
      next(error);
    }
  });
  app.delete("/api/products/:id", requireAuth, (req, res, next) => {
    try {
      master.deleteProduct(req.user, idSchema.parse(req.params.id));
      ok(res);
    } catch (error) {
      next(error);
    }
  });
  const customerBody = import_zod.z.object({
    code: import_zod.z.string().min(1).max(50),
    name: import_zod.z.string().min(1).max(200),
    phone: import_zod.z.string().max(30).optional(),
    address: import_zod.z.string().max(500).optional(),
    taxId: import_zod.z.string().max(50).optional(),
    debtLimit: import_zod.z.number().int().nonnegative().max(1e12).optional(),
    note: optionalText,
    isActive: import_zod.z.boolean().optional()
  });
  app.get("/api/customers", requireAuth, (req, res) => ok(res, master.listCustomers(req.query.includeInactive === "true")));
  app.post("/api/customers", requireAuth, (req, res, next) => {
    try {
      ok(res, { id: master.saveCustomer(req.user, customerBody.parse(req.body)) }, 201);
    } catch (error) {
      next(error);
    }
  });
  app.put("/api/customers/:id", requireAuth, (req, res, next) => {
    try {
      ok(res, { id: master.saveCustomer(req.user, { ...customerBody.parse(req.body), id: idSchema.parse(req.params.id) }) });
    } catch (error) {
      next(error);
    }
  });
  app.delete("/api/customers/:id", requireAuth, (req, res, next) => {
    try {
      master.deleteCustomer(req.user, idSchema.parse(req.params.id));
      ok(res);
    } catch (error) {
      next(error);
    }
  });
  const supplierBody = import_zod.z.object({
    code: import_zod.z.string().min(1).max(50),
    name: import_zod.z.string().min(1).max(200),
    phone: import_zod.z.string().max(30).optional(),
    address: import_zod.z.string().max(500).optional(),
    taxId: import_zod.z.string().max(50).optional(),
    contactPerson: import_zod.z.string().max(100).optional(),
    bankAccount: import_zod.z.string().max(100).optional(),
    note: optionalText,
    isActive: import_zod.z.boolean().optional()
  });
  app.get("/api/suppliers", requireAuth, (req, res) => ok(res, master.listSuppliers(req.query.includeInactive === "true")));
  app.post("/api/suppliers", requireAuth, (req, res, next) => {
    try {
      ok(res, { id: master.saveSupplier(req.user, supplierBody.parse(req.body)) }, 201);
    } catch (error) {
      next(error);
    }
  });
  app.put("/api/suppliers/:id", requireAuth, (req, res, next) => {
    try {
      ok(res, { id: master.saveSupplier(req.user, { ...supplierBody.parse(req.body), id: idSchema.parse(req.params.id) }) });
    } catch (error) {
      next(error);
    }
  });
  app.delete("/api/suppliers/:id", requireAuth, (req, res, next) => {
    try {
      master.deleteSupplier(req.user, idSchema.parse(req.params.id));
      ok(res);
    } catch (error) {
      next(error);
    }
  });
  const saleDraft = import_zod.z.object({ customerId: idSchema.nullish(), orderDiscount: import_zod.z.number().int().nonnegative().optional(), note: optionalText, items: import_zod.z.array(lineSchema).min(1).max(200) });
  const purchaseDraft = import_zod.z.object({ supplierId: idSchema, orderDiscount: import_zod.z.number().int().nonnegative().optional(), note: optionalText, items: import_zod.z.array(lineSchema.extend({ unitPrice: import_zod.z.number().int().nonnegative() })).min(1).max(200) });
  app.get("/api/sales", requireAuth, (req, res) => ok(res, transactions.listDocuments("sale", String(req.query.search ?? ""))));
  app.get("/api/sales/:id", requireAuth, (req, res, next) => {
    try {
      ok(res, transactions.getDocument("sale", idSchema.parse(req.params.id)));
    } catch (error) {
      next(error);
    }
  });
  app.post("/api/sales/drafts", requireAuth, (req, res, next) => {
    try {
      ok(res, transactions.saveSaleDraft(req.user, saleDraft.parse(req.body)), 201);
    } catch (error) {
      next(error);
    }
  });
  app.put("/api/sales/drafts/:id", requireAuth, (req, res, next) => {
    try {
      ok(res, transactions.saveSaleDraft(req.user, { ...saleDraft.parse(req.body), id: idSchema.parse(req.params.id) }));
    } catch (error) {
      next(error);
    }
  });
  app.delete("/api/sales/drafts/:id", requireAuth, (req, res, next) => {
    try {
      transactions.deleteDraft("sale", req.user, idSchema.parse(req.params.id));
      ok(res);
    } catch (error) {
      next(error);
    }
  });
  app.post("/api/sales/:id/complete", requireAuth, (req, res, next) => {
    try {
      const input = import_zod.z.object({ payments: import_zod.z.array(paymentSchema).max(10), idempotencyKey: import_zod.z.string().uuid() }).parse(req.body);
      ok(res, transactions.completeSale(req.user, idSchema.parse(req.params.id), input.payments, input.idempotencyKey));
    } catch (error) {
      next(error);
    }
  });
  app.post("/api/sales/:id/cancel", requireAuth, (req, res, next) => {
    try {
      ok(res, transactions.cancelSale(req.user, idSchema.parse(req.params.id)));
    } catch (error) {
      next(error);
    }
  });
  app.get("/api/purchases", requireAuth, (req, res) => ok(res, transactions.listDocuments("purchase", String(req.query.search ?? ""))));
  app.get("/api/purchases/:id", requireAuth, (req, res, next) => {
    try {
      ok(res, transactions.getDocument("purchase", idSchema.parse(req.params.id)));
    } catch (error) {
      next(error);
    }
  });
  app.post("/api/purchases/drafts", requireAuth, (req, res, next) => {
    try {
      ok(res, transactions.savePurchaseDraft(req.user, purchaseDraft.parse(req.body)), 201);
    } catch (error) {
      next(error);
    }
  });
  app.put("/api/purchases/drafts/:id", requireAuth, (req, res, next) => {
    try {
      ok(res, transactions.savePurchaseDraft(req.user, { ...purchaseDraft.parse(req.body), id: idSchema.parse(req.params.id) }));
    } catch (error) {
      next(error);
    }
  });
  app.delete("/api/purchases/drafts/:id", requireAuth, (req, res, next) => {
    try {
      transactions.deleteDraft("purchase", req.user, idSchema.parse(req.params.id));
      ok(res);
    } catch (error) {
      next(error);
    }
  });
  app.post("/api/purchases/:id/complete", requireAuth, (req, res, next) => {
    try {
      const input = import_zod.z.object({ payments: import_zod.z.array(paymentSchema).max(10), idempotencyKey: import_zod.z.string().uuid() }).parse(req.body);
      ok(res, transactions.completePurchase(req.user, idSchema.parse(req.params.id), input.payments, input.idempotencyKey));
    } catch (error) {
      next(error);
    }
  });
  app.post("/api/purchases/:id/cancel", requireAuth, (req, res, next) => {
    try {
      ok(res, transactions.cancelPurchase(req.user, idSchema.parse(req.params.id)));
    } catch (error) {
      next(error);
    }
  });
  const saleReturnBody = import_zod.z.object({ saleId: idSchema, accountId: idSchema.optional(), note: optionalText, items: import_zod.z.array(import_zod.z.object({ saleItemId: idSchema, quantity: import_zod.z.number().positive(), restock: import_zod.z.boolean().optional() })).min(1) });
  const purchaseReturnBody = import_zod.z.object({ purchaseId: idSchema, receivedAmount: import_zod.z.number().int().nonnegative(), accountId: idSchema.optional(), note: optionalText, items: import_zod.z.array(import_zod.z.object({ purchaseItemId: idSchema, quantity: import_zod.z.number().positive() })).min(1) });
  app.get("/api/sale-returns", requireAuth, (_req, res) => ok(res, transactions.listReturns("sale")));
  app.post("/api/sale-returns", requireAuth, (req, res, next) => {
    try {
      ok(res, transactions.createSaleReturn(req.user, saleReturnBody.parse(req.body)), 201);
    } catch (error) {
      next(error);
    }
  });
  app.get("/api/purchase-returns", requireAuth, (_req, res) => ok(res, transactions.listReturns("purchase")));
  app.post("/api/purchase-returns", requireAuth, (req, res, next) => {
    try {
      ok(res, transactions.createPurchaseReturn(req.user, purchaseReturnBody.parse(req.body)), 201);
    } catch (error) {
      next(error);
    }
  });
  const debtPayment = import_zod.z.object({ accountId: idSchema, amount: import_zod.z.number().int().positive(), note: optionalText });
  app.post("/api/customers/:id/pay-debt", requireAuth, (req, res, next) => {
    try {
      ok(res, transactions.payCustomerDebt(req.user, { customerId: idSchema.parse(req.params.id), ...debtPayment.parse(req.body) }));
    } catch (error) {
      next(error);
    }
  });
  app.post("/api/suppliers/:id/pay-debt", requireAuth, (req, res, next) => {
    try {
      ok(res, transactions.paySupplierDebt(req.user, { supplierId: idSchema.parse(req.params.id), ...debtPayment.parse(req.body) }));
    } catch (error) {
      next(error);
    }
  });
  app.get("/api/inventory", requireAuth, (_req, res) => ok(res, transactions.inventory()));
  app.get("/api/inventory/:id/card", requireAuth, (req, res, next) => {
    try {
      ok(res, transactions.stockCard(idSchema.parse(req.params.id)));
    } catch (error) {
      next(error);
    }
  });
  const checkBody = import_zod.z.object({ note: optionalText, items: import_zod.z.array(import_zod.z.object({ productId: idSchema, actualStock: import_zod.z.number().nonnegative() })).min(1) });
  app.get("/api/inventory-checks", requireAuth, (_req, res) => ok(res, transactions.listInventoryChecks()));
  app.post("/api/inventory-checks", requireAuth, (req, res, next) => {
    try {
      ok(res, transactions.saveInventoryCheck(req.user, checkBody.parse(req.body)), 201);
    } catch (error) {
      next(error);
    }
  });
  app.put("/api/inventory-checks/:id", requireAuth, (req, res, next) => {
    try {
      ok(res, transactions.saveInventoryCheck(req.user, { ...checkBody.parse(req.body), id: idSchema.parse(req.params.id) }));
    } catch (error) {
      next(error);
    }
  });
  app.post("/api/inventory-checks/:id/complete", requireAuth, (req, res, next) => {
    try {
      ok(res, transactions.completeInventoryCheck(req.user, idSchema.parse(req.params.id)));
    } catch (error) {
      next(error);
    }
  });
  app.delete("/api/inventory-checks/:id", requireAuth, (req, res, next) => {
    try {
      transactions.deleteInventoryCheck(req.user, idSchema.parse(req.params.id));
      ok(res);
    } catch (error) {
      next(error);
    }
  });
  app.get("/api/cash/accounts", requireAuth, (_req, res) => ok(res, transactions.listAccounts()));
  app.get("/api/cash/transactions", requireAuth, (_req, res) => ok(res, transactions.listCash()));
  app.post("/api/cash/manual", requireAuth, (req, res, next) => {
    try {
      const input = import_zod.z.object({ accountId: idSchema, direction: import_zod.z.enum(["IN", "OUT"]), amount: import_zod.z.number().int().positive(), reason: import_zod.z.string().min(2).max(500) }).parse(req.body);
      ok(res, transactions.postManualCash(req.user, input), 201);
    } catch (error) {
      next(error);
    }
  });
  app.post("/api/cash/manual/:id/cancel", requireAuth, (req, res, next) => {
    try {
      ok(res, transactions.cancelManualCash(req.user, idSchema.parse(req.params.id)));
    } catch (error) {
      next(error);
    }
  });
  app.get("/api/cash/shifts", requireAuth, (_req, res) => ok(res, transactions.listShifts()));
  app.post("/api/cash/shifts/open", requireAuth, (req, res, next) => {
    try {
      const input = import_zod.z.object({ startingCash: import_zod.z.number().int().nonnegative(), note: optionalText }).parse(req.body);
      ok(res, transactions.openShift(req.user, input.startingCash, input.note), 201);
    } catch (error) {
      next(error);
    }
  });
  app.post("/api/cash/shifts/:id/close", requireAuth, (req, res, next) => {
    try {
      const input = import_zod.z.object({ actualCash: import_zod.z.number().int().nonnegative(), note: optionalText }).parse(req.body);
      ok(res, transactions.closeShift(req.user, idSchema.parse(req.params.id), input.actualCash, input.note));
    } catch (error) {
      next(error);
    }
  });
  app.get("/api/dashboard", requireAuth, (req, res) => ok(res, transactions.dashboard(String(req.query.from ?? ""), String(req.query.to ?? ""))));
  app.get("/api/reports/:type", requireAuth, (req, res) => ok(res, transactions.report(String(req.params.type), String(req.query.from ?? ""), String(req.query.to ?? ""))));
  app.get("/api/system/backup", requireAuth, asyncRoute(async (req, res) => {
    auth.require(req.user, "settings.manage");
    const target = import_node_path.default.join(import_node_os.default.tmpdir(), `pos-backup-${Date.now()}.sqlite`);
    await manager.backup(target);
    res.download(target, `pos-backup-${(/* @__PURE__ */ new Date()).toISOString().slice(0, 10)}.sqlite`, () => import_node_fs.default.rmSync(target, { force: true }));
  }));
  app.post("/api/system/restore", requireAuth, import_express.default.raw({ type: "application/octet-stream", limit: "100mb" }), (req, res, next) => {
    const target = import_node_path.default.join(import_node_os.default.tmpdir(), `pos-restore-${Date.now()}.sqlite`);
    try {
      auth.require(req.user, "settings.manage");
      if (!Buffer.isBuffer(req.body) || req.body.length < 100) throw new AppError("T\u1EC7p kh\xF4i ph\u1EE5c kh\xF4ng h\u1EE3p l\u1EC7", 422);
      import_node_fs.default.writeFileSync(target, req.body);
      manager.replaceFromFile(target);
      manager.db.prepare("DELETE FROM sessions").run();
      ok(res, { restored: true });
    } catch (error) {
      next(error);
    } finally {
      import_node_fs.default.rmSync(target, { force: true });
    }
  });
  app.use("/api", (_req, _res, next) => next(new AppError("API kh\xF4ng t\u1ED3n t\u1EA1i", 404, "NOT_FOUND")));
  app.use((error, _req, res, _next) => {
    if (error instanceof import_zod.ZodError) return res.status(422).json({ success: false, error: { code: "VALIDATION_ERROR", message: "D\u1EEF li\u1EC7u kh\xF4ng h\u1EE3p l\u1EC7", details: error.issues } });
    if (error instanceof AppError) return res.status(error.status).json({ success: false, error: { code: error.code, message: error.message } });
    const message = error instanceof Error ? error.message : "L\u1ED7i kh\xF4ng x\xE1c \u0111\u1ECBnh";
    if (message.includes("UNIQUE constraint failed")) return res.status(409).json({ success: false, error: { code: "DUPLICATE", message: "M\xE3 ho\u1EB7c t\xEAn \u0111\xE3 t\u1ED3n t\u1EA1i" } });
    if (message.includes("FOREIGN KEY constraint failed")) return res.status(409).json({ success: false, error: { code: "IN_USE", message: "D\u1EEF li\u1EC7u \u0111ang \u0111\u01B0\u1EE3c s\u1EED d\u1EE5ng" } });
    console.error(error);
    return res.status(500).json({ success: false, error: { code: "INTERNAL_ERROR", message: "L\u1ED7i h\u1EC7 th\u1ED1ng" } });
  });
  return app;
}

// server/db.ts
var import_better_sqlite3 = __toESM(require("better-sqlite3"), 1);
var import_node_fs2 = __toESM(require("node:fs"), 1);
var import_node_path2 = __toESM(require("node:path"), 1);
var SCHEMA_VERSION = 1;
var schema = `
CREATE TABLE IF NOT EXISTS app_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS roles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  permissions TEXT NOT NULL,
  is_system INTEGER NOT NULL DEFAULT 0 CHECK(is_system IN (0,1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  role_id INTEGER NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(role_id) REFERENCES roles(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT,
  old_data TEXT,
  new_data TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS number_sequences (
  name TEXT PRIMARY KEY,
  value INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  description TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS units (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  category_id INTEGER,
  unit_id INTEGER NOT NULL,
  sell_price INTEGER NOT NULL DEFAULT 0 CHECK(sell_price >= 0),
  avg_cost REAL NOT NULL DEFAULT 0 CHECK(avg_cost >= 0),
  min_stock REAL NOT NULL DEFAULT 0 CHECK(min_stock >= 0),
  description TEXT,
  image_path TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(category_id) REFERENCES categories(id) ON DELETE RESTRICT,
  FOREIGN KEY(unit_id) REFERENCES units(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS product_barcodes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL,
  barcode TEXT NOT NULL UNIQUE COLLATE NOCASE,
  FOREIGN KEY(product_id) REFERENCES products(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  phone TEXT,
  address TEXT,
  tax_id TEXT,
  debt_limit INTEGER NOT NULL DEFAULT 0 CHECK(debt_limit >= 0),
  note TEXT,
  is_system INTEGER NOT NULL DEFAULT 0 CHECK(is_system IN (0,1)),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS suppliers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  phone TEXT,
  address TEXT,
  tax_id TEXT,
  contact_person TEXT,
  bank_account TEXT,
  note TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS cash_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('CASH','BANK')),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS cash_shifts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','CLOSED')),
  starting_cash INTEGER NOT NULL DEFAULT 0 CHECK(starting_cash >= 0),
  expected_cash INTEGER,
  actual_cash INTEGER,
  discrepancy INTEGER,
  note TEXT,
  opened_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  closed_at TEXT,
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS sales (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  customer_id INTEGER,
  user_id INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','COMPLETED','CANCELLED')),
  gross_amount INTEGER NOT NULL DEFAULT 0 CHECK(gross_amount >= 0),
  line_discount INTEGER NOT NULL DEFAULT 0 CHECK(line_discount >= 0),
  order_discount INTEGER NOT NULL DEFAULT 0 CHECK(order_discount >= 0),
  final_amount INTEGER NOT NULL DEFAULT 0 CHECK(final_amount >= 0),
  paid_amount INTEGER NOT NULL DEFAULT 0 CHECK(paid_amount >= 0),
  debt_amount INTEGER NOT NULL DEFAULT 0 CHECK(debt_amount >= 0),
  note TEXT,
  idempotency_key TEXT UNIQUE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at TEXT,
  cancelled_at TEXT,
  FOREIGN KEY(customer_id) REFERENCES customers(id) ON DELETE RESTRICT,
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS sale_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sale_id INTEGER NOT NULL,
  product_id INTEGER NOT NULL,
  product_name TEXT NOT NULL,
  unit_name TEXT NOT NULL,
  quantity REAL NOT NULL CHECK(quantity > 0),
  unit_price INTEGER NOT NULL CHECK(unit_price >= 0),
  gross_total INTEGER NOT NULL CHECK(gross_total >= 0),
  line_discount INTEGER NOT NULL DEFAULT 0 CHECK(line_discount >= 0),
  allocated_discount INTEGER NOT NULL DEFAULT 0 CHECK(allocated_discount >= 0),
  net_total INTEGER NOT NULL CHECK(net_total >= 0),
  unit_cost REAL NOT NULL DEFAULT 0 CHECK(unit_cost >= 0),
  cost_total INTEGER NOT NULL DEFAULT 0 CHECK(cost_total >= 0),
  FOREIGN KEY(sale_id) REFERENCES sales(id) ON DELETE CASCADE,
  FOREIGN KEY(product_id) REFERENCES products(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS sale_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sale_id INTEGER NOT NULL,
  account_id INTEGER NOT NULL,
  method TEXT NOT NULL CHECK(method IN ('CASH','TRANSFER','CARD')),
  amount INTEGER NOT NULL CHECK(amount > 0),
  reference_code TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(sale_id) REFERENCES sales(id) ON DELETE RESTRICT,
  FOREIGN KEY(account_id) REFERENCES cash_accounts(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS purchases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  supplier_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','COMPLETED','CANCELLED')),
  gross_amount INTEGER NOT NULL DEFAULT 0 CHECK(gross_amount >= 0),
  line_discount INTEGER NOT NULL DEFAULT 0 CHECK(line_discount >= 0),
  order_discount INTEGER NOT NULL DEFAULT 0 CHECK(order_discount >= 0),
  final_amount INTEGER NOT NULL DEFAULT 0 CHECK(final_amount >= 0),
  paid_amount INTEGER NOT NULL DEFAULT 0 CHECK(paid_amount >= 0),
  debt_amount INTEGER NOT NULL DEFAULT 0 CHECK(debt_amount >= 0),
  note TEXT,
  idempotency_key TEXT UNIQUE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at TEXT,
  cancelled_at TEXT,
  FOREIGN KEY(supplier_id) REFERENCES suppliers(id) ON DELETE RESTRICT,
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS purchase_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  purchase_id INTEGER NOT NULL,
  product_id INTEGER NOT NULL,
  product_name TEXT NOT NULL,
  unit_name TEXT NOT NULL,
  quantity REAL NOT NULL CHECK(quantity > 0),
  unit_price INTEGER NOT NULL CHECK(unit_price >= 0),
  gross_total INTEGER NOT NULL CHECK(gross_total >= 0),
  line_discount INTEGER NOT NULL DEFAULT 0 CHECK(line_discount >= 0),
  allocated_discount INTEGER NOT NULL DEFAULT 0 CHECK(allocated_discount >= 0),
  net_total INTEGER NOT NULL CHECK(net_total >= 0),
  effective_unit_cost REAL NOT NULL CHECK(effective_unit_cost >= 0),
  FOREIGN KEY(purchase_id) REFERENCES purchases(id) ON DELETE CASCADE,
  FOREIGN KEY(product_id) REFERENCES products(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS purchase_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  purchase_id INTEGER NOT NULL,
  account_id INTEGER NOT NULL,
  method TEXT NOT NULL CHECK(method IN ('CASH','TRANSFER','CARD')),
  amount INTEGER NOT NULL CHECK(amount > 0),
  reference_code TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(purchase_id) REFERENCES purchases(id) ON DELETE RESTRICT,
  FOREIGN KEY(account_id) REFERENCES cash_accounts(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS sale_returns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  sale_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'COMPLETED' CHECK(status IN ('DRAFT','COMPLETED','CANCELLED')),
  total_amount INTEGER NOT NULL DEFAULT 0 CHECK(total_amount >= 0),
  debt_offset INTEGER NOT NULL DEFAULT 0 CHECK(debt_offset >= 0),
  refund_amount INTEGER NOT NULL DEFAULT 0 CHECK(refund_amount >= 0),
  account_id INTEGER,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  cancelled_at TEXT,
  FOREIGN KEY(sale_id) REFERENCES sales(id) ON DELETE RESTRICT,
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE RESTRICT,
  FOREIGN KEY(account_id) REFERENCES cash_accounts(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS sale_return_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  return_id INTEGER NOT NULL,
  sale_item_id INTEGER NOT NULL,
  product_id INTEGER NOT NULL,
  quantity REAL NOT NULL CHECK(quantity > 0),
  net_total INTEGER NOT NULL CHECK(net_total >= 0),
  cost_total INTEGER NOT NULL CHECK(cost_total >= 0),
  restock INTEGER NOT NULL DEFAULT 1 CHECK(restock IN (0,1)),
  FOREIGN KEY(return_id) REFERENCES sale_returns(id) ON DELETE CASCADE,
  FOREIGN KEY(sale_item_id) REFERENCES sale_items(id) ON DELETE RESTRICT,
  FOREIGN KEY(product_id) REFERENCES products(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS purchase_returns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  purchase_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'COMPLETED' CHECK(status IN ('DRAFT','COMPLETED','CANCELLED')),
  total_amount INTEGER NOT NULL DEFAULT 0 CHECK(total_amount >= 0),
  debt_offset INTEGER NOT NULL DEFAULT 0 CHECK(debt_offset >= 0),
  received_amount INTEGER NOT NULL DEFAULT 0 CHECK(received_amount >= 0),
  account_id INTEGER,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  cancelled_at TEXT,
  FOREIGN KEY(purchase_id) REFERENCES purchases(id) ON DELETE RESTRICT,
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE RESTRICT,
  FOREIGN KEY(account_id) REFERENCES cash_accounts(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS purchase_return_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  return_id INTEGER NOT NULL,
  purchase_item_id INTEGER NOT NULL,
  product_id INTEGER NOT NULL,
  quantity REAL NOT NULL CHECK(quantity > 0),
  net_total INTEGER NOT NULL CHECK(net_total >= 0),
  cost_total INTEGER NOT NULL CHECK(cost_total >= 0),
  FOREIGN KEY(return_id) REFERENCES purchase_returns(id) ON DELETE CASCADE,
  FOREIGN KEY(purchase_item_id) REFERENCES purchase_items(id) ON DELETE RESTRICT,
  FOREIGN KEY(product_id) REFERENCES products(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS stock_movements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL,
  source_type TEXT NOT NULL,
  source_id INTEGER NOT NULL,
  source_line_id INTEGER NOT NULL DEFAULT 0,
  quantity REAL NOT NULL CHECK(quantity <> 0),
  unit_cost REAL NOT NULL DEFAULT 0 CHECK(unit_cost >= 0),
  note TEXT,
  created_by INTEGER NOT NULL,
  occurred_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(product_id, source_type, source_id, source_line_id),
  FOREIGN KEY(product_id) REFERENCES products(id) ON DELETE RESTRICT,
  FOREIGN KEY(created_by) REFERENCES users(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS customer_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL,
  source_type TEXT NOT NULL,
  source_id INTEGER NOT NULL,
  amount INTEGER NOT NULL CHECK(amount <> 0),
  note TEXT,
  created_by INTEGER NOT NULL,
  occurred_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(customer_id, source_type, source_id),
  FOREIGN KEY(customer_id) REFERENCES customers(id) ON DELETE RESTRICT,
  FOREIGN KEY(created_by) REFERENCES users(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS supplier_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  supplier_id INTEGER NOT NULL,
  source_type TEXT NOT NULL,
  source_id INTEGER NOT NULL,
  amount INTEGER NOT NULL CHECK(amount <> 0),
  note TEXT,
  created_by INTEGER NOT NULL,
  occurred_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(supplier_id, source_type, source_id),
  FOREIGN KEY(supplier_id) REFERENCES suppliers(id) ON DELETE RESTRICT,
  FOREIGN KEY(created_by) REFERENCES users(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS debt_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  party_type TEXT NOT NULL CHECK(party_type IN ('CUSTOMER','SUPPLIER')),
  party_id INTEGER NOT NULL,
  account_id INTEGER NOT NULL,
  amount INTEGER NOT NULL CHECK(amount > 0),
  note TEXT,
  created_by INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(account_id) REFERENCES cash_accounts(id) ON DELETE RESTRICT,
  FOREIGN KEY(created_by) REFERENCES users(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS cash_transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL,
  shift_id INTEGER,
  direction TEXT NOT NULL CHECK(direction IN ('IN','OUT')),
  amount INTEGER NOT NULL CHECK(amount > 0),
  source_type TEXT NOT NULL,
  source_id INTEGER NOT NULL,
  reason TEXT,
  status TEXT NOT NULL DEFAULT 'POSTED' CHECK(status IN ('POSTED','REVERSED')),
  reversal_of INTEGER,
  created_by INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(account_id, source_type, source_id),
  FOREIGN KEY(account_id) REFERENCES cash_accounts(id) ON DELETE RESTRICT,
  FOREIGN KEY(shift_id) REFERENCES cash_shifts(id) ON DELETE SET NULL,
  FOREIGN KEY(reversal_of) REFERENCES cash_transactions(id) ON DELETE RESTRICT,
  FOREIGN KEY(created_by) REFERENCES users(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS manual_cash_documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  account_id INTEGER NOT NULL,
  direction TEXT NOT NULL CHECK(direction IN ('IN','OUT')),
  amount INTEGER NOT NULL CHECK(amount > 0),
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'POSTED' CHECK(status IN ('POSTED','CANCELLED')),
  created_by INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  cancelled_at TEXT,
  FOREIGN KEY(account_id) REFERENCES cash_accounts(id) ON DELETE RESTRICT,
  FOREIGN KEY(created_by) REFERENCES users(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS inventory_checks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','COMPLETED','CANCELLED')),
  note TEXT,
  created_by INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at TEXT,
  FOREIGN KEY(created_by) REFERENCES users(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS inventory_check_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  check_id INTEGER NOT NULL,
  product_id INTEGER NOT NULL,
  system_stock REAL NOT NULL,
  actual_stock REAL NOT NULL CHECK(actual_stock >= 0),
  difference REAL NOT NULL,
  unit_cost REAL NOT NULL DEFAULT 0,
  UNIQUE(check_id, product_id),
  FOREIGN KEY(check_id) REFERENCES inventory_checks(id) ON DELETE CASCADE,
  FOREIGN KEY(product_id) REFERENCES products(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_products_name ON products(name);
CREATE INDEX IF NOT EXISTS idx_barcodes_product ON product_barcodes(product_id);
CREATE INDEX IF NOT EXISTS idx_stock_product_time ON stock_movements(product_id, occurred_at);
CREATE INDEX IF NOT EXISTS idx_sales_time ON sales(status, created_at);
CREATE INDEX IF NOT EXISTS idx_purchases_time ON purchases(status, created_at);
CREATE INDEX IF NOT EXISTS idx_customer_ledger ON customer_ledger(customer_id, occurred_at);
CREATE INDEX IF NOT EXISTS idx_supplier_ledger ON supplier_ledger(supplier_id, occurred_at);
CREATE INDEX IF NOT EXISTS idx_cash_time ON cash_transactions(account_id, created_at);
`;
var defaultPermissions = {
  admin: ["*"],
  cashier: [
    "dashboard.read",
    "products.read",
    "customers.read",
    "customers.create",
    "customers.update",
    "sales.read",
    "sales.create",
    "sales.return",
    "inventory.read",
    "cash.read",
    "shifts.manage"
  ]
};
var DatabaseManager = class {
  connection;
  filePath;
  constructor(filePath) {
    this.filePath = import_node_path2.default.resolve(filePath);
    import_node_fs2.default.mkdirSync(import_node_path2.default.dirname(this.filePath), { recursive: true });
    this.connection = this.open();
    this.initialize();
  }
  get db() {
    return this.connection;
  }
  open() {
    const db = new import_better_sqlite3.default(this.filePath);
    db.pragma("journal_mode = WAL");
    db.pragma("foreign_keys = ON");
    db.pragma("busy_timeout = 5000");
    return db;
  }
  initialize() {
    this.connection.exec(schema);
    const existingVersion = this.connection.prepare("SELECT value FROM app_meta WHERE key='schemaVersion'").pluck().get();
    if (existingVersion != null && Number(existingVersion) !== SCHEMA_VERSION) {
      throw new Error(`Phi\xEAn b\u1EA3n d\u1EEF li\u1EC7u ${String(existingVersion)} kh\xF4ng t\u01B0\u01A1ng th\xEDch v\u1EDBi \u1EE9ng d\u1EE5ng ${SCHEMA_VERSION}`);
    }
    this.connection.prepare("INSERT OR IGNORE INTO app_meta(key,value) VALUES('schemaVersion',?)").run(String(SCHEMA_VERSION));
    const insertRole = this.connection.prepare(
      "INSERT OR IGNORE INTO roles(name,permissions,is_system) VALUES(?,?,1)"
    );
    insertRole.run("Qu\u1EA3n tr\u1ECB vi\xEAn", JSON.stringify(defaultPermissions.admin));
    insertRole.run("Thu ng\xE2n", JSON.stringify(defaultPermissions.cashier));
    this.connection.prepare(
      `INSERT OR IGNORE INTO units(code,name,is_active) VALUES('CAI','C\xE1i',1)`
    ).run();
    this.connection.prepare(
      `INSERT OR IGNORE INTO customers(code,name,is_system,is_active) VALUES('KHLE','Kh\xE1ch l\u1EBB',1,1)`
    ).run();
    this.connection.prepare(
      `INSERT OR IGNORE INTO cash_accounts(code,name,type,is_active) VALUES('TM','Ti\u1EC1n m\u1EB7t','CASH',1)`
    ).run();
    this.connection.prepare(
      `INSERT OR IGNORE INTO cash_accounts(code,name,type,is_active) VALUES('NH','Ng\xE2n h\xE0ng','BANK',1)`
    ).run();
    const defaults = {
      storeName: "C\u1EEDa h\xE0ng c\u1EE7a t\xF4i",
      storeAddress: "",
      storePhone: "",
      receiptFooter: "C\u1EA3m \u01A1n qu\xFD kh\xE1ch!",
      paperSize: "80",
      allowNegativeStock: false
    };
    const insertSetting = this.connection.prepare("INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)");
    Object.entries(defaults).forEach(([key, value]) => insertSetting.run(key, JSON.stringify(value)));
  }
  nextCode(sequence, prefix) {
    const update = this.connection.transaction(() => {
      this.connection.prepare(
        "INSERT OR IGNORE INTO number_sequences(name,value) VALUES(?,0)"
      ).run(sequence);
      const row = this.connection.prepare(
        "UPDATE number_sequences SET value=value+1 WHERE name=? RETURNING value"
      ).get(sequence);
      return `${prefix}${(/* @__PURE__ */ new Date()).toISOString().slice(0, 10).replaceAll("-", "")}-${String(row.value).padStart(6, "0")}`;
    });
    return update();
  }
  async backup(targetPath) {
    import_node_fs2.default.mkdirSync(import_node_path2.default.dirname(targetPath), { recursive: true });
    await this.connection.backup(targetPath);
    return targetPath;
  }
  replaceFromFile(sourcePath) {
    const candidate = new import_better_sqlite3.default(sourcePath, { readonly: true });
    try {
      const integrity = candidate.pragma("integrity_check", { simple: true });
      if (integrity !== "ok") throw new Error("T\u1EC7p sao l\u01B0u kh\xF4ng h\u1EE3p l\u1EC7");
      const version = candidate.prepare("SELECT value FROM app_meta WHERE key='schemaVersion'").pluck().get();
      if (Number(version) !== SCHEMA_VERSION) throw new Error("Phi\xEAn b\u1EA3n d\u1EEF li\u1EC7u kh\xF4ng t\u01B0\u01A1ng th\xEDch");
    } finally {
      candidate.close();
    }
    const rollbackPath = `${this.filePath}.before-restore`;
    this.connection.pragma("wal_checkpoint(TRUNCATE)");
    this.connection.close();
    try {
      import_node_fs2.default.copyFileSync(this.filePath, rollbackPath);
      import_node_fs2.default.copyFileSync(sourcePath, this.filePath);
      this.connection = this.open();
      const integrity = this.connection.pragma("integrity_check", { simple: true });
      if (integrity !== "ok") throw new Error("Kh\xF4ng th\u1EC3 m\u1EDF d\u1EEF li\u1EC7u sau kh\xF4i ph\u1EE5c");
      import_node_fs2.default.rmSync(rollbackPath, { force: true });
    } catch (error) {
      try {
        this.connection.close();
      } catch {
      }
      if (import_node_fs2.default.existsSync(rollbackPath)) import_node_fs2.default.copyFileSync(rollbackPath, this.filePath);
      this.connection = this.open();
      throw error;
    }
  }
  close() {
    if (this.connection.open) this.connection.close();
  }
};

// server/index.ts
async function main() {
  const host = process.env.POS_HOST || "127.0.0.1";
  const port = Number(process.env.POS_PORT || 3e3);
  const root = import_node_path3.default.resolve(process.env.POS_PROJECT_ROOT || process.cwd());
  const dbPath = process.env.POS_DB_PATH || import_node_path3.default.join(root, "data", "pos-v2.sqlite");
  const manager = new DatabaseManager(dbPath);
  const app = createApp(manager);
  const production = process.env.NODE_ENV === "production";
  if (production) {
    const staticPath = process.env.POS_STATIC_PATH || import_node_path3.default.join(root, "dist");
    app.use(import_express2.default.static(staticPath, { index: false }));
    app.get("*", (req, res, next) => {
      if (req.path.startsWith("/api")) return next();
      return res.sendFile(import_node_path3.default.join(staticPath, "index.html"));
    });
  } else {
    const vite = await (0, import_vite.createServer)({ root, server: { middlewareMode: true }, appType: "spa" });
    app.use(vite.middlewares);
  }
  const server = app.listen(port, host, () => {
    console.log(`POS Offline running at http://${host}:${port}`);
  });
  const shutdown = () => {
    server.close(() => {
      manager.close();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 5e3).unref();
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
main().catch((error) => {
  console.error(error);
  process.exit(1);
});
//# sourceMappingURL=index.cjs.map
