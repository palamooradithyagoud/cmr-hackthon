import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import { prisma } from '../db/prisma.js';

const app = createApp();

describe('Phase 8: Performance & Failure Recovery', () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('handles concurrent health and neighbourhood pulse requests with low latency', async () => {
    const start = Date.now();
    const responses = await Promise.all([
      ...Array.from({ length: 5 }, () => request(app).get('/api/health')),
      ...Array.from({ length: 5 }, () => request(app).get('/api/neighbourhood/pulse')),
    ]);
    const elapsedMs = Date.now() - start;

    for (const res of responses) {
      expect(res.status).toBe(200);
    }
    expect(elapsedMs).toBeLessThan(5000);
  });

  it('returns structured 404/400 errors without leaking stack traces on invalid inputs', async () => {
    const notFound = await request(app).get('/api/investigations/nonexistent-id-999');
    expect(notFound.status).toBe(404);
    expect(notFound.body.error).toBe('Investigation not found');
    expect(notFound.body.stack).toBeUndefined();

    const badRoute = await request(app).get('/api/unknown-route-xyz');
    expect(badRoute.status).toBe(404);
    expect(badRoute.body.error).toBe('Route not found');

    const badClarify = await request(app)
      .post('/api/investigations/nonexistent-id-999/clarify')
      .send({ answers: [] });
    expect(badClarify.status).toBe(400);
    expect(badClarify.body.error).toBe('Validation failed');
  });
});
