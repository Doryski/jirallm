import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { loadOrgProfileMock } = vi.hoisted(() => {
  type OrgProfile = {
    config: { baseUrl: string; userEmail: string };
    org: {
      name: string;
      export?: { customFieldDefs?: Record<string, { id: string; type: string }> };
    };
    apiToken: string;
  };
  const profile: OrgProfile = {
    config: { baseUrl: 'https://x', userEmail: 'u@x' },
    org: { name: 'acme' },
    apiToken: 'tok',
  };
  return { loadOrgProfileMock: vi.fn(async (): Promise<OrgProfile> => profile) };
});
const { findOrgsByProjectKeyMock, listOrgsMock } = vi.hoisted(() => ({
  findOrgsByProjectKeyMock: vi.fn((_key: string): string[] => []),
  listOrgsMock: vi.fn((): string[] => ['acme']),
}));
vi.mock('../../lib/config.js', () => ({
  loadOrgProfile: loadOrgProfileMock,
  findOrgsByProjectKey: findOrgsByProjectKeyMock,
  listOrgs: listOrgsMock,
}));

const searchIssuesMock = vi.fn();
const detectSprintFieldIdMock = vi.fn(async () => 'customfield_10020');
const detectStoryPointsFieldIdMock = vi.fn(async () => 'customfield_10030');
const detectEpicLinkFieldIdMock = vi.fn(async (): Promise<string | undefined> => 'customfield_10014');
const listFieldsMock = vi.fn();
vi.mock('../../lib/jiraClient.js', () => ({
  JiraClient: class {
    searchIssues = searchIssuesMock;
    detectSprintFieldId = detectSprintFieldIdMock;
    detectStoryPointsFieldId = detectStoryPointsFieldIdMock;
    detectEpicLinkFieldId = detectEpicLinkFieldIdMock;
    listFields = listFieldsMock;
  },
}));

const CATALOG = [
  {
    id: 'summary',
    key: 'summary',
    name: 'Summary',
    custom: false,
    orderable: true,
    navigable: true,
    searchable: true,
    clauseNames: ['summary'],
    schema: { type: 'string', system: 'summary' },
  },
  {
    id: 'status',
    key: 'status',
    name: 'Status',
    custom: false,
    orderable: false,
    navigable: true,
    searchable: true,
    clauseNames: ['status'],
    schema: { type: 'status', system: 'status' },
  },
  {
    id: 'environment',
    key: 'environment',
    name: 'Environment',
    custom: false,
    orderable: true,
    navigable: true,
    searchable: true,
    clauseNames: ['environment'],
    schema: { type: 'string', system: 'environment' },
  },
  {
    id: 'customfield_10050',
    key: 'customfield_10050',
    name: 'Team',
    untranslatedName: 'Team',
    custom: true,
    orderable: true,
    navigable: true,
    searchable: true,
    clauseNames: ['cf[10050]', 'Team'],
    schema: {
      type: 'option',
      custom: 'com.atlassian.jira.plugin.system.customfieldtypes:select',
      customId: 10050,
    },
  },
  {
    id: 'customfield_10020',
    key: 'customfield_10020',
    name: 'Sprint',
    custom: true,
    orderable: true,
    navigable: true,
    searchable: true,
    clauseNames: ['cf[10020]', 'Sprint'],
    schema: {
      type: 'array',
      items: 'json',
      custom: 'com.pyxis.greenhopper.jira:gh-sprint',
      customId: 10020,
    },
  },
  {
    id: 'customfield_10014',
    key: 'customfield_10014',
    name: 'Epic Link',
    custom: true,
    orderable: true,
    navigable: true,
    searchable: true,
    clauseNames: ['cf[10014]', 'Epic Link'],
    schema: {
      type: 'any',
      custom: 'com.pyxis.greenhopper.jira:gh-epic-link',
      customId: 10014,
    },
  },
  {
    id: 'customfield_10016',
    key: 'customfield_10016',
    name: 'Story Points',
    custom: true,
    orderable: true,
    navigable: true,
    searchable: true,
    clauseNames: ['cf[10016]', 'Story Points'],
    schema: {
      type: 'number',
      custom: 'com.atlassian.jira.plugin.system.customfieldtypes:float',
      customId: 10016,
    },
  },
] as const;

import { resolveSearchContext, runSearch } from './search.js';
import {
  parseFieldsFlag,
  resolveFieldSet,
  SEARCH_ALWAYS_FETCH,
  SEARCH_DEFAULT_KEYS,
} from '../../lib/exportFields.js';
import { COMMON_EPIC_FIELDS } from '../../lib/fieldProjection.js';
import { convertADFToMarkdown } from '../../lib/adfToMarkdown.js';
import type { JiraADFDocument } from '../../lib/adfToMarkdown.js';

const resolveSearchFields = (raw?: string) =>
  resolveFieldSet(raw ? parseFieldsFlag(raw) : undefined, {}, {
    alwaysFetch: SEARCH_ALWAYS_FETCH,
    defaultKeys: SEARCH_DEFAULT_KEYS,
    passThroughUnknown: true,
  });

const SAMPLE_ISSUES = [
  {
    key: 'PROJ-1',
    fields: {
      summary: 'one',
      status: { name: 'Open' },
      assignee: { displayName: 'Jane' },
      issuetype: { name: 'Task' },
      priority: { name: 'High' },
      labels: ['a', 'b'],
      duedate: '2026-08-01',
      environment: 'staging',
      customfield_10050: { value: 'Platform' },
      parent: { key: 'PROJ-9', fields: { summary: 'Parent task', status: { name: 'To Do' } } },
    },
  },
  {
    key: 'PROJ-2',
    fields: { summary: 'two', status: { name: 'Done' } },
  },
] as const;

const ISSUE_WITH_EPIC = {
  key: 'PROJ-3',
  fields: {
    summary: 'three',
    status: { name: 'Open' },
    customfield_10014: { key: 'PROJ-50', fields: { summary: 'Epic fifty' } },
    customfield_10008: { key: 'PROJ-60', fields: { summary: 'Epic sixty' } },
    customfield_99001: 'PROJ-77',
  },
} as const;

const ISSUE_WITH_LEGACY_EPIC = {
  key: 'PROJ-4',
  fields: {
    summary: 'four',
    status: { name: 'Open' },
    customfield_10008: { key: 'PROJ-60', fields: { summary: 'Epic sixty' } },
  },
} as const;

const DESCRIPTION_ADF: JiraADFDocument = {
  version: 1,
  type: 'doc',
  content: [
    { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Repro' }] },
    {
      type: 'paragraph',
      content: [
        { type: 'text', text: 'Run ' },
        { type: 'text', text: 'jirallm search', marks: [{ type: 'code' }] },
        { type: 'text', text: ' with ' },
        { type: 'text', text: '--json', marks: [{ type: 'strong' }] },
        { type: 'text', text: '.' },
      ],
    },
    {
      type: 'bulletList',
      content: [
        {
          type: 'listItem',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'first' }] }],
        },
        {
          type: 'listItem',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'second' }] }],
        },
      ],
    },
  ],
};

const DESCRIPTION_MARKDOWN = '## Repro\nRun `jirallm search` with **--json**.\n\n- first\n- second';

const ISSUE_WITH_ADF_DESCRIPTION = {
  key: 'PROJ-7',
  fields: { summary: 'seven', status: { name: 'Open' }, description: DESCRIPTION_ADF },
} as const;

const ISSUE_WITH_WIKI_DESCRIPTION = {
  key: 'PROJ-8',
  fields: { summary: 'eight', status: { name: 'Open' }, description: 'h2. Repro\n* first' },
} as const;

