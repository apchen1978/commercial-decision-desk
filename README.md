# Commercial Decision Desk

**NORTH STAR:** Build the smallest credible **Commercial
Decision Workbench** that a business decision-maker can use **without an API key** to
assess one opportunity from **input → evidence → recommendation → human decision**.

Decision-support for one question: **"Should we pursue this overseas commercial
opportunity now?"**

A convergence proof — **not** a production product. No backend, no database,
no persistence, no API keys, no real prospect data. The decision engine and every
assessment make no network calls; the single exception is the optional,
user-initiated **reference exchange rate** (see *Payment security and currency*),
a GET that carries only a currency pair.

> Every feature/gate decision is measured against the north star: does it make the
> workbench *smaller* or *more credible* for a single-opportunity, decision-maker-driven
> assessment? **FEATURE DEPTH ≠ EVIDENCE DEPTH.**

## Core principle

> The human defines the decision boundary. The tool works inside it.

The desk assembles evidence, applies deterministic rules, and recommends a
**decision-support state**. It never contacts, negotiates, quotes, commits,
approves, or rejects anything. The final commercial decision always belongs to
the human.

## Run

```bash
# any static server works (no build step)
python -m http.server 8080
# or: npx serve .
```

## Workbench tools (companion pages, no engine changes)

Small deterministic companions to the desk — pure client-side, no API key,
no backend, no persistence, and no network of their own. They **present and classify only**;
every threshold, ranking and decision stays with the human.

- `margin.html` — **Trade Margin & Cost Calculator** (`margin-calculator.js`,
  21/21 tests): net contribution = revenue − direct − trade − deal-specific −
  contingency; effective margin in bps; a display-only cost-shift line; the
  threshold is **caller-declared**, never invented (`NO_THRESHOLD` when absent).
- `ledger.html` — **Decision Ledger** (`workbench-ledger.js`, 19/19 tests):
  export the desk's recommendation as a JSON decision asset; the review page is
  a read-only local-file viewer (FileReader, no server). Human decision is
  recorded separately and never fabricated.
- `quote-basis.html` — **Quote Basis Ledger** (`quote-basis-ledger.js`,
  28/28 tests): compares quotes by Incoterm, currency, responsibility and
  amount. **Rule 4 discipline:** mixed bases / mixed currencies / incomplete
  entries are `NOT_COMPARABLE` and never ranked; the tool does not silently
  convert FX. A sorted view appears only when the set is comparable, and is
  labeled "reference only".

Tests: `node margin-calculator.test.mjs` · `node workbench-ledger.test.mjs` ·
`node quote-basis-ledger.test.mjs`.

## Files

- `index.html` — one-screen flow: Opportunity → Evidence → Commercial →
  Payment Exposure → WHY/WHY NOT/UNKNOWN → Decision Brief → Human Decision
- `app.js` — client-side rendering (no framework)
- `fixtures.js` — the demo opportunity (clearly labeled)
- `decision-engine.js` — pure, deterministic rules + payment math
- `verify.mjs` — automated hard-rule + determinism checks

## Demo scenario (OPP-2026-008)

A Gulf-region hospitality procurement desk invites international suppliers to
quote interior products for a multi-property rollout.
Strong Buyer Fit and Category Fit; a **material payment-terms contradiction**
(90-day vs 30% advance) is unresolved; indicative volumes are
VERIFICATION_REQUIRED; installation/customs liability is outside the standard
scope; three quote bases are **not comparable**; one payment event is
incomplete.

The fixture is designed to land on a genuine human trade-off: escalate to
resolve the contradiction, proceed conditionally on written terms, hold for
volume evidence, or decline on the liability scope.

## Decision rules (hard rules, enforced deterministically)

1. Weak/irrelevant Category Fit can never produce `PURSUE_NOW`.
2. A material contradiction is surfaced visibly and blocks `PURSUE_NOW`
   (recommendation moves to `ESCALATE`).
