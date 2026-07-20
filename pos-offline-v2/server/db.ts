import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

const SCHEMA_VERSION = 1;

const schema = `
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

const defaultPermissions = {
  admin: ['*'],
  cashier: [
    'dashboard.read', 'products.read', 'customers.read', 'customers.create',
    'customers.update', 'sales.read', 'sales.create', 'sales.return',
    'inventory.read', 'cash.read', 'shifts.manage',
  ],
};

export class DatabaseManager {
  private connection: Database.Database;
  readonly filePath: string;

  constructor(filePath: string) {
    this.filePath = path.resolve(filePath);
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    this.connection = this.open();
    this.initialize();
  }

  get db() {
    return this.connection;
  }

  private open() {
    const db = new Database(this.filePath);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    db.pragma('busy_timeout = 5000');
    return db;
  }

  private initialize() {
    this.connection.exec(schema);
    const existingVersion = this.connection.prepare("SELECT value FROM app_meta WHERE key='schemaVersion'").pluck().get();
    if (existingVersion != null && Number(existingVersion) !== SCHEMA_VERSION) {
      throw new Error(`Phiên bản dữ liệu ${String(existingVersion)} không tương thích với ứng dụng ${SCHEMA_VERSION}`);
    }
    this.connection.prepare("INSERT OR IGNORE INTO app_meta(key,value) VALUES('schemaVersion',?)").run(String(SCHEMA_VERSION));

    const insertRole = this.connection.prepare(
      'INSERT OR IGNORE INTO roles(name,permissions,is_system) VALUES(?,?,1)',
    );
    insertRole.run('Quản trị viên', JSON.stringify(defaultPermissions.admin));
    insertRole.run('Thu ngân', JSON.stringify(defaultPermissions.cashier));

    this.connection.prepare(
      `INSERT OR IGNORE INTO units(code,name,is_active) VALUES('CAI','Cái',1)`,
    ).run();
    this.connection.prepare(
      `INSERT OR IGNORE INTO customers(code,name,is_system,is_active) VALUES('KHLE','Khách lẻ',1,1)`,
    ).run();
    this.connection.prepare(
      `INSERT OR IGNORE INTO cash_accounts(code,name,type,is_active) VALUES('TM','Tiền mặt','CASH',1)`,
    ).run();
    this.connection.prepare(
      `INSERT OR IGNORE INTO cash_accounts(code,name,type,is_active) VALUES('NH','Ngân hàng','BANK',1)`,
    ).run();
    const defaults: Record<string, unknown> = {
      storeName: 'Cửa hàng của tôi',
      storeAddress: '',
      storePhone: '',
      receiptFooter: 'Cảm ơn quý khách!',
      paperSize: '80',
      allowNegativeStock: false,
    };
    const insertSetting = this.connection.prepare('INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)');
    Object.entries(defaults).forEach(([key, value]) => insertSetting.run(key, JSON.stringify(value)));
  }

  nextCode(sequence: string, prefix: string) {
    const update = this.connection.transaction(() => {
      this.connection.prepare(
        'INSERT OR IGNORE INTO number_sequences(name,value) VALUES(?,0)',
      ).run(sequence);
      const row = this.connection.prepare(
        'UPDATE number_sequences SET value=value+1 WHERE name=? RETURNING value',
      ).get(sequence) as { value: number };
      return `${prefix}${new Date().toISOString().slice(0, 10).replaceAll('-', '')}-${String(row.value).padStart(6, '0')}`;
    });
    return update();
  }

  async backup(targetPath: string) {
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    await this.connection.backup(targetPath);
    return targetPath;
  }

  replaceFromFile(sourcePath: string) {
    const candidate = new Database(sourcePath, { readonly: true });
    try {
      const integrity = candidate.pragma('integrity_check', { simple: true });
      if (integrity !== 'ok') throw new Error('Tệp sao lưu không hợp lệ');
      const version = candidate.prepare("SELECT value FROM app_meta WHERE key='schemaVersion'").pluck().get();
      if (Number(version) !== SCHEMA_VERSION) throw new Error('Phiên bản dữ liệu không tương thích');
    } finally {
      candidate.close();
    }

    const rollbackPath = `${this.filePath}.before-restore`;
    this.connection.pragma('wal_checkpoint(TRUNCATE)');
    this.connection.close();
    try {
      fs.copyFileSync(this.filePath, rollbackPath);
      fs.copyFileSync(sourcePath, this.filePath);
      this.connection = this.open();
      const integrity = this.connection.pragma('integrity_check', { simple: true });
      if (integrity !== 'ok') throw new Error('Không thể mở dữ liệu sau khôi phục');
      fs.rmSync(rollbackPath, { force: true });
    } catch (error) {
      try { this.connection.close(); } catch { /* already closed */ }
      if (fs.existsSync(rollbackPath)) fs.copyFileSync(rollbackPath, this.filePath);
      this.connection = this.open();
      throw error;
    }
  }

  close() {
    if (this.connection.open) this.connection.close();
  }
}

export const schemaVersion = SCHEMA_VERSION;
