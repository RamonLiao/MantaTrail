# MantaTrail Frontend — UI Design Spec

> Date: 2026-06-20 · Track: Walrus (Sui Overflow 2026) · Status: design approved, pre-implementation
> Brand: **MantaTrail** · Tagline: `Every backtest leaves a trail you can prove.`
> Mascot: bioluminescent manta ray gliding through the lineage DAG, trailing a light trail (= lineage trail).
> Related: [UI backlog](2026-06-20-frontend-ui-backlog.md) (cut/deferred ideas) · raw tri-model review under `_ui-review-raw-2026-06-20/`

## 0. Scope & Decisions

| # | Decision | Choice |
|---|----------|--------|
| D1 | Goal | Full product UI; pick subset to show at demo time |
| D2 | Multi-agent | Agent panel is **MOCK** (no agent backend) — clearly labeled |
| D3 | Style | Dark bioluminescent deep-sea |
| D4 | Auth | zkLogin primary + dapp-kit wallet fallback (non-custodial; pipeline returns unsigned PTB) |
| D5 | Stack | React + `@mysten/dapp-kit-react` + React-Flow (DAG) |
| D6 | Design principle (from tri-model review) | **Visual complexity is a scarce resource — spend it only where "proof is happening".** Narrative motion budget = trail / proof / tamper. |

