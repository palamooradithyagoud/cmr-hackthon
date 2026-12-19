import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db/prisma.js';
import { optionalGuestUser } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { ensureSeedStakeholders } from '../services/stakeholderMatcher.js';

export const marketplaceRouter = Router();

marketplaceRouter.use(optionalGuestUser);

const CreateListingSchema = z.object({
  itemId: z.string().optional(),
  investigationId: z.string().optional(),
  listingType: z.enum(['RESALE', 'DONATION', 'EXCHANGE', 'SURPLUS', 'AUCTION']).default('AUCTION'),
  title: z.string().min(2).max(160),
  description: z.string().min(2).max(2000),
  reservePrice: z.coerce.number().min(0).default(0),
});

const SubmitBidSchema = z.object({
  bidderName: z.string().min(2).max(120),
  bidderType: z.enum(['BUYER', 'RECYCLER', 'REPAIRER', 'COLLECTOR', 'NGO']).default('BUYER'),
  amount: z.coerce.number().min(0),
  transportCost: z.coerce.number().min(0).default(0),
  processingCost: z.coerce.number().min(0).default(0),
  notes: z.string().max(500).optional(),
});

const AcceptBidSchema = z.object({
  bidId: z.string().min(1),
  userApproved: z.literal(true, {
    errorMap: () => ({ message: 'Explicit user approval is required before accepting a bid.' }),
  }),
});

marketplaceRouter.get('/stakeholders', async (_req, res, next) => {
  try {
    await ensureSeedStakeholders();
    const stakeholders = await prisma.stakeholderProfile.findMany({
      orderBy: { orgName: 'asc' },
    });
    res.json({ stakeholders });
  } catch (err) {
    next(err);
  }
});

marketplaceRouter.get('/listings', async (req, res, next) => {
  try {
    const investigationId =
      typeof req.query.investigationId === 'string' ? req.query.investigationId : undefined;

    const listings = await prisma.listing.findMany({
      where: investigationId ? { investigationId } : undefined,
      include: {
        bids: { orderBy: { netRecoveryValue: 'desc' } },
      },
      orderBy: { createdAt: 'desc' },
      take: 30,
    });
    res.json({ listings });
  } catch (err) {
    next(err);
  }
});

marketplaceRouter.post('/listings', async (req, res, next) => {
  try {
    const input = CreateListingSchema.parse(req.body);
    const listing = await prisma.listing.create({
      data: {
        itemId: input.itemId ?? null,
        investigationId: input.investigationId ?? null,
        sellerId: req.user!.id,
        listingType: input.listingType,
        title: input.title,
        description: input.description,
        reservePrice: input.reservePrice,
        status: 'ACTIVE',
      },
      include: { bids: true },
    });
    res.status(201).json({ listing });
  } catch (err) {
    next(err);
  }
});

marketplaceRouter.post('/listings/:id/bids', async (req, res, next) => {
  try {
    const input = SubmitBidSchema.parse(req.body);
    const listing = await prisma.listing.findUnique({ where: { id: req.params.id } });
    if (!listing) {
      throw new AppError(404, 'Listing not found');
    }
    if (listing.status !== 'ACTIVE') {
      throw new AppError(400, 'Listing is no longer accepting bids');
    }

    const netRecoveryValue = Number(
      (input.amount - input.transportCost - input.processingCost).toFixed(2)
    );

    const bid = await prisma.bidOrQuote.create({
      data: {
        listingId: listing.id,
        bidderName: input.bidderName,
        bidderType: input.bidderType,
        amount: input.amount,
        transportCost: input.transportCost,
        processingCost: input.processingCost,
        netRecoveryValue,
        notes: input.notes ?? null,
        status: 'PENDING',
      },
    });

    const updated = await prisma.listing.findUnique({
      where: { id: listing.id },
      include: { bids: { orderBy: { netRecoveryValue: 'desc' } } },
    });

    res.status(201).json({ bid, listing: updated });
  } catch (err) {
    next(err);
  }
});

marketplaceRouter.post('/listings/:id/accept-bid', async (req, res, next) => {
  try {
    const input = AcceptBidSchema.parse(req.body);
    const listing = await prisma.listing.findFirst({
      where: { id: req.params.id, sellerId: req.user!.id },
      include: { bids: true },
    });
    if (!listing) {
      throw new AppError(404, 'Listing not found');
    }

    const targetBid = listing.bids.find((b) => b.id === input.bidId);
    if (!targetBid) {
      throw new AppError(404, 'Bid not found on this listing');
    }

    await prisma.$transaction([
      prisma.bidOrQuote.updateMany({
        where: { listingId: listing.id, id: { not: targetBid.id } },
        data: { status: 'REJECTED' },
      }),
      prisma.bidOrQuote.update({
        where: { id: targetBid.id },
        data: { status: 'ACCEPTED' },
      }),
      prisma.listing.update({
        where: { id: listing.id },
        data: { status: 'ACCEPTED' },
      }),
    ]);

    const updated = await prisma.listing.findUnique({
      where: { id: listing.id },
      include: { bids: { orderBy: { netRecoveryValue: 'desc' } } },
    });

    res.json({ listing: updated, acceptedBidId: targetBid.id });
  } catch (err) {
    next(err);
  }
});
