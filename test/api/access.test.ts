import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { Phone, admin, reset, signedIn } from './helpers';

beforeEach(reset);

describe('the group link', () => {
  it.each([
    ['no code', null],
    ['a wrong code', 'test-group-codf'],
    ['an empty code', ''],
    ["the owner's code in its place", 'test-organiser-code'],
  ])('shows nothing with %s', async (_, code) => {
    const stranger = new Phone(code);
    for (const [method, path, body] of [
      ['GET', '/api/trip'],
      ['POST', '/api/claim', { personId: 'asha', pin: '1234' }],
      ['POST', '/api/claim', { name: 'Stranger', pin: '1234' }],
      ['PUT', '/api/me/prefs', { sharing: 'double' }],
      ['PUT', '/api/organise/dates', { replyBy: '2027-08-20', bookBy: '2027-08-25' }],
      ['GET', '/api/nothing'],
    ] as const) {
      const reply = await stranger.call(method, path, body);
      expect([path, reply.status]).toEqual([path, 401]);
      expect(JSON.stringify(reply.body)).not.toMatch(/asha|phuket|flight/i);
    }
    expect((await new Phone().trip()).people).toHaveLength(8);
  });

  it('stays out of caches and search engines', async () => {
    const { headers } = await new Phone().call('GET', '/api/trip');
    expect(headers.get('Cache-Control')).toBe('no-store');
    expect(headers.get('X-Robots-Tag')).toContain('noindex');
  });

  it("gives the owner's cookie only for the owner's code", async () => {
    const wrong = await new Phone().raw('GET', '/o/guess');
    expect(wrong.headers.get('Set-Cookie')).toBeNull();
    expect(wrong.headers.get('Location')).toBe('/');
    const right = await new Phone().raw('GET', '/o/test-organiser-code');
    expect(right.headers.get('Location')).toBe('/t/test-group-code#organise');
    expect(right.headers.get('Set-Cookie')).toMatch(/HttpOnly; SameSite=Lax; .*Secure/);
    expect(right.headers.get('Set-Cookie')).not.toContain('test-organiser-code');
  });
});