const ATTACHMENT_ADF: JiraADFDocument = {
  version: 1,
  type: 'doc',
  content: [
    {
      type: 'mediaSingle',
      content: [{ type: 'media', attrs: { id: 'uuid-abc-123', type: 'file', collection: 'col' } }],
    },
    {
      type: 'paragraph',
      content: [
        {
          type: 'inlineCard',
          attrs: { url: 'https://x/rest/api/3/attachment/content/10001' },
        },
      ],
    },
  ],
};

const RAW_ATTACHMENTS = [
  {
    id: '10001',
    filename: 'screenshot.png',
    content: 'https://x/rest/api/3/attachment/content/10001',
    size: 4242,
  },
];

const ATTACHMENT_METADATA = RAW_ATTACHMENTS.map(({ id, filename, content }) => ({
  id,
  filename,
  url: content,
}));

const ISSUE_WITH_ATTACHMENT_DESCRIPTION = {
  key: 'PROJ-13',
  fields: {
    summary: 'thirteen',
    status: { name: 'Open' },
    description: ATTACHMENT_ADF,
    attachment: RAW_ATTACHMENTS,
  },
} as const;

const EMPTY_ADF: JiraADFDocument = { version: 1, type: 'doc', content: [] };

const ISSUE_WITH_EMPTY_ADF_DESCRIPTION = {
  key: 'PROJ-14',
  fields: { summary: 'fourteen', status: { name: 'Open' }, description: EMPTY_ADF },
} as const;

const UNVERSIONED_ADF: Omit<JiraADFDocument, 'version' | 'type'> = {
  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hi' }] }],
};

const ISSUE_WITH_UNVERSIONED_ADF = {
  key: 'PROJ-15',
  fields: { summary: 'fifteen', status: { name: 'Open' }, description: UNVERSIONED_ADF },
};

const withDescriptionCustomField = () =>
  loadOrgProfileMock.mockResolvedValueOnce({
    config: { baseUrl: 'https://x', userEmail: 'u@x' },
    org: {
      name: 'acme',
      export: { customFieldDefs: { description: { id: 'customfield_9999', type: 'scalar' } } },
    },
    apiToken: 'tok',
  });

const childOf = (key: string, parentKey: string) =>
  ({
    key,
    fields: {
      summary: `child ${key}`,
      status: { name: 'Open' },
      parent: { key: parentKey, fields: { summary: `epic ${parentKey}`, status: { name: 'Open' } } },
    },
  }) as const;

const runJsonSearch = async (opts: Parameters<typeof runSearch>[0]) => {
  Object.defineProperty(process.stdout, 'isTTY', { value: true, configurable: true });
  writes.length = 0;
  await runSearch(opts);
  return JSON.parse(writes.join(''));
};

let logs: string[];
let writes: string[];
const originalIsTTY = process.stdout.isTTY;

beforeEach(() => {
  logs = [];
  writes = [];
  vi.spyOn(console, 'log').mockImplementation((...a) => { logs.push(a.map(String).join(' ')); });
  vi.spyOn(process.stdout, 'write').mockImplementation((c) => { writes.push(String(c)); return true; });
  searchIssuesMock.mockReset();
  detectSprintFieldIdMock.mockClear();
  detectStoryPointsFieldIdMock.mockClear();
  detectEpicLinkFieldIdMock.mockClear();
  detectEpicLinkFieldIdMock.mockResolvedValue('customfield_10014');
  listFieldsMock.mockReset();
  listFieldsMock.mockResolvedValue([...CATALOG]);
  loadOrgProfileMock.mockClear();
  findOrgsByProjectKeyMock.mockReset();
  findOrgsByProjectKeyMock.mockReturnValue([]);
  listOrgsMock.mockReset();
  listOrgsMock.mockReturnValue(['acme']);
});

afterEach(() => {
  vi.restoreAllMocks();
  Object.defineProperty(process.stdout, 'isTTY', { value: originalIsTTY, configurable: true });
});

