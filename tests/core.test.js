import { describe, it, expect, beforeEach } from 'vitest';
import { randomBytes } from 'node:crypto';
import core from '../apps-script/core.js';

const { base32Encode, normalizeCode, parseCardInput, formatShortCode, decideStamp, handleRequest } = core;

const CAFE_A = { id: 'cafe-a', name: 'Cafe A', target: 9, secret: 'secret-a' };
const CAFE_B = { id: 'cafe-b', name: 'Cafe B', target: 3, secret: 'secret-b' };

function memoryStore() {
  const rows = new Map();
  return {
    rows,
    get: (id) => (rows.has(id) ? { ...rows.get(id) } : null),
    findByShort: (cafeId, short) => [...rows.values()].filter((c) => c.cafeId === cafeId && c.cardId.startsWith(short)).map((c) => ({ ...c })),
    insert: (c) => rows.set(c.cardId, { ...c }),
    save: (c) => rows.set(c.cardId, { ...c }),
    remove: (c) => rows.delete(c.cardId),
  };
}

function fakeWallet() {
  const w = { calls: [], fail: false };
  const rec = (name) => (...args) => { if (w.fail) throw new Error('wallet down'); w.calls.push([name, ...args.map((a) => ({ ...a }))]); return name === 'createSaveLink' ? 'https://pay.google.com/gp/v/save/x' : undefined; };
  w.createSaveLink = rec('createSaveLink');
  w.updateCount = rec('updateCount');
  w.markRedeemed = rec('markRedeemed');
  return w;
}

function setup() {
  const cafes = { [CAFE_A.id]: CAFE_A, [CAFE_B.id]: CAFE_B };
  const clock = { t: Date.parse('2026-11-28T09:00:00Z') };
  let joins = 0;
  const deps = {
    getCafe: (id) => cafes[id] || null,
    checkSecret: (cafe, token) => token === cafe.secret,
    store: memoryStore(),
    wallet: fakeWallet(),
    now: () => clock.t,
    newId: () => base32Encode([...randomBytes(16)]),
    withLock: (fn) => fn(),
    allowJoin: () => ++joins <= 5,
    minStampIntervalMs: 60_000,
  };
  const join = (cafe = CAFE_A) => {
    const res = handleRequest({ action: 'join', cafe: cafe.id }, deps);
    const cards = [...deps.store.rows.values()];
    return { res, card: cards[cards.length - 1] };
  };
  const stamp = (card, cafe = CAFE_A, token = cafe.secret) => handleRequest({ action: 'stamp', cafe: cafe.id, token, card }, deps);
  const redeem = (card, cafe = CAFE_A, token = cafe.secret) => handleRequest({ action: 'redeem', cafe: cafe.id, token, card }, deps);
  const tick = (ms) => { clock.t += ms; };
  return { deps, join, stamp, redeem, tick };
}

describe('ids and codes', () => {
  it('encodes 16 bytes to 26 Crockford base32 chars', () => {
    const id = base32Encode(new Array(16).fill(255));
    expect(id).toHaveLength(26);
    expect(id).toBe('ZZZZZZZZZZZZZZZZZZZZZZZZZW');
    expect(base32Encode([0, 0, 0, 0, 0])).toBe('00000000');
  });

  it('handles signed bytes from Apps Script the same as unsigned', () => {
    expect(base32Encode([-1, -128, 127])).toBe(base32Encode([255, 128, 127]));
  });

  it('random ids are unique and not sequential', () => {
    const s = setup();
    const ids = new Set(Array.from({ length: 2000 }, () => s.deps.newId()));
    expect(ids.size).toBe(2000);
  });

  it('normalises typed codes (case, dashes, look-alikes)', () => {
    expect(normalizeCode(' abcd-efgo ')).toBe('ABCDEFG0');
    expect(normalizeCode('il')).toBe('11');
  });

  it('parses a full card id or a short code, rejects anything else', () => {
    const id = base32Encode([...randomBytes(16)]);
    expect(parseCardInput(id)).toEqual({ cardId: id });
    expect(parseCardInput(formatShortCode(id))).toEqual({ short: id.slice(0, 8) });
    expect(parseCardInput('hello')).toBeNull();
    expect(parseCardInput('')).toBeNull();
    expect(parseCardInput('https://evil.example/x')).toBeNull();
    expect(parseCardInput('UUUUUUUU')).toBeNull(); // U is not Crockford
  });
});

