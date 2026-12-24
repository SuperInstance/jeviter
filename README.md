# jeviter

![CI](https://github.com/SuperInstance/jeviter/actions/workflows/ci.yml/badge.svg)

**Don't poll. Rest, and react.**

Homeostatic iteration for any agentic system. Replace `for (const event of stream)`
with iteration that yields only when the world actually moves — and books every
silence so a quiet stream is a *receipted* quiet stream, not a hang.

## Why

A `for` loop pulls every tick whether or not the world changed. An agent doing
that on a log tail, an SSE feed, a message queue, or an LLM output stream burns
context, tokens, and attention on repetition. jeviter inverts it: `next()` pulls
until the stream *surprises* a sliding boundary belief, then yields once.

Three laws, pinned by tests rather than promises:

1. **No belief, no refusal.** The first pull seeds the boundary — seeding is not news.
2. **Every silence is booked.** A silenced pull writes a receipt. A silence you
   cannot audit is indistinguishable from a hang.
3. **The threshold is alive.** Dynamic: mean + k·σ over admitted gains. A fixed
   line is a target; this moves.

And the finding that makes it armor: **the ratchet.** A world flipping between
two shapes is silenced after at most two admissions (for k ≥ 1): the threshold
sets itself from what it has admitted, and the next return leg lands under it.
In `Throttle` form: a flood of identical requests self-sheds (an
alternating-payload attacker *cannot* buy perpetual escalation), compute flows
to the genuinely unexpected.

## What jeviter cannot see

The default gain compares only the **mix of character classes** (vowels,
consonants, digits, separators, other), not the words. `aaaa` followed by
`1111` scores exactly 0 and is silenced, because a class that vanishes or
appears from nothing contributes nothing to `klGain`. A line that says something
new in the same letter mix can be silenced too. `klGainStrict` in
`src/profile.js` counts category swaps, but `JevIterator` and `Throttle` do not
use it yet.

## What the ledger shows, and what it does not

`scan` catches a row that was edited, reordered, duplicated, or removed from
the start or middle. A hash chain alone cannot show:

- **removal of the newest rows**: what is left is still a valid chain;
- **a rewrite of the whole chain**: anyone can recompute every hash.

To catch those, keep the latest hash somewhere the writer cannot change (an
outside witness) and compare. FNV-1a is a fast checksum, not a cryptographic
hash. Each row stores only the first 64 characters of its line, so it does not
prove what the rest of the line said (and those 64 characters are in the file:
mind secrets). One writer per ledger file: two writers fork the chain, and
`scan` reports it. After a crash mid-write, `scan` refuses the torn file and
`tail` will not append to it.

## Canon-compatible

The ledger hash-chain is fnv1a-64 over UTF-8 — pinned to the fleet's café vector
`fnv1a64("café Δ 日本語") === 0x24a555471370b18d`, the same function
[jev-quilt](https://github.com/SuperInstance/jev-quilt)'s Bookkeeper uses for its
payload hashes. The function is shared; the ledger formats are not
interchangeable. Profiles are exact BigInt rationals, converted to floating
point to compute the gain.

## Install / use

Node 18 or newer, no dependencies. Not on the npm registry yet, so clone it:

```bash
git clone https://github.com/SuperInstance/jeviter.git && cd jeviter
npm test                       # node --test
node src/cli.js tail app.log --ledger app.ledger.jsonl
node src/cli.js follow https://example.com/stream --k 1.5
node src/cli.js scan app.ledger.jsonl   # verify chain + name the silence pattern
node src/cli.js tui app.log --ledger app.ledger.jsonl  # live instrument panel (TTY)
node src/mcp.js                # MCP stdio server (Claude Desktop, fleet agents)
```

```js
import { JevIterator, Ledger } from 'jeviter';
const streamOfLines = ['INFO ok', 'INFO ok', 'ERROR 500 !!! 123456'];
const it = new JevIterator(streamOfLines, { k: 2, ledger: new Ledger('my-cell') });
for await (const ev of it) {
  // ev: { text, gain, threshold, pulls, tick } — the world moved
}
```

MCP tools: `jeviter_tail`, `jeviter_next`, `jeviter_throttle`, `jeviter_ledger_verify`; ADE bridge tools: `fleet_doctrine`, `fleet_spec_fidelity`, `fleet_collab_read`.

## Surfaces

| Surface | Status |
|---|---|
| Core ESM (browser/Node/Deno) | ✅ zero-dep |
| CLI (`tail`, `follow`, `scan`, stdin `digest`) | ✅ |
| TUI (`tui` — instrument panel, silences rendered as data) | ✅ zero-dep ANSI |
| Org firehose watch (in service) | ✅ `examples/org-watch.js` |
| MCP stdio server | ✅ |
| Dreaming consolidation cell (receipted sleep) | ✅ `src/dream.js` |
| Vibe→Spec distiller (`distill` — persona playtest → checked CANON stub) | ✅ seed 3 |
| TUI (valve dashboard) | designed — threshold, gain histogram, silence counter |
| Python port | exists as `jev_quilt/jeviter.py` (same doctrine) |

## Vibe→Spec distiller (SDAD seed 3)

`src/distill.js`: a persona playtest transcript goes in; a machine-checked
CANON.md stub comes out. Every lesson must cite transcript lines that resolve
(CITATION); repeats of already-pinned lessons book silence, never re-pin (DUP);
new lessons pass through the Throttle — the surprising escalate as receipts, the
familiar are receipted silence (JEV GATE); and the rendered stub is re-parsed
and verified, hashes recomputed against the transcript (WELL-FORMEDNESS).
REFUSED lessons are named, never silently dropped; malformed input yields a
refused receipt and an honest empty stub, never a throw. `docs/VIBE-DISTILL.md`
states the doctrine; the stub is the spec surface `src/fidelity.js` meters.

```
node examples/vibe-distill.js --check
```

## Doctrine provenance

Born in jev-quilt's classifier lab (E5–E7): cascade non-monotonicity, the
amplitude-invariance sweep, and the throttle sense-organ lesson (letter-class
profiles beat chaotic per-char hashes — KL must always have mass to compare).

---

## Documentation

Wave-69 documentation package (task 69-doc-b). Start here by audience:

- **Agent onboarding (zero-shot entry)**: [docs/ONBOARDING.md](./docs/ONBOARDING.md) — identity, verify-commands, reading order, gotchas, frontier.
- **End users**: [docs/USER-GUIDE.md](./docs/USER-GUIDE.md) — install, first success (real captured output), everyday tasks, troubleshooting, FAQ.
- **Developers**: [docs/DEVELOPER-GUIDE.md](./docs/DEVELOPER-GUIDE.md) — code layout, core concepts, how to add cells/verbs, testing, conventions.
- **Engineers / operators**: [docs/ENGINEERING-NOTES.md](./docs/ENGINEERING-NOTES.md) — architecture, invariants, failure modes, cost envelope, design decisions.
- **Executives**: [docs/CTO-BRIEF.md](./docs/CTO-BRIEF.md) — value, maturity, risks, strategic options.
- **Index of all deeper knowledge**: [docs/KNOWLEDGE-MAP.md](./docs/KNOWLEDGE-MAP.md) — ledgers, docs, cells, and journal Task IDs, one line each.

## License

MIT, see [LICENSE](./LICENSE).
