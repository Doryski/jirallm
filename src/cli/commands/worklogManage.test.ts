import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/config.js', () => ({
  loadProfile: vi.fn(async () => ({
    config: { baseUrl: 'https://x.atlassian.net/', userEmail: 'u@x' },
    apiToken: 'tok',
  })),
  findOrgsByProjectKey: vi.fn(() => ['solo']),
  listOrgs: vi.fn(() => ['solo']),
}));

const fetchIssueWorklogsMock = vi.fn();
const getCurrentUserMock = vi.fn();
const getWorklogMock = vi.fn();
const deleteWorklogMock = vi.fn();
const updateWorklogMock = vi.fn();
vi.mock('../../lib/jiraClient.js', () => ({
  JiraClient: class {
    fetchIssueWorklogs = fetchIssueWorklogsMock;
    getCurrentUser = getCurrentUserMock;
    getWorklog = getWorklogMock;
    deleteWorklog = deleteWorklogMock;
    updateWorklog = updateWorklogMock;
  },
}));

const confirmOrAbortMock = vi.fn();
vi.mock('../confirm.js', () => ({
  confirmOrAbort: (...args: unknown[]) => confirmOrAbortMock(...args),
}));

import { runDeleteWorklog, runEditWorklog, runWorklogList } from './worklogManage.js';

const WORKLOG_URL = 'https://x.atlassian.net/browse/PROJ-1?focusedWorklogId=55';
const EXISTING = {
  id: '55',
  started: '2026-05-23T09:00:00.000+0200',
  timeSpentSeconds: 3600,
  comment: 'old note',
};

let logs: string[];
let writes: string[];
const originalIsTTY = process.stdout.isTTY;

const setStdoutTTY = (value: boolean | undefined) =>
  Object.defineProperty(process.stdout, 'isTTY', { value, configurable: true });

const jsonOut = () => JSON.parse(writes.join(''));

beforeEach(() => {
  logs = [];
  writes = [];
  vi.spyOn(console, 'log').mockImplementation((...args) => {
    logs.push(args.map(String).join(' '));
  });
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    writes.push(String(chunk));
    return true;
  });
  [fetchIssueWorklogsMock, getCurrentUserMock, getWorklogMock, deleteWorklogMock, updateWorklogMock, confirmOrAbortMock].forEach(
    (mock) => mock.mockReset()
  );
  getWorklogMock.mockResolvedValue(EXISTING);
  updateWorklogMock.mockResolvedValue({ id: '55', issueId: '1' });
  confirmOrAbortMock.mockResolvedValue(true);
  setStdoutTTY(true);
});

afterEach(() => {
  vi.restoreAllMocks();
  setStdoutTTY(originalIsTTY);
});

describe('runWorklogList', () => {
  const worklogs = [
    {
      id: '55',
      author: 'Alice',
      authorAccountId: 'acc-a',
      started: '2026-05-23T09:00:00.000+0200',
      timeSpent: '1h',
      timeSpentSeconds: 3600,
      comment: '**done**',
    },
    {
      id: '56',
      author: 'Bob',
      authorAccountId: 'acc-b',
      started: '2026-05-24T09:00:00.000+0200',
      timeSpent: '30m',
      timeSpentSeconds: 1800,
    },
  ];

  it('maps worklogs into the JSON shape with per-entry urls', async () => {
    fetchIssueWorklogsMock.mockResolvedValue(worklogs);
    await runWorklogList('PROJ-1', { json: true });
    expect(fetchIssueWorklogsMock).toHaveBeenCalledWith('PROJ-1');
    expect(jsonOut()).toEqual({
      issueKey: 'PROJ-1',
      url: 'https://x.atlassian.net/browse/PROJ-1',
      worklogs: [
        {
          id: '55',
          author: 'Alice',
          started: '2026-05-23T09:00:00.000+0200',
          timeSpent: '1h',
          timeSpentSeconds: 3600,
          comment: '**done**',
          url: WORKLOG_URL,
        },
        {
          id: '56',
          author: 'Bob',
          started: '2026-05-24T09:00:00.000+0200',
          timeSpent: '30m',
          timeSpentSeconds: 1800,
          url: 'https://x.atlassian.net/browse/PROJ-1?focusedWorklogId=56',
        },
      ],
    });
  });

  it('--mine keeps only the current user worklogs', async () => {
    fetchIssueWorklogsMock.mockResolvedValue(worklogs);
    getCurrentUserMock.mockResolvedValue({ accountId: 'acc-b', displayName: 'Bob' });
    await runWorklogList('PROJ-1', { json: true, mine: true });
    expect(jsonOut().worklogs.map((w: { id: string }) => w.id)).toEqual(['56']);
  });

  it('does not look up the current user without --mine', async () => {
    fetchIssueWorklogsMock.mockResolvedValue(worklogs);
    await runWorklogList('PROJ-1', { json: true });
    expect(getCurrentUserMock).not.toHaveBeenCalled();
  });

  it('applies --pick to the JSON output', async () => {
    fetchIssueWorklogsMock.mockResolvedValue(worklogs);
    await runWorklogList('PROJ-1', { pick: 'worklogs[].id' });
    expect(jsonOut()).toEqual(['55', '56']);
  });

  it('prints one line per worklog in human mode', async () => {
    fetchIssueWorklogsMock.mockResolvedValue(worklogs);
    await runWorklogList('PROJ-1', {});
    expect(logs[0]).toBe('PROJ-1 worklogs (2):');
    expect(logs[1]).toMatch(/55\s+2026-05-23T09:00\s+1h\s+Alice\s+\*\*done\*\*/);
    expect(logs[2]).toMatch(/56\s+2026-05-24T09:00\s+30m\s+Bob/);
  });

  it('reports an empty list', async () => {
    fetchIssueWorklogsMock.mockResolvedValue([]);
    await runWorklogList('PROJ-1', {});
    expect(logs).toEqual(['PROJ-1 has no worklogs.']);
  });
});