describe('names and PINs', () => {
  it('keeps the first PIN and lets the same person back in on another phone', async () => {
    const first = await signedIn('asha', '4821');
    expect((await first.trip()).me).toBe('asha');
    const second = new Phone();
    expect((await second.claim('asha', '0000')).status).toBe(403);
    expect((await second.trip()).me).toBeNull();
    expect((await second.claim('asha', '4821')).status).toBe(200);
    expect((await second.trip()).me).toBe('asha');
  });

  it('lets only one of two people who race for the same name have it', async () => {
    const phones = [new Phone(), new Phone(), new Phone()];
    const replies = await Promise.all(phones.map((p, i) => p.claim('rohan', `111${i}`)));
    expect(replies.map((r) => r.status).sort()).toEqual([200, 403, 403]);
  });

  it('locks a name for 15 minutes after five wrong PINs, even for the right PIN', async () => {
    await signedIn('vikram', '4821');
    const guesser = new Phone();
    const tries = [];
    for (let i = 0; i < 5; i += 1) tries.push(await guesser.claim('vikram', `000${i}`));
    expect(tries.map((t) => t.status)).toEqual([403, 403, 403, 403, 423]);
    expect(tries[3]!.body.error).toBe('That PIN is not right. 1 try left.');
    const locked = await guesser.claim('vikram', '4821');
    expect(locked.status).toBe(423);
    expect(locked.body.error).toContain('15 minutes');
    // Fifteen minutes later.
    await env.DB.prepare("UPDATE members SET locked_until = ? WHERE id = 'vikram'").bind(Date.now() - 1).run();
    expect((await guesser.claim('vikram', '4821')).status).toBe(200);
  });

  it('cannot be beaten by guessing many PINs at once', async () => {
    await signedIn('avi', '0007');
    const replies = await Promise.all(Array.from({ length: 30 }, (_, i) => new Phone().claim('avi', String(9000 + i))));
    expect(replies.filter((r) => r.status === 403).length).toBeLessThanOrEqual(5);
    expect(replies.some((r) => r.status === 200)).toBe(false);
    expect((await new Phone().claim('avi', '0007')).status).toBe(423);
  });

  it('does not lock anyone out for mistakes spread over time', async () => {
    await signedIn('aj', '4821');
    const phone = new Phone();
    for (let round = 0; round < 3; round += 1) {
      for (let i = 0; i < 4; i += 1) await phone.claim('aj', '0000');
      expect((await phone.claim('aj', '4821')).status).toBe(200);
    }
  });

  it.each(['123', '12345', 'abcd', '', '١٢٣٤', 1234])('refuses %j as a PIN', async (pin) => {
    const reply = await new Phone().call('POST', '/api/claim', { personId: 'asha', pin });
    expect(reply.status).toBe(400);
    expect((await new Phone().trip()).people.find((p) => p.id === 'asha')!.claimed).toBe(false);
  });

  it('never sends a PIN, or anything made from one, to a phone', async () => {
    await signedIn('asha', '4821');
    const text = JSON.stringify(await (await admin()).trip());
    const row = await env.DB.prepare("SELECT pin_mac FROM profiles WHERE name = 'Asha'").first<{ pin_mac: string }>();
    expect(row!.pin_mac).toMatch(/^[0-9a-f]{64}$/);
    expect(text).not.toContain(row!.pin_mac);
    expect(text).not.toMatch(/pin_|4821/);
  });

  it('refuses a cookie that was changed or made up, and keeps no copy of a real one', async () => {
    const reply = await new Phone().claim('asha');
    const cookie = reply.headers.getSetCookie()[0]!.split(';')[0]!;
    expect(cookie).toMatch(/^trip_phone=[0-9a-f]{64}$/);
    const asked = async (Cookie: string) => ((await (await new Phone().raw('GET', '/api/trip', undefined, { Cookie })).json()) as { me: string | null }).me;
    const { id } = (await env.DB.prepare('SELECT id FROM phones').first<{ id: string }>())!;
    expect([await asked(cookie), await asked(`trip_phone=${id}`), await asked(`${cookie.slice(0, -1)}${cookie.endsWith('0') ? '1' : '0'}`)]).toEqual(['asha', null, null]);
  });

  it('signs out', async () => {
    const phone = await signedIn('asha');
    await phone.call('POST', '/api/leave');
    expect((await phone.trip()).me).toBeNull();
  });
});

describe('adding a name', () => {
  it('adds someone new and signs them in', async () => {
    const phone = new Phone();
    expect((await phone.call('POST', '/api/claim', { name: '  Meera   K ', pin: '1234' })).status).toBe(200);
    const trip = await phone.trip();
    expect(trip.people.find((p) => p.id === trip.me)).toMatchObject({ name: 'Meera K', sheet: null, claimed: true });
  });

  it('points to the existing name instead of adding it twice', async () => {
    const reply = await new Phone().call('POST', '/api/claim', { name: 'ASHA', pin: '1234' });
    expect(reply.status).toBe(409);
    expect(reply.body.error).toBe('Asha is already on the list. Pick that name instead.');
  });

  it.each(['', '   ', '<b>Hi</b>', 'x'.repeat(25), '12', 'a\nb"'])('refuses %j', async (name) => {
    expect((await new Phone().call('POST', '/api/claim', { name, pin: '1234' })).status).toBe(400);
  });

  it('stops at 20 people', async () => {
    const letters = 'ABCDEFGHIJKLMNOP'.split('');
    const statuses = [];
    const boss = await admin();
    for (const letter of letters) {
      const extra = new Phone();
      statuses.push((await extra.call('POST', '/api/claim', { name: `Extra ${letter}`, pin: '1234' })).status);
      await boss.call('POST', '/api/organise/approve', { personId: (await extra.trip()).me });
    }
    expect(statuses.filter((s) => s === 200)).toHaveLength(12);
    expect((await new Phone().trip()).people).toHaveLength(20);
  });
});
