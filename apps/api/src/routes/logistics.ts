import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db/prisma.js';
import { optionalGuestUser } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { saveBase64Media } from '../services/storage.js';

export const logisticsRouter = Router();

logisticsRouter.use(optionalGuestUser);

const ScheduleCollectionSchema = z.object({
  itemId: z.string().min(1),
  investigationId: z.string().optional(),
  collectorName: z.string().min(2).max(160),
  pickupLocation: z.string().min(2).max(300),
  scheduledWindow: z.string().min(2).max(120),
});

const SubmitEvidenceSchema = z.object({
  evidenceType: z
    .enum(['PICKUP_PHOTO', 'FACILITY_RECEIPT', 'REPAIR_INVOICE', 'WEIGHT_TICKET'])
    .default('FACILITY_RECEIPT'),
  notes: z.string().min(2).max(1000),
  recoveryOutcome: z.string().min(2).max(120).default('RECOVERED_AND_VERIFIED'),
  media: z
    .object({
      filename: z.string().optional(),
      mimeType: z.string().min(1),
      base64Data: z.string().min(1),
    })
    .optional(),
});

function generatePassportCode(): string {
  const year = new Date().getFullYear();
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `COS-${year}-${suffix}`;
}

logisticsRouter.get('/passports', async (req, res, next) => {
  try {
    const investigationId =
      typeof req.query.investigationId === 'string' ? req.query.investigationId : undefined;

    const passports = await prisma.materialPassport.findMany({
      where: {
        originUserId: req.user!.id,
        ...(investigationId ? { investigationId } : {}),
      },
      include: {
        collectionRequest: true,
        evidences: { orderBy: { createdAt: 'asc' } },
      },
      orderBy: { createdAt: 'desc' },
      take: 30,
    });
    res.json({ passports });
  } catch (err) {
    next(err);
  }
});

logisticsRouter.post('/collections', async (req, res, next) => {
  try {
    const input = ScheduleCollectionSchema.parse(req.body);
    const item = await prisma.item.findUnique({ where: { id: input.itemId } });
    if (!item) {
      throw new AppError(404, 'Item not found');
    }

    const now = new Date().toISOString();
    const collectionRequest = await prisma.collectionRequest.create({
      data: {
        itemId: item.id,
        investigationId: input.investigationId ?? null,
        requesterId: req.user!.id,
        collectorName: input.collectorName.trim(),
        pickupLocation: input.pickupLocation.trim(),
        scheduledWindow: input.scheduledWindow.trim(),
        status: 'SCHEDULED',
      },
    });

    const passport = await prisma.materialPassport.create({
      data: {
        passportCode: generatePassportCode(),
        itemId: item.id,
        investigationId: input.investigationId ?? null,
        collectionRequestId: collectionRequest.id,
        originUserId: req.user!.id,
        compositionJson: (item.materialsJson as object) ?? ['Unknown'],
        conditionHistoryJson: [
          {
            grade: item.conditionGrade ?? 'UNKNOWN',
            recordedAt: now,
            note: 'Initial circular assessment',
          },
        ],
        ownershipChainJson: [
          {
            custodian: req.user!.name,
            role: 'ORIGIN_HOLDER',
            timestamp: now,
          },
          {
            custodian: input.collectorName.trim(),
            role: 'ASSIGNED_COLLECTOR_OR_FACILITY',
            timestamp: now,
          },
        ],
      },
      include: {
        collectionRequest: true,
        evidences: true,
      },
    });

    if (input.investigationId) {
      await prisma.investigation.update({
        where: { id: input.investigationId },
        data: {
          state: 'EXECUTING',
          agentRuns: {
            create: {
              stepName: 'LOGISTICS_PASSPORT_ISSUED',
              status: 'SUCCEEDED',
              inputJson: {
                collectorName: input.collectorName,
                scheduledWindow: input.scheduledWindow,
              },
              outputJson: {
                passportCode: passport.passportCode,
                collectionRequestId: collectionRequest.id,
              },
              durationMs: 1,
            },
          },
        },
      });
    }

    res.status(201).json({ collectionRequest, passport });
  } catch (err) {
    next(err);
  }
});

logisticsRouter.post('/passports/:id/evidence', async (req, res, next) => {
  try {
    const input = SubmitEvidenceSchema.parse(req.body);
    const passport = await prisma.materialPassport.findFirst({
      where: { id: req.params.id, originUserId: req.user!.id },
      include: { collectionRequest: true },
    });

    if (!passport) {
      throw new AppError(404, 'Material Passport not found');
    }

    let fileUrl: string | null = null;
    if (input.media) {
      const saved = await saveBase64Media(input.media);
      fileUrl = saved.url;
    }

    const now = new Date();
    const existingChain = Array.isArray(passport.ownershipChainJson)
      ? (passport.ownershipChainJson as Array<Record<string, unknown>>)
      : [];

    const evidence = await prisma.verificationEvidence.create({
      data: {
        passportId: passport.id,
        uploadedById: req.user!.id,
        evidenceType: input.evidenceType,
        fileUrl,
        notes: input.notes.trim(),
        verified: true,
      },
    });

    if (passport.collectionRequestId) {
      await prisma.collectionRequest.update({
        where: { id: passport.collectionRequestId },
        data: { status: 'VERIFIED' },
      });
    }

    const updatedPassport = await prisma.materialPassport.update({
      where: { id: passport.id },
      data: {
        recoveryOutcome: input.recoveryOutcome,
        verifiedAt: now,
        ownershipChainJson: [
          ...existingChain,
          {
            custodian: passport.collectionRequest?.collectorName ?? 'Verified Facility',
            role: 'VERIFIED_RECOVERY_COMPLETION',
            timestamp: now.toISOString(),
            evidenceType: input.evidenceType,
          },
        ] as unknown as object[],
      },
      include: {
        collectionRequest: true,
        evidences: { orderBy: { createdAt: 'asc' } },
      },
    });

    if (passport.investigationId) {
      await prisma.investigation.update({
        where: { id: passport.investigationId },
        data: {
          state: 'VERIFIED',
          agentRuns: {
            create: {
              stepName: 'VERIFICATION_AGENT',
              status: 'SUCCEEDED',
              inputJson: {
                passportCode: passport.passportCode,
                evidenceType: input.evidenceType,
              },
              outputJson: {
                recoveryOutcome: input.recoveryOutcome,
                verifiedAt: now.toISOString(),
              },
              durationMs: 1,
            },
          },
        },
      });
    }

    res.status(201).json({ evidence, passport: updatedPassport });
  } catch (err) {
    next(err);
  }
});
