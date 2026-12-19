import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db/prisma.js';
import { optionalGuestUser } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { ensureSeedStakeholders, haversineKm } from '../services/stakeholderMatcher.js';

export const neighbourhoodRouter = Router();

neighbourhoodRouter.use(optionalGuestUser);

const CreateIssueSchema = z.object({
  issueType: z.enum(['DUMPING', 'OVERFLOW', 'HAZARD', 'UNCOLLECTED']).default('DUMPING'),
  description: z.string().min(4).max(1000),
  locationLabel: z.string().min(2).max(160),
  lat: z.coerce.number().min(-90).max(90).default(17.4485),
  lng: z.coerce.number().min(-180).max(180).default(78.3908),
});

const CreateDemandSchema = z.object({
  businessName: z.string().min(2).max(160),
  materialCategory: z.string().min(2).max(100),
  quantityNeededKg: z.coerce.number().positive(),
  maxPricePerKg: z.coerce.number().min(0).default(0),
  locationLabel: z.string().min(2).max(160),
  lat: z.coerce.number().min(-90).max(90).default(17.4485),
  lng: z.coerce.number().min(-180).max(180).default(78.3908),
});

async function ensureSeedNeighbourhoodData() {
  const [issueCount, demandCount] = await Promise.all([
    prisma.civicIssue.count(),
    prisma.businessDemand.count(),
  ]);

  if (issueCount === 0) {
    await prisma.civicIssue.createMany({
      data: [
        {
          reporterId: 'system-seed',
          issueType: 'DUMPING',
          description: 'Recurring construction & packaging waste pile near Nala road corner',
          locationLabel: 'Madhapur Sector 2',
          lat: 17.449,
          lng: 78.391,
          status: 'OPEN',
        },
        {
          reporterId: 'system-seed',
          issueType: 'HAZARD',
          description: 'Discarded fluorescent tubes and small batteries beside transformer',
          locationLabel: 'Kukatpally Phase 3',
          lat: 17.495,
          lng: 78.4,
          status: 'OPEN',
        },
      ],
    });
  }

  if (demandCount === 0) {
    await prisma.businessDemand.createMany({
      data: [
        {
          businessName: 'Deccan Pulp & Packaging Mill',
          materialCategory: 'Corrugated Cardboard & Kraft Paper',
          quantityNeededKg: 1200,
          maxPricePerKg: 0.25,
          locationLabel: 'Jeedimetla Industrial Area',
          lat: 17.5162,
          lng: 78.4451,
          active: true,
        },
        {
          businessName: 'Hyderabad ReCraft Timber Works',
          materialCategory: 'Reclaimed Teak & Hardwood',
          quantityNeededKg: 400,
          maxPricePerKg: 1.4,
          locationLabel: 'Jubilee Hills',
          lat: 17.4326,
          lng: 78.4071,
          active: true,
        },
      ],
    });
  }
}

export function clusterHotspots<
  T extends { id: string; locationLabel: string; lat: number; lng: number; issueType: string; status: string },
>(issues: T[]) {
  const openIssues = issues.filter((i) => i.status !== 'RESOLVED');
  const clusters: Array<{
    clusterId: string;
    locationLabel: string;
    lat: number;
    lng: number;
    issueCount: number;
    issueTypes: string[];
  }> = [];

  for (const issue of openIssues) {
    const existing = clusters.find((c) => haversineKm(c.lat, c.lng, issue.lat, issue.lng) <= 2.5);
    if (existing) {
      existing.issueCount += 1;
      if (!existing.issueTypes.includes(issue.issueType)) {
        existing.issueTypes.push(issue.issueType);
      }
    } else {
      clusters.push({
        clusterId: `HS-${clusters.length + 1}`,
        locationLabel: issue.locationLabel,
        lat: issue.lat,
        lng: issue.lng,
        issueCount: 1,
        issueTypes: [issue.issueType],
      });
    }
  }

  return clusters.sort((a, b) => b.issueCount - a.issueCount);
}

neighbourhoodRouter.get('/pulse', async (_req, res, next) => {
  try {
    await ensureSeedNeighbourhoodData();
    await ensureSeedStakeholders();

    const [issues, demands, stakeholders, totalInvestigations, verifiedPassports] = await Promise.all([
      prisma.civicIssue.findMany({ orderBy: { createdAt: 'desc' }, take: 30 }),
      prisma.businessDemand.findMany({ where: { active: true }, orderBy: { createdAt: 'desc' }, take: 20 }),
      prisma.stakeholderProfile.findMany({ take: 30 }),
      prisma.investigation.count(),
      prisma.materialPassport.count({ where: { verifiedAt: { not: null } } }),
    ]);

    const hotspots = clusterHotspots(issues);

    res.json({
      indicators: {
        totalInvestigations,
        verifiedRecoveries: verifiedPassports,
        openCivicIssues: issues.filter((i) => i.status !== 'RESOLVED').length,
        activeHotspots: hotspots.length,
        activeBusinessDemands: demands.length,
      },
      hotspots,
      issues,
      demands,
      stakeholders,
    });
  } catch (err) {
    next(err);
  }
});

neighbourhoodRouter.post('/issues', async (req, res, next) => {
  try {
    const input = CreateIssueSchema.parse(req.body);
    const issue = await prisma.civicIssue.create({
      data: {
        reporterId: req.user!.id,
        issueType: input.issueType,
        description: input.description.trim(),
        locationLabel: input.locationLabel.trim(),
        lat: input.lat,
        lng: input.lng,
        status: 'OPEN',
      },
    });
    res.status(201).json({ issue });
  } catch (err) {
    next(err);
  }
});

neighbourhoodRouter.patch('/issues/:id/resolve', async (req, res, next) => {
  try {
    const existing = await prisma.civicIssue.findUnique({ where: { id: req.params.id } });
    if (!existing) {
      throw new AppError(404, 'Civic issue not found');
    }
    const issue = await prisma.civicIssue.update({
      where: { id: existing.id },
      data: { status: 'RESOLVED' },
    });
    res.json({ issue });
  } catch (err) {
    next(err);
  }
});

neighbourhoodRouter.post('/demands', async (req, res, next) => {
  try {
    const input = CreateDemandSchema.parse(req.body);
    const demand = await prisma.businessDemand.create({
      data: {
        businessName: input.businessName.trim(),
        materialCategory: input.materialCategory.trim(),
        quantityNeededKg: input.quantityNeededKg,
        maxPricePerKg: input.maxPricePerKg,
        locationLabel: input.locationLabel.trim(),
        lat: input.lat,
        lng: input.lng,
        active: true,
      },
    });
    res.status(201).json({ demand });
  } catch (err) {
    next(err);
  }
});
