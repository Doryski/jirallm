import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Command } from 'commander';

const runInitMock = vi.fn();
const runAuthSetMock = vi.fn();
const runAuthRmMock = vi.fn();
const runAuthListMock = vi.fn();
const runAuthStatusMock = vi.fn();
const runOrgsListMock = vi.fn();
const runOrgsRemoveMock = vi.fn();
const runProjectRemoveMock = vi.fn();
const runDoctorMock = vi.fn();
const runSetupMock = vi.fn();
const runCommentMock = vi.fn();
const runCommentListMock = vi.fn();
const runDeleteCommentMock = vi.fn();
const runBoardIssuesMock = vi.fn();
const runTransitionMock = vi.fn();
const runWorklogMock = vi.fn();
const runSearchMock = vi.fn();
const runProjectsMock = vi.fn();
const runBoardsMock = vi.fn();
const runSprintsMock = vi.fn();
const runIssueTypesMock = vi.fn();
const runComponentsMock = vi.fn();
const runVersionsMock = vi.fn();
const runFieldsMock = vi.fn();
const runLinkTypesMock = vi.fn();
const runProjectMetaMock = vi.fn();
const runMeMock = vi.fn();
const runUsersMock = vi.fn();
const runFetchMock = vi.fn();
const runCreateMock = vi.fn();
const runEditMock = vi.fn();
const runAssignMock = vi.fn();
const runLinkMock = vi.fn();
const runLinkRemoveMock = vi.fn();
const runAttachMock = vi.fn();
const runAttachRemoveMock = vi.fn();
const runWatchersMock = vi.fn();
const runUpgradeMock = vi.fn();
const exportIssuesMock = vi.fn();
const listOrgsMock = vi.fn();
const loadProfileMock = vi.fn();
const resolveOrgInteractiveMock = vi.fn();
const readTokenFromStdinMock = vi.fn();
const exporterArgs: Array<{ config: unknown; token: unknown }> = [];

vi.mock('./commands/init.js', () => ({ runInit: (...a: unknown[]) => runInitMock(...a) }));
vi.mock('./commands/auth.js', () => ({
  runAuthSet: (...a: unknown[]) => runAuthSetMock(...a),
  runAuthRm: (...a: unknown[]) => runAuthRmMock(...a),
  runAuthList: (...a: unknown[]) => runAuthListMock(...a),
  runAuthStatus: (...a: unknown[]) => runAuthStatusMock(...a),
}));
vi.mock('./commands/orgs.js', () => ({
  runOrgsList: (...a: unknown[]) => runOrgsListMock(...a),
  runOrgsRemove: (...a: unknown[]) => runOrgsRemoveMock(...a),
  runProjectRemove: (...a: unknown[]) => runProjectRemoveMock(...a),
}));
vi.mock('./commands/doctor.js', () => ({ runDoctor: (...a: unknown[]) => runDoctorMock(...a) }));
vi.mock('./commands/setup.js', () => ({ runSetup: (...a: unknown[]) => runSetupMock(...a) }));
vi.mock('./commands/comment.js', () => ({
  runComment: (...a: unknown[]) => runCommentMock(...a),
  runCommentList: (...a: unknown[]) => runCommentListMock(...a),
  runDeleteComment: (...a: unknown[]) => runDeleteCommentMock(...a),
}));
vi.mock('./commands/board.js', () => ({ runBoardIssues: (...a: unknown[]) => runBoardIssuesMock(...a) }));
vi.mock('./commands/transition.js', async () => ({
  ...(await vi.importActual<typeof import('./commands/transition.js')>('./commands/transition.js')),
  runTransition: (...a: unknown[]) => runTransitionMock(...a),
}));
vi.mock('./commands/worklog.js', () => ({ runWorklog: (...a: unknown[]) => runWorklogMock(...a) }));
const runWorklogListMock = vi.fn();
const runDeleteWorklogMock = vi.fn();
const runEditWorklogMock = vi.fn();
vi.mock('./commands/worklogManage.js', () => ({
  runWorklogList: (...a: unknown[]) => runWorklogListMock(...a),
  runDeleteWorklog: (...a: unknown[]) => runDeleteWorklogMock(...a),
  runEditWorklog: (...a: unknown[]) => runEditWorklogMock(...a),
}));
vi.mock('./commands/search.js', () => ({ runSearch: (...a: unknown[]) => runSearchMock(...a) }));
vi.mock('./commands/projects.js', () => ({ runProjects: (...a: unknown[]) => runProjectsMock(...a) }));
vi.mock('./commands/boards.js', () => ({ runBoards: (...a: unknown[]) => runBoardsMock(...a) }));
vi.mock('./commands/sprints.js', () => ({ runSprints: (...a: unknown[]) => runSprintsMock(...a) }));
vi.mock('./commands/issuetypes.js', () => ({ runIssueTypes: (...a: unknown[]) => runIssueTypesMock(...a) }));
vi.mock('./commands/components.js', () => ({ runComponents: (...a: unknown[]) => runComponentsMock(...a) }));
vi.mock('./commands/versions.js', () => ({ runVersions: (...a: unknown[]) => runVersionsMock(...a) }));
vi.mock('./commands/fields.js', () => ({ runFields: (...a: unknown[]) => runFieldsMock(...a) }));
vi.mock('./commands/linktypes.js', () => ({ runLinkTypes: (...a: unknown[]) => runLinkTypesMock(...a) }));
vi.mock('./commands/projectMeta.js', () => ({ runProjectMeta: (...a: unknown[]) => runProjectMetaMock(...a) }));
vi.mock('./commands/me.js', () => ({ runMe: (...a: unknown[]) => runMeMock(...a) }));
vi.mock('./commands/users.js', () => ({ runUsers: (...a: unknown[]) => runUsersMock(...a) }));
vi.mock('./commands/fetch.js', () => ({ runFetch: (...a: unknown[]) => runFetchMock(...a) }));
vi.mock('./commands/create.js', () => ({ runCreate: (...a: unknown[]) => runCreateMock(...a) }));
vi.mock('./commands/edit.js', () => ({ runEdit: (...a: unknown[]) => runEditMock(...a) }));
vi.mock('./commands/assign.js', () => ({ runAssign: (...a: unknown[]) => runAssignMock(...a) }));
vi.mock('./commands/link.js', () => ({
  runLink: (...a: unknown[]) => runLinkMock(...a),
  runLinkRemove: (...a: unknown[]) => runLinkRemoveMock(...a),
}));
vi.mock('./commands/attach.js', () => ({
  runAttach: (...a: unknown[]) => runAttachMock(...a),
  runAttachRemove: (...a: unknown[]) => runAttachRemoveMock(...a),
}));
vi.mock('./commands/watchers.js', () => ({ runWatchers: (...a: unknown[]) => runWatchersMock(...a) }));
vi.mock('./commands/upgrade.js', () => ({ runUpgrade: (...a: unknown[]) => runUpgradeMock(...a) }));
vi.mock('../lib/exporter.js', () => ({
  JiraExporter: class {
    exportIssues = exportIssuesMock;
    constructor(config: unknown, token: unknown) {
      exporterArgs.push({ config, token });
    }
  },
}));
vi.mock('./stdin.js', () => ({
  readTokenFromStdin: (...a: unknown[]) => readTokenFromStdinMock(...a),
}));
vi.mock('../lib/config.js', async () => {
  const actual = await vi.importActual<typeof import('../lib/config.js')>('../lib/config.js');
  return {
    ...actual,
    listOrgs: (...a: unknown[]) => listOrgsMock(...a),
    loadProfile: (...a: unknown[]) => loadProfileMock(...a),
  };
});
vi.mock('./resolveOrg.js', () => ({
  resolveOrgInteractive: (...a: unknown[]) => resolveOrgInteractiveMock(...a),
}));
vi.mock('update-notifier', () => ({
  default: () => ({ notify: vi.fn() }),
}));

