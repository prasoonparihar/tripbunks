import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { fileType } from '../../worker/tickets';
import { PDF, PNG, Phone, organiser, reset, signedIn } from './helpers';

beforeEach(reset);

const add = async (phone: Phone, bytes: Uint8Array) => {
  const response = await phone.raw('POST', '/api/tickets', bytes as BodyInit);
  return { status: response.status, body: (await response.json()) as { id: string; error?: string } };
};

describe('who can open a ticket', () => {
  it('is only the person who added it and the organiser', async () => {
    const owner = await signedIn('asha');
    const { id } = (await add(owner, PDF)).body;
    const path = `/api/tickets/${id}`;

    for (const allowed of [owner, await organiser()]) {
      const response = await allowed.raw('GET', path);
      expect(response.status).toBe(200);
      expect(new Uint8Array(await response.arrayBuffer())).toEqual(PDF);
      expect(response.headers.get('Content-Type')).toBe('application/pdf');
      expect(response.headers.get('Cache-Control')).toBe('private, no-store');
      expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
    }
    for (const refused of [new Phone(), new Phone(null), await signedIn('rohan')]) {
      const response = await refused.raw('GET', path);
      expect(response.status).toBe(404);
      expect(await response.text()).not.toContain('%PDF');
    }
  });

  it('gives the same answer for a ticket that never existed', async () => {
    const { id } = (await add(await signedIn('asha'), PDF)).body;
    const other = await signedIn('rohan');
    const [real, made_up] = await Promise.all([other.raw('GET', `/api/tickets/${id}`), other.raw('GET', `/api/tickets/${crypto.randomUUID()}`)]);
    expect(await real.text()).toBe(await made_up.text());
    expect(real.status).toBe(made_up.status);
  });

  it('does not list a ticket to anyone else', async () => {
    const { id } = (await add(await signedIn('asha'), PDF)).body;
    expect(JSON.stringify(await (await signedIn('rohan')).trip())).not.toContain(id);
    expect(JSON.stringify(await (await organiser()).trip())).toContain(id);
  });

  it("does not let someone delete another person's ticket", async () => {
    const owner = await signedIn('asha');
    const { id } = (await add(owner, PDF)).body;
    expect((await (await signedIn('rohan')).call('DELETE', `/api/tickets/${id}`)).status).toBe(404);
    expect((await owner.raw('GET', `/api/tickets/${id}`)).status).toBe(200);
    expect((await owner.call('DELETE', `/api/tickets/${id}`)).status).toBe(200);
    expect((await owner.raw('GET', `/api/tickets/${id}`)).status).toBe(404);
    expect(await env.TICKETS.get(`ticket:${id}`)).toBeNull();
  });
});

describe('adding a ticket', () => {
  it('needs you to be signed in', async () => {
    expect((await add(new Phone(), PDF)).status).toBe(401);
  });

  it('goes by what is in the file, not what it is called', () => {
    const bytes = (text: string) => new TextEncoder().encode(text);
    expect(fileType(PDF)).toBe('application/pdf');
    expect(fileType(PNG)).toBe('image/png');
    expect(fileType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(fileType(bytes('RIFF1234WEBP'))).toBe('image/webp');
    for (const bad of ['<html><script>', 'MZ\u0090', '', 'RIFF1234WAVE', '<svg xmlns=']) expect(fileType(bytes(bad))).toBeNull();
  });

  it('refuses other files, and anything over 10 MB', async () => {
    const phone = await signedIn('asha');
    expect((await add(phone, new TextEncoder().encode('<html>hello'))).status).toBe(415);
    const big = new Uint8Array(10 * 1024 * 1024 + 1);
    big.set(PDF);
    expect((await add(phone, big)).status).toBe(413);
    expect((await phone.trip()).people.find((p) => p.id === 'asha')!.private!.tickets).toEqual([]);
  });

  it('accepts one of exactly 10 MB', async () => {
    const full = new Uint8Array(10 * 1024 * 1024);
    full.set(PDF);
    expect((await add(await signedIn('asha'), full)).status).toBe(201);
  });

  it('keeps to four each, even when many arrive at once', async () => {
    const phone = await signedIn('asha');
    const replies = await Promise.all(Array.from({ length: 8 }, () => add(phone, PNG)));
    expect(replies.filter((r) => r.status === 201)).toHaveLength(4);
    expect(replies.filter((r) => r.status === 409)).toHaveLength(4);
  });

  it('sets the file to delete itself on 26 October 2027, Thai time', async () => {
    await add(await signedIn('asha'), PDF);
    const { keys } = await env.TICKETS.list({ prefix: 'ticket:' });
    const ends = keys.map((k) => new Date(k.expiration! * 1000).toISOString());
    expect(new Set(ends)).toEqual(new Set(['2027-10-25T17:00:00.000Z']));
  });
});
