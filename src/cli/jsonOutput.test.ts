import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parsePickPaths, printJson, selectPath, selectPaths, shouldOutputJson } from './jsonOutput.js';

describe('jsonOutput', () => {
  const originalIsTTY = process.stdout.isTTY;
  let writeSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    writeSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
  });

  afterEach(() => {
    writeSpy.mockRestore();
    Object.defineProperty(process.stdout, 'isTTY', { value: originalIsTTY, configurable: true });
  });

  describe('shouldOutputJson', () => {
    it('returns true when flags.json is set even with TTY', () => {
      Object.defineProperty(process.stdout, 'isTTY', { value: true, configurable: true });
      expect(shouldOutputJson({ json: true })).toBe(true);
    });

    it('returns true when stdout is not a TTY (pipe/redirect) even without flag', () => {
      Object.defineProperty(process.stdout, 'isTTY', { value: false, configurable: true });
      expect(shouldOutputJson({})).toBe(true);
    });

    it('returns false when interactive TTY and no flag', () => {
      Object.defineProperty(process.stdout, 'isTTY', { value: true, configurable: true });
      expect(shouldOutputJson({})).toBe(false);
      expect(shouldOutputJson({ json: false })).toBe(false);
    });
  });

  describe('printJson', () => {
    it('writes pretty-printed JSON with trailing newline', () => {
      printJson({ a: 1, b: [2, 3] });
      expect(writeSpy).toHaveBeenCalledTimes(1);
      const arg = writeSpy.mock.calls[0][0] as string;
      expect(arg.endsWith('\n')).toBe(true);
      expect(JSON.parse(arg)).toEqual({ a: 1, b: [2, 3] });
      expect(arg).toContain('\n  '); // 2-space indent
    });

    it('handles null/primitive values', () => {
      printJson(null);
      const arg = writeSpy.mock.calls[0][0] as string;
      expect(arg).toBe('null\n');
    });

    const issue = { key: 'PROJ-1', fields: { labels: ['a', 'b'], status: { name: 'Done' } } };

    it('prints a single string path raw', () => {
      printJson(issue, { pick: 'key' });
      expect(writeSpy.mock.calls[0][0]).toBe('PROJ-1\n');
    });

    it('prints a single non-string path as JSON', () => {
      printJson(issue, { pick: 'fields.labels' });
      expect(JSON.parse(writeSpy.mock.calls[0][0] as string)).toEqual(['a', 'b']);
    });

    it('prints several paths as an object keyed by path', () => {
      printJson(issue, { pick: 'key, fields.status.name,missing' });
      expect(JSON.parse(writeSpy.mock.calls[0][0] as string)).toEqual({
        key: 'PROJ-1',
        'fields.status.name': 'Done',
        missing: null,
      });
    });

    it('prints a single missing path as null', () => {
      printJson(issue, { pick: 'nope.deeper' });
      expect(writeSpy.mock.calls[0][0]).toBe('null\n');
    });

    it('prints the whole value when pick has no paths', () => {
      printJson(issue, { pick: ' , ' });
      expect(JSON.parse(writeSpy.mock.calls[0][0] as string)).toEqual(issue);
    });
  });

  describe('shouldOutputJson with pick', () => {
    it('returns true when pick is set even with TTY', () => {
      Object.defineProperty(process.stdout, 'isTTY', { value: true, configurable: true });
      expect(shouldOutputJson({ pick: 'key' })).toBe(true);
    });
  });

  describe('parsePickPaths', () => {
    it('splits a comma list, trims and drops empty entries', () => {
      expect(parsePickPaths(' key , ,fields.labels,')).toEqual(['key', 'fields.labels']);
    });

    it('returns an empty list for undefined or empty input', () => {
      expect(parsePickPaths(undefined)).toEqual([]);
      expect(parsePickPaths('')).toEqual([]);
    });
  });

  describe('selectPath / selectPaths', () => {
    const page = {
      issues: [
        { key: 'A-1', fields: { labels: ['x'] } },
        { key: 'A-2', fields: {} },
      ],
      transitions: [{ id: '1', to: { name: 'In Review' } }, { id: '2' }],
      total: 0,
      empty: null,
    };

    it('resolves dotted paths', () => {
      expect(selectPath(page, 'issues')).toHaveLength(2);
      expect(selectPath({ fields: { labels: ['l'] } }, 'fields.labels')).toEqual(['l']);
    });

    it('maps over arrays with []', () => {
      expect(selectPath(page, 'issues[].key')).toEqual(['A-1', 'A-2']);
      expect(selectPath(page, 'issues[].fields.labels')).toEqual([['x'], null]);
      expect(selectPath(page, 'transitions[].to.name')).toEqual(['In Review', null]);
    });

    it('maps over a root array with a leading []', () => {
      expect(selectPath([{ accountId: 'u1' }, { accountId: 'u2' }], '[].accountId')).toEqual(['u1', 'u2']);
    });

    it('reads a numeric [n] index after a property', () => {
      expect(selectPath(page, 'issues[0].key')).toBe('A-1');
      expect(selectPath(page, 'issues[1].fields')).toEqual({});
      expect(selectPath(page, 'issues[0].fields.labels[0]')).toBe('x');
      expect(selectPath(page, 'transitions[0].to.name')).toBe('In Review');
    });

    it('reads a numeric [n] index on a root array', () => {
      const users = [{ accountId: 'u1' }, { accountId: 'u2' }];
      expect(selectPath(users, '[1].accountId')).toBe('u2');
      expect(selectPath(users, '[0]')).toEqual({ accountId: 'u1' });
    });

    it('combines [n] and [] in one path', () => {
      expect(selectPath({ rows: [[{ v: 1 }, { v: 2 }]] }, 'rows[0][].v')).toEqual([1, 2]);
      expect(selectPath(page, 'issues[].fields.labels[0]')).toEqual(['x', null]);
    });

    it('returns null for an out-of-range or non-array index', () => {
      expect(selectPath(page, 'issues[5].key')).toBeNull();
      expect(selectPath(page, 'issues[2]')).toBeNull();
      expect(selectPath(page, 'total[0]')).toBeNull();
      expect(selectPath(page, 'nope[0].key')).toBeNull();
    });

    it('keeps falsy values and returns null for missing paths', () => {
      expect(selectPath(page, 'total')).toBe(0);
      expect(selectPath(page, 'empty')).toBeNull();
      expect(selectPath(page, 'nope')).toBeNull();
      expect(selectPath(page, 'total.deeper')).toBeNull();
      expect(selectPath(page, 'total[].key')).toBeNull();
    });

    it('does not resolve inherited properties', () => {
      expect(selectPath({}, 'constructor')).toBeNull();
    });

    it('selectPaths returns an object keyed by path', () => {
      expect(selectPaths(page, ['issues[].key', 'missing'])).toEqual({
        'issues[].key': ['A-1', 'A-2'],
        missing: null,
      });
    });
  });
});