3. Missing commercial terms stay `UNKNOWN`; incomplete terms allow
   `HOLD_FOR_EVIDENCE`.
4. Non-comparable quote bases are never ranked.
5. Payment exposure is calculated **only** from complete payment-event inputs;
   otherwise it is `UNKNOWN` and not calculated.
6. Payment concentration means payment commitments only.
7. Exposure is never described as cash balance, liquidity, affordability, cash
   shortfall, or credit capacity (disclosure shown in the UI).
8. The final commercial decision always belongs to the human.

The desk **consults positive evidence** (Buyer Fit, Evidence Quality) when
forming its recommendation — no weighting/scoring is used. `PURSUE_NOW` is
recommended only when every gate is clear (acceptable Category Fit, no
material contradiction, complete commercial terms, complete payment events,
no blocking UNKNOWN) **and** Buyer Fit and Evidence Quality are strong.
LOW/UNKNOWN Evidence Quality prefers `HOLD_FOR_EVIDENCE`. Human approval is
still required in every case.

## Deterministic calculations

- Payment exposure: sum of complete committed events; peak rolling N-day
  window (default 7); per-event share; single-buyer concentration. Pure
  function of the fixture — identical output on every run.
- Recommendation: pure rule evaluation (`decision-engine.js`).

## Commercial Momentum v0.1 (decision-maker-governed heuristic, not calibrated)

The result snapshot presents three deliberately separate signals:

- **Commercial Momentum (0–100 when at least two signals are known)** — a
  deterministic, reviewable heuristic showing how supportive the currently
  known commercial signals are. It uses only Buyer Fit (30), Product Fit (30),
  Import Openness (15), Commercial Feasibility (15), and fully calculated Known
  Economics (10). UNKNOWN dimensions are excluded rather than penalized; with
  fewer than two known signals the index is not formed.
- **Evidence Coverage (0–100%)** — how much of a defined commercial evidence
  set is recorded or partially recorded: Buyer Fit (12), Product Fit (12),
  Import Openness (10), Commercial Feasibility (10), Terms (14), Payment
  Structure (12), Quote Comparability (10), KYC status (8), Economics (8), and
  Buyer Authority (4). Incomplete terms and payment events can receive partial
  coverage; a recorded adverse finding still counts as covered evidence, not as
  a favourable outcome. Coverage is distinct from Momentum and evidence quality.
- **Current Position** — the existing deterministic recommendation from
  `evaluateDecision()`.

Commercial Momentum is **not** a close probability, win rate, credit score,
approval, or recommendation. It does not consume KYC, margin, contradictions,
blocking UNKNOWNs, or the current decision state; those remain visible through
the frozen Decision Core. Therefore high Momentum can coexist with a low
Coverage score or `DO_NOT_PURSUE` (for example, a verified KYC veto).

## Validation

```bash
node verify.mjs
```

Checks: all hard rules, UNKNOWN stays UNKNOWN, contradiction visible,
deterministic payment reproducible (two runs identical), disclosure present,
human approval required, network policy (only the optional rate source may make a request, and only a plain GET with a currency pair), no persistence in the engine, no real records.

### First-visit guide

A first-time visitor gets a short bilingual guide (`guide-copy.js`, wired in `app.js`): what the
page answers, how to read it in 4 steps, what the five recommendations mean, and that the data is a
demo. It opens once per visit (`sessionStorage`), can be reopened from the button under the title,
and direct sample or blank links skip it, as does `?guide=0`. The sample opens with a reply exercise that leaves all evidence and approvals intact. The Evidence Room shows the 4 most useful blocks first and keeps the
rest under "More detail". Test: `node guide.test.mjs`.

## Documented boundaries (evidence-depth experiment findings)

These are **explicit contract boundaries** — documented so callers and reviewers
share the same expectations. They are not defects by themselves; they define
what the engine does and does not evaluate.

