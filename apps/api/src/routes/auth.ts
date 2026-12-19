import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { LoginSchema, RegisterSchema } from '@circularos/shared';
import { prisma } from '../db/prisma.js';
import { requireAuth, signAuthToken } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';

export const authRouter = Router();

function serializeUser(user: {
  id: string;
  email: string;
  name: string;
  role: string;
  locationLabel: string | null;
  lat: number | null;
  lng: number | null;
  createdAt: Date;
}) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    locationLabel: user.locationLabel,
    lat: user.lat,
    lng: user.lng,
    createdAt: user.createdAt.toISOString(),
  };
}

authRouter.post('/register', async (req, res, next) => {
  try {
    const input = RegisterSchema.parse(req.body);
    const normalizedEmail = input.email.toLowerCase().trim();

    const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (existing) {
      throw new AppError(409, 'An account with this email already exists');
    }

    const passwordHash = await bcrypt.hash(input.password, 12);
    const user = await prisma.user.create({
      data: {
        email: normalizedEmail,
        passwordHash,
        name: input.name.trim(),
        role: input.role,
        locationLabel: input.locationLabel?.trim() ?? null,
        lat: input.lat ?? null,
        lng: input.lng ?? null,
      },
    });

    const token = signAuthToken({
      id: user.id,
      email: user.email,
      role: user.role,
      name: user.name,
    });

    res.status(201).json({ token, user: serializeUser(user) });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/login', async (req, res, next) => {
  try {
    const input = LoginSchema.parse(req.body);
    const normalizedEmail = input.email.toLowerCase().trim();

    const user = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (!user) {
      throw new AppError(401, 'Invalid email or password');
    }

    const valid = await bcrypt.compare(input.password, user.passwordHash);
    if (!valid) {
      throw new AppError(401, 'Invalid email or password');
    }

    const token = signAuthToken({
      id: user.id,
      email: user.email,
      role: user.role,
      name: user.name,
    });

    res.json({ token, user: serializeUser(user) });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/me', requireAuth, async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (!user) {
      throw new AppError(404, 'User not found');
    }
    res.json({ user: serializeUser(user) });
  } catch (err) {
    next(err);
  }
});
