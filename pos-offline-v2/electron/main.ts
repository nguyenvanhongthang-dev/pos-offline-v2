import { app, BrowserWindow, ipcMain } from 'electron';
import { fork, type ChildProcess } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

let mainWindow: BrowserWindow | null = null;
let serverProcess: ChildProcess | null = null;
let baseUrl = '';

function findPort() {
  return new Promise<number>((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

async function waitForServer(url: string) {
  const started = Date.now();
  while (Date.now() - started < 20_000) {
    if (serverProcess?.exitCode != null) throw new Error('Máy chủ nội bộ đã dừng');
    try {
      const response = await fetch(`${url}/api/ping`);
      if (response.ok) return;
    } catch { /* server is starting */ }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('Quá thời gian khởi động máy chủ nội bộ');
}

async function startServer() {
  const external = process.env.POS_DEV_SERVER_URL;
  if (external) {
    baseUrl = external;
    await waitForServer(baseUrl);
    return;
  }
  const port = await findPort();
  baseUrl = `http://127.0.0.1:${port}`;
  const serverPath = path.join(__dirname, '../dist-server/index.cjs');
  const staticPath = path.join(__dirname, '../dist');
  serverProcess = fork(serverPath, [], {
    execPath: process.execPath,
    stdio: 'pipe',
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      NODE_ENV: 'production',
      POS_HOST: '127.0.0.1',
      POS_PORT: String(port),
      POS_DB_PATH: path.join(app.getPath('userData'), 'pos-v2.sqlite'),
      POS_STATIC_PATH: staticPath,
    },
  });
  serverProcess.stdout?.on('data', (data) => console.log(String(data).trim()));
  serverProcess.stderr?.on('data', (data) => console.error(String(data).trim()));
  await waitForServer(baseUrl);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    show: false,
    backgroundColor: '#f3f6fb',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  mainWindow.setMenuBarVisibility(false);
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(baseUrl)) event.preventDefault();
  });
  mainWindow.once('ready-to-show', () => mainWindow?.show());
  void mainWindow.loadURL(baseUrl);
}

const escapeHtml = (value: unknown) => String(value ?? '')
  .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;').replaceAll("'", '&#039;');

const money = (value: unknown) => new Intl.NumberFormat('vi-VN').format(Number(value || 0));

function receiptHtml(document: Record<string, unknown>, settings: Record<string, unknown>) {
  const items = (document.items ?? []) as Array<Record<string, unknown>>;
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    body{font-family:Arial,sans-serif;width:72mm;margin:0 auto;padding:3mm;color:#111;font-size:12px}
    h2,p{text-align:center;margin:3px 0}.row{display:flex;justify-content:space-between;gap:8px}
    table{width:100%;border-collapse:collapse;margin:8px 0}td,th{padding:4px 0;border-bottom:1px dashed #aaa;text-align:right}
    td:first-child,th:first-child{text-align:left}.total{font-size:16px;font-weight:bold;margin-top:8px}
  </style></head><body>
    <h2>${escapeHtml(settings.storeName || 'Cửa hàng')}</h2>
    <p>${escapeHtml(settings.storeAddress)}</p><p>${escapeHtml(settings.storePhone)}</p>
    <hr><div class="row"><span>Hóa đơn</span><b>${escapeHtml(document.code)}</b></div>
    <div class="row"><span>Ngày</span><span>${escapeHtml(document.completed_at || document.created_at)}</span></div>
    <table><thead><tr><th>Sản phẩm</th><th>SL</th><th>Thành tiền</th></tr></thead><tbody>
      ${items.map((item) => `<tr><td>${escapeHtml(item.product_name)}</td><td>${escapeHtml(item.quantity)}</td><td>${money(item.net_total)}</td></tr>`).join('')}
    </tbody></table>
    <div class="row total"><span>Thanh toán</span><span>${money(document.final_amount)} ₫</span></div>
    <p style="margin-top:14px">${escapeHtml(settings.receiptFooter || 'Cảm ơn quý khách!')}</p>
  </body></html>`;
}

async function printHtml(html: string) {
  const printWindow = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
  try {
    await printWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    await new Promise<void>((resolve, reject) => {
      printWindow.webContents.print({ silent: false, printBackground: true }, (success, reason) => success ? resolve() : reject(new Error(reason)));
    });
  } finally { printWindow.destroy(); }
}

function registerIpc() {
  ipcMain.handle('print:get-printers', async () => {
    if (!mainWindow) return [];
    return (await mainWindow.webContents.getPrintersAsync()).map((printer) => ({ name: printer.name }));
  });
  ipcMain.handle('print:sale', async (_event, input: { saleId: number; token?: string }) => {
    try {
      if (!Number.isInteger(input.saleId) || input.saleId <= 0 || !input.token) throw new Error('Yêu cầu in không hợp lệ');
      const headers = { Authorization: `Bearer ${input.token}` };
      const [saleResponse, settingsResponse] = await Promise.all([
        fetch(`${baseUrl}/api/sales/${input.saleId}`, { headers }),
        fetch(`${baseUrl}/api/settings`, { headers }),
      ]);
      if (!saleResponse.ok || !settingsResponse.ok) throw new Error('Không tải được dữ liệu hóa đơn');
      const salePayload = await saleResponse.json() as { data: Record<string, unknown> };
      const settingsPayload = await settingsResponse.json() as { data: Record<string, unknown> };
      await printHtml(receiptHtml(salePayload.data, settingsPayload.data));
      return { ok: true };
    } catch (error) { return { ok: false, error: error instanceof Error ? error.message : 'Không thể in' }; }
  });
  ipcMain.handle('print:test', async () => {
    try { await printHtml('<html><body style="font-family:Arial;text-align:center"><h2>POS Offline</h2><p>In thử thành công</p></body></html>'); return { ok: true }; }
    catch (error) { return { ok: false, error: error instanceof Error ? error.message : 'Không thể in' }; }
  });
}

app.whenReady().then(async () => {
  try {
    registerIpc();
    await startServer();
    createWindow();
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Không thể khởi động ứng dụng';
    console.error(message);
    app.exit(1);
  }
});

app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0 && baseUrl) createWindow(); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('before-quit', () => { serverProcess?.kill(); serverProcess = null; });