describe('runSearch', () => {
  it('forwards JQL, parsed fields and limit to searchIssues', async () => {
    searchIssuesMock.mockResolvedValue({ issues: SAMPLE_ISSUES, isLast: true });
    Object.defineProperty(process.stdout, 'isTTY', { value: true, configurable: true });
    await runSearch({
      jql: 'project = PROJ',
      org: 'acme',
      limit: '25',
      cursor: 'tok-1',
      fields: 'summary, status , assignee',
      json: true,
    });
    expect(searchIssuesMock).toHaveBeenCalledWith('project = PROJ', {
      fields: ['summary', 'status', 'assignee'],
      limit: 25,
      nextPageToken: 'tok-1',
    });
  });

  it('defaults limit to 50 when not provided', async () => {
    searchIssuesMock.mockResolvedValue({ issues: [], isLast: true });
    Object.defineProperty(process.stdout, 'isTTY', { value: true, configurable: true });
    await runSearch({ jql: 'x' });
    expect(searchIssuesMock.mock.calls[0][1].limit).toBe(50);
  });

  it('emits JSON page with cursor + isLast when --json', async () => {
    searchIssuesMock.mockResolvedValue({
      issues: SAMPLE_ISSUES,
      isLast: false,
      nextPageToken: 'next-token',
    });
    const parsed = await runJsonSearch({ jql: 'x', json: true });
    expect(parsed.issues).toHaveLength(2);
    expect(parsed.issues[0]).toEqual({
      key: 'PROJ-1',
      summary: 'one',
      status: 'Open',
      assignee: 'Jane',
      issueType: 'Task',
      parent: { key: 'PROJ-9', title: 'Parent task', status: 'To Do' },
    });
    expect(parsed.issues[1]).toEqual({ key: 'PROJ-2', summary: 'two', status: 'Done' });
    expect(parsed.nextPageToken).toBe('next-token');
    expect(parsed.isLast).toBe(false);
  });

  it('applies --pick issues[].key to the JSON page', async () => {
    searchIssuesMock.mockResolvedValue({ issues: SAMPLE_ISSUES, isLast: false, nextPageToken: 'next-token' });
    expect(await runJsonSearch({ jql: 'x', pick: 'issues[].key' })).toEqual(['PROJ-1', 'PROJ-2']);
  });

  it('prints a single --pick string raw', async () => {
    searchIssuesMock.mockResolvedValue({ issues: SAMPLE_ISSUES, isLast: false, nextPageToken: 'next-token' });
    Object.defineProperty(process.stdout, 'isTTY', { value: true, configurable: true });
    await runSearch({ jql: 'x', org: 'acme', pick: 'nextPageToken' });
    expect(writes.join('')).toBe('next-token\n');
  });

  it('requests exactly the resolved default field IDs, without ADF-heavy fields', async () => {
    searchIssuesMock.mockResolvedValue({ issues: [], isLast: true });
    await runJsonSearch({ jql: 'x', json: true });
    const requested = searchIssuesMock.mock.calls[0][1].fields;
    expect(requested).toEqual(resolveSearchFields().jiraFieldIds);
    expect(requested).not.toContain('description');
    expect(requested).not.toContain('attachment');
  });

  it('includes extra selected fields in the JSON rows (issue #20)', async () => {
    searchIssuesMock.mockResolvedValue({ issues: SAMPLE_ISSUES, isLast: true });
    const parsed = await runJsonSearch({
      jql: 'x',
      json: true,
      fields: 'priority,labels,duedate',
    });
    expect(searchIssuesMock.mock.calls[0][1].fields).toEqual(
      resolveSearchFields('priority,labels,duedate').jiraFieldIds
    );
    expect(parsed.issues[0]).toMatchObject({
      key: 'PROJ-1',
      summary: 'one',
      priority: 'High',
      labels: ['a', 'b'],
      dueDate: '2026-08-01',
    });
  });

  it('requests unmapped custom field IDs on the wire and passes their raw value through', async () => {
    searchIssuesMock.mockResolvedValue({ issues: SAMPLE_ISSUES, isLast: true });
    const parsed = await runJsonSearch({ jql: 'x', json: true, fields: 'customfield_10050' });
    expect(searchIssuesMock.mock.calls[0][1].fields).toEqual(
      resolveSearchFields('customfield_10050').jiraFieldIds
    );
    expect(searchIssuesMock.mock.calls[0][1].fields).toContain('customfield_10050');
    expect(parsed.issues[0].customfield_10050).toEqual({ value: 'Platform' });
  });

  it('requests unmapped built-in Jira field names and passes their raw value through', async () => {
    searchIssuesMock.mockResolvedValue({ issues: SAMPLE_ISSUES, isLast: true });
    const parsed = await runJsonSearch({ jql: 'x', json: true, fields: 'environment' });
    expect(searchIssuesMock.mock.calls[0][1].fields).toContain('environment');
    expect(parsed.issues[0].environment).toBe('staging');
  });

  it('omits a passed-through key when the issue has no raw value for it', async () => {
    searchIssuesMock.mockResolvedValue({ issues: SAMPLE_ISSUES, isLast: true });
    const parsed = await runJsonSearch({ jql: 'x', json: true, fields: 'environment' });
    expect(parsed.issues[1]).toEqual({ key: 'PROJ-2', summary: 'two' });
    expect('environment' in parsed.issues[1]).toBe(false);
  });

  it('normalises raw Jira field IDs to friendly keys', async () => {
    searchIssuesMock.mockResolvedValue({ issues: SAMPLE_ISSUES, isLast: true });
    const parsed = await runJsonSearch({ jql: 'x', json: true, fields: 'issuetype,duedate' });
    expect(searchIssuesMock.mock.calls[0][1].fields).toContain('issuetype');
    expect(parsed.issues[0].issueType).toBe('Task');
    expect(parsed.issues[0].dueDate).toBe('2026-08-01');
  });

  it('treats "all" as a preset rather than a literal field id', async () => {
    searchIssuesMock.mockResolvedValue({ issues: SAMPLE_ISSUES, isLast: true });
    const parsed = await runJsonSearch({ jql: 'x', json: true, fields: 'all' });
    const requested = searchIssuesMock.mock.calls[0][1].fields;
    expect(requested).not.toContain('all');
    expect(requested).toEqual(expect.arrayContaining(['priority', 'labels', 'duedate']));
    expect(parsed.issues[0]).toMatchObject({ priority: 'High', dueDate: '2026-08-01' });
  });

  it('narrows the JSON rows when --fields excludes defaults', async () => {
    searchIssuesMock.mockResolvedValue({ issues: SAMPLE_ISSUES, isLast: true });
    const parsed = await runJsonSearch({ jql: 'x', json: true, fields: 'status' });
    expect(parsed.issues[0]).toEqual({ key: 'PROJ-1', summary: 'one', status: 'Open' });
  });

  it('requests parent by default and carries it as {key, title, status} in the rows', async () => {
    searchIssuesMock.mockResolvedValue({ issues: SAMPLE_ISSUES, isLast: true });
    const parsed = await runJsonSearch({ jql: 'x', json: true });
    expect(searchIssuesMock.mock.calls[0][1].fields).toContain('parent');
    expect(parsed.issues[0].parent).toEqual({
      key: 'PROJ-9',
      title: 'Parent task',
      status: 'To Do',
    });
  });

  it('carries the parent issueType and priority into the rows when Jira expands them (issue #22)', async () => {
    searchIssuesMock.mockResolvedValue({
      issues: [
        {
          key: 'PROJ-101',
          fields: {
            summary: 'child',
            status: { name: 'Open' },
            parent: {
              key: 'PROJ-100',
              fields: {
                summary: 'Parent epic',
                status: { name: 'QA Testing' },
                issuetype: { name: 'Epic' },
                priority: { name: 'Low' },
              },
            },
          },
        },
      ],
      isLast: true,
    });
    const parsed = await runJsonSearch({ jql: 'x', json: true });
    expect(parsed.issues[0].parent).toEqual({
      key: 'PROJ-100',
      title: 'Parent epic',
      status: 'QA Testing',
      issueType: 'Epic',
      priority: 'Low',
    });
  });

  it('tells an Epic parent from a Story parent in one page, without a second round trip', async () => {
    const parentOf = (key: string, parentKey: string, parentType: string) => ({
      key,
      fields: {
        summary: `child ${key}`,
        status: { name: 'Open' },
        parent: {
          key: parentKey,
          fields: { summary: `parent ${parentKey}`, issuetype: { name: parentType } },
        },
      },
    });
    searchIssuesMock.mockResolvedValue({
      issues: [
        parentOf('PROJ-101', 'PROJ-100', 'Epic'),
        parentOf('PROJ-201', 'PROJ-200', 'Story'),
      ],
      isLast: true,
    });
    const parsed = await runJsonSearch({ jql: 'x', json: true });
    const byParentType = parsed.issues.map(
      (row: { key: string; parent?: { issueType?: string } }) => [row.key, row.parent?.issueType]
    );
    expect(byParentType).toEqual([
      ['PROJ-101', 'Epic'],
      ['PROJ-201', 'Story'],
    ]);
  });

  it('leaves parent issueType and priority absent, not empty, when Jira omits them', async () => {
    searchIssuesMock.mockResolvedValue({ issues: [childOf('PROJ-101', 'PROJ-100')], isLast: true });
    const parsed = await runJsonSearch({ jql: 'x', json: true });
    const { parent } = parsed.issues[0];
    expect(parent).toEqual({ key: 'PROJ-100', title: 'epic PROJ-100', status: 'Open' });
    expect('issueType' in parent).toBe(false);
    expect('priority' in parent).toBe(false);
  });

  it('groups a page of children into a parent → children map (issue #21)', async () => {
    searchIssuesMock.mockResolvedValue({
      issues: [
        childOf('PROJ-101', 'PROJ-100'),
        childOf('PROJ-201', 'PROJ-200'),
        childOf('PROJ-102', 'PROJ-100'),
        childOf('PROJ-301', 'PROJ-300'),
      ],
      isLast: true,
    });
    const parsed = await runJsonSearch({
      jql: 'parent in (PROJ-100, PROJ-200, PROJ-300)',
      json: true,
    });
    const grouped = parsed.issues.reduce(
      (acc: Record<string, string[]>, row: { key: string; parent?: { key: string } }) => {
        const parentKey = row.parent?.key ?? 'orphan';
        acc[parentKey] = [...(acc[parentKey] ?? []), row.key];
        return acc;
      },
      {}
    );
    expect(grouped).toEqual({
      'PROJ-100': ['PROJ-101', 'PROJ-102'],
      'PROJ-200': ['PROJ-201'],
      'PROJ-300': ['PROJ-301'],
    });
  });

  it('omits parent entirely for an issue that has none', async () => {
    searchIssuesMock.mockResolvedValue({ issues: SAMPLE_ISSUES, isLast: true });
    const parsed = await runJsonSearch({ jql: 'x', json: true });
    expect('parent' in parsed.issues[1]).toBe(false);
    expect(parsed.issues[1]).toEqual({ key: 'PROJ-2', summary: 'two', status: 'Done' });
  });

  it('drops parent from the requested IDs and the rows on --fields -parent', async () => {
    searchIssuesMock.mockResolvedValue({ issues: SAMPLE_ISSUES, isLast: true });
    const parsed = await runJsonSearch({ jql: 'x', json: true, fields: '-parent' });
    expect(searchIssuesMock.mock.calls[0][1].fields).not.toContain('parent');
    expect(new Set(resolveSearchFields('-parent').friendlyKeys)).toEqual(
      new Set(SEARCH_DEFAULT_KEYS.filter((key) => key !== 'parent'))
    );
    expect('parent' in parsed.issues[0]).toBe(false);
  });

  it('renders every row when one of them carries a parent with no expanded fields', async () => {
    searchIssuesMock.mockResolvedValue({
      issues: [
        childOf('PROJ-101', 'PROJ-100'),
        { key: 'PROJ-102', fields: { summary: 'restricted', parent: { key: 'PROJ-200' } } },
        childOf('PROJ-103', 'PROJ-100'),
      ],
      isLast: true,
    });
    const parsed = await runJsonSearch({ jql: 'x', json: true });
    expect(parsed.issues.map((row: { key: string }) => row.key)).toEqual([
      'PROJ-101',
      'PROJ-102',
      'PROJ-103',
    ]);
    expect(parsed.issues[1].parent).toEqual({ key: 'PROJ-200', title: '' });
  });

  it('never includes parent for a narrowing selector', async () => {
    searchIssuesMock.mockResolvedValue({ issues: SAMPLE_ISSUES, isLast: true });
    const parsed = await runJsonSearch({ jql: 'x', json: true, fields: 'summary,status' });
    expect(searchIssuesMock.mock.calls[0][1].fields).not.toContain('parent');
    expect('parent' in parsed.issues[0]).toBe(false);
  });

  it('resolves sprint/story-point field IDs only when those keys are selected', async () => {
    searchIssuesMock.mockResolvedValue({ issues: [], isLast: true });
    await runJsonSearch({ jql: 'x', json: true });
    expect(detectSprintFieldIdMock).not.toHaveBeenCalled();
    expect(detectStoryPointsFieldIdMock).not.toHaveBeenCalled();

    await runJsonSearch({ jql: 'x', json: true, fields: 'sprint,storyPoints' });
    expect(detectSprintFieldIdMock).toHaveBeenCalled();
    expect(searchIssuesMock.mock.calls[1][1].fields).toEqual(
      expect.arrayContaining(['customfield_10020', 'customfield_10030'])
    );
  });

  it('prints "No matching issues." when empty + TTY', async () => {
    Object.defineProperty(process.stdout, 'isTTY', { value: true, configurable: true });
    searchIssuesMock.mockResolvedValue({ issues: [], isLast: true });
    await runSearch({ jql: 'x' });
    expect(logs.join('\n')).toContain('No matching issues.');
  });

  it('loads the profile without a project requirement', async () => {
    searchIssuesMock.mockResolvedValue({ issues: [], isLast: true });
    Object.defineProperty(process.stdout, 'isTTY', { value: true, configurable: true });
    await runSearch({ jql: 'x', org: 'acme' });
    expect(loadOrgProfileMock).toHaveBeenCalledWith({ org: 'acme' });
  });

  it('accepts --next-page-token as an alias for --cursor', async () => {
    searchIssuesMock.mockResolvedValue({ issues: [], isLast: true });
    Object.defineProperty(process.stdout, 'isTTY', { value: true, configurable: true });
    await runSearch({ jql: 'x', nextPageToken: ' npt-1'.trim() });
    expect(searchIssuesMock.mock.calls[0][1].nextPageToken).toBe('npt-1');
  });

  it('includes status in the human-readable rows', async () => {
    searchIssuesMock.mockResolvedValue({ issues: SAMPLE_ISSUES, isLast: true });
    Object.defineProperty(process.stdout, 'isTTY', { value: true, configurable: true });
    await runSearch({ jql: 'x' });
    const out = logs.join('\n');
    expect(out).toContain('PROJ-1');
    expect(out).toMatch(/PROJ-1.*\(Open\)/);
    expect(out).toMatch(/PROJ-2.*\(Done\)/);
  });

  it('appends the parent key to the human-readable row only when the issue has a parent', async () => {
    searchIssuesMock.mockResolvedValue({ issues: SAMPLE_ISSUES, isLast: true });
    Object.defineProperty(process.stdout, 'isTTY', { value: true, configurable: true });
    await runSearch({ jql: 'x' });
    const [first, second] = logs.filter((line) => line.includes('PROJ-'));
    expect(first).toContain('parent: PROJ-9');
    expect(second).not.toContain('parent:');
  });

  it('never asks Jira for the field catalog when no --fields is given (issue #23 follow-up)', async () => {
    searchIssuesMock.mockResolvedValue({ issues: SAMPLE_ISSUES, isLast: true });
    await runJsonSearch({ jql: 'x', json: true });
    expect(listFieldsMock).not.toHaveBeenCalled();
  });

  it('never asks Jira for the field catalog when every name is known (issue #23 follow-up)', async () => {
    searchIssuesMock.mockResolvedValue({ issues: SAMPLE_ISSUES, isLast: true });
    await runJsonSearch({ jql: 'x', json: true, fields: 'status,assignee,+labels,-parent' });
    expect(listFieldsMock).not.toHaveBeenCalled();
    expect(searchIssuesMock).toHaveBeenCalled();
  });

  it('accepts a raw custom field id that the catalog knows (issue #23 follow-up)', async () => {
    searchIssuesMock.mockResolvedValue({ issues: SAMPLE_ISSUES, isLast: true });
    const parsed = await runJsonSearch({ jql: 'x', json: true, fields: 'customfield_10050' });
    expect(listFieldsMock).toHaveBeenCalledTimes(1);
    expect(searchIssuesMock.mock.calls[0][1].fields).toContain('customfield_10050');
    expect(parsed.issues[0].customfield_10050).toEqual({ value: 'Platform' });
  });

  it('accepts a raw system field id the catalog knows (issue #23 follow-up)', async () => {
    searchIssuesMock.mockResolvedValue({ issues: SAMPLE_ISSUES, isLast: true });
    const parsed = await runJsonSearch({ jql: 'x', json: true, fields: 'environment' });
    expect(searchIssuesMock.mock.calls[0][1].fields).toContain('environment');
    expect(parsed.issues[0].environment).toBe('staging');
  });

  it('rejects a display name and names the id to use instead (issue #23 follow-up)', async () => {
    searchIssuesMock.mockResolvedValue({ issues: SAMPLE_ISSUES, isLast: true });
    await expect(runSearch({ jql: 'x', json: true, fields: 'Team' })).rejects.toThrow(
      /Unknown field "Team"\..*raw Jira field IDs, not display names.*"Team" → "customfield_10050"/s
    );
    expect(searchIssuesMock).not.toHaveBeenCalled();
  });

  it('rejects a mis-cased id rather than passing it through empty (issue #23 follow-up)', async () => {
    searchIssuesMock.mockResolvedValue({ issues: SAMPLE_ISSUES, isLast: true });
    await expect(runSearch({ jql: 'x', json: true, fields: 'Environment' })).rejects.toThrow(
      /"Environment" → "environment"/
    );
  });

  it('reports name-only and unknown tokens together (issue #23 follow-up)', async () => {
    searchIssuesMock.mockResolvedValue({ issues: SAMPLE_ISSUES, isLast: true });
    const err = await runSearch({ jql: 'x', json: true, fields: 'Team,issuelinkz' }).catch(
      (e: Error) => e
    );
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toContain('"Team" → "customfield_10050"');
    expect((err as Error).message).toContain('Unknown field "issuelinkz"');
    expect((err as Error).message).toContain('Did you mean "issueLinks"?');
  });

  it('never suggests a display name as a fix for a typo (issue #23 follow-up)', async () => {
    searchIssuesMock.mockResolvedValue({ issues: SAMPLE_ISSUES, isLast: true });
    const err = await runSearch({ jql: 'x', json: true, fields: 'enviroment' }).catch(
      (e: Error) => e
    );
    expect((err as Error).message).toContain('Did you mean "environment"?');
    expect((err as Error).message).not.toContain('"Environment"');
  });

  it('does not reject an exclude token, which never reaches Jira (issue #23 follow-up)', async () => {
    searchIssuesMock.mockResolvedValue({ issues: SAMPLE_ISSUES, isLast: true });
    await runJsonSearch({ jql: 'x', json: true, fields: 'default,-customfield_99999' });
    expect(listFieldsMock).not.toHaveBeenCalled();
    expect(searchIssuesMock.mock.calls[0][1].fields).not.toContain('customfield_99999');
  });

  it('passes the *all / *navigable wildcards through unchecked (issue #23 follow-up)', async () => {
    searchIssuesMock.mockResolvedValue({ issues: SAMPLE_ISSUES, isLast: true });
    await runJsonSearch({ jql: 'x', json: true, fields: '*all' });
    expect(listFieldsMock).not.toHaveBeenCalled();
    expect(searchIssuesMock.mock.calls[0][1].fields).toContain('*all');

    await runJsonSearch({ jql: 'x', json: true, fields: '+*navigable' });
    expect(searchIssuesMock.mock.calls[1][1].fields).toContain('*navigable');
  });

  it('asks for the field catalog exactly once per search (issue #23 follow-up)', async () => {
    searchIssuesMock.mockResolvedValue({ issues: SAMPLE_ISSUES, isLast: true });
    await runJsonSearch({ jql: 'x', json: true, fields: 'sprint,customfield_10050' });
    expect(listFieldsMock).toHaveBeenCalledTimes(1);
  });

  it('validates an additive raw field id the same way (issue #23 follow-up)', async () => {
    searchIssuesMock.mockResolvedValue({ issues: SAMPLE_ISSUES, isLast: true });
    await runJsonSearch({ jql: 'x', json: true, fields: '+customfield_10050' });
    expect(listFieldsMock).toHaveBeenCalledTimes(1);
    expect(searchIssuesMock.mock.calls[0][1].fields).toContain('customfield_10050');

    await expect(
      runSearch({ jql: 'x', json: true, fields: '+issuelinkz' })
    ).rejects.toThrow(/issuelinkz/);
  });

  it('rejects a typo that matches neither jirallm nor the Jira catalog (issue #23 follow-up)', async () => {
    searchIssuesMock.mockResolvedValue({ issues: SAMPLE_ISSUES, isLast: true });
    await expect(runSearch({ jql: 'x', json: true, fields: 'issuelinkz' })).rejects.toThrow(
      /Unknown field "issuelinkz"\..*Did you mean "issueLinks"\?.*jirallm fields/s
    );
    expect(searchIssuesMock).not.toHaveBeenCalled();
  });

  it('resolves a capitalised built-in instead of rejecting it (issue #25 follow-up)', async () => {
    searchIssuesMock.mockResolvedValue({
      issues: [
        {
          key: 'PROJ-1',
          fields: {
            summary: 'one',
            status: { name: 'Open' },
            customfield_10020: [{ name: 'Sprint 7', state: 'active' }],
          },
        },
      ],
      isLast: true,
    });
    const parsed = await runJsonSearch({ jql: 'x', json: true, fields: 'Sprint' });
    expect(searchIssuesMock.mock.calls[0][1].fields).toContain('customfield_10020');
    expect(searchIssuesMock.mock.calls[0][1].fields).not.toContain('__sprint__');
    expect(parsed.issues[0]).toMatchObject({ key: 'PROJ-1', sprint: 'Sprint 7' });
  });

  it('steers a capitalised configured custom-field key to that key (issue #23 follow-up)', async () => {
    loadOrgProfileMock.mockResolvedValueOnce({
      config: { baseUrl: 'https://x', userEmail: 'u@x' },
      org: { name: 'acme', export: { customFieldDefs: { team: { id: 'customfield_10050', type: 'select' } } } },
      apiToken: 'tok',
    });
    searchIssuesMock.mockResolvedValue({ issues: SAMPLE_ISSUES, isLast: true });
    const err = await runSearch({ jql: 'x', json: true, fields: 'Team' }).catch((e: Error) => e);
    expect((err as Error).message).toContain('Did you mean "team"?');
    expect((err as Error).message).not.toContain('customfield_10050');
  });

  it('accepts a custom-field key that only the org config defines, with no catalog call (issue #23 follow-up)', async () => {
    loadOrgProfileMock.mockResolvedValueOnce({
      config: { baseUrl: 'https://x', userEmail: 'u@x' },
      org: { name: 'acme', export: { customFieldDefs: { severity: { id: 'customfield_77777', type: 'select' } } } },
      apiToken: 'tok',
    });
    searchIssuesMock.mockResolvedValue({ issues: SAMPLE_ISSUES, isLast: true });
    await runJsonSearch({ jql: 'x', json: true, fields: 'severity' });
    expect(listFieldsMock).not.toHaveBeenCalled();
    expect(searchIssuesMock.mock.calls[0][1].fields).toContain('customfield_77777');
  });

  it('lists every id when a display name is ambiguous (issue #23 follow-up)', async () => {
    listFieldsMock.mockResolvedValue([
      { id: 'customfield_10050', name: 'Team', custom: true },
      { id: 'customfield_20050', name: 'Team', custom: true },
    ]);
    searchIssuesMock.mockResolvedValue({ issues: SAMPLE_ISSUES, isLast: true });
    const err = await runSearch({ jql: 'x', json: true, fields: 'Team' }).catch((e: Error) => e);
    expect((err as Error).message).toContain('"customfield_10050", "customfield_20050"');
    expect((err as Error).message).toContain('2 fields share that name');
  });

  it('reports several aliased and several unknown tokens in one error (issue #23 follow-up)', async () => {
    searchIssuesMock.mockResolvedValue({ issues: SAMPLE_ISSUES, isLast: true });
    const err = await runSearch({
      jql: 'x',
      json: true,
      fields: 'Team,Story Points,issuelinkz,labelz',
    }).catch((e: Error) => e);
    const message = (err as Error).message;
    expect(message).toContain('"Team" → "customfield_10050"');
    expect(message).toContain('"Story Points" → "customfield_10016"');
    expect(message).toContain('Unknown fields "issuelinkz", "labelz"');
    expect(message).toContain('"issuelinkz" → "issueLinks"');
    expect(message).toContain('"labelz" → "labels"');
  });

  it('validates bare and unknown "*" tokens instead of waving them through (issue #23 follow-up)', async () => {
    searchIssuesMock.mockResolvedValue({ issues: SAMPLE_ISSUES, isLast: true });
    await expect(runSearch({ jql: 'x', json: true, fields: '*' })).rejects.toThrow(
      /Unknown field "\*"/
    );
    await expect(runSearch({ jql: 'x', json: true, fields: '*foo' })).rejects.toThrow(
      /Unknown field "\*foo"/
    );
    expect(searchIssuesMock).not.toHaveBeenCalled();
  });

  it.each([
    ['a non-array body', { values: [] }],
    ['a null entry', [null]],
    ['an entry with no id', [{ name: 'Team', custom: true }]],
    ['an empty catalog', []],
  ])('warns and still searches on %s (issue #23 follow-up)', async (_label, response) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    listFieldsMock.mockResolvedValue(response);
    searchIssuesMock.mockResolvedValue({ issues: SAMPLE_ISSUES, isLast: true });
    await runJsonSearch({ jql: 'x', json: true, fields: 'customfield_10050' });
    expect(warn.mock.calls[0][0]).toContain('Warning: could not verify --fields');
    expect(searchIssuesMock).toHaveBeenCalled();
    expect(searchIssuesMock.mock.calls[0][1].fields).toContain('customfield_10050');
  });

  it('warns and still searches when the field catalog is unreachable (issue #23 follow-up)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    listFieldsMock.mockRejectedValue(new Error('403 Forbidden'));
    searchIssuesMock.mockResolvedValue({ issues: SAMPLE_ISSUES, isLast: true });
    await runJsonSearch({ jql: 'x', json: true, fields: 'issuelinkz' });
    expect(warn.mock.calls[0][0]).toContain('Warning: could not verify --fields');
    expect(warn.mock.calls[0][0]).toContain('403 Forbidden');
    expect(searchIssuesMock).toHaveBeenCalled();
  });

  it('puts the resolved Epic Link id on the wire and the epic on the row (issue #25)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    searchIssuesMock.mockResolvedValue({ issues: [ISSUE_WITH_EPIC], isLast: true });
    const parsed = await runJsonSearch({ jql: 'x', json: true, fields: 'default,+epic' });
    expect(detectEpicLinkFieldIdMock).toHaveBeenCalledTimes(1);
    expect(searchIssuesMock.mock.calls[0][1].fields).toContain('customfield_10014');
    expect(parsed.issues[0].epic).toEqual({ key: 'PROJ-50', title: 'Epic fifty' });
  });

  it('prefers the org-config epic id over autodetection (issue #25)', async () => {
    loadOrgProfileMock.mockResolvedValueOnce({
      config: { baseUrl: 'https://x', userEmail: 'u@x' },
      org: {
        name: 'acme',
        export: { customFieldDefs: { epic: { id: 'customfield_99001', type: 'scalar' } } },
      },
      apiToken: 'tok',
    });
    searchIssuesMock.mockResolvedValue({ issues: [ISSUE_WITH_EPIC], isLast: true });
    const parsed = await runJsonSearch({ jql: 'x', json: true, fields: 'epic' });
    expect(detectEpicLinkFieldIdMock).not.toHaveBeenCalled();
    expect(searchIssuesMock.mock.calls[0][1].fields).toContain('customfield_99001');
    expect(parsed.issues[0].epic).toEqual({ key: 'PROJ-77' });
  });

  it('falls back to the common epic field ids when detection finds nothing (issue #25)', async () => {
    detectEpicLinkFieldIdMock.mockResolvedValue(undefined);
    searchIssuesMock.mockResolvedValue({ issues: [ISSUE_WITH_LEGACY_EPIC], isLast: true });
    const parsed = await runJsonSearch({ jql: 'x', json: true, fields: 'epic' });
    const requested = searchIssuesMock.mock.calls[0][1].fields;
    expect(requested).toEqual(expect.arrayContaining([...COMMON_EPIC_FIELDS]));
    expect(parsed.issues[0].epic).toEqual({ key: 'PROJ-60', title: 'Epic sixty' });
  });

  it('never detects the Epic Link field when epic is not selected (issue #25)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    searchIssuesMock.mockResolvedValue({ issues: SAMPLE_ISSUES, isLast: true });
    await runJsonSearch({ jql: 'x', json: true });
    expect(detectEpicLinkFieldIdMock).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    expect(searchIssuesMock.mock.calls[0][1].fields).not.toEqual(
      expect.arrayContaining([...COMMON_EPIC_FIELDS])
    );
  });

  it.each(['subtasks', 'default,+subtasks'])(
    'rejects an explicitly requested subtasks in --fields "%s" (issue #25)',
    async (fields) => {
      searchIssuesMock.mockResolvedValue({ issues: SAMPLE_ISSUES, isLast: true });
      await expect(runSearch({ jql: 'x', json: true, fields })).rejects.toThrow(
        'Unsupported field `subtasks`. `search` cannot project it — a Jira search page carries ' +
          'no subtask data, and reading it would cost one extra request per row. Drop `subtasks` ' +
          'from `--fields`, or run `jirallm fetch <KEY> --with-subtasks` for a single issue.'
      );
      expect(searchIssuesMock).not.toHaveBeenCalled();
    }
  );

  it.each(['Subtasks', 'SUBTASKS', 'default,+Subtasks', 'default,+ subtasks '])(
    'rejects a case/space variant of subtasks in --fields "%s" (issue #25)',
    async (fields) => {
      searchIssuesMock.mockResolvedValue({ issues: SAMPLE_ISSUES, isLast: true });
      await expect(runSearch({ jql: 'x', json: true, fields })).rejects.toThrow(
        'Unsupported field `subtasks`. `search` cannot project it — a Jira search page carries ' +
          'no subtask data, and reading it would cost one extra request per row. Drop `subtasks` ' +
          'from `--fields`, or run `jirallm fetch <KEY> --with-subtasks` for a single issue.'
      );
      expect(searchIssuesMock).not.toHaveBeenCalled();
    }
  );

  it('never puts a subtasks variant on the wire even when the field catalog read fails (issue #25)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    listFieldsMock.mockRejectedValue(new Error('catalog unavailable'));
    searchIssuesMock.mockResolvedValue({ issues: SAMPLE_ISSUES, isLast: true });
    await expect(runSearch({ jql: 'x', json: true, fields: 'default,+Subtasks' })).rejects.toThrow(
      /Unsupported field `subtasks`/
    );
    expect(searchIssuesMock).not.toHaveBeenCalled();

    await runJsonSearch({ jql: 'x', json: true, fields: 'default' });
    const requested: string[] = searchIssuesMock.mock.calls[0][1].fields;
    expect(requested.some((id) => id.trim().toLowerCase() === 'subtasks')).toBe(false);
  });

  it('does not throw when a subtasks case variant is excluded (issue #25)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    searchIssuesMock.mockResolvedValue({ issues: SAMPLE_ISSUES, isLast: true });
    await expect(runSearch({ jql: 'x', json: true, fields: 'minimal,-Subtasks' })).resolves.toBeUndefined();
    const requested: string[] = searchIssuesMock.mock.calls[0][1].fields;
    expect(requested.some((id) => id.trim().toLowerCase() === 'subtasks')).toBe(false);
  });

  it.each(['minimal', 'default', 'all'] as const)(
    'warns once about preset subtasks and still searches for --fields "%s" (issue #25)',
    async (preset) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      searchIssuesMock.mockResolvedValue({ issues: [ISSUE_WITH_EPIC], isLast: true });
      const parsed = await runJsonSearch({ jql: 'x', json: true, fields: preset });
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toBe(
        `Warning: the \`${preset}\` preset lists \`subtasks\`, which \`search\` cannot project — ` +
          'a Jira search page carries no subtask data, so the key is omitted from the rows. Run ' +
          '`jirallm fetch <KEY> --with-subtasks` for a single issue.'
      );
      expect(searchIssuesMock).toHaveBeenCalledTimes(1);
      expect('subtasks' in parsed.issues[0]).toBe(false);
      expect(parsed.issues[0].epic).toEqual({ key: 'PROJ-50', title: 'Epic fifty' });
    }
  );

  it('leaves a bare search free of any subtasks warning (issue #25)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    searchIssuesMock.mockResolvedValue({ issues: SAMPLE_ISSUES, isLast: true });
    const parsed = await runJsonSearch({ jql: 'x', json: true });
    expect(warn).not.toHaveBeenCalled();
    expect('subtasks' in parsed.issues[0]).toBe(false);
    expect('epic' in parsed.issues[0]).toBe(false);
  });

  it('renders an ADF description as a Markdown string, never the raw object (issue #26)', async () => {
    searchIssuesMock.mockResolvedValue({ issues: [ISSUE_WITH_ADF_DESCRIPTION], isLast: true });
    const parsed = await runJsonSearch({ jql: 'x', json: true, fields: 'summary,description' });
    const row = parsed.issues[0];
    expect(typeof row.description).toBe('string');
    expect(row.description).toBe(DESCRIPTION_MARKDOWN);
    expect('descriptionAdf' in row).toBe(false);
    expect(searchIssuesMock.mock.calls[0][1].fields).toContain('description');
  });

  it('matches the Markdown that fetch --json would render for the same ADF (issue #26)', async () => {
    searchIssuesMock.mockResolvedValue({ issues: [ISSUE_WITH_ADF_DESCRIPTION], isLast: true });
    const parsed = await runJsonSearch({ jql: 'x', json: true, fields: 'summary,description' });
    expect(parsed.issues[0].description).toBe(convertADFToMarkdown(DESCRIPTION_ADF));
  });

  it('exposes only descriptionAdf under --description-format adf (issue #26)', async () => {
    searchIssuesMock.mockResolvedValue({ issues: [ISSUE_WITH_ADF_DESCRIPTION], isLast: true });
    const parsed = await runJsonSearch({
      jql: 'x',
      json: true,
      fields: 'summary,description',
      descriptionFormat: 'adf',
    });
    const row = parsed.issues[0];
    expect('description' in row).toBe(false);
    expect(row).toEqual({ key: 'PROJ-7', summary: 'seven', descriptionAdf: DESCRIPTION_ADF });
  });

  it('emits the Markdown string and the raw ADF under --description-format both (issue #26)', async () => {
    searchIssuesMock.mockResolvedValue({ issues: [ISSUE_WITH_ADF_DESCRIPTION], isLast: true });
    const parsed = await runJsonSearch({
      jql: 'x',
      json: true,
      fields: 'summary,description',
      descriptionFormat: 'both',
    });
    const row = parsed.issues[0];
    expect(typeof row.description).toBe('string');
    expect(row).toEqual({
      key: 'PROJ-7',
      summary: 'seven',
      description: DESCRIPTION_MARKDOWN,
      descriptionAdf: DESCRIPTION_ADF,
    });
  });

  it.each(['markdown', 'adf', 'both'] as const)(
    'emits neither description key for an absent, null or empty description (--description-format "%s") (issue #26)',
    async (descriptionFormat) => {
      searchIssuesMock.mockResolvedValue({
        issues: [
          { key: 'PROJ-10', fields: { summary: 'ten' } },
          { key: 'PROJ-11', fields: { summary: 'eleven', description: null } },
          { key: 'PROJ-12', fields: { summary: 'twelve', description: '' } },
        ],
        isLast: true,
      });
      const parsed = await runJsonSearch({
        jql: 'x',
        json: true,
        fields: 'summary,description',
        descriptionFormat,
      });
      expect(parsed.issues).toEqual([
        { key: 'PROJ-10', summary: 'ten' },
        { key: 'PROJ-11', summary: 'eleven' },
        { key: 'PROJ-12', summary: 'twelve' },
      ]);
    }
  );

  it('resolves media and attachment cards exactly as fetch does (issue #26 review F1)', async () => {
    searchIssuesMock.mockResolvedValue({
      issues: [ISSUE_WITH_ATTACHMENT_DESCRIPTION],
      isLast: true,
    });
    const parsed = await runJsonSearch({ jql: 'x', json: true, fields: 'summary,description' });
    const row = parsed.issues[0];
    expect(row.description).toBe(convertADFToMarkdown(ATTACHMENT_ADF, ATTACHMENT_METADATA));
    expect(row.description).toContain('![image](attachments/screenshot.png)');
    expect(row.description).toContain('[screenshot.png](attachments/screenshot.png)');
    expect(row.description).not.toBe(convertADFToMarkdown(ATTACHMENT_ADF));
  });

  it('requests attachment on the wire but never as a row key (issue #26 review F1)', async () => {
    searchIssuesMock.mockResolvedValue({
      issues: [ISSUE_WITH_ATTACHMENT_DESCRIPTION],
      isLast: true,
    });
    const parsed = await runJsonSearch({ jql: 'x', json: true, fields: 'summary,description' });
    expect(searchIssuesMock.mock.calls[0][1].fields).toContain('attachment');
    expect('attachment' in parsed.issues[0]).toBe(false);
  });

  it('leaves attachment off the wire when description is not selected (issue #26 review F1)', async () => {
    searchIssuesMock.mockResolvedValue({ issues: SAMPLE_ISSUES, isLast: true });
    await runJsonSearch({ jql: 'x', json: true, fields: 'summary,labels' });
    expect(searchIssuesMock.mock.calls[0][1].fields).not.toContain('attachment');
  });

  it('ignores a malformed attachment field instead of throwing (issue #26 review F1)', async () => {
    searchIssuesMock.mockResolvedValue({
      issues: [
        {
          key: 'PROJ-16',
          fields: {
            summary: 'sixteen',
            description: ATTACHMENT_ADF,
            attachment: [null, 'nope', { id: 7, filename: 'x.png' }, { filename: 'y.png' }],
          },
        },
        { key: 'PROJ-17', fields: { summary: 'seventeen', description: ATTACHMENT_ADF, attachment: 'nope' } },
      ],
      isLast: true,
    });
    const parsed = await runJsonSearch({ jql: 'x', json: true, fields: 'summary,description' });
    for (const row of parsed.issues) {
      expect(row.description).toBe(convertADFToMarkdown(ATTACHMENT_ADF));
    }
  });

  it.each(['markdown', 'adf', 'both'] as const)(
    'keeps description and descriptionAdf consistent for an empty ADF doc (--description-format "%s") (issue #26 review F3)',
    async (descriptionFormat) => {
      searchIssuesMock.mockResolvedValue({
        issues: [ISSUE_WITH_EMPTY_ADF_DESCRIPTION],
        isLast: true,
      });
      const parsed = await runJsonSearch({
        jql: 'x',
        json: true,
        fields: 'summary,description',
        descriptionFormat,
      });
      const row = parsed.issues[0];
      expect('description' in row).toBe(descriptionFormat !== 'adf');
      expect('descriptionAdf' in row).toBe(descriptionFormat !== 'markdown');
      if (descriptionFormat !== 'adf') expect(row.description).toBe('');
    }
  );

  it.each(['markdown', 'adf', 'both'] as const)(
    'renders an ADF-shaped value that is not a doc as Markdown only (--description-format "%s") (issue #26 review F6)',
    async (descriptionFormat) => {
      searchIssuesMock.mockResolvedValue({ issues: [ISSUE_WITH_UNVERSIONED_ADF], isLast: true });
      const parsed = await runJsonSearch({
        jql: 'x',
        json: true,
        fields: 'summary,description',
        descriptionFormat,
      });
      expect(parsed.issues[0]).toEqual({
        key: 'PROJ-15',
        summary: 'fifteen',
        description: convertADFToMarkdown({ ...EMPTY_ADF, ...UNVERSIONED_ADF }),
      });
      expect(parsed.issues[0].description).toContain('hi');
    }
  );

  it('rejects --description-format when the org config maps a custom field to description (issue #26 review F4)', async () => {
    withDescriptionCustomField();
    searchIssuesMock.mockResolvedValue({ issues: SAMPLE_ISSUES, isLast: true });
    await expect(
      runSearch({ jql: 'x', json: true, descriptionFormat: 'adf' })
    ).rejects.toThrow(/Conflicting field `description`/);
    expect(searchIssuesMock).not.toHaveBeenCalled();
  });

  it('rejects an explicit --fields description when a custom field shadows it (issue #26 review F4)', async () => {
    withDescriptionCustomField();
    searchIssuesMock.mockResolvedValue({ issues: SAMPLE_ISSUES, isLast: true });
    const err = await runSearch({ jql: 'x', json: true, fields: 'default,+description' }).catch(
      (e: Error) => e
    );
    expect((err as Error).message).toContain('Conflicting field `description`');
    expect((err as Error).message).toContain('Rename that custom-field key');
    expect(searchIssuesMock).not.toHaveBeenCalled();
  });

  it('warns and carries on when the description override only arrives from the config (issue #26 review F4)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    withDescriptionCustomField();
    searchIssuesMock.mockResolvedValue({ issues: [ISSUE_WITH_ADF_DESCRIPTION], isLast: true });
    const parsed = await runJsonSearch({ jql: 'x', json: true });
    expect(warn.mock.calls.flat().join('\n')).toContain('shadows the built-in issue description');
    expect(searchIssuesMock.mock.calls[0][1].fields).toContain('customfield_9999');
    expect(searchIssuesMock.mock.calls[0][1].fields).not.toContain('attachment');
    expect('description' in parsed.issues[0]).toBe(false);
    expect('descriptionAdf' in parsed.issues[0]).toBe(false);
  });

  it('reports the field-name casing, not an unused flag, for --fields +Description (issue #26 review F5)', async () => {
    listFieldsMock.mockResolvedValue([
      ...CATALOG,
      { id: 'description', name: 'Description', custom: false },
    ]);
    searchIssuesMock.mockResolvedValue({ issues: SAMPLE_ISSUES, isLast: true });
    const err = await runSearch({
      jql: 'x',
      json: true,
      fields: 'summary,+Description',
      descriptionFormat: 'adf',
    }).catch((e: Error) => e);
    expect((err as Error).message).toContain('"Description" → "description"');
    expect((err as Error).message).not.toContain('Unused `--description-format`');
  });

  it.each(['markdown', 'adf', 'both'] as const)(
    'passes a plain-string wiki description straight through (--description-format "%s") (issue #26)',
    async (descriptionFormat) => {
      searchIssuesMock.mockResolvedValue({ issues: [ISSUE_WITH_WIKI_DESCRIPTION], isLast: true });
      const parsed = await runJsonSearch({
        jql: 'x',
        json: true,
        fields: 'summary,description',
        descriptionFormat,
      });
      const row = parsed.issues[0];
      expect(typeof row.description).toBe('string');
      expect(row).toEqual({
        key: 'PROJ-8',
        summary: 'eight',
        description: 'h2. Repro\n* first',
      });
    }
  );

  it('rejects --description-format when description is not in the field set, before any request (issue #26)', async () => {
    searchIssuesMock.mockResolvedValue({ issues: SAMPLE_ISSUES, isLast: true });
    await expect(
      runSearch({ jql: 'x', json: true, fields: 'summary,status', descriptionFormat: 'adf' })
    ).rejects.toThrow(
      'Unused `--description-format`: the resolved field set has no `description`. `description` ' +
        'is opt-in for `search` — name it explicitly, e.g. `--fields +description`, or drop ' +
        '`--description-format`.'
    );
    expect(searchIssuesMock).not.toHaveBeenCalled();
    expect(listFieldsMock).not.toHaveBeenCalled();
  });

  it('rejects --description-format on a bare search that carries no description (issue #26)', async () => {
    searchIssuesMock.mockResolvedValue({ issues: SAMPLE_ISSUES, isLast: true });
    await expect(runSearch({ jql: 'x', json: true, descriptionFormat: 'markdown' })).rejects.toThrow(
      /Unused `--description-format`/
    );
    expect(searchIssuesMock).not.toHaveBeenCalled();
  });

  it('never asks Jira for the field catalog when description is named (issue #26)', async () => {
    searchIssuesMock.mockResolvedValue({ issues: [ISSUE_WITH_ADF_DESCRIPTION], isLast: true });
    const parsed = await runJsonSearch({ jql: 'x', json: true, fields: 'default,+description' });
    expect(listFieldsMock).not.toHaveBeenCalled();
    expect(searchIssuesMock.mock.calls[0][1].fields).toContain('description');
    expect(parsed.issues[0].description).toBe(DESCRIPTION_MARKDOWN);
  });

  it('leaves description out of a bare search, on the wire and in the rows (issue #26)', async () => {
    searchIssuesMock.mockResolvedValue({ issues: [ISSUE_WITH_ADF_DESCRIPTION], isLast: true });
    const parsed = await runJsonSearch({ jql: 'x', json: true });
    expect(searchIssuesMock.mock.calls[0][1].fields).not.toContain('description');
    expect('description' in parsed.issues[0]).toBe(false);
    expect('descriptionAdf' in parsed.issues[0]).toBe(false);
  });

  it('leaves description out of --fields all, on the wire and in the rows (issue #26)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    searchIssuesMock.mockResolvedValue({ issues: [ISSUE_WITH_ADF_DESCRIPTION], isLast: true });
    const parsed = await runJsonSearch({ jql: 'x', json: true, fields: 'all' });
    expect(searchIssuesMock.mock.calls[0][1].fields).not.toContain('description');
    expect('description' in parsed.issues[0]).toBe(false);
    expect('descriptionAdf' in parsed.issues[0]).toBe(false);
  });

  it('prints cursor hint when more results available + TTY', async () => {
    Object.defineProperty(process.stdout, 'isTTY', { value: true, configurable: true });
    searchIssuesMock.mockResolvedValue({
      issues: SAMPLE_ISSUES,
      isLast: false,
      nextPageToken: 'tok-99',
    });
    await runSearch({ jql: 'x' });
    expect(logs.join('\n')).toMatch(/More results.*--cursor tok-99/);
  });
});

