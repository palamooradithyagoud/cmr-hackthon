import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { env } from './config/env.js';
import { errorHandler } from './middleware/errorHandler.js';
import { healthRouter } from './routes/health.js';
import { authRouter } from './routes/auth.js';
import { workspaceRouter } from './routes/workspace.js';
import { investigationsRouter } from './routes/investigations.js';
import { marketplaceRouter } from './routes/marketplace.js';
import { logisticsRouter } from './routes/logistics.js';
import { neighbourhoodRouter } from './routes/neighbourhood.js';

export function createApp() {
  const app = express();

  app.use(helmet());
  app.use(cors({ origin: env.CORS_ORIGIN, credentials: true }));
  app.use(express.json({ limit: '25mb' }));
  if (env.NODE_ENV !== 'test') {
    app.use(morgan('dev'));
  }

  app.use('/api/uploads', express.static(path.resolve(env.UPLOAD_DIR)));
  app.use('/api/health', healthRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/workspace', workspaceRouter);
  app.use('/api/investigations', investigationsRouter);
  app.use('/api/marketplace', marketplaceRouter);
  app.use('/api/logistics', logisticsRouter);
  app.use('/api/neighbourhood', neighbourhoodRouter);

  if (env.NODE_ENV === 'production') {
    const __dirname = path.dirname(fileURLToPath(import.meta.url));
    const webDistDir = path.resolve(__dirname, '../../web/dist');
    if (fs.existsSync(webDistDir)) {
      app.use(express.static(webDistDir));
      app.get(/^(?!\/api).*/, (_req, res) => {
        res.sendFile(path.join(webDistDir, 'index.html'));
      });
    }
  }

  app.use((_req, res) => {
    res.status(404).json({ error: 'Route not found' });
  });

  app.use(errorHandler);

  return app;
}
