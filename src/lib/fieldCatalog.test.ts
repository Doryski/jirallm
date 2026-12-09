import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  assertFieldsKnownToJira,
  findIdsForAlias,
  formatAlias,
  formatAmbiguousFieldNamesError,
  formatFieldNamesNotIdsError,
  inferCustomFieldType,
  isCatalogEntry,
  readFieldCatalog,
  resolveAdHocFieldDefs,
} from './fieldCatalog.js';
import type { JiraClient } from './jiraClient.js';

const CATALOG = [
  { id: 'summary', name: 'Summary', custom: false, schema: { type: 'string' } },
  { id: 'duedate', name: 'Due date', custom: false, schema: { type: 'date' } },
  { id: 'customfield_10016', name: 'Story Points', custom: true, schema: { type: 'number' } },
  { id: 'customfield_10050', name: 'Team', custom: true, schema: { type: 'option' } },
  { id: 'customfield_10060', name: 'Team', custom: true, schema: { type: 'string' } },
  {
    id: 'customfield_10020',
    name: 'Sprint',
    custom: true,
    schema: { type: 'array', items: 'json', custom: 'com.pyxis.greenhopper.jira:gh-sprint' },
  },
];

const clientWith = (listFields: () => Promise<unknown>) => ({ listFields }) as unknown as JiraClient;

afterEach(() => {
  vi.restoreAllMocks();
});

describe('isCatalogEntry', () => {
  it.each([
    [{ id: 'x' }, true],
    [{ id: 1 }, false],
    [{ name: 'x' }, false],
    [null, false],
    ['x', false],
  ])('%j → %s', (value, expected) => {
    expect(isCatalogEntry(value)).toBe(expected);
  });
});

describe('readFieldCatalog', () => {
  it('keeps entries with their schema', async () => {
    const read = await readFieldCatalog(clientWith(async () => CATALOG));
    expect(read).toEqual({ entries: CATALOG });
  });

  it('reports a non-array response', async () => {
    const read = await readFieldCatalog(clientWith(async () => ({ values: [] })));
    expect(read).toEqual({ entries: [], problem: 'unexpected response shape' });
  });

  it('reports a catalog with no usable entries', async () => {
    const read = await readFieldCatalog(clientWith(async () => [null, { name: 'x' }]));
    expect(read.problem).toBe('it listed no usable fields');
  });

  it('reports a plain error by its message', async () => {
    const read = await readFieldCatalog(
      clientWith(async () => {
        throw new Error('catalog unavailable');
      })
    );
    expect(read).toEqual({ entries: [], problem: 'catalog unavailable' });
  });

  it('reports a Jira API error as its HTTP status line', async () => {
    const apiError = Object.assign(new Error('Jira API error: 401 Unauthorized\n{"long":"body"}'), {
      isJiraApiError: true,
      status: 401,
      statusText: 'Unauthorized',
    });
    const read = await readFieldCatalog(
      clientWith(async () => {
        throw apiError;
      })
    );
    expect(read.problem).toBe('HTTP 401 Unauthorized');
  });
});

describe('inferCustomFieldType', () => {
  it.each([
    [{ type: 'array', custom: 'com.pyxis.greenhopper.jira:gh-sprint' }, 'sprint'],
    [{ type: 'option' }, 'select'],
    [{ type: 'user' }, 'user'],
    [{ type: 'number' }, 'number'],
    [{ type: 'array', items: 'string' }, 'array'],
    [{ type: 'string', custom: 'com.atlassian.jira.plugin.system.customfieldtypes:textarea' }, 'scalar'],
    [{ type: 'date' }, 'scalar'],
    [{ type: 'toString' }, 'scalar'],
    [{}, 'scalar'],
    [undefined, 'scalar'],
  ])('%j → %s', (schema, expected) => {
    expect(inferCustomFieldType(schema)).toBe(expected);
  });
});

