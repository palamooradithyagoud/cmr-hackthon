import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import { prisma } from '../db/prisma.js';
import { evaluateCircularPathways } from '../services/decisionEngine.js';

const app = createApp();
const createdIds: string[] = [];

describe('Multi-Agent Bot & Decision Engine', () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    if (createdIds.length > 0) {
      await prisma.investigation.deleteMany({ where: { id: { in: createdIds } } }).catch(() => {});
    }
    await prisma.$disconnect();
  });

  it('evaluates repairable appliance vs severely damaged hazardous battery deterministically', () => {
    const repairable = evaluateCircularPathways({
      summary: 'Ceiling fan with bent blade',
      objects: [
        {
          name: 'Ceiling Fan',
          category: 'Appliance',
          estimatedQuantity: 1,
          materials: ['Aluminum', 'Copper'],
          visibleDamage: ['Bent blade'],
          confidence: 0.9,
        },
      ],
      primaryMaterials: ['Aluminum', 'Copper'],
      conditionGrade: 'DAMAGED_REPAIRABLE',
      conditionRationale: 'Repairable blade',
      detectedFacts: ['Bent blade'],
      assumptionsAndEstimates: [],
      hazardFlags: ['ELECTRICAL'],
      safetyNotice: null,
      clarifyingQuestions: [],
      overallConfidence: 0.9,
    });
    expect(repairable.recommendedPathway).toBe('REPAIR');
    expect(repairable.pathways.length).toBe(9);

    const hazardous = evaluateCircularPathways({
      summary: 'Swollen lithium battery pack',
      objects: [
        {
          name: 'Laptop Battery',
          category: 'Electronics',
          estimatedQuantity: 1,
          materials: ['Lithium-ion', 'Plastic'],
          visibleDamage: ['Swollen casing'],
          confidence: 0.95,
        },
      ],
      primaryMaterials: ['Lithium-ion'],
      conditionGrade: 'SEVERELY_DAMAGED',
      conditionRationale: 'Swollen cell',
      detectedFacts: ['Swollen casing'],
      assumptionsAndEstimates: [],
      hazardFlags: ['LITHIUM_BATTERY'],
      safetyNotice: 'Fire hazard',
      clarifyingQuestions: [],
      overallConfidence: 0.95,
    });
    expect(hazardous.recommendedPathway).toBe('RESPONSIBLE_DISPOSAL');
    expect(hazardous.repairVsReplaceVerdict).toBe('HAZARD_DISPOSAL');
  });

  it('allows guest access without sign-in, runs 4-agent pipeline, and records approval', async () => {
    const res = await request(app).post('/api/investigations').send({
      description: 'Wooden dining chair with one cracked leg, solid teak wood, otherwise clean.',
    });

    expect(res.status).toBe(201);
    const inv = res.body.investigation;
    createdIds.push(inv.id);

    expect(inv.agentRuns.length).toBe(6);
    expect(inv.agentRuns.map((r: { stepName: string }) => r.stepName)).toEqual([
      'VISION_INTAKE_AGENT',
      'SAFETY_DIAGNOSTIC_AGENT',
      'RESEARCH_MARKET_AGENT',
      'CIRCULAR_DECISION_AGENT',
      'STAKEHOLDER_MATCHING_AGENT',
      'ACTION_ORCHESTRATION_AGENT',
    ]);
    expect(inv.visionFactsJson.researchReport).toBeTruthy();
    expect(inv.decisionRankingJson).toBeTruthy();
    expect(inv.recommendedPathway).toBeTruthy();

    const approveRes = await request(app)
      .post(`/api/investigations/${inv.id}/approve`)
      .send({
        actionType: 'SCHEDULE_COLLECTION',
        label: 'Schedule Recycler Pickup',
      });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.approval.status).toBe('APPROVED');
    expect(approveRes.body.investigation.state).toBe('EXECUTING');
  }, 30000);
});
