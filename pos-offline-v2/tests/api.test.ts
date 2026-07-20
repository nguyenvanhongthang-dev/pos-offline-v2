import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../server/app.js';
import { DatabaseManager } from '../server/db.js';

describe('HTTP API contract', () => {
  let directory: string;
  let manager: DatabaseManager;
  let server: Server;
  let baseUrl: string;

  beforeEach(async () => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-v2-api-'));
    manager = new DatabaseManager(path.join(directory, 'test.sqlite'));
    server = createApp(manager).listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const address = server.address();
    baseUrl = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    manager.close(); fs.rmSync(directory, { recursive: true, force: true });
  });

  const json = (url: string, init?: RequestInit) => fetch(`${baseUrl}${url}`, {
    ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
  });

  it('supports first-run setup, login, auth and JSON 404', async () => {
    let response = await json('/api/auth/first-run');
    expect((await response.json()).data).toBe(true);
    response = await json('/api/auth/setup', { method: 'POST', body: JSON.stringify({ username: 'admin', password: 'Password123', fullName: 'Admin' }) });
    expect(response.status).toBe(201);
    response = await json('/api/auth/login', { method: 'POST', body: JSON.stringify({ username: 'admin', password: 'Password123' }) });
    const login = await response.json() as { data: { token: string } };
    response = await json('/api/auth/me', { headers: { Authorization: `Bearer ${login.data.token}` } });
    expect(response.status).toBe(200);
    response = await json('/api/does-not-exist', { headers: { Authorization: `Bearer ${login.data.token}` } });
    expect(response.status).toBe(404);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect((await response.json()).error.code).toBe('NOT_FOUND');
  });

  it('returns 422 for invalid request bodies and 401 without a token', async () => {
    let response = await json('/api/products');
    expect(response.status).toBe(401);
    response = await json('/api/auth/setup', { method: 'POST', body: JSON.stringify({ username: 'x', password: '1', fullName: '' }) });
    expect(response.status).toBe(422);
  });

  it('enforces permissions on backend routes, not only in the menu', async () => {
    await json('/api/auth/setup', { method: 'POST', body: JSON.stringify({ username: 'admin', password: 'Password123', fullName: 'Admin' }) });
    let response = await json('/api/auth/login', { method: 'POST', body: JSON.stringify({ username: 'admin', password: 'Password123' }) });
    const admin = await response.json() as { data: { token: string } };
    response = await json('/api/roles', { headers: { Authorization: `Bearer ${admin.data.token}` } });
    const roles = (await response.json() as { data: Array<{ id: number; name: string }> }).data;
    const cashierRole = roles.find((role) => role.name === 'Thu ngân')!;
    response = await json('/api/users', {
      method: 'POST', headers: { Authorization: `Bearer ${admin.data.token}` },
      body: JSON.stringify({ username: 'cashier', password: 'Password123', fullName: 'Thu ngân', roleId: cashierRole.id }),
    });
    expect(response.status).toBe(201);
    response = await json('/api/auth/login', { method: 'POST', body: JSON.stringify({ username: 'cashier', password: 'Password123' }) });
    const cashier = await response.json() as { data: { token: string } };
    response = await json('/api/purchases', { headers: { Authorization: `Bearer ${cashier.data.token}` } });
    expect(response.status).toBe(403);
    response = await json('/api/products', { headers: { Authorization: `Bearer ${cashier.data.token}` } });
    expect(response.status).toBe(200);
  });
});
