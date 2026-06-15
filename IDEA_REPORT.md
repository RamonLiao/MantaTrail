# QuantLab

**One-line pitch**: Multi-agent quant research & backtest lab where every dataset, strategy, model weight, and trade log is verifiably stored on Walrus with full lineage.

**Problem**: Quant teams' backtests are black boxes. When researchers leave, knowledge evaporates. Compliance and LPs can't verify that reported PnL matches the real strategy run.

**Core mechanism**:
- Strategy code, market-data slices, backtest outputs, model weights → Walrus blobs.
- Sui objects record lineage edges (dataset hash → strategy hash → result hash).
- Multi-agent: Researcher agent generates strategy ideas; Backtest agent runs/stores results; Reviewer agent critiques; Compliance agent exposes audit trail.
- MemWal persists agent memory across research sessions so the team's "collective brain" survives turnover.

**Why this track**:
- Direct fit for "artifact-driven workflows" — agents generate, store, reuse files.
- Multi-agent coordination = explicit track ask.
- Long-running workflow (backtests, walk-forwards) = explicit track ask.
- Tech score boosted by lineage graph; Vision score by "verifiable AI for finance."

**Win probability**: 78/100
- Triple-hits the handbook's "especially interested in" list.
- Risk: niche audience (crypto quants), hard to demo emotion in 3 minutes.

**Key risks**:
- Demo may feel dry/technical to non-quant judges.
- Building a believable backtest engine in hackathon time is expensive.
- Competing with established quant platforms (Autoquant, Adapt).

**Required Sui primitives**: Walrus, MemWal, Sui Move objects (lineage graph), optional Seal for private strategy IP, Sui events for agent coordination.

**MVP scope**:
- One simulated strategy (mean-reversion on SUI/USDC).
- Researcher + Reviewer agents iterate; each iteration produces Walrus-stored artifact.
- UI shows the lineage DAG; clicking a node fetches raw blob.
- Demo punchline: "rewind to any past decision, prove it wasn't fabricated."
