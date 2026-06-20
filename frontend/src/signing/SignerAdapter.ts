import type { ValidationCtx, ValidationResult } from './validate';

export interface SignResult { digest: string; rawEffects?: number[] }
export interface SignerAdapter {
  readonly kind: 'wallet' | 'zklogin';
  signAndExecute(unsignedPtb: string, ctx: ValidationCtx): Promise<SignResult>;
}

export class PreSignRejection extends Error {
  constructor(public violations: string[]) {
    super(`pre-sign validation failed: ${violations.join('; ')}`);
    this.name = 'PreSignRejection';
  }
}

/** Pure, testable gate: validate → (only if ok) execute. Never blind-sign. */
export async function signWithGuard(
  unsignedPtb: string,
  ctx: ValidationCtx,
  validate: (ptb: string, ctx: ValidationCtx) => ValidationResult,
  execute: (ptb: string) => Promise<SignResult>,
): Promise<SignResult> {
  const v = validate(unsignedPtb, ctx);
  if (!v.ok) throw new PreSignRejection(v.violations);
  return execute(unsignedPtb);
}
