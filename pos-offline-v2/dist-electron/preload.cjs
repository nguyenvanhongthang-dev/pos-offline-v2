"use strict";

// electron/preload.ts
var import_electron = require("electron");
import_electron.contextBridge.exposeInMainWorld("desktop", {
  getPrinters: () => import_electron.ipcRenderer.invoke("print:get-printers"),
  printSale: (saleId, token) => import_electron.ipcRenderer.invoke("print:sale", { saleId, token }),
  printTest: () => import_electron.ipcRenderer.invoke("print:test")
});
