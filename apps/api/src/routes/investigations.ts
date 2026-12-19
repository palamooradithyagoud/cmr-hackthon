import fs from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import { z } from 'zod';
import {
  ClarifyAnswersSchema,
  type MultimodalAnalysis,
  type ResearchReport,
} from '@circularos/shared';
import { prisma } from '../db/prisma.js';
import { requireAuth, optionalGuestUser } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { env } from '../config/env.js';
import { saveBase64Media, type SavedMediaFile } from '../services/storage.js';
import { analyzeResourceMultimodal, transcribeAudio } from '../services/multimodal.js';
import { runMultiAgentPipeline } from '../services/orchestrator.js';

export const investigationsRouter = Router();

investigationsRouter.use(optionalGuestUser);

const CreateInvestigationSchema = z.object({
  title: z.string().max(160).optional(),
  description: z.string().max(4000).optional(),
  quantity: z.coerce.number().int().min(1).max(10000).default(1),
  media: z
    .array(
      z.object({
        filename: z.string().max(255).optional(),
        mimeType: z.string().min(1),
        base64Data: z.string().min(1),
      })
    )
    .max(5)
    .default([]),
});

investigationsRouter.get('/', async (req, res, next) => {
  try {
    const investigations = await prisma.investigation.findMany({
      where: { userId: req.user!.id },
      include: { item: true },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    res.json({ investigations });
  } catch (err) {
    next(err);
  }
});

investigationsRouter.get('/:id', async (req, res, next) => {
  try {
    const investigation = await prisma.investigation.findFirst({
      where: { id: req.params.id, userId: req.user!.id },
      include: {
        item: true,
        agentRuns: { orderBy: { createdAt: 'asc' } },
        approvals: { orderBy: { createdAt: 'desc' } },
      },
    });
    if (!investigation) {
      throw new AppError(404, 'Investigation not found');
    }
    res.json({ investigation });
  } catch (err) {
    next(err);
  }
});

investigationsRouter.post('/', async (req, res, next) => {
  try {
    const input = CreateInvestigationSchema.parse(req.body);
    if (!input.description?.trim() && input.media.length === 0) {
      throw new AppError(400, 'Please provide a photo, voice recording, or text description.');
    }

    const savedFiles: SavedMediaFile[] = [];
    for (const m of input.media) {
      savedFiles.push(await saveBase64Media(m));
    }

    const images = savedFiles
      .filter((f) => f.mimeType.startsWith('image/'))
      .map((f) => ({ mimeType: f.mimeType, base64: f.base64 }));

    const audioFiles = savedFiles.filter((f) => f.mimeType.startsWith('audio/'));
    const transcripts: string[] = [];
    for (const audio of audioFiles) {
      const tr = await transcribeAudio({ base64: audio.base64, mimeType: audio.mimeType });
      transcripts.push(tr.transcript);
    }
    const combinedTranscript = transcripts.join(' ').trim() || undefined;

    const result = await analyzeResourceMultimodal({
      title: input.title?.trim() || undefined,
      description: input.description?.trim() || undefined,
      transcript: combinedTranscript,
      images,
    });

    const primaryObj = result.analysis.objects[0];
    const derivedTitle = input.title?.trim() || primaryObj?.name || 'Scanned Resource';
    const pipeline = await runMultiAgentPipeline(result.analysis, derivedTitle);

    const item = await prisma.item.create({
      data: {
        userId: req.user!.id,
        title: derivedTitle,
        category: primaryObj?.category ?? 'General',
        materialsJson: result.analysis.primaryMaterials,
        conditionGrade: result.analysis.conditionGrade,
        quantity: input.quantity || primaryObj?.estimatedQuantity || 1,
        hazardsJson: result.analysis.hazardFlags,
        mediaUrls: savedFiles.map((f) => f.url),
      },
    });

    const nextState =
      result.analysis.clarifyingQuestions.length > 0 ? 'CLARIFYING' : 'AWAITING_APPROVAL';

    const investigation = await prisma.investigation.create({
      data: {
        itemId: item.id,
        userId: req.user!.id,
        state: nextState,
        visionFactsJson: {
          summary: result.analysis.summary,
          objects: result.analysis.objects,
          primaryMaterials: result.analysis.primaryMaterials,
          conditionGrade: result.analysis.conditionGrade,
          conditionRationale: result.analysis.conditionRationale,
          detectedFacts: result.analysis.detectedFacts,
          hazardFlags: result.analysis.hazardFlags,
          safetyNotice: result.analysis.safetyNotice,
          transcript: combinedTranscript ?? null,
          safetyAssessment: pipeline.safetyAssessment,
          researchReport: pipeline.researchReport,
          matchedStakeholders: pipeline.matchedStakeholders as unknown as object[],
          proposedActions: pipeline.proposedActions,
        },
        assumptionsJson: result.analysis.assumptionsAndEstimates,
        clarifyingQuestions: result.analysis.clarifyingQuestions,
        decisionRankingJson: pipeline.decisionRanking as unknown as object,
        recommendedPathway: pipeline.decisionRanking.recommendedPathway,
        confidenceScore: result.analysis.overallConfidence,
        agentRuns: {
          create: [
            {
              stepName: 'VISION_INTAKE_AGENT',
              status: 'SUCCEEDED',
              inputJson: {
                hasDescription: Boolean(input.description),
                imageCount: images.length,
                audioCount: audioFiles.length,
              },
              outputJson: {
                provider: result.provider,
                conditionGrade: result.analysis.conditionGrade,
                objectCount: result.analysis.objects.length,
                confidence: result.analysis.overallConfidence,
              },
              durationMs: result.durationMs,
            },
            ...pipeline.agentSteps.map((s) => ({
              stepName: s.stepName,
              status: s.status,
              inputJson: s.inputJson as object,
              outputJson: s.outputJson as object,
              ...(s.citationsJson ? { citationsJson: s.citationsJson as object } : {}),
              durationMs: s.durationMs,
            })),
          ],
        },
      },
      include: {
        item: true,
        agentRuns: { orderBy: { createdAt: 'asc' } },
        approvals: { orderBy: { createdAt: 'desc' } },
      },
    });

    res.status(201).json({ investigation });
  } catch (err) {
    next(err);
  }
});

investigationsRouter.post('/:id/clarify', async (req, res, next) => {
  try {
    const input = ClarifyAnswersSchema.parse(req.body);
    const existing = await prisma.investigation.findFirst({
      where: { id: req.params.id, userId: req.user!.id },
      include: { item: true },
    });

    if (!existing) {
      throw new AppError(404, 'Investigation not found');
    }

    const facts = (existing.visionFactsJson ?? {}) as Record<string, unknown>;
    const previousAnalysis: MultimodalAnalysis = {
      summary: String(facts.summary ?? existing.item.title),
      objects: (facts.objects as MultimodalAnalysis['objects']) ?? [
        {
          name: existing.item.title,
          category: existing.item.category ?? 'General',
          estimatedQuantity: existing.item.quantity,
          materials: (existing.item.materialsJson as string[]) ?? ['Unknown'],
          visibleDamage: [],
          confidence: existing.confidenceScore ?? 0.6,
        },
      ],
      primaryMaterials: (facts.primaryMaterials as string[]) ?? ['Unknown'],
      conditionGrade: (facts.conditionGrade as MultimodalAnalysis['conditionGrade']) ?? 'UNKNOWN',
      conditionRationale: String(facts.conditionRationale ?? 'Initial assessment'),
      detectedFacts: (facts.detectedFacts as string[]) ?? ['User-submitted item'],
      assumptionsAndEstimates: (existing.assumptionsJson as string[]) ?? [],
      hazardFlags: (facts.hazardFlags as MultimodalAnalysis['hazardFlags']) ?? ['NONE'],
      safetyNotice: (facts.safetyNotice as string | null) ?? null,
      clarifyingQuestions: (existing.clarifyingQuestions as string[]) ?? [],
      overallConfidence: existing.confidenceScore ?? 0.6,
    };

    // Reload saved image(s) if available so Chitti keeps visual context
    const images: Array<{ mimeType: string; base64: string }> = [];
    for (const url of existing.item.mediaUrls) {
      const filename = path.basename(url);
      const ext = path.extname(filename).toLowerCase();
      const mimeMap: Record<string, string> = {
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.png': 'image/png',
        '.webp': 'image/webp',
        '.gif': 'image/gif',
      };
      const mimeType = mimeMap[ext];
      if (!mimeType) continue;
      try {
        const buf = await fs.readFile(path.resolve(env.UPLOAD_DIR, filename));
        images.push({ mimeType, base64: buf.toString('base64') });
      } catch {
        // Skip missing file
      }
    }

    const result = await analyzeResourceMultimodal({
      title: existing.item.title,
      images,
      previousAnalysis,
      clarifications: input.answers,
    });

    const existingResearch = (facts.researchReport as ResearchReport | null | undefined) ?? null;
    const pipeline = await runMultiAgentPipeline(
      result.analysis,
      existing.item.title,
      existingResearch
    );

    await prisma.item.update({
      where: { id: existing.item.id },
      data: {
        materialsJson: result.analysis.primaryMaterials,
        conditionGrade: result.analysis.conditionGrade,
        hazardsJson: result.analysis.hazardFlags,
      },
    });

    const updated = await prisma.investigation.update({
      where: { id: existing.id },
      data: {
        state: result.analysis.clarifyingQuestions.length > 0 ? 'CLARIFYING' : 'AWAITING_APPROVAL',
        visionFactsJson: {
          summary: result.analysis.summary,
          objects: result.analysis.objects,
          primaryMaterials: result.analysis.primaryMaterials,
          conditionGrade: result.analysis.conditionGrade,
          conditionRationale: result.analysis.conditionRationale,
          detectedFacts: result.analysis.detectedFacts,
          hazardFlags: result.analysis.hazardFlags,
          safetyNotice: result.analysis.safetyNotice,
          safetyAssessment: pipeline.safetyAssessment,
          researchReport: pipeline.researchReport,
          matchedStakeholders: pipeline.matchedStakeholders as unknown as object[],
          proposedActions: pipeline.proposedActions,
        },
        assumptionsJson: result.analysis.assumptionsAndEstimates,
        clarifyingQuestions: result.analysis.clarifyingQuestions,
        decisionRankingJson: pipeline.decisionRanking as unknown as object,
        recommendedPathway: pipeline.decisionRanking.recommendedPathway,
        confidenceScore: result.analysis.overallConfidence,
        agentRuns: {
          create: [
            {
              stepName: 'CLARIFICATION_REFINEMENT',
              status: 'SUCCEEDED',
              inputJson: { answers: input.answers },
              outputJson: {
                provider: result.provider,
                conditionGrade: result.analysis.conditionGrade,
                confidence: result.analysis.overallConfidence,
              },
              durationMs: result.durationMs,
            },
            ...pipeline.agentSteps.map((s) => ({
              stepName: s.stepName,
              status: s.status,
              inputJson: s.inputJson as object,
              outputJson: s.outputJson as object,
              ...(s.citationsJson ? { citationsJson: s.citationsJson as object } : {}),
              durationMs: s.durationMs,
            })),
          ],
        },
      },
      include: {
        item: true,
        agentRuns: { orderBy: { createdAt: 'asc' } },
        approvals: { orderBy: { createdAt: 'desc' } },
      },
    });

    res.json({ investigation: updated });
  } catch (err) {
    next(err);
  }
});

const ApproveActionSchema = z.object({
  actionType: z.string().min(1),
  label: z.string().min(1),
});

investigationsRouter.post('/:id/approve', async (req, res, next) => {
  try {
    const input = ApproveActionSchema.parse(req.body);
    const existing = await prisma.investigation.findFirst({
      where: { id: req.params.id, userId: req.user!.id },
    });
    if (!existing) {
      throw new AppError(404, 'Investigation not found');
    }

    const approval = await prisma.approvalRequest.create({
      data: {
        investigationId: existing.id,
        userId: req.user!.id,
        actionType: input.actionType,
        payloadJson: { label: input.label, recommendedPathway: existing.recommendedPathway },
        status: 'APPROVED',
        decidedAt: new Date(),
      },
    });

    const updated = await prisma.investigation.update({
      where: { id: existing.id },
      data: {
        state: 'EXECUTING',
        agentRuns: {
          create: {
            stepName: 'USER_APPROVAL_RECORDED',
            status: 'SUCCEEDED',
            inputJson: { actionType: input.actionType },
            outputJson: { approvalId: approval.id, status: 'APPROVED' },
            durationMs: 1,
          },
        },
      },
      include: {
        item: true,
        agentRuns: { orderBy: { createdAt: 'asc' } },
        approvals: { orderBy: { createdAt: 'desc' } },
      },
    });

    res.json({ approval, investigation: updated });
  } catch (err) {
    next(err);
  }
});
