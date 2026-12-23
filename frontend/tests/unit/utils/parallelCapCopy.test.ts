import { describe, it, expect } from 'vitest';
import { capHint, capWarning, PARALLEL_CAP_COPY } from '@/utils/parallelCapCopy';

describe('capHint', () => {
  it('shows nothing before the first answer', () => {
    expect(capHint({ safeMax: null, ceiling: 8, memoryMeasurable: true })).toBeNull();
    expect(capHint({ safeMax: undefined, ceiling: 8, memoryMeasurable: true })).toBeNull();
  });

  it('does not call a number above 1 unmeasurable, so a ceiling-sized limit shows nothing', () => {
    expect(capHint({ safeMax: 8, hardMax: 8, ceiling: 8, memoryMeasurable: false })).toBeNull();
    expect(capHint({ safeMax: 0, ceiling: 8, memoryMeasurable: false })).toBe(PARALLEL_CAP_COPY.hintUnmeasurable);
    expect(capHint({ safeMax: 1, ceiling: 8, memoryMeasurable: false })).toBe(PARALLEL_CAP_COPY.hintUnmeasurable);
  });

  it('shows nothing when the comfortable number reaches the control ceiling', () => {
    expect(capHint({ safeMax: 8, hardMax: 8, ceiling: 8, memoryMeasurable: true })).toBeNull();
    expect(capHint({ safeMax: 9, hardMax: 9, ceiling: 8, memoryMeasurable: true })).toBeNull();
  });

  // Branch selection, checked against the copy table rather than restated sentences.
  it('picks the hint branch from the comfortable and hard numbers', () => {
    expect(capHint({ safeMax: 1, hardMax: 2, ceiling: 8, memoryMeasurable: true })).toBe(PARALLEL_CAP_COPY.hintOneComfortable(2));
    expect(capHint({ safeMax: 2, hardMax: 4, ceiling: 8, memoryMeasurable: true })).toBe(PARALLEL_CAP_COPY.hintComfortable(2, 4));
    expect(capHint({ safeMax: 1, hardMax: 1, ceiling: 8, memoryMeasurable: true })).toBe(PARALLEL_CAP_COPY.hintOne);
    expect(capHint({ safeMax: 3, hardMax: 3, ceiling: 8, memoryMeasurable: true })).toBe(PARALLEL_CAP_COPY.hintUpTo(3));
  });
});

describe('capWarning', () => {
  it('warns when the value is above the comfortable number', () => {
    expect(capWarning({ value: 2, safeMax: 1, memoryMeasurable: true })).toEqual(expect.any(String));
  });

  it('is quiet at or below the comfortable number', () => {
    expect(capWarning({ value: 1, safeMax: 1, memoryMeasurable: true })).toBeNull();
  });

  it('is quiet when memory could not be measured or the limit is unknown', () => {
    expect(capWarning({ value: 2, safeMax: 1, memoryMeasurable: false })).toBeNull();
    expect(capWarning({ value: 2, safeMax: null, memoryMeasurable: true })).toBeNull();
  });
});

describe('PARALLEL_CAP_COPY', () => {
  it('contains no em dashes', () => {
    const all = [
      PARALLEL_CAP_COPY.hintComfortable(2, 4),
      PARALLEL_CAP_COPY.hintOneComfortable(2),
      PARALLEL_CAP_COPY.hintOne,
      PARALLEL_CAP_COPY.hintUpTo(3),
      PARALLEL_CAP_COPY.overComfortableWarning(1),
      PARALLEL_CAP_COPY.hintUnmeasurable,
      PARALLEL_CAP_COPY.engineCardDescription(4),
      PARALLEL_CAP_COPY.genericSaveError,
      PARALLEL_CAP_COPY.useAutomatic,
      PARALLEL_CAP_COPY.automaticState,
    ].join(' ');
    expect(all).not.toContain('—');
  });
});