describe('decideStamp', () => {
  const base = { cardId: 'X', cafeId: 'cafe-a', count: 2, redeemed: false, lastStampAt: 0 };
  it('applies the double-stamp interval only once the card has stamps', () => {
    expect(decideStamp({ ...base, lastStampAt: 1000 }, 'cafe-a', 9, 30_000, 60_000)).toEqual({ ok: false, error: 'too_soon' });
    expect(decideStamp({ ...base, count: 0, lastStampAt: 1000 }, 'cafe-a', 9, 30_000, 60_000)).toEqual({ ok: true, count: 1 });
    expect(decideStamp({ ...base, lastStampAt: 1000 }, 'cafe-a', 9, 61_000, 60_000)).toEqual({ ok: true, count: 3 });
  });
});

describe('join', () => {
  it('creates a card at 0 with only the allowed fields and returns a save link', () => {
    const s = setup();
    const { res, card } = s.join();
    expect(res).toEqual({ ok: true, link: 'https://pay.google.com/gp/v/save/x' });
    expect(Object.keys(card).sort()).toEqual(['cafeId', 'cardId', 'count', 'lastStampAt', 'passId', 'redeemed']);
    expect(card).toMatchObject({ cafeId: 'cafe-a', count: 0, redeemed: false });
    expect(card.cardId).toHaveLength(26);
    expect(card.passId).not.toBe(card.cardId);
  });

  it('rejects an unknown café', () => {
    const s = setup();
    expect(handleRequest({ action: 'join', cafe: 'nope' }, s.deps)).toEqual({ ok: false, error: 'unknown_cafe' });
    expect(s.deps.store.rows.size).toBe(0);
  });

  it('rate-limits joins', () => {
    const s = setup();
    for (let i = 0; i < 5; i++) expect(s.join().res.ok).toBe(true);
    expect(s.join().res).toEqual({ ok: false, error: 'busy' });
  });

  it('removes the card again if the wallet call fails', () => {
    const s = setup();
    s.deps.wallet.fail = true;
    expect(s.join().res).toEqual({ ok: false, error: 'wallet_error' });
    expect(s.deps.store.rows.size).toBe(0);
  });
});

describe('stamp', () => {
  let s, card;
  beforeEach(() => { s = setup(); card = s.join().card; });

  it('increments the count and updates the pass', () => {
    const res = s.stamp(card.cardId);
    expect(res).toMatchObject({ ok: true, walletSynced: true, card: { count: 1, target: 9, full: false } });
    expect(s.deps.store.get(card.cardId).count).toBe(1);
    expect(s.deps.wallet.calls.at(-1)[0]).toBe('updateCount');
  });

  it('works with the typed short code', () => {
    const res = s.stamp(formatShortCode(card.cardId).toLowerCase());
    expect(res).toMatchObject({ ok: true, card: { count: 1 } });
  });

  it('ignores a second stamp on the same card within 60 seconds', () => {
    expect(s.stamp(card.cardId).ok).toBe(true);
    s.tick(59_000);
    expect(s.stamp(card.cardId)).toEqual({ ok: false, error: 'too_soon' });
    expect(s.deps.store.get(card.cardId).count).toBe(1);
    s.tick(2_000);
    expect(s.stamp(card.cardId)).toMatchObject({ ok: true, card: { count: 2 } });
  });

  it('rejects a card that belongs to a different café', () => {
    expect(s.stamp(card.cardId, CAFE_B)).toEqual({ ok: false, error: 'wrong_cafe' });
    expect(s.deps.store.get(card.cardId).count).toBe(0);
  });

  it('does not find another café\'s card by short code', () => {
    expect(s.stamp(formatShortCode(card.cardId), CAFE_B)).toEqual({ ok: false, error: 'not_found' });
  });

  it('rejects a wrong or missing secret', () => {
    expect(s.stamp(card.cardId, CAFE_A, 'wrong')).toEqual({ ok: false, error: 'unauthorised' });
    expect(s.stamp(card.cardId, CAFE_A, '')).toEqual({ ok: false, error: 'unauthorised' });
    expect(s.stamp(card.cardId, CAFE_A, CAFE_B.secret)).toEqual({ ok: false, error: 'unauthorised' });
    expect(s.deps.store.get(card.cardId).count).toBe(0);
  });

  it('rejects unknown and malformed codes', () => {
    expect(s.stamp(base32Encode([...randomBytes(16)]))).toEqual({ ok: false, error: 'not_found' });
    expect(s.stamp('')).toEqual({ ok: false, error: 'bad_code' });
    expect(s.stamp('hello world')).toEqual({ ok: false, error: 'bad_code' }); // 10 chars
    expect(s.stamp('ABCD-EFG!')).toEqual({ ok: false, error: 'bad_code' });
  });

  it('stops at the target and reports the card as full', () => {
    for (let i = 0; i < 9; i++) { expect(s.stamp(card.cardId).ok).toBe(true); s.tick(61_000); }
    expect(s.stamp(card.cardId)).toMatchObject({ ok: false, error: 'full', card: { count: 9, full: true } });
    expect(s.deps.store.get(card.cardId).count).toBe(9);
  });

  it('keeps the stamp when the wallet update fails (server is the truth)', () => {
    s.deps.wallet.fail = true;
    expect(s.stamp(card.cardId)).toMatchObject({ ok: true, walletSynced: false, card: { count: 1 } });
    expect(s.deps.store.get(card.cardId).count).toBe(1);
  });

  it('uses the per-café target', () => {
    const b = s.join(CAFE_B).card;
    for (let i = 0; i < 3; i++) { s.stamp(b.cardId, CAFE_B); s.tick(61_000); }
    expect(s.stamp(b.cardId, CAFE_B)).toMatchObject({ error: 'full', card: { count: 3, target: 3 } });
  });
});

