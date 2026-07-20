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

// electron/main.ts
var import_electron = require("electron");
var import_node_child_process = require("node:child_process");
var import_node_net = __toESM(require("node:net"), 1);
var import_node_path = __toESM(require("node:path"), 1);
var mainWindow = null;
var serverProcess = null;
var baseUrl = "";
function findPort() {
  return new Promise((resolve, reject) => {
    const server = import_node_net.default.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}
async function waitForServer(url) {
  const started = Date.now();
  while (Date.now() - started < 2e4) {
    if (serverProcess?.exitCode != null) throw new Error("M\xE1y ch\u1EE7 n\u1ED9i b\u1ED9 \u0111\xE3 d\u1EEBng");
    try {
      const response = await fetch(`${url}/api/ping`);
      if (response.ok) return;
    } catch {
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("Qu\xE1 th\u1EDDi gian kh\u1EDFi \u0111\u1ED9ng m\xE1y ch\u1EE7 n\u1ED9i b\u1ED9");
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
  const serverPath = import_node_path.default.join(__dirname, "../dist-server/index.cjs");
  const staticPath = import_node_path.default.join(__dirname, "../dist");
  serverProcess = (0, import_node_child_process.fork)(serverPath, [], {
    execPath: process.execPath,
    stdio: "pipe",
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: "1",
      NODE_ENV: "production",
      POS_HOST: "127.0.0.1",
      POS_PORT: String(port),
      POS_DB_PATH: import_node_path.default.join(import_electron.app.getPath("userData"), "pos-v2.sqlite"),
      POS_STATIC_PATH: staticPath
    }
  });
  serverProcess.stdout?.on("data", (data) => console.log(String(data).trim()));
  serverProcess.stderr?.on("data", (data) => console.error(String(data).trim()));
  await waitForServer(baseUrl);
}
function createWindow() {
  mainWindow = new import_electron.BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    show: false,
    backgroundColor: "#f3f6fb",
    webPreferences: {
      preload: import_node_path.default.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  mainWindow.setMenuBarVisibility(false);
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith(baseUrl)) event.preventDefault();
  });
  mainWindow.once("ready-to-show", () => mainWindow?.show());
  void mainWindow.loadURL(baseUrl);
}
var escapeHtml = (value) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
var money = (value) => new Intl.NumberFormat("vi-VN").format(Number(value || 0));
function receiptHtml(document, settings) {
  const items = document.items ?? [];
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    body{font-family:Arial,sans-serif;width:72mm;margin:0 auto;padding:3mm;color:#111;font-size:12px}
    h2,p{text-align:center;margin:3px 0}.row{display:flex;justify-content:space-between;gap:8px}
    table{width:100%;border-collapse:collapse;margin:8px 0}td,th{padding:4px 0;border-bottom:1px dashed #aaa;text-align:right}
    td:first-child,th:first-child{text-align:left}.total{font-size:16px;font-weight:bold;margin-top:8px}
  </style></head><body>
    <h2>${escapeHtml(settings.storeName || "C\u1EEDa h\xE0ng")}</h2>
    <p>${escapeHtml(settings.storeAddress)}</p><p>${escapeHtml(settings.storePhone)}</p>
    <hr><div class="row"><span>H\xF3a \u0111\u01A1n</span><b>${escapeHtml(document.code)}</b></div>
    <div class="row"><span>Ng\xE0y</span><span>${escapeHtml(document.completed_at || document.created_at)}</span></div>
    <table><thead><tr><th>S\u1EA3n ph\u1EA9m</th><th>SL</th><th>Th\xE0nh ti\u1EC1n</th></tr></thead><tbody>
      ${items.map((item) => `<tr><td>${escapeHtml(item.product_name)}</td><td>${escapeHtml(item.quantity)}</td><td>${money(item.net_total)}</td></tr>`).join("")}
    </tbody></table>
    <div class="row total"><span>Thanh to\xE1n</span><span>${money(document.final_amount)} \u20AB</span></div>
    <p style="margin-top:14px">${escapeHtml(settings.receiptFooter || "C\u1EA3m \u01A1n qu\xFD kh\xE1ch!")}</p>
  </body></html>`;
}
async function printHtml(html) {
  const printWindow = new import_electron.BrowserWindow({ show: false, webPreferences: { sandbox: true } });
  try {
    await printWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    await new Promise((resolve, reject) => {
      printWindow.webContents.print({ silent: false, printBackground: true }, (success, reason) => success ? resolve() : reject(new Error(reason)));
    });
  } finally {
    printWindow.destroy();
  }
}
function registerIpc() {
  import_electron.ipcMain.handle("print:get-printers", async () => {
    if (!mainWindow) return [];
    return (await mainWindow.webContents.getPrintersAsync()).map((printer) => ({ name: printer.name }));
  });
  import_electron.ipcMain.handle("print:sale", async (_event, input) => {
    try {
      if (!Number.isInteger(input.saleId) || input.saleId <= 0 || !input.token) throw new Error("Y\xEAu c\u1EA7u in kh\xF4ng h\u1EE3p l\u1EC7");
      const headers = { Authorization: `Bearer ${input.token}` };
      const [saleResponse, settingsResponse] = await Promise.all([
        fetch(`${baseUrl}/api/sales/${input.saleId}`, { headers }),
        fetch(`${baseUrl}/api/settings`, { headers })
      ]);
      if (!saleResponse.ok || !settingsResponse.ok) throw new Error("Kh\xF4ng t\u1EA3i \u0111\u01B0\u1EE3c d\u1EEF li\u1EC7u h\xF3a \u0111\u01A1n");
      const salePayload = await saleResponse.json();
      const settingsPayload = await settingsResponse.json();
      await printHtml(receiptHtml(salePayload.data, settingsPayload.data));
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : "Kh\xF4ng th\u1EC3 in" };
    }
  });
  import_electron.ipcMain.handle("print:test", async () => {
    try {
      await printHtml('<html><body style="font-family:Arial;text-align:center"><h2>POS Offline</h2><p>In th\u1EED th\xE0nh c\xF4ng</p></body></html>');
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : "Kh\xF4ng th\u1EC3 in" };
    }
  });
}
import_electron.app.whenReady().then(async () => {
  try {
    registerIpc();
    await startServer();
    createWindow();
  } catch (error) {
    const message = error instanceof Error ? error.message : "Kh\xF4ng th\u1EC3 kh\u1EDFi \u0111\u1ED9ng \u1EE9ng d\u1EE5ng";
    console.error(message);
    import_electron.app.exit(1);
  }
});
import_electron.app.on("activate", () => {
  if (import_electron.BrowserWindow.getAllWindows().length === 0 && baseUrl) createWindow();
});
import_electron.app.on("window-all-closed", () => {
  if (process.platform !== "darwin") import_electron.app.quit();
});
import_electron.app.on("before-quit", () => {
  serverProcess?.kill();
  serverProcess = null;
});
