import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { VerifyBadge } from './VerifyBadge';

describe('VerifyBadge', () => {
  it('verified shows ✓ label and glow', () => {
    const { getByTestId } = render(<VerifyBadge verifyState={{ blob: 'ok', integrity: 'match' }} />);
    const el = getByTestId('verify-badge');
    expect(el).toHaveAttribute('data-state', 'verified');
    expect(el).toHaveAttribute('data-glow', 'true');
  });
  // Disambiguation invariant: cannot-verify and tampered must differ by shape AND glow, not hue.
  it('cannot-verify uses a DIFFERENT icon than tampered and has NO glow', () => {
    const { getByTestId } = render(<VerifyBadge verifyState={{ blob: 'error', integrity: 'unknown' }} />);
    const el = getByTestId('verify-badge');
    expect(el).toHaveAttribute('data-state', 'cannot-verify');
    expect(el).toHaveAttribute('data-glow', 'false');
    expect(el.getAttribute('data-icon')).not.toBe('tampered');
  });
  it('tampered shows the strike icon and red glow', () => {
    const { getByTestId } = render(<VerifyBadge verifyState={{ blob: 'ok', integrity: 'mismatch' }} />);
    const el = getByTestId('verify-badge');
    expect(el).toHaveAttribute('data-state', 'tampered');
    expect(el).toHaveAttribute('data-glow', 'true');
    expect(el).toHaveAttribute('data-icon', 'tampered');
  });
});
