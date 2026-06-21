import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, waitFor, fireEvent } from '@testing-library/react';

vi.mock('./useVerify', () => ({ useVerify: vi.fn() }));
import { useVerify } from './useVerify';
import { VerifierEye } from './VerifierEye';

const GOOD = '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824';
const artifact = { artifactId: 'art1', walrusBlobIdHex: 'ab'.repeat(32), contentHashHex: GOOD };

beforeEach(() => vi.clearAllMocks());

describe('VerifierEye', () => {
  it('renders the on-chain expected hash and recomputed hash rows', () => {
    (useVerify as any).mockReturnValue({
      outcome: { state: { blob: 'ok', integrity: 'match' }, recomputedHex: GOOD, byteCount: 42, verifiedAtMs: 1 },
      reverify: vi.fn(),
    });
    const { getByTestId } = render(<VerifierEye artifact={artifact} />);
    expect(getByTestId('row-onchain').textContent).toContain(GOOD);
    expect(getByTestId('row-recomputed').textContent).toContain(GOOD);
    expect(getByTestId('row-blob').textContent).toContain('42'); // byte count is evidence
  });
  it('highlights the first differing char on mismatch (the reveal)', () => {
    const bad = 'f' + GOOD.slice(1);
    (useVerify as any).mockReturnValue({
      outcome: { state: { blob: 'ok', integrity: 'mismatch' }, recomputedHex: bad, byteCount: 5, verifiedAtMs: 1 },
      reverify: vi.fn(),
    });
    const { getByTestId } = render(<VerifierEye artifact={artifact} />);
    expect(getByTestId('row-recomputed').querySelector('[data-diff="0"]')).not.toBeNull();
  });
  it('[Verify] button calls reverify (live, bypass cache)', () => {
    const reverify = vi.fn();
    (useVerify as any).mockReturnValue({
      outcome: { state: { blob: 'ok', integrity: 'match' }, recomputedHex: GOOD, byteCount: 1, verifiedAtMs: 1 },
      reverify,
    });
    const { getByRole } = render(<VerifierEye artifact={artifact} />);
    fireEvent.click(getByRole('button', { name: /verify/i }));
    expect(reverify).toHaveBeenCalledOnce();
  });
});