### Evidence freshness / expiry is NOT evaluated (S08 finding)

The decision engine evaluates **evidence quality values only**. It does **not**
evaluate how fresh evidence is — no expiry timestamp, no staleness check, no
age threshold. A verification note from 14 months ago is treated exactly like
one from yesterday if both carry the same dimension value.

Freshness / expiry screening is currently a **human responsibility** at intake.
There is deliberately **no universal expiry threshold** — a 90-day-old price
confirmation may be useless while a 2-year-old buyer relationship record may
still matter; only domain judgment can decide. If you want an engine-level
expiry gate, that is a separate, approved design decision — not something
this engine invents on its own.

### Contradiction records are expected to be normalized UPSTREAM (S12 finding)

`evaluateDecision()` reads the opportunity's `contradictions` array **as given**.
The engine does **not** scan evidence notes or free text to detect contradictions
itself. Callers / the human workflow are expected to **normalize contradiction
records before calling `evaluateDecision()`** — i.e., conflicting evidence must
already be registered as entries in `contradictions` (with `material: true` and
`status: "UNRESOLVED"`) for Rule 2 to fire.

This is a documented responsibility boundary: the engine reflects registered
contradictions; it does not discover them. There is no automatic NLP/agent-based
contradiction detection, and none is planned under the current scope.

### Urgent-order caller discipline: unknown supplier-switch reason (proposal 2, accepted 2026-08-23)

> When an urgent opportunity has an unknown supplier-switch reason, the caller must
> register it as a blocking UNKNOWN. The engine will return `HOLD_FOR_EVIDENCE`; it
> will not infer whether the buyer is a red flag.

This is a **caller discipline rule, not an engine gate** — verified directly by the
urgent-signal boundary experiment (U-S2/U-S4): injecting `{id:"U-SWITCH-REASON",
blocksPursue:true}` into `unknowns[]` and re-running the unmodified
`evaluateDecision()` yields `HOLD_FOR_EVIDENCE` through the existing
blocking-UNKNOWN rule. The engine does NOT consume a structured `urgency` field and
does NOT auto-judge urgency as positive or negative — the direction judgment
("urgent = red flag") is C-bucket human intuition (single domain source F;
interview 003 deferred). No structured `urgency` field is implemented (it would be
a convenience, not a capability gap).

### Malformed dimension values fail closed (S10 fix)

Dimension values outside the accepted vocabulary
(`HIGH / STRONG / MEDIUM / LOW / WEAK / UNKNOWN / NONE / IRRELEVANT`, or empty)
are **not** silently treated as a meaningful level. `evaluateDecision()` marks
the dimension invalid, surfaces it in `reasons`, and fails closed to the
evidence-required path — the recommendation becomes `HOLD_FOR_EVIDENCE` and
`PURSUE_NOW` / `PURSUE_CONDITIONALLY` are unavailable.

### Duplicate payment events are de-duplicated (S11 fix)

`paymentExposure()` de-duplicates complete payment events by
`(label, amountCny, daysFromSign)`, preserving first occurrence. Duplicate
inputs no longer silently inflate committed exposure. `dedupedCount` reports how
many duplicate complete events were dropped (0 for clean inputs).

### KYC / sanctions gate (2026-08-23)

`evaluateDecision()` reads an optional structured `kyc` field:

- `kyc.status` — `CLEAR` / `INCOMPLETE` / `ADVERSE`
- `kyc.sanctionsHit`, `kyc.adverseFinding`, `kyc.beneficialOwnerVerified`

Gate semantics (verified by the KYC boundary experiment, 10/10 PASS):

- **Sanctions hit / adverse finding → `DO_NOT_PURSUE`** — a one-vote veto,
  regardless of margin, insurance availability, or commercial signals
  (matches the domain-record claim "利潤再高都沒用 / 公司能不能活的問題").
