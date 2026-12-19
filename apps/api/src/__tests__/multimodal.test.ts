import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { MultimodalAnalysisSchema } from '@circularos/shared';
import { createApp } from '../app.js';
import { prisma } from '../db/prisma.js';

const app = createApp();

let authToken = '';
let testUserId = '';
const testEmail = `phase2.${Date.now()}@circularos.test`;

// 1x1 transparent PNG
const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

describe('Phase 2: Multimodal Intelligence', () => {
  beforeAll(async () => {
    await prisma.$connect();
    const reg = await request(app).post('/api/auth/register').send({
      email: testEmail,
      password: 'Password123!',
      name: 'Phase 2 Tester',
      role: 'USER',
    });
    authToken = reg.body.token;
    testUserId = reg.body.user.id;
  });

  afterAll(async () => {
    if (testUserId) {
      await prisma.user.delete({ where: { id: testUserId } }).catch(() => {});
    }
    await prisma.$disconnect();
  });

  it('validates MultimodalAnalysisSchema structure and rejects invalid payloads', () => {
    const valid = MultimodalAnalysisSchema.safeParse({
      summary: 'Old aluminum ceiling fan with bent blade',
      objects: [
        {
          name: 'Ceiling Fan',
          category: 'Appliance',
          estimatedQuantity: 1,
          materials: ['Aluminum', 'Copper'],
          visibleDamage: ['Bent blade'],
          confidence: 0.85,
        },
      ],
      primaryMaterials: ['Aluminum', 'Copper'],
      conditionGrade: 'DAMAGED_REPAIRABLE',
      conditionRationale: 'One blade is visibly bent; motor condition cannot be verified from photo.',
      detectedFacts: ['3 metal blades visible', 'One blade has a visible bend'],
      assumptionsAndEstimates: ['Internal copper winding condition is unknown'],
      hazardFlags: ['ELECTRICAL'],
      safetyNotice: 'Disconnect mains power before inspection.',
      clarifyingQuestions: ['Does the motor spin when powered on?'],
      overallConfidence: 0.78,
    });
    expect(valid.success).toBe(true);

    const invalid = MultimodalAnalysisSchema.safeParse({ summary: 'Missing fields' });
    expect(invalid.success).toBe(false);
  });

  it('rejects empty investigation submissions and unsupported media MIME types', async () => {
    const emptyRes = await request(app)
      .post('/api/investigations')
      .set('Authorization', `Bearer ${authToken}`)
      .send({});
    expect(emptyRes.status).toBe(400);

    const badMime = await request(app)
      .post('/api/investigations')
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        description: 'Test file',
        media: [
          {
            filename: 'script.exe',
            mimeType: 'application/x-msdownload',
            base64Data: TINY_PNG_BASE64,
          },
        ],
      });
    expect(badMime.status).toBe(400);
  });

  it('creates an investigation with image + text, persists AgentRun, and handles /clarify', async () => {
    const createRes = await request(app)
      .post('/api/investigations')
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        title: 'Old 12V Lithium-Ion Cordless Drill',
        description: 'Plastic casing is intact, battery pack does not hold a charge, charger is missing.',
        quantity: 1,
        media: [
          {
            filename: 'drill.png',
            mimeType: 'image/png',
            base64Data: TINY_PNG_BASE64,
          },
        ],
      });

    expect(createRes.status).toBe(201);
    const inv = createRes.body.investigation;
    expect(inv.id).toBeTruthy();
    expect(inv.item.mediaUrls.length).toBe(1);
    expect(inv.visionFactsJson.detectedFacts.length).toBeGreaterThan(0);
    expect(inv.agentRuns.length).toBe(6);
    expect(inv.agentRuns.map((r: { stepName: string }) => r.stepName)).toContain(
      'VISION_INTAKE_AGENT'
    );

    // Fetch single investigation
    const getRes = await request(app)
      .get(`/api/investigations/${inv.id}`)
      .set('Authorization', `Bearer ${authToken}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.investigation.id).toBe(inv.id);

    // Submit clarifying answer
    const clarifyRes = await request(app)
      .post(`/api/investigations/${inv.id}/clarify`)
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        answers: [
          {
            question: 'Is the battery pack swollen or leaking?',
            answer: 'No swelling or leaks, it just drains in 10 seconds.',
          },
        ],
      });
    expect(clarifyRes.status).toBe(200);
    expect(clarifyRes.body.investigation.agentRuns.length).toBe(12);
    expect(
      clarifyRes.body.investigation.agentRuns.map((r: { stepName: string }) => r.stepName)
    ).toContain('CLARIFICATION_REFINEMENT');
  }, 60000);
});
