import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import type Database from 'better-sqlite3';

export class AppError extends Error {
  constructor(
    message: string,
    readonly status = 400,
    readonly code = 'BAD_REQUEST',
  ) {
    super(message);
  }
}

export interface UserContext {
  id: number;
  username: string;
  fullName: string;
  roleId: number;
  roleName: string;
  permissions: string[];
}

interface SessionUserRow {
  id: number;
  username: string;
  full_name: string;
  role_id: number;
  role_name: string;
  permissions: string;
  is_active: number;
  expires_at: string;
}

const tokenHash = (token: string) => crypto.createHash('sha256').update(token).digest('hex');

export class AuthService {
  constructor(private readonly getDb: () => Database.Database) {}

  isFirstRun() {
    return (this.getDb().prepare('SELECT COUNT(*) FROM users').pluck().get() as number) === 0;
  }

  setup(input: { username: string; password: string; fullName: string }) {
    const db = this.getDb();
    const create = db.transaction(() => {
      if (!this.isFirstRun()) throw new AppError('Hệ thống đã được thiết lập', 409, 'ALREADY_SETUP');
      const role = db.prepare("SELECT id FROM roles WHERE name='Quản trị viên'").get() as { id: number };
      const passwordHash = bcrypt.hashSync(input.password, 12);
      const result = db.prepare(
        'INSERT INTO users(username,password_hash,full_name,role_id) VALUES(?,?,?,?)',
      ).run(input.username.trim(), passwordHash, input.fullName.trim(), role.id);
      this.audit(Number(result.lastInsertRowid), 'SETUP', 'USER', String(result.lastInsertRowid), null, {
        username: input.username.trim(), fullName: input.fullName.trim(), roleId: role.id,
      });
      return Number(result.lastInsertRowid);
    });
    return create();
  }

  login(username: string, password: string) {
    const db = this.getDb();
    const row = db.prepare(
      `SELECT u.id,u.username,u.full_name,u.role_id,u.password_hash,u.is_active,
              r.name role_name,r.permissions
       FROM users u JOIN roles r ON r.id=u.role_id WHERE u.username=? COLLATE NOCASE`,
    ).get(username.trim()) as (SessionUserRow & { password_hash: string }) | undefined;
    if (!row || !row.is_active || !bcrypt.compareSync(password, row.password_hash)) {
      throw new AppError('Tên đăng nhập hoặc mật khẩu không đúng', 401, 'INVALID_CREDENTIALS');
    }
    const token = crypto.randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString();
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(new Date().toISOString());
    db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)')
      .run(tokenHash(token), row.id, expiresAt);
    this.audit(row.id, 'LOGIN', 'SESSION', null, null, null);
    return { token, expiresAt, user: this.toUser(row) };
  }

  verify(token: string): UserContext {
    const row = this.getDb().prepare(
      `SELECT u.id,u.username,u.full_name,u.role_id,u.is_active,r.name role_name,r.permissions,s.expires_at
       FROM sessions s JOIN users u ON u.id=s.user_id JOIN roles r ON r.id=u.role_id
       WHERE s.token_hash=?`,
    ).get(tokenHash(token)) as SessionUserRow | undefined;
    if (!row || !row.is_active || row.expires_at <= new Date().toISOString()) {
      if (row) this.getDb().prepare('DELETE FROM sessions WHERE token_hash=?').run(tokenHash(token));
      throw new AppError('Phiên đăng nhập đã hết hạn', 401, 'SESSION_EXPIRED');
    }
    return this.toUser(row);
  }

  logout(token: string) {
    this.getDb().prepare('DELETE FROM sessions WHERE token_hash=?').run(tokenHash(token));
  }

  changePassword(userId: number, oldPassword: string, newPassword: string) {
    const row = this.getDb().prepare('SELECT password_hash FROM users WHERE id=?').get(userId) as { password_hash: string };
    if (!bcrypt.compareSync(oldPassword, row.password_hash)) {
      throw new AppError('Mật khẩu hiện tại không đúng', 422, 'WRONG_PASSWORD');
    }
    this.getDb().transaction(() => {
      this.getDb().prepare('UPDATE users SET password_hash=?,updated_at=CURRENT_TIMESTAMP WHERE id=?')
        .run(bcrypt.hashSync(newPassword, 12), userId);
      this.getDb().prepare('DELETE FROM sessions WHERE user_id=?').run(userId);
      this.audit(userId, 'CHANGE_PASSWORD', 'USER', String(userId), null, null);
    })();
  }

  require(user: UserContext, permission: string) {
    if (!user.permissions.includes('*') && !user.permissions.includes(permission)) {
      throw new AppError('Bạn không có quyền thực hiện thao tác này', 403, 'FORBIDDEN');
    }
  }

  audit(
    userId: number | null,
    action: string,
    resourceType: string,
    resourceId: string | null,
    oldData: unknown,
    newData: unknown,
  ) {
    this.getDb().prepare(
      'INSERT INTO audit_logs(user_id,action,resource_type,resource_id,old_data,new_data) VALUES(?,?,?,?,?,?)',
    ).run(userId, action, resourceType, resourceId, oldData == null ? null : JSON.stringify(oldData), newData == null ? null : JSON.stringify(newData));
  }

  private toUser(row: SessionUserRow): UserContext {
    return {
      id: row.id,
      username: row.username,
      fullName: row.full_name,
      roleId: row.role_id,
      roleName: row.role_name,
      permissions: JSON.parse(row.permissions) as string[],
    };
  }
}

export function allocateInteger(total: number, weights: number[]) {
  if (total < 0 || !Number.isInteger(total)) throw new AppError('Khoản phân bổ không hợp lệ');
  const sum = weights.reduce((value, item) => value + item, 0);
  if (sum <= 0) return weights.map(() => 0);
  const raw = weights.map((weight) => total * weight / sum);
  const result = raw.map(Math.floor);
  let remainder = total - result.reduce((value, item) => value + item, 0);
  const order = raw.map((value, index) => ({ index, fraction: value - Math.floor(value) }))
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  for (let i = 0; i < remainder; i += 1) result[order[i % order.length].index] += 1;
  return result;
}

export const normalizeText = (value: string) => value.trim().replace(/\s+/g, ' ');
export const asBoolean = (value: unknown) => Boolean(Number(value));

export function roundMoney(value: number) {
  if (!Number.isFinite(value)) throw new AppError('Số tiền không hợp lệ');
  return Math.round(value);
}
