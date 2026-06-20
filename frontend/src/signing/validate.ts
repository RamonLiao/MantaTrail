import { Transaction } from '@mysten/sui/transactions';
import { normalizeSuiAddress } from '@mysten/sui/utils';

export interface ValidationCtx {
  expectedNetwork: 'testnet';
  /** Hardcoded client-side via buildAllowlist(pkgId) — NEVER read from backend response. */
  allowlist: string[];
  /** Object IDs that must appear in the tx inputs. Use empty object to skip. */
  expectedInputs: Record<string, string>;
  gasCeilingMist: bigint;
  walletChains: readonly string[];
  /** Untrusted hint from backend — used only for a loose consistency flag. */
  backendSummary: string;
}

export interface ValidationResult {
  ok: boolean;
  derivedSummary: string;
  violations: string[];
}

const norm = (target: string): string => {
  const [pkg, mod, fn] = target.split('::');
  return `${normalizeSuiAddress(pkg)}::${mod}::${fn}`;
};

/**
 * Build the hardcoded client-side allowlist for a given package ID.
 * commit_backtest only ever calls: mint, add_edge, public_freeze_object.
 * This list is NEVER read from any backend field.
 */
export function buildAllowlist(pkgId: string): string[] {
  return [
    `${pkgId}::artifact::mint`,
    `${pkgId}::lineage::add_edge`,
    '0x2::transfer::public_freeze_object',
  ].map(norm);
}

export function preSignValidate(unsignedPtb: string, ctx: ValidationCtx): ValidationResult {
  const violations: string[] = [];

  // Check 1: network (cheap, no parse needed)
  if (!ctx.walletChains.includes(`sui:${ctx.expectedNetwork}`)) {
    violations.push(
      `network mismatch: wallet chains [${ctx.walletChains.join()}] does not include sui:${ctx.expectedNetwork}`,
    );
  }

  // Parse
  let data: ReturnType<Transaction['getData']>;
  try {
    data = Transaction.from(unsignedPtb).getData();
  } catch {
    violations.push(`could not parse unsignedPtb: invalid transaction`);
    return { ok: false, derivedSummary: '', violations };
  }

  // Check 2: allowlist — every MoveCall must be on the hardcoded list
  const allow = new Set(ctx.allowlist);
  let mints = 0, edges = 0, freezes = 0;

  for (const cmd of data.commands) {
    if (cmd.$kind === 'MoveCall' && cmd.MoveCall) {
      const t = `${normalizeSuiAddress(cmd.MoveCall.package)}::${cmd.MoveCall.module}::${cmd.MoveCall.function}`;
      if (!allow.has(t)) {
        violations.push(`Move target not in allowlist: ${t}`);
      }
      if (cmd.MoveCall.function === 'mint') mints++;
      else if (cmd.MoveCall.function === 'add_edge') edges++;
      else if (cmd.MoveCall.function === 'public_freeze_object') freezes++;
    } else if (
      cmd.$kind === 'SplitCoins' ||
      cmd.$kind === 'TransferObjects' ||
      cmd.$kind === 'MergeCoins'
    ) {
      // commit_backtest never moves coins; any coin command is a wallet-drain vector
      violations.push(`unexpected coin command: ${cmd.$kind}`);
    }
  }

  // Check 3: gas ceiling (budget may be absent in unsigned toJSON — only check if present)
  const budget = data.gasData?.budget;
  if (budget != null && BigInt(budget) > ctx.gasCeilingMist) {
    violations.push(`gas budget ${budget} exceeds ceiling ${ctx.gasCeilingMist}`);
  }

  // Check 4: expected object inputs present in serialized tx
  const inputBlob = JSON.stringify(data.inputs);
  for (const [label, id] of Object.entries(ctx.expectedInputs)) {
    const normalizedId = normalizeSuiAddress(id);
    if (!inputBlob.includes(normalizedId)) {
      violations.push(`expected ${label} input ${id} missing from tx`);
    }
  }

  const derivedSummary = `mint ${mints} result artifact(s), ${edges} lineage edge(s), freeze ${freezes} object(s)`;

  return { ok: violations.length === 0, derivedSummary, violations };
}