Backend already serving (consume, don't rebuild):
- Indexer reader REST: `/health`, `/workspaces`, `/workspaces/:id`, `/workspaces/:id/graph`, `/artifacts/:id`, `/listings`, `/listings/:id/subscriptions`
- Offchain API: `POST /backtest/run` → returns unsigned PTB
- Walrus aggregator HTTP gateway (blob fetch for tamper-verify)

Data shapes (from `offchain/src/indexer/types.ts`): ArtifactRow {artifactId, workspaceId, kind:number, walrusBlobIdHex, contentHashHex, creator, createdAtMs, encrypted}; EdgeRow {fromArtifact, toArtifact, transformKind}; WorkspaceRow; ListingRow; SubscriptionRow. u64 = string, u8 = number.

---

## 1. Layout & Navigation

### App Shell (in-app, logged-in — dense quant terminal register)
```
┌ TopBar 48px ─ 〜MantaTrail  [workspace ▾]   [testnet] [user ▾] ─┐
├ Side ┬──────────────────────────────────────────────────────────┤
│ Nav  │                  Main Content                              │
│ 220  │              (per-page render)                             │
│ →64  │                                                            │
├──────┴──────────────────────────────────────────────────────────┤
│ StatusBar 28px ─ ● indexer synced · cursor … · N ws · testnet     │
└──────────────────────────────────────────────────────────────────┘
```
- **TopBar (48px)**: logo + manta mark; workspace switcher (global scope); network badge; user menu (zkLogin avatar / wallet addr + logout).
- **SideNav (220px, collapsible→64px)**: Lineage / Artifacts / Backtest / Marketplace / Agents `[MOCK]` / Settings.
- **StatusBar (28px)**: live indexer cursor (`/health`), workspace count, network. Conveys "data is live & verifiable".

### Routing (workspace-scoped — mirrors API primary key `:id`)
`/w/:wsId/lineage` (default) · `/w/:wsId/artifacts/:artifactId` · `/w/:wsId/backtest` · `/w/:wsId/market` · `/w/:wsId/agents` · `/w/:wsId/settings`
Unauthed → landing page → after login → most recent workspace's Lineage.

| Nav | Page | Source |
|-----|------|--------|
| Lineage | DAG (home) | `/workspaces/:id/graph` |
| Artifacts | list/detail | graph nodes + `/artifacts/:id` |
| Backtest | trigger run | `POST /backtest/run` |
| Marketplace | listings/subs | `/listings`, `/listings/:id/subscriptions` |
| Agents `[MOCK]` | agent board | mock (labeled) |
| Settings | members/network | `/workspaces/:id` |

---

## 2. Pages & Components

### 2.1 Lineage (DAG home — the centerpiece)
React-Flow canvas. node = artifact, edge = lineage edge.
- `<LineageCanvas>` — node color by kind (dataset/strategy/result/other-reserved), kind icon, glow dot. Edge labeled by transformKind. **Stable topology** (no geometry wobble). `verified` badge per node.
- `<NodeInspector>` (right drawer, open on node click) — see 2.6 Verifier's Eye + kind/creator/createdAt/blobId/contentHash/encrypted; actions `[Verify]` `[Open in Walrus]` `[List for sale]`.
- `<GraphToolbar>` — fit / refresh / filter by kind.
- Empty state → "run your first backtest" CTA.

### 2.2 Artifacts
- `<ArtifactTable>` — id(short+copy), kind chip, creator, createdAt, encrypted, verified state. Source = graph nodes (already全量).
- `<ArtifactDetail>` — full-page detail (also reachable from DAG) + mini up/down-stream lineage graph.

### 2.3 Backtest
- `<BacktestForm>` — pick dataset + strategy artifact (from current ws) → `POST /backtest/run`.
- `<SignAndSubmit>` — unsigned PTB → zkLogin/wallet sign → submit.
- `<BacktestResultCard>` — stats (sharpe/return/maxDD/n_trades, **real values only**, short number-roll 150–250ms on land) + "new result artifact on-chain" + jump to Lineage to see node connect.
- Error mapping reuses backend HTTP codes (422 schema / 503 walrus / 400) → friendly messages.

### 2.4 Marketplace
- `<ListingGrid>` (`/listings`): artifact / seller / price / period.
- `<ListingDetail>`: subscriptions (`/listings/:id/subscriptions`) + `[Subscribe]` (unsigned PTB → sign).
- `<SubscriptionStatus>`: my subs / expiry. Seal-encrypted artifact → decrypt after subscribe (if Seal in scope; else mark plaintext).

### 2.5 Agents `[MOCK]`
- `<AgentBoard>` — Researcher/Backtester/Reviewer/Compliance cards, mock activity stream. Each activity links to a **real** artifact (mock narrative, real lineage). Top banner: `MOCK — agent backend not yet implemented`.

### 2.6 Verifier's Eye (shared, highest-credibility component) — MUST DO
The tamper-verify UI, in NodeInspector / ArtifactDetail. Replaces an abstract checkmark with checkable evidence:
```
on-chain expected : 0x7f3a…   (from indexer contentHashHex)
walrus blob        : <blobId>  (+ fetched bytes)
client recomputed  : 0x7f3a…   (sha256 of fetched blob, in-browser)
                     ✓ match   /  ✗ mismatch
```
Three mono tabular rows. Match → cyan underline; mismatch → dead/red. Fetch blob via Walrus aggregator (LRU-cached so verify never blocks on aggregator latency).
- `<VerifyBadge>` (compact, on nodes/rows) + `<VerifierEye>` (full strip in panel).
- States: `⟳ Verifying` / `✓ Verified` / `✗ Tampered`.

---

## 3. Visual System (design tokens)

### 3.1 Color
```
--bg-abyss: #060a14   --bg-surface: #0c1322   --bg-raised: #11192a   --bg-selected: #162238
--border: #1e2a44
--glow-cyan: #22d3ee (primary: link/focus)   --glow-purple: #a78bfa (secondary: strategy/agent)
--glow-cyan-dim: #0e7490   --glow-purple-dim: #6657b8
--kind-dataset: #38bdf8   --kind-strategy: #a78bfa   --kind-result: #2dd4bf   --kind-other: #64748b
--ok: #34d399 (verified)   --warn: #e7b85c   --error: #e97878 (tampered)
--text-hi: #f1f5f9 (titles) / #cbd5e1 (body) / #e6edf6 (high-weight data)
--text-mid: #94a3b8   --text-lo: #71809a   --text-disabled: #5b6b86
```
**Cyan semantic split (critical fix):** primary `#22d3ee` ≠ result node `#2dd4bf` ≠ verified `#34d399`. Never overload one cyan across all three.

### 3.2 Typography
- `--font-ui` Inter / system-ui. `--font-mono` JetBrains Mono **only for hash/address/blobId**.
- Metric numbers (sharpe/return) = Inter + `font-variant-numeric: tabular-nums` (full mono looks fragmented).
- Scale: page title `20/28 600` · section `14/20 600` · body `13/20 400` · label `12/16 500` · StatusBar `11/16 500` · hash `12/18 400`.

### 3.3 Spacing / radius / z
- spacing 4/8/12/16/24/32. Density: card pad `16` · toolbar `12/16` · table row `36` · control height `34` · node pad `12` · section gap `24`. SideNav row `36`.
- radius: control `6` · card `8` · DAG node `10` · large modal `14`.
- z: base 0 · sticky 10 · drawer 40 · modal 50 · toast 60.

### 3.4 Glow budget (2 layers — no decorative always-on glow in-app)
- **L1** hover/selection · **L2** verifying/success/tamper.
- Scale by element size: text/icon `0 0 6px /25%` · button `0 0 10px /20%` · node selected `0 0 18px /28%`.
- Rest = colored text/border only. focus `0 0 0 2px #22d3ee66`. verified = icon glow only. Border alpha tiers: rest 35% / hover 55% / selected 80%; bg tint 8–12%. Red glow only on `tampered`.

### 3.5 Motion tokens + hard rules
```css
--motion-micro:160ms --motion-response:280ms --motion-event:720ms
--motion-flow:3600ms --motion-ambient:12000ms
--ease-glide:cubic-bezier(.22,.61,.36,1)  /* manta */
--ease-arrive:cubic-bezier(.16,1,.3,1)    /* enter/confirm */
--ease-depart:cubic-bezier(.4,0,1,1)
--ease-pulse:cubic-bezier(.2,.8,.2,1)     /* verify ring */
```
Hard rules (no per-component ad-hoc animation):
1. ≤2 concurrent looping animations visible at once.
2. Glow only for flow / interaction-focus / state-event — never decoration.
3. **Motion direction obeys lineage**: success flows downstream, error flows upstream, confirm radiates inside-out.
4. `prefers-reduced-motion` → all motion degrades to static.

### 3.6 Verify / DAG motion (the spent budget)
- **Verify success**: green (not cyan). Sequence ~1.1s: edge light-dot → node brighten → green ring expand **once** → checkmark fast-draw (SVG stroke-dashoffset). No bounce.
- **Verify fail (tamper)**: edge light **extinguishes** + Verifier's Eye 3 rows turn red. Node counter-flow displacement `0→-4→2→-1→0` (~480ms). **No generic shake.** After: red border + tampered icon + text only.
- **Edge photon packet**: on verify, a light packet travels parent→child, synced to the actual verify step (not a permanent decoration). Fixed edge geometry.
- **Node swim-in (backtest done)**: light dot travels along edge → coalesces into node at endpoint. Node moves only last 12–20px + scale .96→1, **no rotation**. Multi-node stagger by **lineage depth** (same-layer 60–90ms / cross-layer 120–180ms), batch cap ~1.4s.
- **Loading**: shimmer 2.4–3.2s, band 18–25% width, opacity ≤12%, direction follows DAG flow; **no skeleton under 600ms wait**.

---

## 4. Landing Page (Cetus-grade cinematic, pre-login — separate register)
Slower (×1.3) & softer than in-app. **4 sections** (max ~35–45s dwell; the App DAG is the real stage):
1. **Hero** — manta mascot center-bottom, ambient float (±8px, 6–8s), mouse parallax (mascot vs glow at different depths), radial cyan glow + diagonal deep-sea gradient (`#060a14`→`#0a1428`). Display headline `clamp(40px,7vw,84px)` 700. Gradient-glow primary CTA (cyan→teal + glow — the **only** place solid-fill glow is allowed). "Sign in with Google (zkLogin) / Connect Wallet". Multi-agent = one subcopy line here.
2. **Verifiable Lineage** — interactive 3-node single path (Dataset→Strategy→Result); user clicks **Verify** to run the pulse (not auto-play). How-it-works folded in here.
3. **Tamper-proof on Walrus** — static diagram Sui hash ↔ Walrus blob; demo one mismatch with the L2 tamper treatment.
4. **Footer** — zkLogin/wallet/docs links.
- Scroll-reveal per section: fade + rise 16px, `--ease-arrive` ~520ms, 80ms stagger, IntersectionObserver once.
- **Landing→App "dive" transition** (deferred/加分): 300–400ms, opacity/scale + shared logo (hero glow converges into TopBar manta mark). No WebGL scene transition.

**Cut from landing** (see backlog): plankton particles, auto-play DAG, fake metrics band.

---

## 5. State / Data / Errors (tech)
- Data fetching: TanStack Query against indexer REST; polling/refetch on Lineage (`/graph`) + StatusBar (`/health`). Walrus blob fetch cached (LRU) for verify.
- Auth: `@mysten/dapp-kit` provider; zkLogin (Google OAuth → ephemeral keypair → ZK proof) primary, wallet fallback. Both sign the unsigned PTB from `POST /backtest/run` / subscribe.
- Errors: map backend HTTP codes to friendly UI (422 schema/tamper, 503 walrus, 400 bad input, 404 not found). Fail-loud, never silent.
- a11y: `prefers-reduced-motion` full coverage; keyboard nav for DAG + tables; sufficient contrast (text-lo bumped to `#71809a`).

## 6. Build Priority (sprints)
1. **Visual language** — token CSS vars (color/glow/motion), custom React-Flow node/edge, static hero fallback.
2. **App core** — App shell + workspace switcher + Lineage DAG on real indexer data + NodeInspector + **Verifier's Eye** (highest value).
3. **Narrative motion** — verify 3-state machine + edge photon packet + tamper finale fixture.
4. **Flows** — Backtest form/sign/result; Marketplace; Agents (mock).
5. **Landing** — 4-section cinematic + scroll-reveal.
6. **Polish (加分)** — dive transition, number-roll, verify success sound, discrete Proof Trail Scrubber.

## 7. Out of scope / deferred
Agent backend (panel stays mock). Proof Trail Scrubber full replay engine (MVP = 3–4 discrete checkpoints). Seal decrypt flow gated on Seal-in-MVP decision. All cut maximalist motion → [backlog](2026-06-20-frontend-ui-backlog.md).

---

## 8. Revision — post-review (2026-06-20, codex engineering + taste-skill aesthetic)

> Folds in two reviews. **Reprioritizes**: the demo's make-or-break is the verifiable closed loop, NOT the visuals. Contracts/fixtures/tx-loop/gas come first.

### 8.1 Accepted P0 corrections (override §2/§6 where they conflict)
1. **Kill the `verified` boolean.** It is not in the data shape. Split into three orthogonal states surfaced separately:
   - `onChainStatus` — artifact object exists on chain (from indexer; label "indexed on-chain").
   - `blobFetchStatus` — Walrus blob fetched OK (idle/fetching/ok/timeout/error).
   - `integrityStatus` — `sha256(fetched bytes) === indexed contentHash` (unknown/match/mismatch).
   `<VerifyBadge>`/`<VerifierEye>` must state which one they mean; no single green check standing for "verified".
2. **"tamper-evident", not "tamper-proof".** Verifier's Eye states its proof scope: "bytes fetched match the on-chain commitment indexed at checkpoint X" — not content truth / strategy correctness / gateway availability. Expected hash labeled **"indexed on-chain hash"** + Sui object explorer link. (Matches threat-model R5 trust-on-first-use.)
3. **Hash byte contract + golden fixture (P0).** Backend documents: algorithm (sha256), exact input bytes, encoding, any canonicalization/prefix. Ship ONE golden vector {blob bytes, expected digest, indexed fixture} used by backend test + browser test. Browser hashing in a **Web Worker** (streaming, transferable), never main thread; show bytes-processed.
4. **Unsigned PTB contract + SignerAdapter (P0).** `POST /backtest/run` (and any tx endpoint) returns a fixed schema: `{ txBytesBase64, sender, network, expiryEpoch, summary }`. Frontend `SignerAdapter` with `WalletSigner` | `ZkLoginSigner`. **Pre-sign validation (red-team): verify network, sender, Move package/module/function target, payment ceiling, expected object inputs; show a human tx summary. Never blind-sign backend bytes.**
5. **zkLogin session + gas (P0).** ZkLoginSigner owns ephemeral key / JWT / salt / proof / maxEpoch + restore/expiry/refresh/logout; ephemeral private key NOT in plain localStorage. Salt/prover source documented with timeout+retry+fallback-to-wallet. **Gas: sponsored transaction or demo faucet onboarding** (new Google users have no SUI). Decide before impl.
6. **Transaction lifecycle state machine.** `building → awaiting-signature → submitted → finalized → indexed`, each with timeout/retry; idempotency key so double-click ≠ double tx; persist pending op by digest so reload recovers. UI shows distinct "awaiting signature / on-chain confirming / waiting for indexer" stages, not one spinner.
7. **finalized → indexed → focus.** After finality, targeted-poll `/graph` by the new artifact ID until indexed or timeout. Only then play `swim-in`; keep viewport, highlight + "Focus new artifact" (no full refresh+fit that hides the change).
8. **Demo seed data (P0).** Preloaded demo workspace + deterministic sample dataset/strategy artifacts so empty-state CTA can actually run a backtest. Preflight health panel (auth provider / prover / RPC / indexer / aggregator / backend) run before pitch.
9. **Deterministic tamper demo.** A clearly-labeled `DEMO FIXTURE` corrupted-bytes path (you can't really mutate a Walrus blob); visually isolated from real data; reproducible every run.

### 8.2 Missing-endpoint reality check
Backend currently has **no** create-tx endpoints for subscribe / list-for-sale / workspace-member changes. Until they exist:
- `[Subscribe]`, `[List for sale]`, Settings→members → render as **disabled / "coming soon"**, not clickable dead ends. Marketplace/Settings demote to read-only views (list/subscriptions display only).

### 8.3 Data contract gaps to close before planning
- **kind / transformKind enums**: versioned mapping table (kind 0=dataset,1=strategy,2=result … confirm against `artifact.move`) + `unknown` fallback (color, icon, label). No assuming only 3 kinds.
- `/artifacts/:id` carries no workspace → after fetch, assert `workspaceId` matches route; mismatch → 404/redirect.
- "most recent workspace": define sort field (WorkspaceRow has `createdAtMs`); zero-workspace → onboarding, not API order.
- Backtest **stats source**: `POST /backtest/run` returns an unsigned PTB, NOT sharpe/return. Define where stats come from (py-backtester response? result blob?) and when available, else `<BacktestResultCard>` can't render them.
- u64 strings: keep as string/bigint; convert to Number only in safe range; `createdAtMs` timezone defined.
- Edge direction `fromArtifact→toArtifact` = parent→child: confirm in API contract + fixture (drives animation direction).

### 8.4 Aesthetic adjustments (taste-skill, accepted)
- **Fonts**: drop Inter. UI = **Geist** (or Satoshi); data/mono = **Geist Mono** (or JetBrains Mono). Self-host or define fallback (avoid FOIT on flaky venue net).
- **Glow**: prefer **inner border (`border-white/8`) + tinted inset/diffusion shadow** over outer neon; outer glow only for L2 verify events. Keep bioluminescent cyan/purple brand (user-chosen — overrides taste-skill's anti-glow default), but desaturate where it touches data surfaces.
- **No fake data** in mock Agents / placeholders: organic names + messy numbers; mark agent activity "simulated", no factual verbs ("created/reviewed") unqualified.
- **Engineering hygiene**: hero uses `min-h-[100dvh]` not `h-screen`; animate only `transform`/`opacity`; perpetual/infinite motion isolated in memoized `'use client'` leaf components; framer-motion `useMotionValue` for parallax (never `useState` per-frame).
- **Component state tokens (P0 a11y)**: define full matrix (default/hover/active/focus/disabled/loading/error) for button/input/select/menu/table-row as semantic aliases over primitives (`--color-cyan-400 → --color-focus-ring`). Don't rely on color alone; verified/tampered carry text labels. WCAG ≥4.5:1 verified per background (especially 11–12px).
- **Responsive**: ≥3 breakpoints; <768px single-column (`w-full px-4`); SideNav collapse, drawer width, table overflow, TopBar compaction rules. Coarse-pointer hit targets ≥44px or declare desktop-only demo.
- **reduced-motion**: keep instant state TEXT + step progression; remove only displacement/scale/photon (motion carries verify state — don't lose it).

### 8.5 Revised build priority (supersedes §6)
1. **Contracts & fixtures**: kind/transform enums, unsigned-PTB schema, hash byte contract + golden vector, tx-event→artifact-ID mapping. (+ design tokens — cheap, unblocks all UI.)
2. **Wallet-path closed loop**: backtest form → build PTB → WalletSigner sign (pre-sign validation) → finalized → targeted-poll indexed → DAG node appears.
3. **zkLogin + gas + session recovery** (sponsored/faucet), reload recovery by digest.
4. **finalized→indexed→DAG-focus** state machine + lifecycle UX (staged status, timeout/retry, idempotency).
5. **Verifier's Eye**: real Walrus fetch (CORS/size cap) + Web Worker hash + 3-state evidence strip.
6. **Preflight health panel, timeouts, reload recovery, deterministic tamper fixture.**
7. **Last**: edge photon, landing cinematic, Marketplace (read-only), Agents (mock).

### 8.6 Surfaced conflicts (Rule 7 — picked, not blended)
- taste-skill bans cyan/purple glow + Inter + oversized H1 + gradient text. **User explicitly chose bioluminescent brand + Cetus-grade hero** → user instruction wins; keep brand + landing hero, adopt only compatible hardening (inner-border glow, Geist font, glow-as-scarce). Flagged, not silently blended.
- §6 put visual language first; §8.5 (codex) puts contracts/tx-loop first → **§8.5 wins** (demo dies on the loop, not the polish). §6 retained only for the token-setup substep.