import { buildProgram, dedupeIssueKeys } from './index.js';

const run = (args: string[]): Promise<Command> =>
  buildProgram().exitOverride().parseAsync(args, { from: 'user' });

const firstArg = (mock: ReturnType<typeof vi.fn>): unknown => mock.mock.calls[0][0];
const argAt = (mock: ReturnType<typeof vi.fn>, index: number): unknown => mock.mock.calls[0][index];

let logs: string[];
let errs: string[];
let warns: string[];
const originalArgv = process.argv;

beforeEach(() => {
  vi.clearAllMocks();
  exporterArgs.length = 0;
  logs = [];
  errs = [];
  warns = [];
  vi.spyOn(console, 'log').mockImplementation((...a) => { logs.push(a.map(String).join(' ')); });
  vi.spyOn(console, 'error').mockImplementation((...a) => { errs.push(a.map(String).join(' ')); });
  vi.spyOn(console, 'warn').mockImplementation((...a) => { warns.push(a.map(String).join(' ')); });
  vi.spyOn(process, 'exit').mockImplementation(((code?: number) => {
    throw new Error(`exit:${code ?? 0}`);
  }) as never);
});

afterEach(() => {
  vi.restoreAllMocks();
  process.argv = originalArgv;
});

describe('create command wiring', () => {
  it('maps -o/-t/-s and --dry-run, leaving -P (projectKey) undefined', async () => {
    await run(['create', '-o', 'acme', '-t', 'Task', '-s', 'x', '--dry-run']);
    expect(runCreateMock).toHaveBeenCalledTimes(1);
    expect(firstArg(runCreateMock)).toMatchObject({
      org: 'acme',
      projectKey: undefined,
      type: 'Task',
      summary: 'x',
      dryRun: true,
    });
  });

  it('maps -P to projectKey and collects repeatable --field/--components', async () => {
    await run([
      'create', '-o', 'acme', '-P', 'PROJ', '-t', 'Bug', '-s', 'y',
      '-F', 'a=1', '-F', 'b=2',
      '--components', 'Web', '--components', 'Foo, Bar & Baz',
    ]);
    expect(firstArg(runCreateMock)).toMatchObject({
      projectKey: 'PROJ',
      field: ['a=1', 'b=2'],
      components: ['Web', 'Foo, Bar & Baz'],
    });
  });

  it('collects repeatable --fix-versions/--affects-versions', async () => {
    await run([
      'create', '-o', 'acme', '-t', 'Bug', '-s', 'y',
      '--fix-versions', '2.0.0', '--fix-versions', '2.1.0',
      '--affects-versions', '1.9.0',
    ]);
    expect(firstArg(runCreateMock)).toMatchObject({
      fixVersions: ['2.0.0', '2.1.0'],
      affectsVersions: ['1.9.0'],
    });
  });

  it('errors via commander when the required -t option is missing', async () => {
    await expect(run(['create', '-s', 'x'])).rejects.toThrow();
    expect(runCreateMock).not.toHaveBeenCalled();
  });

  it('rejects a flag swallowed as a --fix-versions value', async () => {
    await expect(
      run(['create', '-o', 'acme', '-t', 'Bug', '-s', 'x', '--fix-versions', '--dry-run'])
    ).rejects.toThrow();
    expect(runCreateMock).not.toHaveBeenCalled();
  });

  it('defaults noWiki to false', async () => {
    await run(['create', '-o', 'acme', '-t', 'Task', '-s', 'x', '-d', 'body']);
    expect(firstArg(runCreateMock)).toMatchObject({ noWiki: false });
  });

  it('sets noWiki when --no-wiki is passed', async () => {
    await run(['create', '-o', 'acme', '-t', 'Task', '-s', 'x', '-d', 'body', '--no-wiki']);
    expect(firstArg(runCreateMock)).toMatchObject({ noWiki: true });
  });
});

describe('edit command wiring', () => {
  it('maps the <issue-key> positional and --summary/--dry-run flags', async () => {
    await run(['edit', 'PROJ-1', '-s', 'new title', '--dry-run']);
    expect(firstArg(runEditMock)).toMatchObject({
      issueKey: 'PROJ-1',
      summary: 'new title',
      dryRun: true,
    });
  });

  it('defaults noWiki to false', async () => {
    await run(['edit', 'PROJ-1', '-d', 'body']);
    expect(firstArg(runEditMock)).toMatchObject({ issueKey: 'PROJ-1', noWiki: false });
  });

  it('sets noWiki when --no-wiki is passed', async () => {
    await run(['edit', 'PROJ-1', '-d', 'body', '--no-wiki']);
    expect(firstArg(runEditMock)).toMatchObject({ issueKey: 'PROJ-1', noWiki: true });
  });

  it('collects repeatable --fix-versions/--affects-versions and passes an empty value through', async () => {
    await run([
      'edit', 'PROJ-1',
      '--fix-versions', '2.0.0', '--fix-versions', '2.1.0',
      '--affects-versions', '',
    ]);
    expect(firstArg(runEditMock)).toMatchObject({
      issueKey: 'PROJ-1',
      fixVersions: ['2.0.0', '2.1.0'],
      affectsVersions: [''],
    });
  });

  it('rejects a flag swallowed as a name-list value, so --dry-run is never lost', async () => {
    for (const flag of ['--components', '--fix-versions', '--affects-versions']) {
      runEditMock.mockClear();
      await expect(run(['edit', 'PROJ-1', flag, '--dry-run'])).rejects.toThrow();
      expect(runEditMock).not.toHaveBeenCalled();
    }
  });

  it('still accepts a single-dash name such as -1.0', async () => {
    await run(['edit', 'PROJ-1', '--fix-versions', '-1.0']);
    expect(firstArg(runEditMock)).toMatchObject({ fixVersions: ['-1.0'] });
  });
});

describe('assign command wiring', () => {
  it('maps <issue-key> and <assignee> positionals plus --json', async () => {
    await run(['assign', 'PROJ-1', 'me', '--json']);
    expect(firstArg(runAssignMock)).toMatchObject({
      issueKey: 'PROJ-1',
      assignee: 'me',
      json: true,
    });
  });
});

describe('link command wiring', () => {
  it('maps <inward> <type> <outward> positionals', async () => {
    await run(['link', 'FOO-1', 'Blocks', 'FOO-2', '--dry-run']);
    expect(firstArg(runLinkMock)).toMatchObject({
      inwardKey: 'FOO-1',
      type: 'Blocks',
      outwardKey: 'FOO-2',
      dryRun: true,
    });
  });
});

