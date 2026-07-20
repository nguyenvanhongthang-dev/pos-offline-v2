import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('desktop', {
  getPrinters: () => ipcRenderer.invoke('print:get-printers'),
  printSale: (saleId: number, token?: string) => ipcRenderer.invoke('print:sale', { saleId, token }),
  printTest: () => ipcRenderer.invoke('print:test'),
});