describe('resolveSearchContext', () => {
  const ownedBy = (owners: Record<string, string[]>) =>
    findOrgsByProjectKeyMock.mockImplementation((key) => owners[key] ?? []);

  beforeEach(() => {
    listOrgsMock.mockReturnValue(['acme', 'beta']);
  });

  it('prefers --org over everything else', () => {
    ownedBy({ PROJ: ['beta'] });
    expect(resolveSearchContext({ jql: 'project = PROJ', org: 'acme', project: 'PROJ' }).org).toBe(
      'acme'
    );
  });

  it('resolves the org from -P before the JQL', () => {
    ownedBy({ PROJ: ['beta'], OTHER: ['acme'] });
    expect(resolveSearchContext({ jql: 'project = OTHER', project: 'proj' }).org).toBe('beta');
  });

  it('falls through to the JQL when -P is not configured', () => {
    ownedBy({ OTHER: ['acme'] });
    expect(resolveSearchContext({ jql: 'project = OTHER', project: 'NOPE' }).org).toBe('acme');
  });

  it('resolves the org from project keys in the JQL, including issue keys', () => {
    ownedBy({ PROJ: ['beta'], DOCS: ['beta'] });
    expect(resolveSearchContext({ jql: 'project in (PROJ, DOCS) OR key = PROJ-1' }).org).toBe(
      'beta'
    );
  });

  it('never picks an org when the JQL keys span several orgs', () => {
    ownedBy({ PROJ: ['beta'], DOCS: ['acme'] });
    expect(() => resolveSearchContext({ jql: 'project in (PROJ, DOCS)' })).toThrow(
      /Cannot tell which org/
    );
  });

  it('falls back to the only configured org', () => {
    listOrgsMock.mockReturnValue(['solo']);
    expect(resolveSearchContext({ jql: 'assignee = currentUser()' }).org).toBe('solo');
  });

  it('quotes the JQL and lists the orgs when nothing resolves', () => {
    expect(() => resolveSearchContext({ jql: 'assignee = currentUser()' })).toThrow(
      'JQL "assignee = currentUser()". Configured orgs: acme, beta. Pass --org <name>, or -P <project>'
    );
  });

  it('never mentions an issue key prefix', () => {
    expect(() => resolveSearchContext({ jql: 'x' })).not.toThrow(/issue key prefix/);
  });

  it('leaves the JQL untouched without -P', () => {
    expect(resolveSearchContext({ jql: 'project = PROJ', org: 'acme' }).jql).toBe('project = PROJ');
  });

  it('wraps the JQL with -P and keeps ORDER BY last', () => {
    expect(
      resolveSearchContext({ jql: 'status = Open ORDER BY updated DESC', org: 'acme', project: 'PROJ' })
        .jql
    ).toBe('project = PROJ AND (status = Open) ORDER BY updated DESC');
  });

  it('sends the scoped JQL to Jira and loads the resolved org', async () => {
    ownedBy({ PROJ: ['beta'] });
    searchIssuesMock.mockResolvedValue({ issues: [], isLast: true });
    await runJsonSearch({ jql: 'assignee = currentUser()', project: 'PROJ', json: true });
    expect(loadOrgProfileMock).toHaveBeenCalledWith({ org: 'beta' });
    expect(searchIssuesMock.mock.calls[0][0]).toBe('project = PROJ AND (assignee = currentUser())');
  });
});
