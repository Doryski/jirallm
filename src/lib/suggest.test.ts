import { describe, expect, it } from 'vitest';
import { closestName, editDistance, normalizeLabel } from './suggest.js';

describe('normalizeLabel', () => {
  it('lowercases, trims and collapses whitespace', () => {
    expect(normalizeLabel('  QA   Testing\t')).toBe('qa testing');
  });

  it('strips diacritics', () => {
    expect(normalizeLabel('Zakończone Éàü')).toBe('zakonczone eau');
    expect(normalizeLabel('Żółty Łoś')).toBe('zolty los');
  });
});

describe('editDistance', () => {
  it('counts single-character edits', () => {
    expect(editDistance('kitten', 'sitting')).toBe(3);
  });
});

describe('closestName', () => {
  it('suggests the nearest candidate within tolerance', () => {
    expect(closestName('transiton', ['transition', 'comment'])).toBe('transition');
  });

  it('ignores case, diacritics and whitespace', () => {
    expect(closestName('zakonczon', ['Zakończone', 'Done'])).toBe('Zakończone');
  });

  it('returns undefined when nothing is close', () => {
    expect(closestName('blocked', ['Done', 'In Progress'])).toBeUndefined();
  });

  it('uses the tighter tolerance for short names', () => {
    expect(closestName('don', ['done'])).toBe('done');
    expect(closestName('dn', ['done'])).toBeUndefined();
  });

  it('skips over-long input', () => {
    expect(closestName('x'.repeat(100), ['x'.repeat(100)])).toBeUndefined();
  });
});
