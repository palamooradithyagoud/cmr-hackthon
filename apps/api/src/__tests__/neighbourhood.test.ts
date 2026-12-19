import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import { prisma } from '../db/prisma.js';
import { clusterHotspots } from '../routes/neighbourhood.js';

const app = createApp();
const createdIssueIds: string[] = [];
const createdDemandIds: string[] = [];

describe('Phase 7: Neighbourhood Intelligence', () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    if (createdIssueIds.length > 0) {
      await prisma.civicIssue.deleteMany({ where: { id: { in: createdIssueIds } } }).catch(() => {});
    }
    if (createdDemandIds.length > 0) {
      await prisma.businessDemand.deleteMany({ where: { id: { in: createdDemandIds } } }).catch(() => {});
    }
    await prisma.$disconnect();
  });

  it('clusters nearby open civic issues into geospatial hotspots', () => {
    const clusters = clusterHotspots([
      {
        id: '1',
        locationLabel: 'Madhapur Corner',
        lat: 17.4485,
        lng: 78.3908,
        issueType: 'DUMPING',
        status: 'OPEN',
      },
      {
        id: '2',
        locationLabel: 'Madhapur Lane 2',
        lat: 17.4492,
        lng: 78.3915,
        issueType: 'HAZARD',
        status: 'OPEN',
      },
      {
        id: '3',
        locationLabel: 'Resolved Site',
        lat: 17.449,
        lng: 78.391,
        issueType: 'DUMPING',
        status: 'RESOLVED',
      },
    ]);

    expect(clusters.length).toBe(1);
    expect(clusters[0].issueCount).toBe(2);
    expect(clusters[0].issueTypes).toContain('DUMPING');
    expect(clusters[0].issueTypes).toContain('HAZARD');
  });

  it('reports and resolves civic issues, posts business demand, and returns neighbourhood pulse', async () => {
    const issueRes = await request(app).post('/api/neighbourhood/issues').send({
      issueType: 'DUMPING',
      description: 'Scrap plastic dumped near bus stop',
      locationLabel: 'Gachibowli Circle',
      lat: 17.4401,
      lng: 78.3489,
    });
    expect(issueRes.status).toBe(201);
    const issueId = issueRes.body.issue.id as string;
    createdIssueIds.push(issueId);

    const demandRes = await request(app).post('/api/neighbourhood/demands').send({
      businessName: 'Deccan Polymer Reclaim',
      materialCategory: 'HDPE Plastic',
      quantityNeededKg: 350,
      maxPricePerKg: 0.45,
      locationLabel: 'Patancheru',
    });
    expect(demandRes.status).toBe(201);
    createdDemandIds.push(demandRes.body.demand.id);

    const pulseRes = await request(app).get('/api/neighbourhood/pulse');
    expect(pulseRes.status).toBe(200);
    expect(pulseRes.body.indicators.activeBusinessDemands).toBeGreaterThan(0);
    expect(pulseRes.body.hotspots.length).toBeGreaterThan(0);

    const resolveRes = await request(app).patch(`/api/neighbourhood/issues/${issueId}/resolve`);
    expect(resolveRes.status).toBe(200);
    expect(resolveRes.body.issue.status).toBe('RESOLVED');
  });
});