describe('redeem', () => {
  let s, card;
  const fill = () => { for (let i = 0; i < 9; i++) { s.stamp(card.cardId); s.tick(61_000); } };
  beforeEach(() => { s = setup(); card = s.join().card; });

  it('refuses a card that is not full', () => {
    s.stamp(card.cardId);
    expect(s.redeem(card.cardId)).toEqual({ ok: false, error: 'not_full' });
  });

  it('marks the card redeemed and issues a fresh card on the same pass', () => {
    fill();
    const res = s.redeem(card.cardId);
    expect(res).toMatchObject({ ok: true, walletSynced: true, card: { count: 0, target: 9, full: false } });
    expect(s.deps.store.get(card.cardId)).toMatchObject({ redeemed: true, count: 9 });
    const fresh = [...s.deps.store.rows.values()].find((c) => !c.redeemed);
    expect(fresh).toMatchObject({ passId: card.passId, count: 0, cafeId: 'cafe-a' });
    expect(fresh.cardId).not.toBe(card.cardId);
    const [name, oldArg, newArg] = s.deps.wallet.calls.at(-1);
    expect(name).toBe('markRedeemed');
    expect(oldArg.cardId).toBe(card.cardId);
    expect(newArg.cardId).toBe(fresh.cardId);
  });

  it('cannot redeem the same card twice', () => {
    fill();
    expect(s.redeem(card.cardId).ok).toBe(true);
    expect(s.redeem(card.cardId)).toEqual({ ok: false, error: 'redeemed' });
    expect([...s.deps.store.rows.values()].filter((c) => !c.redeemed)).toHaveLength(1);
  });

  it('a screenshot of the old pass is useless after redemption', () => {
    fill();
    s.redeem(card.cardId);
    s.tick(61_000);
    expect(s.stamp(card.cardId)).toEqual({ ok: false, error: 'redeemed' });
    expect(s.stamp(formatShortCode(card.cardId))).toEqual({ ok: false, error: 'not_found' });
  });

  it('the fresh card can be stamped straight away', () => {
    fill();
    const res = s.redeem(card.cardId);
    const fresh = [...s.deps.store.rows.values()].find((c) => !c.redeemed);
    expect(res.card.shortCode).toBe(formatShortCode(fresh.cardId));
    expect(s.stamp(fresh.cardId)).toMatchObject({ ok: true, card: { count: 1 } });
  });

  it('a different café cannot redeem the card', () => {
    fill();
    expect(s.redeem(card.cardId, CAFE_B)).toEqual({ ok: false, error: 'wrong_cafe' });
  });
});

it('rejects unknown actions', () => {
  expect(handleRequest({ action: 'drop_table' }, setup().deps)).toEqual({ ok: false, error: 'unknown_action' });
  expect(handleRequest(null, setup().deps)).toEqual({ ok: false, error: 'unknown_action' });
});
