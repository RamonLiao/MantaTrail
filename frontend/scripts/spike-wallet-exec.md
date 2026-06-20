# Task 0 Spike — Wallet Exec Transport Decision

Date: 2026-06-21. Plan: docs/superpowers/plans/2026-06-20-frontend-p2-wallet-closed-loop.md §1.1

## Concern (F1)
dapp-kit 1.1.1 `useSignAndExecuteTransaction` submits via `client.executeTransactionBlock`
(JSON-RPC Quorum Driver). Protocol 124 dated JSON-RPC removal April 2026. If execute is
dead on testnet, the whole wallet-submit loop fails.

## Probe (read-only, no tx submitted)
Endpoint `getJsonRpcFullnodeUrl('testnet')` = `https://fullnode.testnet.sui.io:443`.
- `sui_getChainIdentifier` → `4c78adac` (JSON-RPC service alive).
- `sui_executeTransactionBlock` with empty params → `-32602 Invalid params ("No more params")`.
  This is a PARAMETER-VALIDATION error → the method is REGISTERED and reaches arg parsing.
  A removed/disabled method returns `-32601 Method not found` (or a "disabled" error). It does not.
- `sui_dryRunTransactionBlock` → same `-32602` (also live).

## Verdict: PASS — proceed on dapp-kit 1.1.1 path (no gRPC fallback needed)
The worst-case failure mode (execute removed/Quorum Driver disabled on testnet) is NOT
occurring as of 2026-06-21. Build Tasks 4 + 8 on the installed dapp-kit 1.1.1 path as written.

## Residual risk (deferred to T8 Step 7 manual gate)
`-32602` proves the method is registered & accepting calls; it does not 100% prove a fully
signed tx is driven to finality by the Quorum Driver. That is confirmed only by a real signed
tx — which is exactly T8 Step 7's browser e2e with a funded testnet wallet (user-operated).
If that step ever fails with a driver/execute error, fall back to:
  (a) @mysten/dapp-kit-react (gRPC), or
  (b) wallet signTransaction + self-submit via gRPC client.core.executeTransaction.
