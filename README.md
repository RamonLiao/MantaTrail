# 🌊 MantaTrail

> Every backtest leaves a trail you can prove. 

MantaTrail is a multi-agent quantitative research environment where raw market data, strategy source code, model weights, and equity curves are verifiably stored on **Walrus**, with their parent-child relationships (lineage graph) anchored on-chain via **Sui**.

---

## ❌ The Pain Points in Quant Research

1. **Backtest Fraud & Overfitting:** Fund managers and traders often present cherry-picked, overfitted backtest results to investors (LPs) with zero proof of authenticity. There is currently no way to audit the exact dataset and code version used to generate a specific P&L.
2. **Knowledge Evaporation:** When quant researchers depart, their Jupyter notebooks, local datasets, and training histories vanish. Teams lose the "why" behind past strategy rejections.
3. **Expensive, Centralised Infrastructure:** Storing massive ML weights and historical tick data on centralised cloud platforms (AWS/W&B) is costly, lacks portability, and exposes intellectual property to third parties.

---

## 🟢 The MantaTrail Solution

MantaTrail introduces a decentralized, cryptographic audit trail for the entire quantitative lifecycle:

* **📦 Immutable Storage on Walrus:** Large artifacts (market ticks, Python strategy code, Neural Network weights, and equity logs) are stored directly on Walrus as content-addressed blobs.
* **🔗 Sui Move Lineage DAG:** Sui objects anchor the cryptographic hashes and represent lineage edges (`Dataset` ➔ `Strategy` ➔ `Result` ➔ `Review`), forming a tamper-evident directed acyclic graph (DAG) of the research process.
* **🤖 Autonomous Multi-Agent Loop:** Four specialised AI agents collaborate to design, execute, critique, and audit strategies:
  * **Researcher Agent** — Generates trading parameters and strategies.
  * **Backtester Agent** — Executes backtests instantly using `vectorbt`.
  * **Reviewer Agent** — Critiques performance (Sharpe ratio, drawdowns).
  * **Compliance Agent** — Mints cryptographic audit reports.
* **🧠 Persistent Memory (MemWal):** Agents share persistent context across research sessions. The fund’s "collective brain" remains intact even if team members leave.
* **🔑 IP Protection via Seal:** Strategies and signals are encrypted using Seal, allowing only paying LPs or approved auditors to decrypt details while leaving the public lineage proof open for verification.

---

## 🏗️ Technical Architecture

```mermaid
graph TD
    Data[Raw Tick Data Slice] -->|Walrus Blob| DatasetObj[Dataset Object on Sui]
    DatasetObj -->|Input to| AgentLoop(Researcher & Backtester Agents)
    AgentLoop -->|Generates Code| StratObj[Strategy Object on Sui]
    StratObj -->|Runs Backtest| ResultObj[Result Object on Sui]
    ResultObj -->|Critique & Audit| ReviewObj[Review Object on Sui]
    
    style DatasetObj fill:#1a365d,stroke:#3182ce,stroke-width:2px,color:#fff
    style StratObj fill:#1a365d,stroke:#3182ce,stroke-width:2px,color:#fff
    style ResultObj fill:#1a365d,stroke:#3182ce,stroke-width:2px,color:#fff
    style ReviewObj fill:#1a365d,stroke:#3182ce,stroke-width:2px,color:#fff
    style AgentLoop fill:#2d3748,stroke:#4a5568,stroke-width:2px,color:#fff
```

1. **Storage Tier (Walrus):** Handles high-throughput, low-cost storage of large tick-data files and ML weights.
2. **Lineage Tier (Sui Move):** Records the DAG using frozen `Artifact` objects and time-ordered `LineageEdge` relations.
3. **Execution Tier (Offchain):** Vectorised Python execution engine (`vectorbt`) running inside isolated agent sandboxes.

---

## 🚀 Getting Started

### Prerequisites

- [Sui CLI](https://docs.sui.io/guides/developer/getting-started/sui-install) (v1.71.0 or newer)
- Python 3.10+ (with `uv` package manager recommended)
- Node.js (v18+)

### Installation

1. **Clone the repository:**
   ```bash
   git clone https://github.com/your-repo/mantatrail.git
   cd mantatrail
   ```

2. **Deploy the Move package:**
   ```bash
   cd move/quantlab
   sui client publish --gas-budget 50000000
   ```

3. **Install offchain backtester and agents:**
   ```bash
   cd ../../offchain
   uv pip install -r requirements.txt
   ```

4. **Launch the frontend dashboard:**
   ```bash
   cd ../frontend
   npm install
   npm run dev
   ```
