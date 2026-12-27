import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Activity } from '../../shared/api';
import { PDF, Phone, admin, owner, reset, signedIn } from './helpers';

beforeEach(reset);
afterEach(() => void vi.useRealTimers());

const HOUR = 60 * 60 * 1000;
const become = async (phone: Phone) => (await phone.call('POST', '/api/become-admin')).status;
const accept = async (phone: Phone, code: unknown) => (await phone.call('POST', '/api/become-admin/accept', { code })).status;
const invite = async (boss: Phone, personId: string) => (await boss.call<{ code: string }>('POST', '/api/organise/admins', { personId })).body.code;
const remove = async (boss: Phone, personId: string) => (await boss.call('DELETE', `/api/organise/admins/${personId}`)).status;
const isAdmin = async (phone: Phone) => (await phone.trip()).admin;
const admins = async () => (await new Phone().trip()).people.filter((p) => p.admin).map((p) => p.id).sort();
const activity = async (boss: Phone) => (await boss.call<Activity[]>('GET', '/api/organise/activity')).body as unknown as Activity[];

describe("the owner's link", () => {
  it('shows nothing extra and changes nothing until someone signs in and accepts', async () => {
    const phone = await owner();
    expect(await phone.trip()).toMatchObject({ owner: true, admin: false, me: null });
    expect((await phone.trip()).people.every((p) => p.private === null)).toBe(true);
    expect((await phone.call('PUT', '/api/organise/dates', { replyBy: '2027-08-20', bookBy: '2027-08-25' })).status).toBe(403);
    expect(await become(phone)).toBe(401);
    await phone.claim('priya');
    expect(await isAdmin(phone)).toBe(false);
    expect(await admins()).toEqual([]);
    expect(await become(phone)).toBe(200);
    expect(await phone.trip()).toMatchObject({ owner: false, admin: true, me: 'priya' });
    expect(await admins()).toEqual(['priya']);
  });

  it('is needed to become the first admin', async () => {
    expect(await become(await signedIn('rohan'))).toBe(403);
    expect(await admins()).toEqual([]);
  });

  it('approves a creator who adds their own name, even when strangers fill the waiting list', async () => {
    for (const letter of 'ABCDE') await new Phone().call('POST', '/api/claim', { name: `Extra ${letter}`, pin: '1234' });
    const phone = await owner();
    expect((await phone.call('POST', '/api/claim', { name: 'Meera', pin: '1234' })).status).toBe(200);
    expect(await become(phone)).toBe(200);
    const trip = await phone.trip();
    expect(trip.people.find((p) => p.id === trip.me)).toMatchObject({ approved: true, admin: true });
  });

  it('works for an hour', async () => {
    const phone = await owner();
    await phone.claim('priya');
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + HOUR + 1000 });
    expect((await phone.trip()).owner).toBe(false);
    expect(await become(phone)).toBe(403);
  });

  it('lets a locked-out admin choose a new PIN, and nobody else', async () => {
    const old = await admin();
    const replace = (phone: Phone) => phone.call('POST', '/api/claim', { personId: 'priya', pin: '7777', replacePin: true });
    for (const phone of [new Phone(), await signedIn('rohan'), old]) expect((await replace(phone)).status).toBe(403);
    const phone = await owner();
    expect((await replace(phone)).status).toBe(200);
    expect((await old.trip()).me).toBeNull();
    expect(await isAdmin(old)).toBe(false);
    expect(await become(phone)).toBe(200);
    expect(await isAdmin(phone)).toBe(true);
  });
});

describe('being an admin', () => {
  it('needs more than the right PIN', async () => {
    await admin();
    const phone = await signedIn('priya');
    expect(await phone.trip()).toMatchObject({ me: 'priya', admin: false });
  });

  it('does not pass to someone else who signs in on the same device', async () => {
    const boss = await admin();
    await boss.call('POST', '/api/leave');
    await boss.claim('asha');
    expect(await boss.trip()).toMatchObject({ me: 'asha', admin: false });
    await boss.claim('priya');
    expect(await isAdmin(boss)).toBe(true);
  });

  it('is visible to everyone, but the list of changes is not', async () => {
    const boss = await admin();
    expect((await (await signedIn('asha')).trip()).people.filter((p) => p.admin).map((p) => p.name)).toEqual(['Priya']);
    expect((await (await signedIn('asha')).call('GET', '/api/organise/activity')).status).toBe(403);
    expect((await activity(boss)).length).toBeGreaterThan(0);
  });
});

describe('a one-time admin link', () => {
  it('makes the person it is for an admin, once', async () => {
    const boss = await admin();
    const asha = await signedIn('asha');
    const code = await invite(boss, 'asha');
    expect(code).toMatch(/^[0-9a-f]{32}$/);
    expect(await accept(new Phone(), code)).toBe(401);
    expect(await accept(await signedIn('rohan'), code)).toBe(403);
    const other = await signedIn('asha');
    expect((await Promise.all([accept(asha, code), accept(other, code)])).sort()).toEqual([200, 403]);
    expect(await admins()).toEqual(['asha', 'priya']);
    expect(await accept(asha, code)).toBe(403);
  });

  it('is refused when wrong, old or replaced', async () => {
    const boss = await admin();
    const asha = await signedIn('asha');
    for (const bad of [undefined, '', 'guess', 5, null]) expect(await accept(asha, bad)).toBe(403);
    const first = await invite(boss, 'asha');
    const second = await invite(boss, 'asha');
    expect(await accept(asha, first)).toBe(403);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 48 * HOUR + 1000 });
    expect(await accept(asha, second)).toBe(403);
    expect(await admins()).toEqual(['priya']);
  });

  it('is only for people who have signed in and are approved', async () => {
    const boss = await admin();
    const newcomer = new Phone();
    await newcomer.call('POST', '/api/claim', { name: 'Meera', pin: '1234' });
    for (const [id, status] of [['asha', 409], [(await newcomer.trip()).me, 409], ['nobody', 404]] as const) {
      expect([id, (await boss.call('POST', '/api/organise/admins', { personId: id })).status]).toEqual([id, status]);
    }
  });

  it("adds an admin's own new phone, and keeps the old one working", async () => {
    const boss = await admin();
    const phone = await signedIn('priya');
    expect(await accept(phone, await invite(boss, 'priya'))).toBe(200);
    expect([await isAdmin(phone), await isAdmin(boss)]).toEqual([true, true]);
  });

  it('is stored only as a hash', async () => {
    const boss = await admin();
    await signedIn('asha');
    const code = await invite(boss, 'asha');
    const stored = JSON.stringify([(await env.DB.prepare('SELECT * FROM admin_invites').all()).results, (await env.DB.prepare('SELECT * FROM activity').all()).results]);
    expect(stored).not.toContain(code);
    expect(JSON.stringify(await boss.trip())).not.toContain(code);
  });
});

