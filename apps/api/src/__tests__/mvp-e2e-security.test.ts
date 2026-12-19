import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import { prisma } from '../db/prisma.js';

const app = createApp();
const createdEmails: string[] = [];

const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

describe('Phase 8: Security Isolation & Complete 10-Step MVP Journey', () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    if (createdEmails.length > 0) {
      await prisma.user.deleteMany({ where: { email: { in: createdEmails } } }).catch(() => {});
    }
    await prisma.$disconnect();
  });

  it('includes Helmet security headers and isolates user investigations & passports', async () => {
    const emailA = `secA.${Date.now()}@circularos.test`;
    const emailB = `secB.${Date.now()}@circularos.test`;
    createdEmails.push(emailA, emailB);

    const regA = await request(app).post('/api/auth/register').send({
      email: emailA,
      password: 'Password123!',
      name: 'User A',
      role: 'USER',
    });
    const regB = await request(app).post('/api/auth/register').send({
      email: emailB,
      password: 'Password123!',
      name: 'User B',
      role: 'USER',
    });

    const tokenA = regA.body.token as string;
    const tokenB = regB.body.token as string;

    const health = await request(app).get('/api/health');
    expect(health.headers['x-content-type-options']).toBe('nosniff');

    // User A creates an investigation
    const invA = await request(app)
      .post('/api/investigations')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ description: 'Old copper electric kettle, lid hinge cracked.' });
    expect(invA.status).toBe(201);
    const invId = invA.body.investigation.id as string;

    // User B cannot access User A's investigation
    const forbiddenGet = await request(app)
      .get(`/api/investigations/${invId}`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(forbiddenGet.status).toBe(404);

    // User A schedules collection -> gets passport
    const colA = await request(app)
      .post('/api/logistics/collections')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        itemId: invA.body.investigation.item.id,
        investigationId: invId,
        collectorName: 'Deccan Appliance & Motor Repair Guild',
        pickupLocation: 'Madhapur, Hyderabad',
        scheduledWindow: 'Tomorrow 11:00 AM',
      });
    expect(colA.status).toBe(201);
    const passportId = colA.body.passport.id as string;

    // User B cannot submit verification evidence for User A's passport
    const forbiddenEv = await request(app)
      .post(`/api/logistics/passports/${passportId}/evidence`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({
        evidenceType: 'FACILITY_RECEIPT',
        notes: 'Unauthorized attempt',
      });
    expect(forbiddenEv.status).toBe(404);
  }, 60000);

  it('completes the full 10-step MVP journey from photo upload to verified recovery', async () => {
    const email = `mvp.${Date.now()}@circularos.test`;
    createdEmails.push(email);

    const reg = await request(app).post('/api/auth/register').send({
      email,
      password: 'Password123!',
      name: 'MVP User',
      role: 'USER',
    });
    const token = reg.body.token as string;

    // Step 1-2: Upload photo + description
    const invRes = await request(app)
      .post('/api/investigations')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Damaged Aluminum Ceiling Fan',
        description: 'One blade is bent, motor hums when switched on.',
        media: [{ filename: 'fan.png', mimeType: 'image/png', base64Data: TINY_PNG_BASE64 }],
      });
    expect(invRes.status).toBe(201);
    const inv = invRes.body.investigation;

    // Step 3: Clarify condition
    const clarifyRes = await request(app)
      .post(`/api/investigations/${inv.id}/clarify`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        answers: [{ question: 'Are there any burnt smells?', answer: 'No burnt smell.' }],
      });
    expect(clarifyRes.status).toBe(200);

    // Step 4-6: Verify research, decision ranking, and local stakeholders
    const clarified = clarifyRes.body.investigation;
    expect(clarified.decisionRankingJson.pathways.length).toBe(9);
    expect(clarified.visionFactsJson.researchReport).toBeTruthy();
    expect(clarified.visionFactsJson.matchedStakeholders.length).toBeGreaterThan(0);

    // Step 7: Approve action
    const approveRes = await request(app)
      .post(`/api/investigations/${inv.id}/approve`)
      .set('Authorization', `Bearer ${token}`)
      .send({ actionType: 'SCHEDULE_REPAIR', label: 'Request Local Repair Quote' });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.approval.status).toBe('APPROVED');

    // Step 8: Schedule collection & issue Material Passport
    const colRes = await request(app)
      .post('/api/logistics/collections')
      .set('Authorization', `Bearer ${token}`)
      .send({
        itemId: inv.item.id,
        investigationId: inv.id,
        collectorName: clarified.visionFactsJson.matchedStakeholders[0].orgName,
        pickupLocation: 'Madhapur, Hyderabad',
        scheduledWindow: 'Tomorrow 2:00 PM',
      });
    expect(colRes.status).toBe(201);
    const passportId = colRes.body.passport.id as string;

    // Step 9-10: Upload verification evidence & confirm VERIFIED outcome
    const evRes = await request(app)
      .post(`/api/logistics/passports/${passportId}/evidence`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        evidenceType: 'REPAIR_INVOICE',
        notes: 'Blade replaced and capacitor tested; fan working normally.',
        recoveryOutcome: 'REPAIRED_AND_VERIFIED',
      });
    expect(evRes.status).toBe(201);
    expect(evRes.body.passport.verifiedAt).toBeTruthy();

    const finalInv = await request(app)
      .get(`/api/investigations/${inv.id}`)
      .set('Authorization', `Bearer ${token}`);
    expect(finalInv.body.investigation.state).toBe('VERIFIED');
  }, 60000);
});