- **KYC incomplete / beneficial owner unverified → `HOLD_FOR_EVIDENCE`** —
  evidence-required; insurance availability does NOT clear this gate.
- **Clear or absent `kyc` field → gate transparent** — clean-input behavior
  unchanged (no field = no gate).

The `kycGate` result field reports `SANCTIONS_VETO` / `KYC_INCOMPLETE` /
`CLEAR` / `ABSENT`. No scoring, no new decision states, no new dependencies.
KYC gate semantics remain **provisional** (single domain source so far —
interview 002 pending) but the engine behavior is deterministic and tested.

### Margin gate (2026-08-23)

`evaluateDecision()` reads an optional structured `margin` field:

- `margin.bps` — gross margin in basis points (e.g. 500 = 5%)
- `margin.thresholdBps` — the **caller-declared** minimum viable margin. The engine
  does NOT invent a universal threshold (same discipline as S08 expiry: no
  threshold input, no gate).
- `margin.costPayer` / `margin.costType` — cost-shift signal (e.g.
  `costPayer:"SUPPLIER", costType:"CERTIFICATION"`).

Gate semantics (verified by verify.mjs + S19):

- **`bps < thresholdBps` → `DO_NOT_PURSUE`** — commercial-viability veto; the
  margin/cost killer becomes an independent, explainable gate. This is the
  **realized S15 future flip** (L3 lead: 5% margin + certification-cost shift was
  previously only `ESCALATE` on the authority contradiction; S19 proves it now
  vetoes with structured margin input).
- **Cost-shift to supplier alone → risk signal, not a veto** (the declared
  threshold comparison decides). When `bps < thresholdBps` AND cost is shifted to
  the supplier, the classification is `BELOW_THRESHOLD` (priority) — the cost-shift
  fact is still present in the input and can be surfaced through `reasons`.
- **Absent `margin` field → gate transparent**; and **if either `bps` or
  `thresholdBps` is missing, the gate reports `ABSENT`** — without both, the engine
  cannot judge "met" and must not claim `CLEAR` (it invents neither a threshold nor
  a margin figure). Clean behavior unchanged.

The `marginGate` result field reports `BELOW_THRESHOLD` / `COST_SHIFT` / `CLEAR` /
`ABSENT`. Margin gate semantics are **provisional** (interview 001 deferred) —
the threshold is a caller decision, never engine-invented.

## Scenario evidence

`scenario-test/` holds the evidence-depth experiment: a **21-scenario
matrix** (5/5 decision states, 8 adversarial types, 3 inbound-lead scans S13–S15,
3 KYC-gate regressions S16–S18, 1 margin-gate flip S19) with pre-declared
expectations, and a classification record.
Run it with:

```bash
node scenario-test/run-scenarios.mjs
```

S13–S15 are tagged `DEMO` + `PRE-MARGIN-GATE`: S15 (a 5%-margin custom-equipment
lead with certification costs shifted to the supplier) is the key edge case; S19
(`MARGIN-GATE` tag) proves the same case now vetoes (`DO_NOT_PURSUE`) once the
structured margin field declares bps below the caller threshold — the realized
S15 future flip. S16–S18 are tagged `DEMO` + `KYC-GATE` (sanctions veto /
KYC-incomplete HOLD / clear pass-through). See "Documented boundaries".
Current matrix: **21 scenarios — 19 PASS, 2 BASELINE_FIX_CONFIRMED, 0 FAIL,
deterministic** (re-run the command above to reproduce).

## Flip map (what would change the recommendation)

`flip-map.js` is an overview room, "What would flip the decision", that sits beside the Decision Path. It is **not a second decision engine**: every state it shows is produced by `evaluateDecision()` run on a hypothetical copy of the opportunity. It never mutates the opportunity, persists anything, or counts as evidence, and the human decision stays separate and final.