describe('runDeleteWorklog', () => {
  it('rejects a non-numeric worklog id before calling Jira', async () => {
    await expect(runDeleteWorklog('PROJ-1', '../55', { yes: true })).rejects.toThrow(
      /Invalid worklog id "..\/55"/
    );
    expect(getWorklogMock).not.toHaveBeenCalled();
    expect(deleteWorklogMock).not.toHaveBeenCalled();
  });

  it('--dry-run reads the worklog back and deletes nothing', async () => {
    await runDeleteWorklog('PROJ-1', '55', { dryRun: true });
    expect(getWorklogMock).toHaveBeenCalledWith('PROJ-1', '55');
    expect(confirmOrAbortMock).not.toHaveBeenCalled();
    expect(deleteWorklogMock).not.toHaveBeenCalled();
    expect(logs.join('\n')).toMatch(/would delete/);
    expect(logs.join('\n')).toMatch(/Worklog 55 on PROJ-1: 1h/);
  });

  it('--dry-run --json emits the worklog summary', async () => {
    await runDeleteWorklog('PROJ-1', '55', { dryRun: true, json: true });
    expect(jsonOut()).toMatchObject({ dryRun: true, issueKey: 'PROJ-1', id: '55', url: WORKLOG_URL, timeSpent: '1h' });
  });

  it('--yes is passed to the confirmation and the worklog is deleted', async () => {
    await runDeleteWorklog('PROJ-1', '55', { yes: true, json: true });
    expect(confirmOrAbortMock).toHaveBeenCalledWith(expect.any(String), { yes: true });
    expect(deleteWorklogMock).toHaveBeenCalledWith('PROJ-1', '55');
    expect(jsonOut()).toEqual({ issueKey: 'PROJ-1', id: '55', deleted: true, url: WORKLOG_URL });
  });

  it('does not delete when confirmation is declined', async () => {
    confirmOrAbortMock.mockResolvedValue(false);
    await runDeleteWorklog('PROJ-1', '55', {});
    expect(deleteWorklogMock).not.toHaveBeenCalled();
    expect(logs.join('\n')).toMatch(/Aborted/);
  });
});

describe('runEditWorklog', () => {
  it('requires at least one change', async () => {
    await expect(runEditWorklog('PROJ-1', '55', {})).rejects.toThrow(/Nothing to change/);
    expect(getWorklogMock).not.toHaveBeenCalled();
  });

  it('rejects a non-numeric worklog id', async () => {
    await expect(runEditWorklog('PROJ-1', 'abc', { duration: '1h' })).rejects.toThrow(/Invalid worklog id/);
  });

  it('updates the duration and keeps the existing start', async () => {
    await runEditWorklog('PROJ-1', '55', { duration: '2h 30m' });
    expect(updateWorklogMock).toHaveBeenCalledWith('PROJ-1', '55', {
      started: EXISTING.started,
      timeSpentSeconds: 9000,
    });
    expect(logs.join('\n')).toContain(WORKLOG_URL);
  });

  it('formats --started for Jira and keeps the existing duration', async () => {
    await runEditWorklog('PROJ-1', '55', { started: '2026-05-23T10:00:00Z' });
    const [, , payload] = updateWorklogMock.mock.calls[0];
    expect(payload.timeSpentSeconds).toBe(3600);
    expect(payload.started).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}[+-]\d{4}$/);
    expect(new Date(payload.started.replace(/([+-]\d{2})(\d{2})$/, '$1:$2')).toISOString()).toBe(
      '2026-05-23T10:00:00.000Z'
    );
  });

  it('rejects an invalid --started', async () => {
    await expect(runEditWorklog('PROJ-1', '55', { started: 'nope' })).rejects.toThrow(/Invalid --started/);
  });

  it('converts --description markdown to wiki', async () => {
    await runEditWorklog('PROJ-1', '55', { description: '**bold**' });
    expect(updateWorklogMock.mock.calls[0][2]).toMatchObject({ comment: '*bold*' });
  });

  it('keeps --description verbatim with --no-wiki', async () => {
    await runEditWorklog('PROJ-1', '55', { description: '**bold**', noWiki: true });
    expect(updateWorklogMock.mock.calls[0][2]).toMatchObject({ comment: '**bold**' });
  });

  it('--dry-run prints the change without updating', async () => {
    await runEditWorklog('PROJ-1', '55', { duration: '45m', dryRun: true, json: true });
    expect(updateWorklogMock).not.toHaveBeenCalled();
    expect(jsonOut()).toMatchObject({
      dryRun: true,
      id: '55',
      worklog: { timeSpentSeconds: 2700, timeSpent: '45m' },
    });
  });

  it('emits the updated JSON shape', async () => {
    await runEditWorklog('PROJ-1', '55', { duration: '45m', json: true });
    expect(jsonOut()).toEqual({
      issueKey: 'PROJ-1',
      id: '55',
      updated: true,
      url: WORKLOG_URL,
      worklog: { id: '55', started: EXISTING.started, timeSpent: '45m', timeSpentSeconds: 2700 },
    });
  });
});
