import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import { prisma } from '../db/prisma.js';

const app = createApp();

const testEmails: string[] = [];

function uniqueEmail(prefix: string) {
  const email = `${prefix}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}@circularos.test`;
  testEmails.push(email);
  return email;
}

describe('Phase 1: Health, Auth & RBAC', () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    if (testEmails.length > 0) {
      await prisma.user.deleteMany({
        where: { email: { in: testEmails } },
      });
    }
    await prisma.$disconnect();
  });

  it('GET /api/health reports connected database and Chitti agent', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.agent).toBe('Chitti');
    expect(res.body.platform).toBe('CircularOS');
    expect(res.body.db).toBe('connected');
  });

  it('rejects unauthenticated requests to /api/auth/me', async () => {
    const res = await request(app).get('/api/auth/me');
    expect(res.status).toBe(401);
  });

  it('registers a USER, logs in, and enforces RBAC on role-specific hubs', async () => {
    const email = uniqueEmail('user');
    const reg = await request(app).post('/api/auth/register').send({
      email,
      password: 'Password123!',
      name: 'Test User',
      role: 'USER',
      locationLabel: 'Hyderabad',
    });

    expect(reg.status).toBe(201);
    expect(reg.body.token).toBeTruthy();
    expect(reg.body.user.role).toBe('USER');

    // Duplicate registration should return 409
    const dup = await request(app).post('/api/auth/register').send({
      email,
      password: 'Password123!',
      name: 'Test User',
      role: 'USER',
    });
    expect(dup.status).toBe(409);

    // Login with wrong password should return 401
    const badLogin = await request(app).post('/api/auth/login').send({
      email,
      password: 'WrongPassword!',
    });
    expect(badLogin.status).toBe(401);

    // Login with valid credentials
    const login = await request(app).post('/api/auth/login').send({
      email,
      password: 'Password123!',
    });
    expect(login.status).toBe(200);
    const token = login.body.token as string;

    // /api/auth/me returns user profile
    const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe(email);

    // USER cannot access BUSINESS hub
    const biz = await request(app)
      .get('/api/workspace/business')
      .set('Authorization', `Bearer ${token}`);
    expect(biz.status).toBe(403);
  });

  it('allows BUSINESS role to access /api/workspace/business', async () => {
    const email = uniqueEmail('biz');
    const reg = await request(app).post('/api/auth/register').send({
      email,
      password: 'Password123!',
      name: 'GreenCycle Co',
      role: 'BUSINESS',
    });

    expect(reg.status).toBe(201);
    const token = reg.body.token as string;

    const biz = await request(app)
      .get('/api/workspace/business')
      .set('Authorization', `Bearer ${token}`);
    expect(biz.status).toBe(200);
    expect(biz.body.module).toBe('business');
    expect(biz.body.agent).toBe('Chitti');

    const municipal = await request(app)
      .get('/api/workspace/municipal')
      .set('Authorization', `Bearer ${token}`);
    expect(municipal.status).toBe(403);
  });
});
