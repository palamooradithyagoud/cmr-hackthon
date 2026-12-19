import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import { prisma } from '../db/prisma.js';

const app = createApp();
const createdInvestigationIds: string[] = [];

describe('Phase 6: Logistics, Digital Material Passports & Verification', () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    if (createdInvestigationIds.length > 0) {
      await prisma.materialPassport
        .deleteMany({ where: { investigationId: { in: createdInvestigationIds } } })
        .catch(() => {});
      await prisma.collectionRequest
        .deleteMany({ where: { investigationId: { in: createdInvestigationIds } } })
        .catch(() => {});
      await prisma.investigation
        .deleteMany({ where: { id: { in: createdInvestigationIds } } })
        .catch(() => {});
    }
    await prisma.$disconnect();
  });

  it('schedules a collection, issues a Digital Material Passport, and verifies recovery evidence', async () => {
    const invRes = await request(app).post('/api/investigations').send({
      description: '20kg clean corrugated cardboard boxes ready for recycling pickup.',
    });
    expect(invRes.status).toBe(201);
    const inv = invRes.body.investigation;
    createdInvestigationIds.push(inv.id);

    const colRes = await request(app).post('/api/logistics/collections').send({
      itemId: inv.item.id,
      investigationId: inv.id,
      collectorName: 'GreenLoop Paper & Packaging Recovery',
      pickupLocation: 'Kukatpally, Hyderabad',
      scheduledWindow: 'Tomorrow 10:00 AM - 1:00 PM',
    });

    expect(colRes.status).toBe(201);
    expect(colRes.body.collectionRequest.status).toBe('SCHEDULED');
    expect(colRes.body.passport.passportCode).toMatch(/^COS-\d{4}-[A-F0-9]{6}$/);
    const passportId = colRes.body.passport.id as string;

    const evRes = await request(app).post(`/api/logistics/passports/${passportId}/evidence`).send({
      evidenceType: 'WEIGHT_TICKET',
      notes: 'Weighed 20.4kg at Kukatpally baling facility.',
      recoveryOutcome: 'RECYCLED_VERIFIED',
    });

    expect(evRes.status).toBe(201);
    expect(evRes.body.passport.recoveryOutcome).toBe('RECYCLED_VERIFIED');
    expect(evRes.body.passport.verifiedAt).toBeTruthy();
    expect(evRes.body.passport.collectionRequest.status).toBe('VERIFIED');
    expect(evRes.body.passport.evidences.length).toBe(1);

    const updatedInv = await request(app).get(`/api/investigations/${inv.id}`);
    expect(updatedInv.body.investigation.state).toBe('VERIFIED');
  }, 30000);
});
