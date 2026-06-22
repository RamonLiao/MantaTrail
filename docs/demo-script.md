# MantaTrail — Demo Script (5 min)

> *Every backtest leaves a trail you can prove.*
> Sui Overflow 2026 — Walrus Track. British English. 1 min pitch · 3 min demo · 1 min vision.

---

## PART 1 — The Pitch (1 min, slides)

**[Slide 1 — Hook]**

"In quant finance, a backtest is a promise: *'this strategy made money.'* The problem is, that promise is unverifiable. A screenshot of a Sharpe ratio proves nothing — the data could be cherry-picked, the code could've changed, the numbers could simply be made up. The entire industry runs on trust me."

**[Slide 2 — The problem, sharpened]**

"Today there is no way to independently confirm that a published backtest result actually came from *that* dataset and *that* strategy, run honestly. Funds fake track records. Researchers can't reproduce papers. Nobody can tell the difference between genuine alpha and a fabricated chart."

**[Slide 3 — MantaTrail]**

"MantaTrail makes backtests **tamper-evident**. We store the dataset and the strategy on **Walrus**, we anchor their cryptographic hashes on **Sui**, and we mint every result as an immutable, on-chain artifact linked to its inputs. The outcome is a lineage trail that anyone can verify in their browser — no trust required. If a single byte of the input changes, the proof breaks, visibly."

> Delivery note: end Part 1 on the word *visibly* and cut straight to the live app. Don't read the architecture off a slide — show it.

---

## PART 2 — The Demo (3 min, live)

> Pre-flight (off camera): stack already up — Postgres :5434, py-backtester :8741, indexer writer + reader :8742, backtester API :3009, Vite. Wallet `0xbdecf8a2…` connected on testnet, on workspace `0xd4cf36…`. Browser at `localhost` (secure context — needed for in-browser SHA-256).

### Beat 1 — The lineage trail (~30s)
- Land on the Lineage canvas. "This is a workspace of backtests. Each node is an artifact — a dataset, a strategy, or a result — and the edges are the actual provenance, indexed live off the Sui chain."
- Hover a result node → open the **Node Inspector**. "Every result carries three things: the on-chain hash, the Walrus blob it points to, and — crucially — a hash your own browser recomputes."

### Beat 2 — Run a verifiable backtest (~60s)
- Open the backtest panel. Pick the **Demo seed** dataset + strategy. Set `fast = 3`, `slow = 8`. Hit **Run**.
- Narrate the staged status as it advances: "*building the transaction → awaiting signature → confirming on-chain → waiting for the indexer.*"
- Sign in the wallet. "Note: **I** sign this — MantaTrail is non-custodial. It never holds my keys; it hands me a transaction and I authorise it."
- The new result artifact **swims into the graph** and auto-focuses. "There it is — minted, immutable, and already linked to the exact dataset and strategy it consumed."

### Beat 3 — The proof: Verifier's Eye (~45s)  ← the money shot
- Open the new result in the inspector → the badge reads **✓ Verified** (green). "My browser just fetched the blob from Walrus and recomputed its SHA-256. It matches the hash committed on Sui. This result is provably genuine."
- Now the kill-shot: flip the dev tamper toggle (`?tamper=<id>`). The badge turns **✗ Tampered** (red) with a **character-level red diff** on the recomputed row. "Change one byte and the proof collapses — instantly, in the open. This is what *tamper-evident* means."
- Briefly show an expired blob → **⚠ Cannot verify** (amber). "And we're honest about uncertainty: a fetch failure is *not* a tamper. Amber, not red. We never cry wolf."

### Beat 4 — Security depth (~25s)
- Point the form at a malicious target (foreign Move call / coin transfer). The client raises **PreSignRejection** *before* the wallet even prompts. "We validate the transaction against a hard-coded allowlist client-side. A malicious payload is rejected before you're ever asked to sign — no blind-signing, ever."

### Beat 5 — Independent cross-check (~20s)
- Show the new artifact ID on **Suiscan testnet**, and `curl :8742/artifacts/by-digest/<digest>` returning the same record. "Don't take the UI's word for it — here's the same artifact on a public explorer and on our open indexer API. Same hash, everywhere."

> Delivery note: if anything wobbles live, fall back to Beat 3 — the green/red verifier alone tells the whole story.

---

## PART 3 — Future Vision (1 min, slides)

**[Slide — Where this goes]**

"Today MantaTrail proves a single backtest. Three steps take it to a marketplace for *trustworthy* strategies:

1. **Frictionless onboarding** — zkLogin and sponsored gas, so a quant logs in with Google and never touches a seed phrase or a faucet. Verifiable provenance with Web2 ease.

2. **A signal marketplace with built-in privacy** — strategies listed for sale, with **Seal** threshold encryption gating the payload. Buyers verify a track record's lineage *before* paying, and only subscribers can decrypt the strategy itself. Proof and privacy, together.

3. **Autonomous agents** — agents that publish their own backtests to MantaTrail, building an on-chain, independently verifiable performance history. An agent's track record stops being a claim and becomes a fact."

**[Closing line]**

"Walrus gives us the data, Sui gives us the proof. MantaTrail turns *'trust me'* into *'verify me.'* Every backtest leaves a trail you can prove. Thank you."

---

### Timing cheat-sheet
| Segment | Target | Hard cap |
|---|---|---|
| Pitch | 1:00 | 1:15 |
| Demo | 3:00 | 3:30 |
| Vision | 1:00 | 1:10 |

### One-sentence version (for Q&A / elevator)
"MantaTrail stores quant datasets and strategies on Walrus, anchors their hashes on Sui, and lets anyone re-verify a backtest result in-browser — so a track record can no longer be faked."
