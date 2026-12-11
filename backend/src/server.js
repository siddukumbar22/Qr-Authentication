import { createApp } from './app.js';
import { getSettings } from './config/env.js';
import { closeDb } from './db/index.js';
import { ensureSchema } from './db/schema.js';

async function startServer() {
  const settings = getSettings();
  await ensureSchema();

  const app = createApp();
  const server = app.listen(settings.PORT, '0.0.0.0', () => {
    console.info(
      `${settings.APP_NAME} REST API listening on http://localhost:${settings.PORT} (${settings.APP_ENV})`,
    );
  });

  server.on('error', (err) => {
    if (err?.code === 'EADDRINUSE') {
      console.error(
        `Port ${settings.PORT} is already in use. Stop the existing process on port ${settings.PORT} or set PORT in backend/.env.`,
      );
      process.exit(1);
    }
    console.error('Server error:', err);
    process.exit(1);
  });

  const shutdown = async (signal) => {
    console.info(`Received ${signal}, shutting down gracefully...`);
    server.close(async () => {
      await closeDb();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

startServer().catch((err) => {
  console.error('Failed to start backend server:', err);
  process.exit(1);
});
