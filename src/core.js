// src/core.js — jeviter core. Zero deps. Browser-native (ESM), Node, Deno.
// Doctrine (pinned by tests, not comments):
//   1. No belief, no refusal — the first pull SEEDS the boundary and is
//      not news. 2. Every silenced pull is booked: a silence you cannot
//      audit is indistinguishable from a hang. 3. The threshold is
//      dynamic (mean + k·σ of accepted gains) — a fixed line is a
//      target; this moves. 4. THE RATCHET: a fixed-amplitude world is
//      silenced after exactly one admission. Adversarial resonance is
//      impossible by construction — the classifier is amplitude-
//      adaptive, not amplitude-sensitive.

import { fnv1a64, Q16, profile, klGain, dynamicThreshold } from './profile.js';

export class Ledger {
  constructor(cell = 'jeviter') {
    this.cell = cell; this.entries = []; this.tail = 0n;
  }
  book(state, payload, kind, extra = {}) {
    const prev = this.tail;
    const body = JSON.stringify({ cell: this.cell, seq: this.entries.length,
      state, kind, payload: JSON.stringify(payload).slice(0, 200),
      extra, prev: prev.toString(16).padStart(16, '0') });
    this.tail = fnv1a64(body);
    this.entries.push({ body, hash: this.tail });
    return this.tail;
  }
  verify() {  // replay from genesis; tamper breaks at its own row
    let prevExpected = 0n; // genesis: book() seeds prev = this.tail = 0n
    for (const e of this.entries) {
      let bodyPrev;
      try { bodyPrev = BigInt('0x' + JSON.parse(e.body).prev); }
      catch { return false; } // unparseable body or missing prev field
      if (bodyPrev !== prevExpected) return false; // prev-link: forged body with a recomputed self-hash dies HERE
      const h = fnv1a64(e.body);
      // entries read back from JSONL carry the hash as 16 hex chars
      const hex = typeof e.hash === 'bigint' ? e.hash.toString(16).padStart(16, '0') : e.hash;
      if (h.toString(16).padStart(16, '0') !== hex) return false; // self-hash: any byte of the body was touched without recomputing
      prevExpected = h;
    }
    return true;
  }
}

// Read a persisted ledger back (scan/doctor): verify the chain from genesis
// and name what the silence pattern says — the honest-negative twin of the
// iterator. A ledger that verifies with 0 events is a QUIET stream (receipted
// quiet, not a hang); a broken chain names its own row.
export function scanLedger(entries) {
  const kinds = {};
  let brokenAt = null;
  let brokenWhy = '';
  let h = 0n;
  let prevExpected = 0n; // genesis
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    let bodyPrev = null;
    try {
      bodyPrev = BigInt('0x' + JSON.parse(e.body).prev);
    } catch { brokenAt = i; brokenWhy = 'unparseable body or missing prev'; break; }
    if (bodyPrev !== prevExpected) { brokenAt = i; brokenWhy = 'prev-link mismatch (rewritten row with recomputed hash)'; break; }
    h = fnv1a64(e.body);
    let stored;
    try { stored = typeof e.hash === 'bigint' ? e.hash : BigInt('0x' + String(e.hash)); }
    catch { brokenAt = i; brokenWhy = 'missing or unreadable hash'; break; }
    if (h !== stored) { brokenAt = i; brokenWhy = 'self-hash mismatch (body touched without recompute)'; break; }
    prevExpected = stored;
    let kind = 'unknown';
    try { kind = JSON.parse(e.body).kind || 'unknown'; } catch { brokenAt = i; break; }
    kinds[kind] = (kinds[kind] || 0) + 1;
  }
  const verified = brokenAt === null;
  const events = kinds.event || 0;
  const silences = (kinds.silence || 0) + (kinds.shed || 0);
  let reading;
  if (!verified) {
    reading = `TAMPER — chain breaks at row ${brokenAt} (${brokenWhy || 'its own row names it'})`;
  } else if (entries.length === 0) {
    reading = 'EMPTY — no receipts; nothing to audit yet';
  } else if (events === 0) {
    reading = `QUIET — ${entries.length} receipts, 0 events: receipted quiet, not a hang`;
  } else {
    reading = `ALIVE — ${events} event(s), ${silences} silence(s) booked, `
      + `admission ${(100 * events / (events + silences)).toFixed(1)}%`;
  }
  return { verified, brokenAt, entries: entries.length, kinds, events, silences, reading };
}

