/// <reference types="vite/client" />

interface DesktopApi {
  printSale: (saleId: number, token?: string) => Promise<{ ok: boolean; error?: string }>;
  printTest: () => Promise<{ ok: boolean; error?: string }>;
  getPrinters: () => Promise<Array<{ name: string; isDefault?: boolean }>>;
}

interface Window {
  desktop?: DesktopApi;
}