- **Route forward.** Confirmations are cleared one at a time in the engine's own gate order (KYC, contradictions, evidence floor, terms, payment events, blocking unknowns, then strong buyer fit and evidence) and the engine is re-run after each. A step shows the state it produces, or that the state does not move yet. Where a contradiction's `resolveWith` names another item (for example `CTR-1 / UNK-2`), that item is cleared with it. A missing fact that cannot be simulated (complete payment events) stops the route and asks for real data.
- **Masking.** Each confirmation is also tested alone. In the sample, only resolving CTR-1 changes the state on its own; every other confirmation stays masked behind that higher-priority gate.
- **The other direction.** Adverse findings (sanctions hit, unverified beneficial owner, weak category fit, low evidence, a declared margin threshold that is missed) are run through the real engine. One that changes nothing is reported as masked by a higher-priority gate.
- **Vetoes and reassessments** (sanctions, declared margin threshold, weak category fit) are terminal: more documents cannot change them, so no route is offered.
- **Economic headroom is presentation-only**, like `economics-bridge.js`. It shows how far the contribution margin sits above the decision-maker's minimum and never gates the engine, unless the decision-maker declares `margin.thresholdBps`. When a funding cost is entered (optional), the minimum is compared with the adjusted contribution margin after it, the same basis as the Trade Profit Navigator; without one the comparison is labelled "before funding cost". In the Gulf sample: 36,000 − 2,856 funding cost = 33,144, which is 4,344 above the 28,800 minimum.
- Works for the demo sample and for a user-entered opportunity. Test: `node flip-map.test.mjs`.

## Payment security and currency (L/C, credit insurance, FX)

Three dimensions that decide whether a deal's money actually arrives and what is left after conversion. The decision engine is **unchanged**: they reach it only as registered UNKNOWNs (`derived-unknowns.js`), the documented caller discipline.

- **Letter of credit and credit insurance** (`payment-security.js`). The open receivable is revenue less any confirmed advance (an unconfirmed advance leaves the whole revenue as an upper bound). An L/C counts only when it is in place **and confirmed by a bank**; insurance counts by its coverage. When both cover the same receivable the larger coverage is used, not the sum. A receivable with no cover registers a **blocking** UNKNOWN (`UNK-SEC`); it clears with cover, a sufficient advance, or the owner's written acceptance of the residual risk. An opportunity with no security information registers nothing and never reads as covered.
- **Currency exposure** (`fx-exposure.js`). Cost paid in a currency other than the quote currency, less any hedge, is sized against the headroom above the decision-maker's reference minimum: the break-even move, and the impact of 3 / 5 / 10% moves. It registers a **non-blocking** UNKNOWN (`UNK-FX`): a reminder, never a veto. The declared rate carries a date and a source; an unknown date is reported as unknown, not as stale.
- **Reference exchange rate** (`fx-rate-source.js`, optional). A button reads one public rate (European Central Bank reference via Frankfurter, falling back to open.er-api.com for currencies the ECB does not publish, such as TWD). It is a plain GET carrying only the currency pair, needs no API key, is cached in memory and rate-limited on the client, and fails closed. The result is shown next to the declared rate and never rewrites it, so a recorded assessment stays reproducible from its declared inputs.
- **Network policy.** Revised from "no network calls": the engine and all assessments stay network-free, and `verify.mjs` enforces that only `fx-rate-source.js` makes a request, that it is a body-less GET, that it carries no opportunity data, and that only the UI layer imports it.

Tests: `node payment-security.test.mjs`, `node fx-exposure.test.mjs`, `node fx-rate-source.test.mjs` (the network is faked; nothing touches the internet).

## Static asset versions

After editing local JS or CSS, run `node asset-versions.test.mjs --write` and commit the updated HTML alongside the changes. Run `node --test asset-versions.test.mjs` to detect stale content versions. GitHub Pages serves the checked-in HTML directly. The import maps cover the current static relative imports, with LF-normalized hashes. Existing cached HTML can remain until its own expiry.
