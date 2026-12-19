import { Router } from 'express';
import { AGENT_NAME } from '@circularos/shared';
import { prisma } from '../db/prisma.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export const workspaceRouter = Router();

workspaceRouter.use(requireAuth);

workspaceRouter.get('/overview', async (req, res, next) => {
  try {
    const userId = req.user!.id;
    const [itemCount, investigationCount, pendingApprovals] = await Promise.all([
      prisma.item.count({ where: { userId } }),
      prisma.investigation.count({ where: { userId } }),
      prisma.approvalRequest.count({ where: { userId, status: 'PENDING' } }),
    ]);

    res.json({
      agent: AGENT_NAME,
      role: req.user!.role,
      metrics: {
        itemsTracked: itemCount,
        investigationsRun: investigationCount,
        pendingApprovals,
      },
    });
  } catch (err) {
    next(err);
  }
});

workspaceRouter.get('/business', requireRole('BUSINESS'), (_req, res) => {
  res.json({ module: 'business', status: 'ready', agent: AGENT_NAME });
});

workspaceRouter.get('/collector', requireRole('COLLECTOR'), (_req, res) => {
  res.json({ module: 'collector', status: 'ready', agent: AGENT_NAME });
});

workspaceRouter.get('/municipal', requireRole('MUNICIPAL'), (_req, res) => {
  res.json({ module: 'municipal', status: 'ready', agent: AGENT_NAME });
});

workspaceRouter.get('/researcher', requireRole('RESEARCHER'), (_req, res) => {
  res.json({ module: 'researcher', status: 'ready', agent: AGENT_NAME });
});