describe('link:rm command wiring', () => {
  it('uses the [issue-key] positional as linkId together with --to', async () => {
    await run(['link:rm', 'PROJ-1', '--to', 'PROJ-2']);
    expect(firstArg(runLinkRemoveMock)).toMatchObject({
      linkId: 'PROJ-1',
      to: 'PROJ-2',
    });
  });

  it('accepts a bare numeric link id with -o and no --to', async () => {
    await run(['link:rm', '10042', '-o', 'acme']);
    expect(firstArg(runLinkRemoveMock)).toMatchObject({
      linkId: '10042',
      to: undefined,
      org: 'acme',
    });
  });

  it('throws when neither a target nor --to is provided', async () => {
    await expect(run(['link:rm'])).rejects.toThrow('exit:1');
    expect(runLinkRemoveMock).not.toHaveBeenCalled();
    expect(errs.join('\n')).toContain('Provide a link id');
  });
});

describe('attach command wiring', () => {
  it('maps <issue-key> and variadic [files...]', async () => {
    await run(['attach', 'PROJ-1', './a.png', './b.png', '--json']);
    expect(firstArg(runAttachMock)).toMatchObject({
      issueKey: 'PROJ-1',
      files: ['./a.png', './b.png'],
      json: true,
    });
  });

  it('errors (exit 1) when no files are given', async () => {
    await expect(run(['attach', 'PROJ-1'])).rejects.toThrow('exit:1');
    expect(runAttachMock).not.toHaveBeenCalled();
    expect(errs.join('\n')).toContain('At least one file is required');
  });
});

describe('attach:rm command wiring', () => {
  it('maps [target] and [filename] positionals', async () => {
    await run(['attach:rm', 'PROJ-1', 'screenshot.png']);
    expect(firstArg(runAttachRemoveMock)).toMatchObject({
      target: 'PROJ-1',
      filename: 'screenshot.png',
    });
  });
});

describe('worklog command wiring', () => {
  it('maps the [issue-key] [duration] quick-form positionals', async () => {
    await run(['worklog', 'PROJ-1', '1h 30m', '--dry-run']);
    expect(firstArg(runWorklogMock)).toMatchObject({
      issueKey: 'PROJ-1',
      duration: '1h 30m',
      dryRun: true,
      noWiki: false,
    });
  });
});

describe('worklog:ls / worklog:rm / worklog:edit wiring', () => {
  it('worklog:ls maps <issue-key> and its flags', async () => {
    await run(['worklog:ls', 'PROJ-1', '-o', 'acme', '--mine', '--pick', 'worklogs[].id']);
    expect(argAt(runWorklogListMock, 0)).toBe('PROJ-1');
    expect(argAt(runWorklogListMock, 1)).toMatchObject({ org: 'acme', mine: true, pick: 'worklogs[].id' });
  });

  it('worklog:rm maps both positionals plus --yes and --dry-run', async () => {
    await run(['worklog:rm', 'PROJ-1', '10042', '-y', '--dry-run', '--json']);
    expect(argAt(runDeleteWorklogMock, 0)).toBe('PROJ-1');
    expect(argAt(runDeleteWorklogMock, 1)).toBe('10042');
    expect(argAt(runDeleteWorklogMock, 2)).toMatchObject({ yes: true, dryRun: true, json: true });
  });

  it('worklog:edit maps [duration], --started, -d and --no-wiki', async () => {
    await run([
      'worklog:edit', 'PROJ-1', '10042', '1h 30m',
      '--started', '2026-05-23T09:00:00Z', '-d', '**x**', '--no-wiki',
    ]);
    expect(argAt(runEditWorklogMock, 0)).toBe('PROJ-1');
    expect(argAt(runEditWorklogMock, 1)).toBe('10042');
    expect(argAt(runEditWorklogMock, 2)).toMatchObject({
      duration: '1h 30m',
      started: '2026-05-23T09:00:00Z',
      description: '**x**',
      noWiki: true,
    });
  });

  it('worklog:edit defaults noWiki to false and leaves duration unset', async () => {
    await run(['worklog:edit', 'PROJ-1', '10042', '-d', 'note']);
    expect(argAt(runEditWorklogMock, 2)).toMatchObject({ noWiki: false, duration: undefined });
  });
});

describe('search command wiring', () => {
  it('aliases --next-page-token onto cursor and drops nextPageToken', async () => {
    await run(['search', 'project = PROJ', '-o', 'acme', '--next-page-token', 'tok']);
    const arg = firstArg(runSearchMock) as Record<string, unknown>;
    expect(arg).toMatchObject({ jql: 'project = PROJ', org: 'acme', cursor: 'tok' });
    expect(arg).not.toHaveProperty('nextPageToken');
  });

  it('prefers --cursor over --next-page-token', async () => {
    await run(['search', 'project = PROJ', '--cursor', 'c1', '--next-page-token', 'c2']);
    expect(firstArg(runSearchMock)).toMatchObject({ cursor: 'c1' });
  });

  it('threads --description-format through to runSearch (issue #26)', async () => {
    await run([
      'search', 'project = PROJ', '--fields', '+description', '--description-format', 'adf',
    ]);
    expect(firstArg(runSearchMock)).toMatchObject({
      fields: '+description',
      descriptionFormat: 'adf',
    });
  });

  it('leaves descriptionFormat undefined when the flag is absent (issue #26)', async () => {
    await run(['search', 'project = PROJ', '--fields', '+description']);
    expect(firstArg(runSearchMock)).not.toHaveProperty('descriptionFormat');
  });

  it('maps -P onto project', async () => {
    await run(['search', 'status = Open', '-P', 'PROJ']);
    expect(firstArg(runSearchMock)).toMatchObject({ jql: 'status = Open', project: 'PROJ' });
  });
});

describe('transition command wiring', () => {
  it('maps <issue-key> and --to', async () => {
    await run(['transition', 'PROJ-1', '--to', 'In Review']);
    expect(runTransitionMock).toHaveBeenCalledWith(
      'PROJ-1',
      expect.objectContaining({ to: 'In Review' })
    );
  });

  it('maps the [status] positional onto to', async () => {
    await run(['transition', 'PROJ-1', 'QA Testing']);
    expect(runTransitionMock).toHaveBeenCalledWith('PROJ-1', expect.objectContaining({ to: 'QA Testing' }));
  });

  it('accepts the positional and --to together when they name the same status', async () => {
    await run(['transition', 'PROJ-1', 'qa testing', '--to', 'QA Testing']);
    expect(runTransitionMock).toHaveBeenCalledWith('PROJ-1', expect.objectContaining({ to: 'QA Testing' }));
  });

  it('rejects a positional status that conflicts with --to', async () => {
    await expect(run(['transition', 'PROJ-1', 'Done', '--to', 'In Review'])).rejects.toThrow('exit:1');
    expect(runTransitionMock).not.toHaveBeenCalled();
    expect(errs.join('\n')).toContain('Conflicting target statuses');
  });

  it('exits when neither a status nor --list is provided', async () => {
    await expect(run(['transition', 'PROJ-1'])).rejects.toThrow('exit:1');
    expect(runTransitionMock).not.toHaveBeenCalled();
    expect(errs.join('\n')).toContain('Either a target status');
  });
});

