import { badgeOf, type VerifyState, type BadgeState } from './verifyState';

const META: Record<BadgeState, { icon: string; label: string; cls: string }> = {
  verifying:       { icon: 'spinner',   label: 'Verifying',     cls: 'text-cyan-300' },
  verified:        { icon: 'check',     label: 'Verified',      cls: 'text-emerald-400' },
  'cannot-verify': { icon: 'warn',      label: 'Cannot verify', cls: 'text-amber-400/80' },
  tampered:        { icon: 'tampered',  label: 'Tampered',      cls: 'text-red-400' },
};

export function VerifyBadge({ verifyState }: { verifyState: VerifyState }) {
  const view = badgeOf(verifyState);
  const m = META[view.state];
  return (
    <span
      data-testid="verify-badge"
      data-state={view.state}
      data-glow={String(view.glow)}
      data-icon={m.icon}
      className={[
        'inline-flex items-center gap-1 text-xs font-medium transition-opacity duration-150',
        m.cls,
        // glow ONLY when view.glow — red glow exclusively on tampered (spec §3). cannot-verify never glows.
        view.glow ? (view.state === 'tampered' ? 'drop-shadow-[0_0_6px_rgba(248,113,113,0.8)]' : 'drop-shadow-[0_0_6px_rgba(52,211,153,0.7)]') : '',
      ].join(' ')}
      title={m.label}
    >
      <Icon kind={m.icon} />
      <span>{m.label}</span>
    </span>
  );
}

function Icon({ kind }: { kind: string }) {
  if (kind === 'spinner') return <span className="animate-spin" aria-hidden>⟳</span>;
  if (kind === 'check') return <span aria-hidden>✓</span>;
  if (kind === 'tampered') return <span aria-hidden>✗</span>;
  return <span aria-hidden>⚠</span>; // warn / cannot-verify — categorically different from ✗
}
