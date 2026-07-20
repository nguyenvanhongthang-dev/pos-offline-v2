import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { createApp } from './app.js';
import { DatabaseManager } from './db.js';

async function main() {
  const host = process.env.POS_HOST || '127.0.0.1';
  const port = Number(process.env.POS_PORT || 3000);
  const root = path.resolve(process.env.POS_PROJECT_ROOT || process.cwd());
  const dbPath = process.env.POS_DB_PATH || path.join(root, 'data', 'pos-v2.sqlite');
  const manager = new DatabaseManager(dbPath);
  const app = createApp(manager);
  const production = process.env.NODE_ENV === 'production';

  if (production) {
    const staticPath = process.env.POS_STATIC_PATH || path.join(root, 'dist');
    app.use(express.static(staticPath, { index: false }));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api')) return next();
      return res.sendFile(path.join(staticPath, 'index.html'));
    });
  } else {
    const vite = await createViteServer({ root, server: { middlewareMode: true }, appType: 'spa' });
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
    setTimeout(() => process.exit(1), 5000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