describe('comment command wiring', () => {
  it('maps <issue-key>, -t and derives noWiki/noThread defaults', async () => {
    await run(['comment', 'PROJ-1', '-t', 'hi', '--dry-run']);
    expect(runCommentMock).toHaveBeenCalledWith(
      'PROJ-1',
      expect.objectContaining({ text: 'hi', dryRun: true, noWiki: false, noThread: false })
    );
  });

  it('sets noWiki when --no-wiki is passed', async () => {
    await run(['comment', 'PROJ-1', '-t', 'hi', '--no-wiki']);
    expect(argAt(runCommentMock, 1)).toMatchObject({ noWiki: true });
  });
});

describe('comment:rm command wiring', () => {
  it('maps <issue-key> <comment-id> and --yes', async () => {
    await run(['comment:rm', 'PROJ-1', '26215', '--yes']);
    expect(runDeleteCommentMock).toHaveBeenCalledWith(
      'PROJ-1',
      '26215',
      expect.objectContaining({ yes: true })
    );
  });
});

describe('comment:ls command wiring', () => {
  it('maps <issue-key> and --json', async () => {
    await run(['comment:ls', 'PROJ-1', '--json']);
    expect(runCommentListMock).toHaveBeenCalledWith('PROJ-1', expect.objectContaining({ json: true }));
  });
});

describe('board:issues command wiring', () => {
  it('maps -b/-c/-o/-a/--json onto the options object', async () => {
    await run(['board:issues', '-b', 'My Board', '-o', 'acme', '-c', 'Done', '-a', 'me', '--json']);
    expect(firstArg(runBoardIssuesMock)).toMatchObject({
      board: 'My Board',
      org: 'acme',
      column: 'Done',
      assignee: 'me',
      json: true,
    });
  });
});

describe('watchers command wiring', () => {
  it('maps <issue-key>, --add and --rm', async () => {
    await run(['watchers', 'PROJ-1', '--add', 'me', '--rm', 'x', '--json']);
    expect(firstArg(runWatchersMock)).toMatchObject({
      issueKey: 'PROJ-1',
      add: 'me',
      rm: 'x',
      json: true,
    });
  });
});

describe('fetch command wiring', () => {
  it('maps <issue-key> plus --full/--with-comments flags', async () => {
    await run(['fetch', 'PROJ-1', '--full', '--with-comments']);
    expect(firstArg(runFetchMock)).toMatchObject({
      issueKey: 'PROJ-1',
      full: true,
      withComments: true,
    });
  });
});

describe('init command wiring', () => {
  it('maps --org and -y', async () => {
    await run(['init', '--org', 'acme', '-y']);
    expect(firstArg(runInitMock)).toMatchObject({ org: 'acme', yes: true });
  });
});

describe('auth command wiring', () => {
  it('auth set passes only the org string', async () => {
    await run(['auth', 'set', '-o', 'acme']);
    expect(runAuthSetMock).toHaveBeenCalledWith('acme');
  });

  it('auth rm passes org and { yes }', async () => {
    await run(['auth', 'rm', '-o', 'acme', '-y']);
    expect(runAuthRmMock).toHaveBeenCalledWith('acme', { yes: true });
  });

  it('auth list takes no args', async () => {
    await run(['auth', 'list']);
    expect(runAuthListMock).toHaveBeenCalledTimes(1);
  });

  it('auth list maps --json', async () => {
    await run(['auth', 'list', '--json']);
    expect(firstArg(runAuthListMock)).toMatchObject({ json: true });
  });

  it('auth status passes the org string', async () => {
    await run(['auth', 'status', '-o', 'acme']);
    expect(runAuthStatusMock).toHaveBeenCalledWith('acme');
  });
});

describe('orgs command wiring', () => {
  it('orgs list maps --json', async () => {
    await run(['orgs', 'list', '--json']);
    expect(firstArg(runOrgsListMock)).toMatchObject({ json: true });
  });

  it('bare orgs lists the orgs', async () => {
    await run(['orgs']);
    expect(runOrgsListMock).toHaveBeenCalledTimes(1);
  });

  it('bare orgs forwards --json to the list', async () => {
    await run(['orgs', '--json']);
    expect(firstArg(runOrgsListMock)).toMatchObject({ json: true });
  });

  it('orgs rm uses the positional org', async () => {
    await run(['orgs', 'rm', 'acme', '--dry-run']);
    expect(runOrgsRemoveMock).toHaveBeenCalledWith('acme', expect.objectContaining({ dryRun: true }));
  });

  it('orgs rm falls back to --org when no positional given', async () => {
    await run(['orgs', 'rm', '--org', 'acme']);
    expect(argAt(runOrgsRemoveMock, 0)).toBe('acme');
  });

  it('orgs rm throws when no org is provided', async () => {
    await expect(run(['orgs', 'rm'])).rejects.toThrow(/Organization name is required/);
    expect(runOrgsRemoveMock).not.toHaveBeenCalled();
  });

  it('orgs project rm maps -o and -P', async () => {
    await run(['orgs', 'project', 'rm', '-o', 'acme', '-P', 'PROJ']);
    expect(runProjectRemoveMock).toHaveBeenCalledWith('acme', 'PROJ', expect.any(Object));
  });

  it('orgs project rm accepts the hidden -k alias for the project key', async () => {
    await run(['orgs', 'project', 'rm', '-o', 'acme', '-k', 'PROJ']);
    expect(argAt(runProjectRemoveMock, 1)).toBe('PROJ');
  });

  it('orgs project rm throws when the project key is missing', async () => {
    await expect(run(['orgs', 'project', 'rm', '-o', 'acme'])).rejects.toThrow(/Project key is required/);
    expect(runProjectRemoveMock).not.toHaveBeenCalled();
  });
});

describe('doctor command wiring', () => {
  it('maps -o/--strict/--json', async () => {
    await run(['doctor', '-o', 'acme', '--strict', '--json']);
    expect(firstArg(runDoctorMock)).toMatchObject({
      org: 'acme',
      project: undefined,
      strict: true,
      json: true,
    });
  });
});

describe('setup command wiring', () => {
  it('maps --yes/--allow-brew/--dry-run', async () => {
    await run(['setup', '--yes', '--allow-brew', '--dry-run']);
    expect(firstArg(runSetupMock)).toMatchObject({
      yes: true,
      allowBrew: true,
      dryRun: true,
    });
  });
});

describe('upgrade command wiring', () => {
  it('maps --check/--json', async () => {
    await run(['upgrade', '--check', '--json']);
    expect(firstArg(runUpgradeMock)).toMatchObject({ check: true, json: true });
  });
});

