import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { loadOrgProfileMock, findOrgsByProjectKeyMock } = vi.hoisted(() => ({
  loadOrgProfileMock: vi.fn(),
  findOrgsByProjectKeyMock: vi.fn(() => ['acme']),
}));

vi.mock('../../lib/config.js', async () => {
  const actual = await vi.importActual<typeof import('../../lib/config.js')>('../../lib/config.js');
  return {
    ...actual,
    loadOrgProfile: loadOrgProfileMock,
    findOrgsByProjectKey: findOrgsByProjectKeyMock,
    listOrgs: () => ['acme', 'other'],
  };
});

const client = {
  listIssueTypes: vi.fn(),
  listComponents: vi.fn(),
  listVersions: vi.fn(),
  listStatuses: vi.fn(),
  detectSprintFieldId: vi.fn(),
  getCreateFields: vi.fn(),
};

vi.mock('../../lib/jiraClient.js', () => ({
  JiraClient: class {
    listIssueTypes = client.listIssueTypes;
    listComponents = client.listComponents;
    listVersions = client.listVersions;
    listStatuses = client.listStatuses;
    detectSprintFieldId = client.detectSprintFieldId;
    getCreateFields = client.getCreateFields;
  },
}));

import { runProjectMeta } from './projectMeta.js';

const makeProfile = (customFieldDefs?: Record<string, { id: string; type: string }>) => ({
  config: { baseUrl: 'https://acme.atlassian.net/', userEmail: 'u@x' },
  org: {
    name: 'acme',
    baseUrl: 'https://acme.atlassian.net/',
    userEmail: 'u@x',
    projects: { PROJ: { key: 'PROJ' } },
    export: customFieldDefs ? { customFieldDefs } : undefined,
  },
  apiToken: 'tok',
});

let logs: string[];
let writes: string[];
const originalIsTTY = process.stdout.isTTY;

const readJson = () => JSON.parse(writes.join(''));

beforeEach(() => {
  logs = [];
  writes = [];
  vi.spyOn(console, 'log').mockImplementation((...a) => { logs.push(a.map(String).join(' ')); });
  vi.spyOn(process.stdout, 'write').mockImplementation((c) => { writes.push(String(c)); return true; });
  Object.values(client).forEach((fn) => fn.mockReset());
  client.listIssueTypes.mockResolvedValue([
    { id: '1', name: 'Task', subtask: false, iconUrl: 'https://x/i.png' },
    { id: '2', name: 'Sub-task', subtask: true },
  ]);
  client.listComponents.mockResolvedValue([{ id: '10', name: 'Web', description: 'Frontend' }]);
  client.listVersions.mockResolvedValue([
    { id: '20', name: '1.0', released: true, archived: false, releaseDate: '2026-01-01' },
  ]);
  client.listStatuses.mockResolvedValue([
    { id: '3', name: 'In Progress', statusCategory: { id: 4, key: 'indeterminate', name: 'In Progress' } },
  ]);
  client.detectSprintFieldId.mockResolvedValue('customfield_10020');
  client.getCreateFields.mockResolvedValue([
    { fieldId: 'project', name: 'Project', required: true },
    { fieldId: 'issuetype', name: 'Issue Type', required: true },
    { fieldId: 'summary', name: 'Summary', required: true, schemaType: 'string' },
    { fieldId: 'customfield_10050', name: 'Severity', required: true, schemaType: 'option', allowedValues: ['High', 'Low'] },
    { fieldId: 'description', name: 'Description', required: false },
  ]);
  loadOrgProfileMock.mockReset();
  loadOrgProfileMock.mockResolvedValue(makeProfile());
  findOrgsByProjectKeyMock.mockReset();
  findOrgsByProjectKeyMock.mockReturnValue(['acme']);
  Object.defineProperty(process.stdout, 'isTTY', { value: true, configurable: true });
});

afterEach(() => {
  vi.restoreAllMocks();
  Object.defineProperty(process.stdout, 'isTTY', { value: originalIsTTY, configurable: true });
});

