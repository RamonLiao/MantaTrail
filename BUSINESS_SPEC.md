# QuantLab — Business Specification

> **Track**: Walrus (Sui Overflow 2026)
> **Tagline**: Multi-agent quant research lab where every dataset, strategy, backtest and model weight is verifiably stored on Walrus with full on-chain lineage.
>
> **Research note**: Initial draft flagged 8 `[推測]` items from training-data domain knowledge. Subsequent `gemini` queries (2026-05) resolved most claims with sourced citations; remaining unverifiable items are inline-tagged `(unverified)`. Independent verification still recommended before pitch — gemini outputs for forward-dated figures (2026) should be cross-checked against primary sources.

---

## 1. Executive Summary

Quant teams — from solo crypto traders to mid-size funds — run backtests in opaque local notebooks. When a strategy "prints money" in backtest but loses in production, nobody can prove which dataset, code revision, or random seed produced the original PnL curve. When researchers leave, their TensorBoard logs and Jupyter notebooks go with them. LPs and compliance officers have to trust a PDF.

**QuantLab** is a multi-agent research environment where four cooperating agents (Researcher, Backtester, Reviewer, Compliance) generate strategies, run backtests, and critique each other — and every artifact they touch (raw market-data slice, strategy source, model weights, equity curve, trade log) is written to Walrus as an immutable blob whose hash is anchored in a Sui object. Each Sui object stores a **lineage edge** (dataset → strategy → result → review), forming a tamper-evident DAG of the team's entire research history. Strategy IP can be encrypted with Seal so only authorized LPs/auditors can decrypt — while the lineage proof remains public.