describe('list-style command wiring', () => {
  it('projects maps -o/--query', async () => {
    await run(['projects', '-o', 'acme', '--query', 'docs']);
    expect(firstArg(runProjectsMock)).toMatchObject({ org: 'acme', query: 'docs' });
  });

  it('boards maps -o/-P/-t', async () => {
    await run(['boards', '-o', 'acme', '-P', 'PROJ', '-t', 'scrum']);
    expect(firstArg(runBoardsMock)).toMatchObject({ org: 'acme', project: 'PROJ', type: 'scrum' });
  });

  it('sprints maps <board-id> positional and -o/--state', async () => {
    await run(['sprints', '42', '-o', 'acme', '--state', 'active']);
    expect(firstArg(runSprintsMock)).toMatchObject({ boardId: '42', org: 'acme', state: 'active' });
  });

  it('issuetypes maps -o/-P', async () => {
    await run(['issuetypes', '-o', 'acme', '-P', 'PROJ']);
    expect(firstArg(runIssueTypesMock)).toMatchObject({ org: 'acme', project: 'PROJ' });
  });

  it('components maps -o/-P', async () => {
    await run(['components', '-o', 'acme', '-P', 'PROJ']);
    expect(firstArg(runComponentsMock)).toMatchObject({ org: 'acme', project: 'PROJ' });
  });

  it('versions maps -o/-P/--json', async () => {
    await run(['versions', '-o', 'acme', '-P', 'PROJ', '--json']);
    expect(firstArg(runVersionsMock)).toMatchObject({ org: 'acme', project: 'PROJ', json: true });
  });

  it('fields maps -o/-P/-t', async () => {
    await run(['fields', '-o', 'acme', '-P', 'PROJ', '-t', 'Bug']);
    expect(firstArg(runFieldsMock)).toMatchObject({ org: 'acme', project: 'PROJ', type: 'Bug' });
  });

  it('linktypes maps -o', async () => {
    await run(['linktypes', '-o', 'acme']);
    expect(firstArg(runLinkTypesMock)).toMatchObject({ org: 'acme' });
  });

  it.each([
    ['issuetypes', runIssueTypesMock],
    ['components', runComponentsMock],
    ['versions', runVersionsMock],
    ['fields', runFieldsMock],
    ['linktypes', runLinkTypesMock],
    ['projects', runProjectsMock],
  ] as const)('%s passes --raw through', async (name, mock) => {
    await run([name, '--raw', '--json']);
    expect(firstArg(mock)).toMatchObject({ raw: true, json: true });
  });

  it('project:meta maps <project-key>, -o, -t and --pick', async () => {
    await run(['project:meta', 'PROJ', '-o', 'acme', '-t', 'Bug', '--pick', 'requiredFields']);
    expect(firstArg(runProjectMetaMock)).toMatchObject({
      projectKey: 'PROJ',
      org: 'acme',
      type: 'Bug',
      pick: 'requiredFields',
    });
  });

  it('project:meta accepts --type and --json', async () => {
    await run(['project:meta', 'PROJ', '--type', 'Task', '--json']);
    expect(firstArg(runProjectMetaMock)).toMatchObject({ projectKey: 'PROJ', type: 'Task', json: true });
  });

  it('me maps -o', async () => {
    await run(['me', '-o', 'acme']);
    expect(firstArg(runMeMock)).toMatchObject({ org: 'acme' });
  });

  it('users maps the query plus -o/-P/--issue/--limit', async () => {
    await run(['users', 'jane@example.com', '-o', 'acme', '-P', 'PROJ', '--issue', 'PROJ-1', '--limit', '10']);
    expect(firstArg(runUsersMock)).toMatchObject({
      query: 'jane@example.com',
      org: 'acme',
      project: 'PROJ',
      issue: 'PROJ-1',
      limit: '10',
    });
  });

  it('exposes "user" as an alias of "users"', async () => {
    await run(['user', 'Jane Doe', '-o', 'acme']);
    expect(firstArg(runUsersMock)).toMatchObject({ query: 'Jane Doe', org: 'acme' });
  });
});

describe('error reporting branches', () => {
  it('prints a plain error message when a command fails without --json', async () => {
    runMeMock.mockRejectedValueOnce(new Error('boom'));
    await expect(run(['me', '-o', 'acme'])).rejects.toThrow('exit:1');
    expect(errs.join('\n')).toBe('boom');
  });

  it('prints a JSON error envelope when --json is active', async () => {
    process.argv = ['node', 'cli', 'me', '-o', 'acme', '--json'];
    runMeMock.mockRejectedValueOnce(new Error('kapow'));
    await expect(run(['me', '-o', 'acme', '--json'])).rejects.toThrow('exit:1');
    expect(JSON.parse(errs.join('\n'))).toEqual({ error: 'kapow' });
  });
});

