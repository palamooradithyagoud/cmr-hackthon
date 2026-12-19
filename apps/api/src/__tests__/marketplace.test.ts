import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import { prisma } from '../db/prisma.js';
import { haversineKm, matchLocalStakeholders } from '../services/stakeholderMatcher.js';

const app = createApp();
const createdListingIds: string[] = [];

describe('Phase 5: Stakeholder Matching & Marketplace Auctions', () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    if (createdListingIds.length > 0) {
      await prisma.listing.deleteMany({ where: { id: { in: createdListingIds } } }).catch(() => {});
    }
    await prisma.$disconnect();
  });

  it('computes Haversine distance and matches stakeholders by pathway & material', async () => {
    const dist = haversineKm(17.4485, 78.3908, 17.4483, 78.3915);
    expect(dist).toBeLessThan(1);

    const matches = await matchLocalStakeholders({
      analysis: {
        summary: 'Broken copper ceiling fan',
        objects: [
          {
            name: 'Ceiling Fan',
            category: 'Appliance',
            estimatedQuantity: 1,
            materials: ['Copper', 'Aluminum'],
            visibleDamage: ['Bent blade'],
            confidence: 0.9,
          },
        ],
        primaryMaterials: ['Copper', 'Aluminum'],
        conditionGrade: 'DAMAGED_REPAIRABLE',
        conditionRationale: 'Blade bent',
        detectedFacts: ['3 blades'],
        assumptionsAndEstimates: [],
        hazardFlags: ['ELECTRICAL'],
        safetyNotice: null,
        clarifyingQuestions: [],
        overallConfidence: 0.9,
      },
      recommendedPathway: 'REPAIR',
    });

    expect(matches.length).toBeGreaterThan(0);
    expect(matches[0].stakeholderType).toBe('REPAIRER');
    expect(matches[0].matchReasons.length).toBeGreaterThan(0);
  });

  it('creates an auction listing, ranks bids by Net Recovery Value, and requires approval to accept', async () => {
    const listRes = await request(app).post('/api/marketplace/listings').send({
      listingType: 'AUCTION',
      title: '20kg Surplus Corrugated Cardboard',
      description: 'Clean dry boxes',
      reservePrice: 12,
    });
    expect(listRes.status).toBe(201);
    const listingId = listRes.body.listing.id as string;
    createdListingIds.push(listingId);

    // Bid 1: $25 gross - $10 transport = $15 net
    const bid1 = await request(app).post(`/api/marketplace/listings/${listingId}/bids`).send({
      bidderName: 'Recycler A',
      bidderType: 'RECYCLER',
      amount: 25,
      transportCost: 10,
      processingCost: 0,
    });
    expect(bid1.status).toBe(201);

    // Bid 2: $22 gross - $2 transport = $20 net (should rank #1)
    const bid2 = await request(app).post(`/api/marketplace/listings/${listingId}/bids`).send({
      bidderName: 'GreenLoop Recovery',
      bidderType: 'COLLECTOR',
      amount: 22,
      transportCost: 2,
      processingCost: 0,
    });
    expect(bid2.status).toBe(201);
    expect(bid2.body.listing.bids[0].bidderName).toBe('GreenLoop Recovery');
    expect(bid2.body.listing.bids[0].netRecoveryValue).toBe(20);

    const winningBidId = bid2.body.listing.bids[0].id as string;

    // Reject accept-bid without explicit userApproved: true
    const unapproved = await request(app)
      .post(`/api/marketplace/listings/${listingId}/accept-bid`)
      .send({ bidId: winningBidId, userApproved: false });
    expect(unapproved.status).toBe(400);

    // Accept with explicit user approval
    const accepted = await request(app)
      .post(`/api/marketplace/listings/${listingId}/accept-bid`)
      .send({ bidId: winningBidId, userApproved: true });
    expect(accepted.status).toBe(200);
    expect(accepted.body.listing.status).toBe('ACCEPTED');
    expect(accepted.body.listing.bids[0].status).toBe('ACCEPTED');
    expect(accepted.body.listing.bids[1].status).toBe('REJECTED');
  });
});
