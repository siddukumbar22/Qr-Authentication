import fs from 'node:fs';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import { BACKEND_DIR, getSettings } from './config/env.js';
import adminRoutes from './routes/adminRoutes.js';
import authRoutes from './routes/authRoutes.js';
import userRoutes from './routes/userRoutes.js';

export function createApp() {
  const settings = getSettings();
  const app = express();

  app.set('trust proxy', 1);

  const allowedOrigins = new Set(settings.corsOriginList);
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || allowedOrigins.has(origin)) {
          return callback(null, true);
        }
        return callback(null, false);
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'X-CSRF-Token', 'X-Pending-Transaction'],
    }),
  );

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
    next();
  });

  app.use(express.json({ limit: '256kb' }));
  app.use(cookieParser());

  app.get('/api/health', (_req, res) => {
    res.status(200).json({ status: 'ok', service: settings.APP_NAME });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/user', userRoutes);
  app.use('/api/admin', adminRoutes);

  app.use('/api', (_req, res) => {
    res.status(404).json({ detail: 'Endpoint not found.' });
  });

  const frontendDistDir = path.resolve(BACKEND_DIR, '..', 'frontend', 'dist');
  const frontendIndexFile = path.join(frontendDistDir, 'index.html');
  if (settings.APP_ENV.toLowerCase() !== 'test' && fs.existsSync(frontendIndexFile)) {
    app.use(express.static(frontendDistDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api')) {
        return next();
      }
      return res.sendFile(frontendIndexFile);
    });
  }

  app.use((_req, res) => {
    res.status(404).json({ detail: 'Endpoint not found.' });
  });

  app.use((err, _req, res, _next) => {
    if (err?.type === 'entity.parse.failed') {
      return res.status(400).json({ detail: 'Invalid JSON request body.' });
    }
    console.error('[ServerError]', err);
    return res.status(500).json({ detail: 'Internal server error.' });
  });

  return app;
}