**Why now**: AI agents are good enough to autonomously iterate on quant strategies (cf. Numerai, Composer, QuantConnect's LEAN cloud), but no platform makes the agent's *trail of evidence* cryptographically verifiable. That gap is exactly what Walrus + Sui were built for.

---

## 2. Problem Statement

**Three concrete pains, with evidence**:

1. **Backtest black-box / overfitting fraud risk.** The SEC has repeatedly fined fund managers for misleading backtests — landmark case *F-Squared Investments* (2014, $35M fine) for fabricated 7-year "AlphaSector" backtest, and *Titan Global Capital Management* (2023, $850k under the new Marketing Rule) for undisclosed hypothetical performance [source: SEC Press Releases 2014-289, 2023-173]. Marcos López de Prado's *Advances in Financial Machine Learning* (Wiley, 2018) argues that without Deflated Sharpe Ratio correction, the majority of high-Sharpe ML backtests fail out-of-sample [source: López de Prado 2018, ch.1; specific ">50%" figure (unverified) — paraphrased, not a direct quote]. Today there is no infrastructure to *prove* that a presented PnL came from the exact code + data the manager claims.
2. **Knowledge evaporation.** Quant teams lose institutional knowledge when researchers depart because notebooks, datasets, and model weights are scattered across personal laptops, S3 buckets, and W&B accounts. (The specific "20-40%" figure is qualitative — no audited industry source; treat as illustrative, unverified.)
3. **ML artifact storage is expensive and centralized.** DVC, MLflow, Weights & Biases, and Hugging Face Datasets all charge per-GB or per-seat and store data on AWS/GCP — no portability, no provenance guarantee, and signal IP is exposed to the vendor. W&B Pro (formerly Teams) plan is ~$60/user/month as of 2026 (up from ~$50 in 2025), 100GB storage included [source: wandb.ai/site/pricing, 2026]. For a 10-person quant shop with multi-TB tick data, costs run into five figures monthly with zero verifiability.

The track problem statement explicitly calls out *long-running workflows*, *multi-agent coordination*, and *artifact-driven workflows*. Quant research is the canonical example of all three.

---

## 3. Target Users & Personas

**Persona A — Indie Crypto Quant ("Alex")**
- Solo developer, 2-5 years experience, runs 3-10 strategies on Hyperliquid/Binance.
- Pain: Can't credibly share track record to attract first LP capital; no infra budget.
- Need: A free-to-store, public-by-default proof of every backtest he runs.

**Persona B — Crypto Fund Analyst ("Bella")**
- Works at a $50-200M crypto fund; reports to PM and external auditor.
- Pain: Has to manually screenshot Jupyter and paste into compliance Notion.
- Need: Auto-generated audit trail per strategy review cycle; encrypted IP for non-auditors.

**Persona C — University Quant Club / DAO Research Pod ("Chen's lab")**
- 8 students collaborating on a tournament submission (Numerai-style).
- Pain: Shared Google Drive is chaos; nobody knows which CSV produced which model.
- Need: Shared "team brain" that survives semester rollovers and member churn.

---

## 4. Use Cases

**UC-1: Verifiable Strategy Backtest.** Alex writes a mean-reversion strategy. Researcher-agent loads a Walrus-stored SUI/USDC 1-min candle slice (CID anchored on Sui), Backtester-agent runs it, equity curve + trade log written to Walrus, Sui object created linking [dataset_cid → code_cid → result_cid]. Alex shares one Sui object URL with a prospective LP — LP can independently re-run from the same blobs and verify hash equality.

**UC-2: Signal Marketplace.** Bella's fund has a profitable factor. She publishes a *signal subscription*: the factor values (not source code) are encrypted with Seal, decryptable only by paying subscribers (Sui Move policy gates the decryption key). The lineage proves the signal was generated *before* the timestamp it claims — no look-ahead cheating possible.

**UC-3: Collaborative Research with Reviewer Loop.** Chen's lab: Researcher-agent proposes 5 strategy ideas → Backtester runs all 5 → Reviewer-agent critiques (Sharpe < 1, drawdown too deep, etc.) → Researcher iterates. MemWal persists agent memory so the next semester's students see *why* prior ideas were rejected, not just the artifacts.

**UC-4 (stretch): Compliance Replay.** An LP demands "show me every change you made to the BTC momentum strategy in Q1." Compliance-agent walks the Sui lineage DAG, fetches every historical Walrus blob, and renders a chronological diff with cryptographic timestamps.

---

## 5. Market Analysis

**TAM**: Global algorithmic trading software market ~$18-23B (2025), CAGR ~10-13% [source: Grand View Research, Mordor Intelligence 2025 reports]. Crypto-native slice ~$1-2B and growing fastest (internal estimate, not yet sourced).
**SAM**: Tooling for crypto quant teams + DeFi-native funds + retail algo platforms ~$300-500M ARR opportunity.
**SOM (hackathon-to-12mo)**: 200-500 indie quants + 5-15 small crypto funds + 10 university clubs → $0.3-1M ARR plausible.

### Competitive table

| Competitor | Category | Strength | Weakness vs QuantLab |
|---|---|---|---|
| **QuantConnect / LEAN** | Cloud backtesting | Mature engine, 275k+ registered users [source: QuantConnect about page / Tracxn, 2025] | Centralized; no on-chain provenance; not multi-agent |
| **Numerai** | Crowdsourced signals | Real $ payouts (~$62M cumulative tournament payouts as of mid-2026; AUM ~$500M) [source: Numerai monthly updates 2025-2026] | Single-asset (US equities); opaque scoring; not user-owned IP |
| **Composer.trade** | No-code strategies | Slick UX for retail; $200M+ AUM milestone reached 2024 [source: composer.trade blog, businesswire 2024] | TradFi only; closed platform; no verifiability layer |
| **Autoquant / Hyper.space** [from REPORT.md] | Distributed AI quant agents | Multi-agent vision | No verifiable artifact layer |
| **Adapt (Sui-native)** [from REPORT.md] | Sui quant agents | On-chain native | Single-agent focus; no lineage DAG |
| **Atoma Network** [from REPORT.md] | Decentralized AI inference | Compute layer | Infra, not a research workspace |
| **DVC / MLflow / W&B** | ML experiment tracking | Industry standard | Centralized; no encryption-gated sharing; no chain proof |
| **Kaito** | Crypto research AI | LLM-driven research summaries, sentiment/mindshare analytics, Yaps InfoFi platform [source: kaito.ai, docs.kaito.ai] | Read-only research, no backtesting/lineage |

**Differentiation moat**: nobody combines (multi-agent loop) × (Walrus-verifiable artifacts) × (Sui lineage DAG) × (Seal-gated IP). That intersection is the wedge.

---

## 6. Differentiation — Multi-Agent + Verifiable Artifacts on Walrus

Three properties competitors cannot replicate without rebuilding on Sui+Walrus:

1. **Cryptographic lineage, not "trust us" metadata.** Every artifact has a content hash; every transition (dataset → strategy → backtest → review) is a Sui transaction. Tampering breaks the chain *and* is publicly observable.
2. **IP-preserving sharing.** Seal-encrypted strategy code can be sold/leased without revealing source; lineage proofs remain public so buyers verify what they're buying.
3. **Persistent agent memory across teams.** MemWal lets the Researcher-agent remember "we tried this factor in 2025-Q3 and it failed at 2bps slippage" — the team's collective brain survives every member departure.

Walrus's RedStuff 2D erasure coding achieves ~5× storage expansion (vs. naive full replication) while tolerating ~1/3 node failures, with self-healing bandwidth proportional to lost-shard size [source: Mysten Labs Walrus whitepaper, 2024]. Combined with USD-pegged pricing (~$0.023/GB/month, on par with AWS S3) vs. Arweave's one-time premium (~$3.50-8/GB upfront) and Filecoin's near-zero raw storage but high retrieval/sealing overhead, this makes multi-TB historical-data lineage economically viable for hot/warm access patterns; Arweave only becomes cheaper past ~13-30yr horizons, Filecoin only cheaper for pure cold archive [source: Walrus whitepaper 2024; Arweave & Filecoin public pricing dashboards 2025-2026].

---

## 7. Product Scope

**MVP (hackathon, 4-week)**
- One asset pair: SUI/USDC, 1-min candles (single Walrus blob, ~10 MB).
- One strategy template: parameterized mean-reversion.
- Two agents: Researcher (proposes params), Backtester (executes, stores result).
- Sui Move module: `Artifact`, `LineageEdge` objects.
- UI: lineage DAG visualization (D3/React-Flow); click node → fetch blob.
- Demo punchline: "rewind to any past decision, prove the PnL is real."

**v1 (3 months post-hackathon)**
- Add Reviewer agent (LLM critique loop) + Compliance agent (audit-trail PDF export).
- Multi-asset (BTC, ETH, top-10 perps).
- Seal integration for private strategy IP.
- MemWal persistent memory across sessions.
- Signal marketplace prototype with revenue-share Move contract.

**v2 (6-12 months)**
- Walk-forward optimization, Monte Carlo, regime detection.
- Live paper-trading bridge (read-only API to Hyperliquid/DeepBook).
- LP dashboard: subscribe to a fund, auto-receive compliance reports.
- SDK for third-party agents to plug into the lineage graph.

---

## 8. User Flow

1. **Onboard** — Alex connects Sui wallet (zkLogin Google), creates a "QuantLab Workspace" (a shared Move object).
2. **Ingest data** — drops a CSV (or pulls from Pyth/Binance); QuantLab erasure-codes it to Walrus, mints `DatasetObject` with hash + schema.
3. **Author strategy** — types parameters into Researcher-agent prompt ("mean-reversion, 20-period z-score, SUI/USDC"); agent emits Python code → Walrus blob → `StrategyObject`.
4. **Backtest** — clicks Run; Backtester-agent executes (off-chain worker), writes equity curve + trade log → `ResultObject` linked to dataset + strategy.
5. **Review** — Reviewer-agent comments ("Sharpe 1.4, but 30% max drawdown — try volatility filter"); comment is its own artifact.
6. **Iterate** — Alex (or Researcher-agent autonomously) spawns a new strategy version; lineage DAG grows.
7. **Share/Sell** — Alex toggles "publish" → Seal policy wraps the strategy code; LP pays in SUI → decryption key released → LP verifies lineage independently.

---

## 9. Technical Architecture (summary)

**Storage tier (Walrus)** — raw datasets, strategy source files, model weights, equity-curve JSON, trade logs. Large blobs (>1 MB) erasure-coded; small (<1 KB) metadata inline on Sui.

**Lineage tier (Sui Move)** — three core object types:
- `Artifact { cid, kind, hash, owner, timestamp }`
- `LineageEdge { from_artifact_id, to_artifact_id, transform_kind }`
- `Workspace { owner_cap, members, root_artifacts }`

Move events emitted on every edge creation enable indexer-driven DAG views.

**Agent orchestration tier** — off-chain (Node/Python services). Researcher and Reviewer use LLM (Claude/GPT) with tool-use; Backtester wraps an existing engine — preferred: **vectorbt** (vectorized NumPy/Numba-JIT API, ~100-1000× faster than event-driven OOP frameworks on parameter sweeps — e.g. pairs-trading benchmark 25.2s backtrader vs 0.025s vectorbt, actively maintained, suits LLM tool-use) over backtrader (legacy, mainline unmaintained since ~2018) [source: vectorbt official PairsTrading benchmark notebook, github.com/polakowo/vectorbt; github.com/mementum/backtrader]. Agents communicate via Sui events + MemWal-persisted shared state. Long-running jobs use a task queue (BullMQ/Temporal) — each step checkpoints a Walrus blob so crashes resume without rework.

**Privacy tier (optional)** — Seal threshold encryption gates strategy source and proprietary signals; decryption policy enforced by Move module.

**Frontend** — React + dApp-kit; lineage DAG via React-Flow; blob fetching via Walrus aggregator HTTP gateway.

(No code in this spec by constraint.)

---

## 10. Business Model

Three revenue lines, validated against existing analogues:

1. **Freemium SaaS subscription** — $0 for ≤1 workspace + ≤10 GB Walrus storage. Pro $39/mo (unlimited workspaces, private Seal IP). Team $199/mo per 10 seats + audit-trail exports. Roughly anchored to W&B Pro (~$60/user/mo, 2026) and QuantConnect (~$20-80/mo Quant Researcher tiers) public pricing [source: wandb.ai/site/pricing 2026, quantconnect.com/pricing; exact dollar mapping is our positioning choice, not theirs — re-check before launch as pricing pages drift].
2. **Signal marketplace fee** — QuantLab takes 5-10% of every Seal-gated signal subscription transacted on-chain (Move contract enforces split). Comparable to Numerai's performance fee model.
3. **Enterprise/compliance tier** — annual contract for crypto funds ($20-50k/yr) bundling Compliance-agent, SLA-backed Walrus pinning, custom Move modules for fund-specific audit policies.

Unit economics are favorable because Walrus storage cost is passed through (user pays for their own blob via Sui) — QuantLab captures pure software/marketplace margin.

---

## 11. Go-to-Market

**Phase 0 (hackathon week)**: ship demo + Twitter thread + 1 blog post on Mirror. Internal plan (not yet committed): target Sui ecosystem KOLs + crypto-quant Twitter (candidate handles: Cobie, Hsaka, kelxyz et al.); conversion/reach is an internal projection.

**Phase 1 (months 1-3)**: Internal plan (not yet committed): free onboarding outreach to 3 university quant clubs (candidate list MIT, Berkeley, NTU — no contact made) and 10 Numerai-tournament regulars. Bounty: $500 for any team that publishes a verifiable strategy on QuantLab.

**Phase 2 (months 3-6)**: B2B outreach to 5-10 small crypto funds; pitch is "show your LPs cryptographic proof, not PDFs." Co-marketing with Mysten Labs / Walrus team via the builder Telegram.

**Phase 3 (months 6-12)**: signal marketplace launch; integrate with DeepBook so signals can auto-execute via PTBs. Internal plan (not yet committed): partnership with one compliance vendor (e.g. Chainalysis has published Sui-ecosystem support [source: chainalysis.com case studies, Sui Foundation announcements]) — no QuantLab/Chainalysis conversations initiated yet.

---

## 12. Hackathon Demo Plan + Judging Mapping

**Demo (3 minutes)**:
- 0:00-0:30 — Hook: "Every quant fund hands LPs a PDF. We hand them a cryptographic DAG."
- 0:30-1:30 — Live: Researcher-agent proposes 3 strategies for SUI/USDC; Backtester runs them; lineage DAG fills in on screen.
- 1:30-2:15 — Reviewer-agent comments; Researcher iterates; show the DAG growing.
- 2:15-2:45 — Tamper test: judge picks a node, we fetch the raw Walrus blob, re-hash, show it matches Sui.
- 2:45-3:00 — Punchline: "no LP, auditor, or future hire is ever locked out again."

**Judging rubric (Walrus track weights: Real-World 50 / UX 20 / Tech 20 / Presentation 10)**:
- *Real-World (50)* — concrete crypto-fund pain; LP-verifiability is a real procurement criterion.
- *UX (20)* — lineage DAG is visually striking; one-click verify is intuitive.
- *Tech (20)* — multi-agent + Walrus + Sui lineage + (optional) Seal hits the track's "especially interested in" trifecta.
- *Presentation (10)* — tamper-test moment is the memorable beat.

---

## 13. Risks & Mitigations

| Risk | Likelihood | Mitigation |
|---|---|---|
| Demo feels dry to non-quant judges | High | Open with the "PDF vs. DAG" framing; tamper test is universal drama |
| Backtest engine too large to build in 4 weeks | High | Wrap an existing OSS engine (vectorbt/backtrader); don't reinvent |
| Walrus latency for multi-MB blobs hurts UX | Medium | Cache aggregator reads; show optimistic UI |
| LLM agent costs blow up | Medium | Cap iteration loops; use Haiku/4o-mini for Researcher, Sonnet for Reviewer only |
| Established quant platforms add "lineage" feature | Medium | Our moat is the *open verifiable* layer they can't replicate centrally |
| Niche audience (crypto quants) limits TAM | Medium | v2 expands to TradFi-curious quants via TradingView/QC bridges |
| Compliance claims need legal review | Low | MVP positions as "evidence layer," not "regulatory product" |

---

## 14. Open Questions

1. Should signal-marketplace revenue split be fixed (5%) or governance-set? Lean fixed for hackathon; revisit post-launch.
2. Which backtest engine to wrap — vectorbt (fast, Python) vs. NautilusTrader (event-driven, more realistic)? Need 2-day spike.
3. How do we prove no look-ahead bias? Idea: Sui timestamp on dataset CID *before* strategy CID — strict ordering enforced in Move.
4. Is MemWal mature enough for cross-session agent memory at hackathon time? Need to validate with MemWal team office hours.
5. Do we need Seal in MVP, or defer to v1? Lean defer — keeps demo focused.
6. Will judges understand "lineage DAG" cold, or do we need a 10-second analogy ("Git for quant research, but cryptographic")?
7. Legal: does selling Seal-gated signals trigger any securities-law exposure? Likely no for non-US users (jurisdictional analysis pending counsel); needs counsel before v1 launch.