describe('runProjectMeta', () => {
  it('emits the slim metadata shape in one JSON object', async () => {
    await runProjectMeta({ projectKey: 'PROJ', json: true });
    expect(readJson()).toEqual({
      org: 'acme',
      project: { key: 'PROJ', url: 'https://acme.atlassian.net/browse/PROJ' },
      issueTypes: [
        { id: '1', name: 'Task', subtask: false },
        { id: '2', name: 'Sub-task', subtask: true },
      ],
      components: [{ id: '10', name: 'Web' }],
      versions: [{ id: '20', name: '1.0', released: true, archived: false }],
      statuses: [{ id: '3', name: 'In Progress', category: 'indeterminate' }],
      sprintField: { id: 'customfield_10020' },
    });
    expect(client.listIssueTypes).toHaveBeenCalledWith('PROJ');
    expect(client.listComponents).toHaveBeenCalledWith('PROJ');
    expect(client.listVersions).toHaveBeenCalledWith('PROJ');
    expect(client.listStatuses).toHaveBeenCalledWith('PROJ');
    expect(client.getCreateFields).not.toHaveBeenCalled();
  });

  it('resolves the org from the project key', async () => {
    findOrgsByProjectKeyMock.mockReturnValue(['other']);
    await runProjectMeta({ projectKey: 'PROJ', json: true });
    expect(findOrgsByProjectKeyMock).toHaveBeenCalledWith('PROJ');
    expect(loadOrgProfileMock).toHaveBeenCalledWith({ org: 'other' });
  });

  it('reports sprintField as null when the site has no Sprint field', async () => {
    client.detectSprintFieldId.mockResolvedValue(undefined);
    await runProjectMeta({ projectKey: 'PROJ', json: true });
    expect(readJson().sprintField).toBeNull();
  });

  it('prefers the configured sprint field id over detection', async () => {
    loadOrgProfileMock.mockResolvedValue(
      makeProfile({ sprint: { id: 'customfield_10099', type: 'sprint' } })
    );
    await runProjectMeta({ projectKey: 'PROJ', json: true });
    expect(readJson().sprintField).toEqual({ id: 'customfield_10099' });
    expect(client.detectSprintFieldId).not.toHaveBeenCalled();
  });

  it('falls back to detection when the configured sprint id is malformed', async () => {
    loadOrgProfileMock.mockResolvedValue(makeProfile({ sprint: { id: 'Sprint', type: 'sprint' } }));
    await runProjectMeta({ projectKey: 'PROJ', json: true });
    expect(readJson().sprintField).toEqual({ id: 'customfield_10020' });
  });

  it('adds requiredFields with --type, dropping project, issuetype and summary', async () => {
    await runProjectMeta({ projectKey: 'PROJ', type: 'Bug', json: true });
    expect(client.getCreateFields).toHaveBeenCalledWith('PROJ', 'Bug');
    expect(readJson().requiredFields).toEqual([
      { fieldId: 'customfield_10050', name: 'Severity', schemaType: 'option', allowedValues: ['High', 'Low'] },
    ]);
  });

  it('omits requiredFields without --type', async () => {
    await runProjectMeta({ projectKey: 'PROJ', json: true });
    expect(readJson()).not.toHaveProperty('requiredFields');
  });

  it('applies --pick', async () => {
    await runProjectMeta({ projectKey: 'PROJ', pick: 'issueTypes[].name' });
    expect(readJson()).toEqual(['Task', 'Sub-task']);
  });

  it('prints compact human-readable lines on a TTY', async () => {
    client.listComponents.mockResolvedValue([]);
    await runProjectMeta({ projectKey: 'PROJ', type: 'Bug' });
    expect(logs).toEqual([
      'Project PROJ (org acme) https://acme.atlassian.net/browse/PROJ',
      'Issue types: Task, Sub-task (subtask)',
      'Components: none',
      'Versions: 1.0 [released]',
      'Statuses: In Progress',
      'Sprint field: customfield_10020',
      'Required fields (Bug): Severity [customfield_10050] (options: High, Low)',
    ]);
  });
});
