import { env } from 'cloudflare:workers';
import { createExecutionContext } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import worker from '../../worker/index';
import type { Env } from '../../worker/env';
import { seed } from './helpers';

const ask = (change: Partial<Env>, path: string, headers: Record<string, string> = {}) =>
  worker.fetch!(new Request(`https://trip.test${path}`, { headers }) as never, { ...env, ...change } as Env, createExecutionContext());

describe('a site without its codes', () => {
  it.each(['GROUP_CODE', 'ORGANISER_CODE', 'SESSION_SECRET'] as const)('opens for nobody when %s is missing', async (missing) => {
    for (const code of ['', 'undefined', 'test-group-code']) {
      expect((await ask({ [missing]: undefined }, '/api/trip', { 'X-Trip-Code': code })).status).toBe(503);
      expect((await ask({ [missing]: '' }, '/api/trip', { 'X-Trip-Code': code })).status).toBe(503);
    }
    const organiser = await ask({ [missing]: undefined }, '/o/undefined');
    expect([organiser.status, organiser.headers.get('Set-Cookie')]).toEqual([503, null]);
  });
});

describe('a site with codes that are easy to guess', () => {
  it.each([
    ['GROUP_CODE', 'changeme'],
    ['GROUP_CODE', 'change-me-please-now'],
    ['GROUP_CODE', 'elevenchars'],
    ['ORGANISER_CODE', 'CHANGEME'],
    ['ORGANISER_CODE', 'elevenchars'],
    ['SESSION_SECRET', 'changeme'],
    ['SESSION_SECRET', 'only-23-characters-long'],
  ])('stays closed when %s is %s', async (key, value) => {
    const reply = await ask({ [key]: value }, '/api/trip', { 'X-Trip-Code': key === 'GROUP_CODE' ? value : 'test-group-code' });
    expect(reply.status).toBe(503);
  });
  it('opens with random codes of the shortest length', async () => {
    await seed();
    const codes = { GROUP_CODE: 'k3Jx9_qLw2Zt', ORGANISER_CODE: 'Pz7-mN4vRb8s', SESSION_SECRET: 'Xw5tQ9rYc2LkHs7DfGj3Vb6N' };
    expect((await ask(codes, '/api/trip', { 'X-Trip-Code': codes.GROUP_CODE })).status).toBe(200);
  });
});

it('says so when the database has no trip yet, instead of showing a broken page', async () => {
  await env.DB.batch(['admin_invites', 'admins', 'votes', 'stops', 'stay_rates', 'stays', 'flights', 'people', 'settings'].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
  const reply = await ask({}, '/api/trip', { 'X-Trip-Code': 'test-group-code' });
  expect([reply.status, ((await reply.json()) as { error: string }).error]).toEqual([503, expect.stringContaining('no trip in it yet')]);
});

describe('the old address', () => {
  const MOVED_TO = 'https://new.test';
  it('forwards group and organiser links, keeping the code', async () => {
    for (const path of ['/t/test-group-code', '/o/test-organiser-code', '/']) {
      const reply = await ask({ MOVED_TO }, path);
      expect([reply.status, reply.headers.get('Location')]).toEqual([302, `https://new.test${path}`]);
      expect(reply.headers.get('Set-Cookie')).toBeNull();
    }
  });
  it('still saves for anyone who has the old page open', async () => {
    expect((await ask({ MOVED_TO }, '/api/trip', { 'X-Trip-Code': 'wrong' })).status).toBe(401);
  });
});