export class JevIterator {
  constructor(stream, { k = 2.0, ledger = new Ledger(), profileFn = profile } = {}) {
    this.stream = stream[Symbol.asyncIterator]
      ? stream[Symbol.asyncIterator]()
      : (stream[Symbol.iterator] ? stream[Symbol.iterator]() : stream);
    this.k = k; this.ledger = ledger; this.profileFn = profileFn;
    this.last = null; this.pulls = 0; this.emitted = 0; this.accepted = [];
  }
  threshold() { return dynamicThreshold(this.accepted, this.k); }
  async next() {
    for (;;) {
      const step = await this.stream.next();
      if (step.done) {
        this.ledger.book({ pulls: this.pulls }, {}, 'exhausted', { emitted: this.emitted });
        return { done: true, value: undefined };
      }
      this.pulls++;
      const raw = typeof step.value === 'string' ? step.value
        : JSON.stringify(step.value ?? '');
      const reading = this.profileFn(raw);
      if (this.last === null) {
        this.last = reading;
        this.ledger.book({ pulls: this.pulls }, { text: raw.slice(0, 64) }, 'seed',
          { note: 'belief established; not news' });
        continue;
      }
      const gain = klGain(this.last, reading);
      const th = this.threshold();
      if (gain <= th) {
        this.ledger.book({ pulls: this.pulls }, { text: raw.slice(0, 64) }, 'silence',
          { gain: +gain.toFixed(6), th: +th.toFixed(6) });
        continue;
      }
      this.last = reading;
      this.accepted.push(gain);
      this.emitted++;
      this.ledger.book({ emitted: this.emitted }, { text: raw.slice(0, 64) }, 'event',
        { gain: +gain.toFixed(6), th: +th.toFixed(6) });
      return { done: false, value: { text: step.value, gain, threshold: th,
        pulls: this.pulls, tick: this.emitted } };
    }
  }
  [Symbol.asyncIterator]() { return this; }
}

// Homeostatic throttle: wrap fn; familiar calls are shed (receipted),
// surprising calls escalate. The ratchet is anti-DoS armor: alternating
// payloads cannot buy perpetual escalation.
export class Throttle {
  constructor(fn, { k = 2.0, window = 16, ledger = new Ledger('jeviter-throttle'),
                    profileFn = profile } = {}) {
    this.fn = fn; this.k = k; this.window = window; this.ledger = ledger;
    this.profileFn = profileFn; this.boundary = [];
    this.accepted = []; this.escalated = 0; this.shed = 0;
  }
  belief() {
    if (!this.boundary.length) return null;
    return this.profileFn(this.boundary.map((p) => p._raw).join(' '));
  }
  call(text, ...args) {
    const reading = this.profileFn(text);
    const base = this.belief();
    if (base === null) {
      this.boundary.push({ ...reading, _raw: text });
      this.escalated++;
      this.ledger.book({ escalated: this.escalated }, { text: text.slice(0, 64) },
        'escalated', { note: 'seed' });
      return this.fn(text, ...args);
    }
    const gain = klGain(base, reading);
    const th = dynamicThreshold(this.accepted, this.k);
    if (gain <= th) {
      this.shed++;
      this.ledger.book({ shed: this.shed }, { text: text.slice(0, 64) }, 'shed',
        { gain: +gain.toFixed(6), th: +th.toFixed(6) });
      return undefined;
    }
    this.accepted.push(gain);
    this.boundary.push({ ...reading, _raw: text });
    this.boundary = this.boundary.slice(-this.window);
    this.escalated++;
    this.ledger.book({ escalated: this.escalated }, { text: text.slice(0, 64) },
      'escalated', { note: 'surprise' });
    return this.fn(text, ...args);
  }
}
