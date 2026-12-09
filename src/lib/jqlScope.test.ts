import { describe, expect, it } from 'vitest';
import { extractProjectKeys, scopeJqlToProject, splitOrderBy } from './jqlScope';

describe('splitOrderBy', () => {
  it('splits where and order by', () => {
    expect(splitOrderBy('status = Open ORDER BY created DESC')).toEqual({
      where: 'status = Open',
      orderBy: 'ORDER BY created DESC',
    });
  });

  it('is case-insensitive', () => {
    expect(splitOrderBy('a = 1 order   by b')).toEqual({ where: 'a = 1', orderBy: 'order   by b' });
  });

  it('ignores order by inside quotes', () => {
    expect(splitOrderBy('summary ~ "x order by y" ORDER BY created')).toEqual({
      where: 'summary ~ "x order by y"',
      orderBy: 'ORDER BY created',
    });
    expect(splitOrderBy("summary ~ 'order by'")).toEqual({
      where: "summary ~ 'order by'",
      orderBy: '',
    });
  });

  it('returns empty order by when absent', () => {
    expect(splitOrderBy('a = 1')).toEqual({ where: 'a = 1', orderBy: '' });
  });

  it('handles an order-only query', () => {
    expect(splitOrderBy('ORDER BY created')).toEqual({ where: '', orderBy: 'ORDER BY created' });
  });

  it('does not split inside words', () => {
    expect(splitOrderBy('reorder by = 1')).toEqual({ where: 'reorder by = 1', orderBy: '' });
  });
});

describe('scopeJqlToProject', () => {
  it('wraps the where clause', () => {
    expect(scopeJqlToProject('status = Open OR a = 1 ORDER BY created', 'ABC')).toBe(
      'project = ABC AND (status = Open OR a = 1) ORDER BY created',
    );
  });

  it('handles an empty where', () => {
    expect(scopeJqlToProject('ORDER BY created DESC', 'ABC')).toBe(
      'project = ABC ORDER BY created DESC',
    );
    expect(scopeJqlToProject('', 'ABC')).toBe('project = ABC');
  });

  it('works without order by', () => {
    expect(scopeJqlToProject('a = 1', 'ABC')).toBe('project = ABC AND (a = 1)');
  });
});

describe('extractProjectKeys', () => {
  it('reads project equals in several forms', () => {
    expect(extractProjectKeys('project = abc AND project="Def"')).toEqual(['ABC', 'DEF']);
  });

  it('reads IN lists', () => {
    expect(extractProjectKeys('PROJECT IN (a, "b", C)')).toEqual(['A', 'B', 'C']);
  });

  it('ignores not-equals', () => {
    expect(extractProjectKeys('project != ABC')).toEqual([]);
  });

  it('reads issue keys', () => {
    expect(extractProjectKeys('key = XY-12 OR parent = AB_1-3')).toEqual(['XY', 'AB_1']);
  });

  it('dedupes across sources', () => {
    expect(extractProjectKeys('project = XY AND key = XY-1')).toEqual(['XY']);
  });

  it('returns empty when no keys', () => {
    expect(extractProjectKeys('status = Open')).toEqual([]);
  });
});