describe('resolveAdHocFieldDefs', () => {
  it('matches display names case-insensitively and keys defs by the typed token', () => {
    const result = resolveAdHocFieldDefs(['story points', 'SPRINT'], CATALOG);
    expect(result).toEqual({
      defs: {
        'story points': { id: 'customfield_10016', type: 'number' },
        SPRINT: { id: 'customfield_10020', type: 'sprint' },
      },
      ambiguous: [],
      unresolved: [],
    });
  });

  it('matches custom field ids case-insensitively', () => {
    const { defs } = resolveAdHocFieldDefs(['CustomField_10050'], CATALOG);
    expect(defs).toEqual({ CustomField_10050: { id: 'customfield_10050', type: 'select' } });
  });

  it('reports a name shared by several custom fields as ambiguous', () => {
    const result = resolveAdHocFieldDefs(['Team'], CATALOG);
    expect(result.ambiguous).toEqual([
      { token: 'Team', ids: ['customfield_10050', 'customfield_10060'] },
    ]);
    expect(result.defs).toEqual({});
  });

  it('ignores system fields and reports unmatched tokens as unresolved', () => {
    const result = resolveAdHocFieldDefs(['Summary', 'Nope'], CATALOG);
    expect(result).toEqual({ defs: {}, ambiguous: [], unresolved: ['Summary', 'Nope'] });
  });

  it('treats a customfield_ id as custom even without the custom flag', () => {
    const { defs } = resolveAdHocFieldDefs(['customfield_1'], [{ id: 'customfield_1' }]);
    expect(defs).toEqual({ customfield_1: { id: 'customfield_1', type: 'scalar' } });
  });
});

describe('alias formatting', () => {
  it('finds ids by id before display name', () => {
    expect(findIdsForAlias('team', CATALOG)).toEqual(['customfield_10050', 'customfield_10060']);
    expect(findIdsForAlias('DUEDATE', CATALOG)).toEqual(['duedate']);
  });

  it('formats single and shared aliases', () => {
    expect(formatAlias({ token: 'Due date', ids: ['duedate'] })).toBe('"Due date" → "duedate"');
    expect(formatAlias({ token: 'Team', ids: ['a', 'b'] })).toContain('2 fields share that name');
  });

  it('formats the names-not-ids error', () => {
    const message = formatFieldNamesNotIdsError([{ token: 'Due date', ids: ['duedate'] }]);
    expect(message).toContain('Unknown field "Due date"');
    expect(message).toContain('pass the id instead: "Due date" → "duedate"');
  });

  it('formats the ambiguous error with an id example', () => {
    const message = formatAmbiguousFieldNamesError([{ token: 'Team', ids: ['cf_1', 'cf_2'] }]);
    expect(message).toContain('Ambiguous field');
    expect(message).toContain('--fields "+cf_1"');
  });
});

describe('assertFieldsKnownToJira', () => {
  it('skips the catalog when every name is known', async () => {
    const listFields = vi.fn(async () => CATALOG);
    await assertFieldsKnownToJira(clientWith(listFields), { include: ['status', '*all'] }, {});
    expect(listFields).not.toHaveBeenCalled();
  });

  it('accepts raw catalog ids', async () => {
    const client = clientWith(async () => CATALOG);
    await expect(
      assertFieldsKnownToJira(client, { include: ['customfield_10016'] }, {})
    ).resolves.toBeUndefined();
  });

  it('rejects display names and points at the ids', async () => {
    const client = clientWith(async () => CATALOG);
    await expect(assertFieldsKnownToJira(client, { include: ['Story Points'] }, {})).rejects.toThrow(
      /"Story Points" → "customfield_10016"/
    );
  });

  it('warns and proceeds when the catalog cannot be read', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const client = clientWith(async () => {
      throw new Error('403 Forbidden');
    });
    await assertFieldsKnownToJira(client, { include: ['whatever'] }, {});
    expect(warn.mock.calls[0][0]).toContain('403 Forbidden');
  });
});
