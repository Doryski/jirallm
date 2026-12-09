import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/config.js', () => ({
  loadProfile: vi.fn(async () => ({
    config: { baseUrl: 'https://x.atlassian.net/', userEmail: 'u@x', projectKey: 'PROJ' },
    apiToken: 'tok',
  })),
  findOrgsByProjectKey: vi.fn(() => ['solo']),
  listOrgs: vi.fn(() => ['solo']),
  readConfig: vi.fn(() => ({ orgs: { solo: { base_url: 'https://x' } } })),
}));

const transitions = [
  { id: '11', name: 'Start Review', to: { name: 'In Review' } },
  { id: '21', name: 'Finish', to: { name: 'QA Testing' } },
];

const getIssueTransitionsMock = vi.fn(async () => transitions);
const transitionIssueMock = vi.fn(async () => ({ id: '21', name: 'Finish', toName: 'QA Testing' }));

vi.mock('../../lib/jiraClient.js', () => ({
  JiraClient: class {
    getIssueTransitions = getIssueTransitionsMock;
    transitionIssue = transitionIssueMock;
  },
}));

import { pickTargetStatus, runTransition } from './transition.js';

let logs: string[];
let writes: string[];
const originalIsTTY = process.stdout.isTTY;

beforeEach(() => {
  logs = [];
  writes = [];
  Object.defineProperty(process.stdout, 'isTTY', { value: true, configurable: true });
  vi.spyOn(console, 'log').mockImplementation((...a) => {
    logs.push(a.map(String).join(' '));
  });
  vi.spyOn(process.stdout, 'write').mockImplementation((c) => {
    writes.push(String(c));
    return true;
  });
  getIssueTransitionsMock.mockClear();
  transitionIssueMock.mockClear();
});

afterEach(() => {
  vi.restoreAllMocks();
  Object.defineProperty(process.stdout, 'isTTY', { value: originalIsTTY, configurable: true });
});

describe('pickTargetStatus', () => {
  it('returns whichever of positional or --to is given', () => {
    expect(pickTargetStatus('Done', undefined)).toBe('Done');
    expect(pickTargetStatus(undefined, 'Done')).toBe('Done');
    expect(pickTargetStatus(undefined, undefined)).toBeUndefined();
  });

  it('accepts both when they normalise to the same status', () => {
    expect(pickTargetStatus('qa  testing', 'QA Testing')).toBe('QA Testing');
  });

  it('throws when positional and --to differ', () => {
    expect(() => pickTargetStatus('Done', 'In Review')).toThrow(/Conflicting target statuses/);
  });
});

describe('runTransition', () => {
  it('passes the dry-run flag through and reports the matched status', async () => {
    await runTransition('PROJ-1', { to: 'testing', dryRun: true });
    expect(transitionIssueMock).toHaveBeenCalledWith('PROJ-1', 'testing', { dryRun: true });
    const out = logs.join('\n');
    expect(out).toContain('[dry-run]');
    expect(out).toContain('"Finish" → "QA Testing"');
    expect(out).toContain('https://x.atlassian.net/browse/PROJ-1');
  });

  it('emits dryRun JSON with the matched status, the requested input and the url', async () => {
    await runTransition('PROJ-1', { to: 'testing', dryRun: true, json: true });
    expect(JSON.parse(writes.join(''))).toEqual({
      issueKey: 'PROJ-1',
      transition: { id: '21', name: 'Finish' },
      to: 'QA Testing',
      requested: 'testing',
      url: 'https://x.atlassian.net/browse/PROJ-1',
      dryRun: true,
    });
  });

  it('emits live JSON without dryRun', async () => {
    await runTransition('PROJ-1', { to: 'QA Testing', json: true });
    const out = JSON.parse(writes.join(''));
    expect(out).toMatchObject({ to: 'QA Testing', requested: 'QA Testing' });
    expect(out).not.toHaveProperty('dryRun');
  });

  it('prints the matched status and url after a live transition', async () => {
    await runTransition('PROJ-1', { to: 'testing' });
    expect(transitionIssueMock).toHaveBeenCalledWith('PROJ-1', 'testing', { dryRun: undefined });
    expect(logs).toEqual([
      '✓ transitioned PROJ-1 via "Finish" → "QA Testing"',
      'https://x.atlassian.net/browse/PROJ-1',
    ]);
  });

  it('lists available transitions with both name and to.name', async () => {
    await runTransition('PROJ-1', { to: '', list: true });
    expect(transitionIssueMock).not.toHaveBeenCalled();
    const out = logs.join('\n');
    expect(out).toContain('"Start Review" → "In Review"');
    expect(out).toContain('"Finish" → "QA Testing"');
  });

  it('emits transitions JSON on --list --json', async () => {
    await runTransition('PROJ-1', { to: '', list: true, json: true });
    expect(JSON.parse(writes.join(''))).toEqual({ issueKey: 'PROJ-1', transitions });
  });
});