describe('removing an admin', () => {
  it('works at once, on every device, and undoes the links they made', async () => {
    const [boss, asha] = [await admin(), await signedIn('asha')];
    await signedIn('rohan');
    await accept(asha, await invite(boss, 'asha'));
    const code = await invite(asha, 'rohan');
    expect(await remove(boss, 'asha')).toBe(200);
    expect(await isAdmin(asha)).toBe(false);
    expect((await asha.call('POST', '/api/organise/approve', { personId: 'rohan' })).status).toBe(403);
    expect(await accept(await signedIn('rohan'), code)).toBe(403);
    // Added again, their old devices still need the new link.
    const again = await invite(boss, 'asha');
    expect(await accept(await signedIn('asha'), again)).toBe(200);
    expect(await isAdmin(asha)).toBe(false);
  });

  it('includes the creator, but never the last admin', async () => {
    const boss = await admin();
    expect(await remove(boss, 'priya')).toBe(409);
    const asha = await signedIn('asha');
    await accept(asha, await invite(boss, 'asha'));
    expect(await remove(asha, 'priya')).toBe(200);
    expect(await remove(asha, 'asha')).toBe(409);
    expect(await remove(asha, 'rohan')).toBe(404);
    expect(await admins()).toEqual(['asha']);
  });

  it('leaves one when two admins remove each other at the same moment', async () => {
    const [boss, asha] = [await admin(), await signedIn('asha')];
    await accept(asha, await invite(boss, 'asha'));
    await Promise.all([remove(boss, 'asha'), remove(asha, 'priya')]);
    expect(await admins()).toHaveLength(1);
  });

  it('has to come before removing them from the trip, which keeps their tickets', async () => {
    const extra = await owner();
    await extra.call('POST', '/api/claim', { name: 'Meera', pin: '1234' });
    await become(extra);
    const id = (await extra.trip()).me!;
    await (await extra.raw('POST', '/api/tickets', PDF as BodyInit)).body?.cancel();
    expect((await extra.call('DELETE', `/api/organise/people/${id}`)).status).toBe(409);
    expect((await env.TICKETS.list({ prefix: 'ticket:' })).keys).toHaveLength(1);
    const boss = await admin();
    await remove(boss, id);
    expect((await boss.call('DELETE', `/api/organise/people/${id}`)).status).toBe(200);
  });
});

describe('the list of changes', () => {
  it('says who did what, newest first, without private details', async () => {
    const boss = await admin();
    await signedIn('asha');
    await boss.call('PUT', '/api/organise/stops/pattaya', { chosenStayId: 'pat-1', bookedCount: null });
    await boss.call('PUT', '/api/organise/stops/pattaya', { startCount: 7, bookedBy: 'rohan', bookedCount: 8 });
    await boss.call('PUT', '/api/organise/booking/pattaya', { joinUrl: 'https://example.com/join', note: 'Door code 4455', address: '12 Made Up Road', paid: 99 });
    await boss.call('PUT', '/api/organise/going', { personId: 'rohan', city: 'phuket', going: false });
    const { code } = (await boss.call<{ code: string }>('POST', '/api/organise/pin-reset', { personId: 'asha' })).body;
    const lines = await activity(boss);
    expect(lines.map((l) => `${l.who} ${l.what}`)).toEqual([
      "Priya reset Asha's PIN",
      'Priya marked Rohan as not coming to Phuket',
      'Priya changed the booking details for Pattaya',
      'Priya planned for 7 in Pattaya, marked Pattaya as booked for 8 and chose Rohan to book Pattaya',
      'Priya chose Stay pat-1 for Pattaya',
      "Priya became an admin with the owner's link",
    ]);
    // Not the times: their digits can match the door code by chance.
    for (const secret of ['example.com', '4455', 'Made Up Road', code]) expect(JSON.stringify(lines.map(({ who, what }) => [who, what]))).not.toContain(secret);
  });

  it('does not list a change that was refused, and keeps the newest 200', async () => {
    const boss = await admin();
    await boss.call('PUT', '/api/organise/stops/pattaya', { startCount: -1 });
    expect(await activity(boss)).toHaveLength(1);
    await env.DB.batch(Array.from({ length: 220 }, (_, i) => env.DB.prepare("INSERT INTO activity (trip_id, at, who, what) VALUES ('first', 1, ?, ?)").bind('Priya', `change ${i}`)));
    await boss.call('PUT', '/api/organise/stops/pattaya', { startCount: 6 });
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM activity').first<{ n: number }>())!.n).toBe(200);
    expect(await activity(boss)).toHaveLength(50);
  });
});
