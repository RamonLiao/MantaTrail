import { describe, it, expect } from 'vitest';
import { firstDiffIndex } from './hashDiff';

describe('firstDiffIndex', () => {
  it('returns -1 when equal', () => { expect(firstDiffIndex('abc', 'abc')).toBe(-1); });
  it('returns first differing index', () => { expect(firstDiffIndex('abcd', 'abXd')).toBe(2); });
  it('returns the length when one is a prefix of the other', () => { expect(firstDiffIndex('ab', 'abc')).toBe(2); });
});