describe('default export command', () => {
  it('prints the dry-run plan and never constructs an exporter', async () => {
    listOrgsMock.mockReturnValue(['acme']);
    resolveOrgInteractiveMock.mockResolvedValue('acme');
    loadProfileMock.mockResolvedValue({
      config: { baseUrl: 'https://x', userEmail: 'u@x' },
      org: {},
      project: { key: 'PROJ' },
      apiToken: 'tok',
    });
    await run(['PROJ-123', '--dry-run']);
    expect(exportIssuesMock).not.toHaveBeenCalled();
    const output = logs.join('\n');
    expect(output).toContain('Dry run');
    expect(output).toContain('PROJ-123');
  });

  it('performs the export and prints a summary when not a dry run', async () => {
    listOrgsMock.mockReturnValue(['acme']);
    resolveOrgInteractiveMock.mockResolvedValue('acme');
    loadProfileMock.mockResolvedValue({
      config: { baseUrl: 'https://x', userEmail: 'u@x' },
      org: {},
      project: { key: 'PROJ' },
      apiToken: 'tok',
    });
    exportIssuesMock.mockResolvedValue({
      imported: [{ key: 'PROJ-123', path: './out/PROJ-123.md', attachmentCount: 2 }],
      updated: [],
      failed: [],
    });
    await run(['PROJ-123']);
    expect(exportIssuesMock).toHaveBeenCalledTimes(1);
    expect(logs.join('\n')).toContain('Imported (1)');
    expect(logs.join('\n')).toContain('attachments: 2');
  });

  it('prints help and exits 0 when invoked bare with orgs configured', async () => {
    listOrgsMock.mockReturnValue(['acme']);
    await expect(run([])).rejects.toThrow('exit:0');
    expect(runInitMock).not.toHaveBeenCalled();
  });

  it('runs the init wizard when invoked bare with no orgs configured', async () => {
    listOrgsMock.mockReturnValue([]);
    await expect(run([])).rejects.toThrow('exit:0');
    expect(runInitMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    [['comment:add', 'PROJ-1', '-t', 'hi']],
    [['comment:add', 'PROJ-1']],
  ])('rejects unknown command %j with a did-you-mean instead of parsing it as an issue key', async (args) => {
    await expect(run(args)).rejects.toThrow('exit:1');
    expect(errs.join('\n')).toBe('Unknown command "comment:add". Did you mean "comment"?');
    expect(resolveOrgInteractiveMock).not.toHaveBeenCalled();
    expect(runCommentMock).not.toHaveBeenCalled();
  });

  it('suggests the closest command for a typo', async () => {
    await expect(run(['serach', 'project = X'])).rejects.toThrow('exit:1');
    expect(errs.join('\n')).toBe('Unknown command "serach". Did you mean "search"?');
  });

  it('still exports a lowercase issue key', async () => {
    listOrgsMock.mockReturnValue(['acme']);
    resolveOrgInteractiveMock.mockResolvedValue('acme');
    loadProfileMock.mockResolvedValue({
      config: { baseUrl: 'https://x', userEmail: 'u@x' },
      org: {},
      project: { key: 'PROJ' },
      apiToken: 'tok',
    });
    await run(['proj-1', '--dry-run']);
    expect(errs.join('\n')).not.toContain('Unknown command');
    expect(resolveOrgInteractiveMock).toHaveBeenCalledWith(undefined, undefined, 'PROJ');
    expect(logs.join('\n')).toContain('PROJ-1');
  });
});

describe('export --include-parent / duplicate keys (issue #24)', () => {
  const mockProfile = () => {
    listOrgsMock.mockReturnValue(['acme']);
    resolveOrgInteractiveMock.mockResolvedValue('acme');
    loadProfileMock.mockResolvedValue({
      config: { baseUrl: 'https://x', userEmail: 'u@x' },
      org: {},
      project: { key: 'PROJ' },
      apiToken: 'tok',
    });
    exportIssuesMock.mockResolvedValue({ imported: [], updated: [], failed: [] });
  };

  const planLine = (label: string): string => {
    const line = logs.find((entry) => entry.trim().startsWith(label));
    if (!line) return '';
    return line.slice(line.indexOf(label) + label.length).trim();
  };

  it('dedupes keys case-insensitively, keeping first spelling and position', () => {
    expect(dedupeIssueKeys(['PROJ-2', 'proj-1', 'PROJ-1', 'PROJ-2'])).toEqual(['PROJ-2', 'proj-1']);
  });

  it('prints a deduped count and issue list in the dry-run plan', async () => {
    mockProfile();
    await run(['PROJ-123', 'proj-123', 'PROJ-124', '--dry-run']);
    expect(logs.join('\n')).toContain('Issues (2): PROJ-123, PROJ-124');
  });

  it('passes each duplicated key to exportIssues exactly once', async () => {
    mockProfile();
    await run(['PROJ-123', 'proj-123', 'PROJ-124']);
    expect(firstArg(exportIssuesMock)).toEqual(['PROJ-123', 'PROJ-124']);
  });

  it('sets includeParent on the exportIssues options when --include-parent is passed', async () => {
    mockProfile();
    await run(['PROJ-123', '--include-parent']);
    expect(argAt(exportIssuesMock, 1)).toMatchObject({ includeParent: true });
  });

  it('leaves includeParent falsy when the flag is absent', async () => {
    mockProfile();
    await run(['PROJ-123']);
    expect(argAt(exportIssuesMock, 1)).toMatchObject({ includeParent: false });
  });

  it('reports the flag on the dry-run "Include parent:" line', async () => {
    mockProfile();
    await run(['PROJ-123', '--dry-run']);
    expect(planLine('Include parent:')).toBe('false');
    logs.length = 0;
    await run(['PROJ-123', '--include-parent', '--dry-run']);
    expect(planLine('Include parent:')).toBe('true');
  });

  it('aligns the "Include parent:" and "Include subtasks:" values in the same column', async () => {
    mockProfile();
    await run(['PROJ-123', '--dry-run']);
    const valueColumn = (label: string): number => {
      const line = logs.find((entry) => entry.startsWith(label));
      if (!line) return -1;
      return line.length - line.slice(label.length).trimStart().length;
    };
    const parentColumn = valueColumn('Include parent:');
    expect(parentColumn).toBeGreaterThan(0);
    expect(parentColumn).toBe(valueColumn('Include subtasks:'));
  });

  it('flags the ancestor chain on the "Exporting" line when --include-parent is passed', async () => {
    mockProfile();
    await run(['PROJ-123', '--include-parent']);
    expect(logs.join('\n')).toContain('Exporting 1 issue(s) (plus parents) to ');
  });

  it('keeps the "Exporting" line unqualified when --include-parent is absent', async () => {
    mockProfile();
    await run(['PROJ-123']);
    const exporting = logs.find((entry) => entry.startsWith('Exporting '));
    expect(exporting).toContain('Exporting 1 issue(s) to ');
    expect(exporting).not.toContain('plus parents');
  });
});

describe('export --fields validation (issue #23)', () => {
  const mockProfile = (org: Record<string, unknown>) => {
    listOrgsMock.mockReturnValue(['acme']);
    resolveOrgInteractiveMock.mockResolvedValue('acme');
    loadProfileMock.mockResolvedValue({
      config: { baseUrl: 'https://x', userEmail: 'u@x' },
      org,
      project: { key: 'PROJ' },
      apiToken: 'tok',
    });
  };

  const planLine = (label: string): string => {
    const line = logs.find((entry) => entry.trim().startsWith(label));
    if (!line) return '';
    return line.slice(line.indexOf(label) + label.length).trim();
  };

  const frontmatterFields = (): string[] => {
    const value = planLine('Frontmatter fields:');
    if (!value) return [];
    return value.split(',').map((name) => name.trim());
  };

  it('errors and exits 1 on an unrecognised --fields name', async () => {
    mockProfile({});
    await expect(run(['PROJ-123', '--fields', '+issuelinkz', '--dry-run'])).rejects.toThrow('exit:1');
    expect(errs.join('\n')).toContain('issuelinkz');
    expect(exportIssuesMock).not.toHaveBeenCalled();
  });

  it('accepts a configured custom-field key in --fields', async () => {
    mockProfile({
      export: { customFieldDefs: { team: { id: 'customfield_10050', type: 'select' } } },
    });
    await run(['PROJ-123', '--fields', '+team', '--dry-run']);
    expect(errs).toEqual([]);
    expect(logs.join('\n')).toContain('team');
  });

  it('rejects an unrecognised --fields name even when credentials come from flags', async () => {
    mockProfile({});
    readTokenFromStdinMock.mockReturnValue('tok');
    await expect(
      run([
        'PROJ-123', '--fields', '+issuelinkz', '--dry-run',
        '--base-url', 'https://x', '--user-email', 'u@x', '--token-stdin',
      ])
    ).rejects.toThrow('exit:1');
    expect(errs.join('\n')).toContain('issuelinkz');
  });

  it('warns but continues when a stale config selector names an unknown field', async () => {
    mockProfile({ export: { fieldSelector: { include: ['oldField'] } } });
    await run(['PROJ-123', '--dry-run']);
    expect(warns.join('\n')).toContain('Warning: ');
    expect(warns.join('\n')).toContain('oldField');
    expect(errs).toEqual([]);
    expect(logs.join('\n')).toContain('Dry run');
  });

  it('merges +name from the flag into the configured preset rather than the default set', async () => {
    mockProfile({ export: { fieldSelector: { preset: 'minimal' } } });
    await run(['PROJ-123', '--fields', '+labels', '--dry-run']);
    expect(frontmatterFields()).toEqual([
      'key', 'status', 'issueType', 'parent', 'epic', 'subtasks', 'labels',
    ]);
  });

  it('keeps a merge-style config base (include + exclude) intact when a +name flag is added', async () => {
    mockProfile({ export: { fieldSelector: { include: ['key'], exclude: ['status'] } } });
    await run(['PROJ-123', '--dry-run']);
    const withoutFlag = frontmatterFields();
    logs.length = 0;
    await run(['PROJ-123', '--fields', '+labels', '--dry-run']);
    expect(frontmatterFields()).toEqual(withoutFlag);
    expect(withoutFlag).toHaveLength(17);
    expect(withoutFlag).not.toContain('status');
  });

  it('lets a +name flag re-add a field the config selector excluded', async () => {
    mockProfile({ export: { fieldSelector: { include: ['key'], exclude: ['labels'] } } });
    await run(['PROJ-123', '--fields', '+labels', '--dry-run']);
    expect(frontmatterFields()).toContain('labels');
    expect(planLine('exclude:')).toBe('');
  });

  it('does not repeat an exclude the config and the flag both name', async () => {
    mockProfile({ export: { fieldSelector: { preset: 'minimal', exclude: ['parent'] } } });
    await run(['PROJ-123', '--fields=-parent', '--dry-run']);
    expect(planLine('exclude:')).toBe('parent');
    expect(frontmatterFields()).not.toContain('parent');
  });

  it('lets a flag preset override the configured base outright', async () => {
    mockProfile({ export: { fieldSelector: { preset: 'minimal' } } });
    await run(['PROJ-123', '--fields', 'all,+labels', '--dry-run']);
    expect(frontmatterFields()).toContain('priority');
    expect(planLine('Field preset:')).toBe('all');
  });

  it('lets a bare flag list override the configured base outright', async () => {
    mockProfile({ export: { fieldSelector: { preset: 'minimal' } } });
    await run(['PROJ-123', '--fields', 'key,status', '--dry-run']);
    expect(frontmatterFields()).toEqual(['key', 'status']);
  });
});

describe('export credentials and host overrides', () => {
  const CONFIGURED_URL = 'https://acme.atlassian.net';

  const mockProfile = () => {
    listOrgsMock.mockReturnValue(['acme']);
    resolveOrgInteractiveMock.mockResolvedValue('acme');
    loadProfileMock.mockResolvedValue({
      config: { baseUrl: CONFIGURED_URL, userEmail: 'u@acme.com' },
      org: {},
      project: { key: 'PROJ' },
      apiToken: 'keychain-token',
    });
    exportIssuesMock.mockResolvedValue({ imported: [], updated: [], failed: [] });
  };

  it('rejects the removed --api-token flag with a pointer to --token-stdin, without echoing the token', async () => {
    mockProfile();
    await expect(run(['PROJ-123', '--api-token', 's3cret'])).rejects.toThrow('exit:1');
    const output = errs.join('\n');
    expect(output).toContain('--api-token was removed');
    expect(output).toContain('--token-stdin');
    expect(output).not.toContain('s3cret');
    expect(loadProfileMock).not.toHaveBeenCalled();
    expect(exportIssuesMock).not.toHaveBeenCalled();
  });

  it('does not list --api-token in the help output', () => {
    const exportHelp = buildProgram().commands.find((cmd) => cmd.name() === 'export')?.helpInformation();
    expect(buildProgram().helpInformation()).not.toContain('--api-token');
    expect(exportHelp).not.toContain('--api-token');
    expect(exportHelp).toContain('--token-stdin');
  });

  it('refuses a --base-url on another host than the org config when the token is the stored one', async () => {
    mockProfile();
    await expect(run(['PROJ-123', '--base-url', 'https://attacker.example'])).rejects.toThrow('exit:1');
    expect(errs.join('\n')).toContain('does not match the base URL configured for org "acme"');
    expect(exporterArgs).toEqual([]);
    expect(exportIssuesMock).not.toHaveBeenCalled();
  });

  it('refuses a mismatched --base-url during a dry run too', async () => {
    mockProfile();
    await expect(
      run(['PROJ-123', '--base-url', 'https://attacker.example', '--dry-run'])
    ).rejects.toThrow('exit:1');
    expect(logs.join('\n')).not.toContain('Dry run');
  });

  it('allows a --base-url on another host when the token comes from --token-stdin', async () => {
    mockProfile();
    readTokenFromStdinMock.mockReturnValue('piped-token');
    await run(['PROJ-123', '--base-url', 'https://other.example', '--token-stdin']);
    expect(exporterArgs).toEqual([
      {
        config: { baseUrl: 'https://other.example', projectKey: 'PROJ', userEmail: 'u@acme.com' },
        token: 'piped-token',
      },
    ]);
  });

  it('allows a --base-url with the same origin as the org config', async () => {
    mockProfile();
    await run(['PROJ-123', '--base-url', `${CONFIGURED_URL}/`]);
    expect(exporterArgs[0]).toMatchObject({ token: 'keychain-token' });
  });

  it('skips the profile entirely when base URL, email and a piped token are all explicit', async () => {
    mockProfile();
    readTokenFromStdinMock.mockReturnValue('piped-token');
    await run([
      'PROJ-123', '--base-url', 'https://other.example', '--user-email', 'me@other.example', '--token-stdin',
    ]);
    expect(loadProfileMock).not.toHaveBeenCalled();
    expect(exporterArgs[0]).toMatchObject({ token: 'piped-token' });
  });

  it('uses the stored token and never reads stdin without --token-stdin', async () => {
    mockProfile();
    await run(['PROJ-123']);
    expect(readTokenFromStdinMock).not.toHaveBeenCalled();
    expect(exporterArgs[0]).toMatchObject({ token: 'keychain-token' });
  });

  it('reports a --token-stdin read failure and exports nothing', async () => {
    mockProfile();
    readTokenFromStdinMock.mockImplementation(() => {
      throw new Error('--token-stdin was set but no token was received on stdin.');
    });
    await expect(run(['PROJ-123', '--token-stdin'])).rejects.toThrow('exit:1');
    expect(errs.join('\n')).toContain('no token was received on stdin');
    expect(exportIssuesMock).not.toHaveBeenCalled();
  });

  it.each([
    ['plain http', 'http://acme.atlassian.net'],
    ['embedded credentials', 'https://user:pw@acme.atlassian.net'],
    ['a non-http scheme', 'file:///etc/passwd'],
  ])('rejects a --base-url with %s before loading the profile', async (_label, url) => {
    mockProfile();
    await expect(run(['PROJ-123', '--base-url', url])).rejects.toThrow('exit:1');
    expect(errs.join('\n')).toContain('Invalid Jira base URL');
    expect(loadProfileMock).not.toHaveBeenCalled();
    expect(exportIssuesMock).not.toHaveBeenCalled();
  });
});

describe('export video-frame bounds', () => {
  const mockProfile = () => {
    listOrgsMock.mockReturnValue(['acme']);
    resolveOrgInteractiveMock.mockResolvedValue('acme');
    loadProfileMock.mockResolvedValue({
      config: { baseUrl: 'https://acme.atlassian.net', userEmail: 'u@acme.com' },
      org: {},
      project: { key: 'PROJ' },
      apiToken: 'tok',
    });
  };

  beforeEach(() => {
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  });

  it.each([
    ['--fps', '0'],
    ['--fps', '31'],
    ['--fps', '-2'],
    ['--fps', 'abc'],
    ['--fps', '2.5'],
    ['--max-frames', '0'],
    ['--max-frames', '201'],
    ['--max-frames', '99999999'],
  ])('rejects %s %s', async (flag, value) => {
    mockProfile();
    await expect(run(['PROJ-123', flag, value, '--dry-run'])).rejects.toThrow(/whole number from 1 to/);
    expect(loadProfileMock).not.toHaveBeenCalled();
    expect(exportIssuesMock).not.toHaveBeenCalled();
  });

  it('accepts in-range values and reports them in the dry-run plan', async () => {
    mockProfile();
    await run(['PROJ-123', '--fps', '30', '--max-frames', '200', '--dry-run']);
    expect(logs.join('\n')).toContain('enabled (fps=30, maxFrames=200)');
  });

  it('keeps the defaults when the flags are absent', async () => {
    mockProfile();
    await run(['PROJ-123', '--dry-run']);
    expect(logs.join('\n')).toContain('enabled (fps=5, maxFrames=10)');
  });
});

describe('shared output options', () => {
  const commandPath = (cmd: Command): string => {
    const parent = cmd.parent;
    if (!parent?.parent) return cmd.name();
    return `${commandPath(parent)} ${cmd.name()}`;
  };

  const leafCommands = (cmd: Command): Command[] =>
    cmd.commands.length === 0 ? [cmd] : cmd.commands.flatMap(leafCommands);

  const hasOption = (cmd: Command, long: string): boolean =>
    cmd.options.some((option) => option.long === long);

  const findCommand = (program: Command, path: string): Command | undefined =>
    leafCommands(program).find((cmd) => commandPath(cmd) === path);

  const READ_COMMANDS = [
    'fetch',
    'search',
    'comment:ls',
    'issuetypes',
    'components',
    'versions',
    'fields',
    'linktypes',
    'projects',
    'boards',
    'sprints',
    'board:issues',
    'me',
    'users',
    'watchers',
    'transition',
    'orgs list',
    'project:meta',
    'worklog:ls',
  ] as const;

  it('registers --json on the root and on every leaf command', () => {
    const program = buildProgram();
    const missing = [program, ...leafCommands(program)]
      .filter((cmd) => !hasOption(cmd, '--json'))
      .map(commandPath);
    expect(missing).toEqual([]);
  });

  it.each(READ_COMMANDS)('registers --pick on %s', (path) => {
    const cmd = findCommand(buildProgram(), path);
    expect(cmd && hasOption(cmd, '--pick')).toBe(true);
  });

  it.each(['comment:edit', 'comment:rm', 'edit'])('registers --keep-attachments on %s', (path) => {
    const cmd = findCommand(buildProgram(), path);
    expect(cmd && hasOption(cmd, '--keep-attachments')).toBe(true);
    expect(cmd?.helpInformation()).toContain('--keep-attachments');
  });

  it('registers --pick on every read leaf', () => {
    const program = buildProgram();
    const missing = READ_COMMANDS.filter((path) => {
      const cmd = findCommand(program, path);
      return !cmd || !hasOption(cmd, '--pick');
    });
    expect(missing).toEqual([]);
  });

  it('accepts --pick on a read command', async () => {
    await run(['fetch', 'PROJ-1', '--pick', 'key,fields.labels']);
    expect(firstArg(runFetchMock)).toMatchObject({ issueKey: 'PROJ-1', pick: 'key,fields.labels' });
  });

  it('forwards --pick from comment:ls', async () => {
    await run(['comment:ls', 'PROJ-1', '--pick', 'comments[].id']);
    expect(runCommentListMock).toHaveBeenCalledWith('PROJ-1', expect.objectContaining({ pick: 'comments[].id' }));
  });

  it('forwards --pick from transition --list', async () => {
    await run(['transition', 'PROJ-1', '--list', '--pick', 'transitions[].name']);
    expect(runTransitionMock).toHaveBeenCalledWith('PROJ-1', expect.objectContaining({ list: true, pick: 'transitions[].name' }));
  });

  it('forwards --pick from orgs list', async () => {
    await run(['orgs', 'list', '--pick', 'orgs[].name']);
    expect(firstArg(runOrgsListMock)).toMatchObject({ pick: 'orgs[].name' });
  });

  it('accepts --json on commands that previously lacked it', async () => {
    await run(['comment:rm', 'PROJ-1', '26215', '--yes', '--json']);
    expect(runDeleteCommentMock).toHaveBeenCalledWith('PROJ-1', '26215', expect.objectContaining({ yes: true }));
  });

  const orgIsMandatory = (path: string): boolean | undefined =>
    findCommand(buildProgram(), path)?.options.find((option) => option.long === '--org')?.mandatory;

  it.each(['auth set', 'auth rm', 'auth status'])('keeps -o required on %s', (path) => {
    expect(orgIsMandatory(path)).toBe(true);
  });

  it.each([
    'fetch',
    'search',
    'boards',
    'issuetypes',
    'users',
    'orgs rm',
    'board:issues',
    'projects',
    'sprints',
    'linktypes',
    'me',
  ])('keeps -o optional on %s', (path) => {
    expect(orgIsMandatory(path)).toBe(false);
  });
});

describe('help output', () => {
  const allCommands = (cmd: Command): Command[] => [cmd, ...cmd.commands.flatMap(allCommands)];

  const fullHelp = (cmd: Command): string => {
    const chunks: string[] = [];
    cmd.configureOutput({ writeOut: (text) => chunks.push(text) });
    cmd.outputHelp();
    return chunks.join('');
  };

  const exportCommand = (program: Command) => program.commands.find((cmd) => cmd.name() === 'export');

  it('hides export-only options from the root help', () => {
    const help = fullHelp(buildProgram());
    expect(help).not.toContain('--token-stdin');
    expect(help).not.toContain('--fps');
    expect(help).not.toContain('--api-token');
  });

  it('keeps the root help under 3 KB', () => {
    expect(Buffer.byteLength(fullHelp(buildProgram()))).toBeLessThan(3072);
  });

  it('lists the export options in export --help', () => {
    const cmd = exportCommand(buildProgram());
    const help = cmd ? fullHelp(cmd) : '';
    expect(help).toContain('--token-stdin');
    expect(help).toContain('--fps');
  });

  it('says --json only formats errors on commands that never print JSON', () => {
    const commandPath = (cmd: Command): string =>
      cmd.parent ? [commandPath(cmd.parent), cmd.name()].filter(Boolean).join(' ') : '';
    const jsonDescription = (cmd: Command) =>
      cmd.options.find((option) => option.long === '--json')?.description;
    const errorsOnly = allCommands(buildProgram())
      .filter((cmd) => jsonDescription(cmd)?.includes('only formats errors'))
      .map(commandPath);
    expect(errorsOnly).toEqual([
      '',
      'export',
      'init',
      'auth set',
      'auth rm',
      'auth status',
      'orgs rm',
      'orgs project rm',
      'setup',
    ]);
  });

  it('has no | jq example in any help text', () => {
    const offenders = allCommands(buildProgram())
      .filter((cmd) => fullHelp(cmd).includes('| jq'))
      .map((cmd) => cmd.name());
    expect(offenders).toEqual([]);
  });
});
