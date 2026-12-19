import { Router } from 'express';
import { AGENT_NAME, PLATFORM_NAME } from '@circularos/shared';
import { prisma } from '../db/prisma.js';

export const healthRouter = Router();

healthRouter.get('/', async (_req, res) => {
  let dbStatus: 'connected' | 'disconnected' = 'disconnected';
  try {
    await prisma.$queryRaw`SELECT 1`;
    dbStatus = 'connected';
  } catch {
    dbStatus = 'disconnected';
  }

  res.status(dbStatus === 'connected' ? 200 : 503).json({
    status: dbStatus === 'connected' ? 'ok' : 'degraded',
    platform: PLATFORM_NAME,
    agent: AGENT_NAME,
    db: dbStatus,
    timestamp: new Date().toISOString(),
  });
});
