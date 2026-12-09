import { loadProfile } from '../../lib/config.js';
import {
  JiraClient,
  type JiraWorklog,
  type WorklogSummary,
  type WorklogWritePayload,
} from '../../lib/jiraClient.js';
import { markdownToWiki } from '../../lib/markdownToWiki.js';
import { issueUrl, worklogUrl } from '../../lib/browseUrl.js';
import {
  formatDurationHuman,
  formatStartedForJira,
  parseDate,
  parseDuration,
} from '../../lib/worklog.js';
import { parseIssueKey, parseNumericId, type ParsedIssueKey } from '../issueKey.js';
import { resolveOrg } from '../resolveOrg.js';
import { printJson, shouldOutputJson } from '../jsonOutput.js';
import { confirmOrAbort } from '../confirm.js';

export type WorklogListOptions = {
  org?: string;
  mine?: boolean;
  json?: boolean;
  pick?: string;
};

export type DeleteWorklogOptions = {
  org?: string;
  dryRun?: boolean;
  yes?: boolean;
  json?: boolean;
};

export type EditWorklogOptions = {
  org?: string;
  duration?: string;
  started?: string;
  description?: string;
  noWiki?: boolean;
  dryRun?: boolean;
  json?: boolean;
};

type IssueSession = {
  parsed: ParsedIssueKey;
  client: JiraClient;
  baseUrl: string;
};

const SNIPPET_MAX = 60;

async function openIssueSession(issueKeyArg: string, orgFlag?: string): Promise<IssueSession> {
  const parsed = parseIssueKey(issueKeyArg);
  const org = resolveOrg(parsed.org, orgFlag, parsed.projectKey);
  const profile = await loadProfile({ org, project: parsed.projectKey });
  return {
    parsed,
    client: new JiraClient(profile.config, profile.apiToken),
    baseUrl: profile.config.baseUrl,
  };
}

function snippet(text: string | undefined, max = SNIPPET_MAX): string {
  const flat = (text ?? '').replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}

function toListRow(baseUrl: string, issueKey: string) {
  return (w: WorklogSummary) => ({
    id: w.id,
    author: w.author,
    started: w.started,
    timeSpent: w.timeSpent,
    timeSpentSeconds: w.timeSpentSeconds,
    comment: w.comment,
    url: w.id ? worklogUrl(baseUrl, issueKey, w.id) : undefined,
  });
}

type ListRow = ReturnType<ReturnType<typeof toListRow>>;

function formatListRow(row: ListRow): string {
  return `  ${(row.id ?? '').padEnd(10)}  ${row.started.slice(0, 16).padEnd(16)}  ${row.timeSpent.padEnd(8)}  ${row.author.padEnd(20)}  ${snippet(row.comment)}`;
}

async function currentAccountId(client: JiraClient): Promise<string> {
  const me = await client.getCurrentUser();
  return me.accountId;
}

async function listWorklogs(client: JiraClient, issueKey: string, mine?: boolean): Promise<WorklogSummary[]> {
  const worklogs = await client.fetchIssueWorklogs(issueKey);
  if (!mine) return worklogs;
  const accountId = await currentAccountId(client);
  return worklogs.filter((w) => w.authorAccountId === accountId);
}

export async function runWorklogList(issueKeyArg: string, opts: WorklogListOptions): Promise<void> {
  const { parsed, client, baseUrl } = await openIssueSession(issueKeyArg, opts.org);
  const worklogs = await listWorklogs(client, parsed.key, opts.mine);
  const rows = worklogs.map(toListRow(baseUrl, parsed.key));

  if (shouldOutputJson(opts)) {
    printJson({ issueKey: parsed.key, url: issueUrl(baseUrl, parsed.key), worklogs: rows }, opts);
    return;
  }

  if (rows.length === 0) {
    console.log(`${parsed.key} has no worklogs${opts.mine ? ' by you' : ''}.`);
    return;
  }

  console.log(`${parsed.key} worklogs (${rows.length}):`);
  rows.forEach((row) => console.log(formatListRow(row)));
}

function describeWorklog(worklog: JiraWorklog) {
  return {
    id: worklog.id,
    started: worklog.started,
    timeSpent: formatDurationHuman(worklog.timeSpentSeconds),
    timeSpentSeconds: worklog.timeSpentSeconds,
    comment: worklog.comment,
  };
}

function printWorklogSummary(issueKey: string, worklog: JiraWorklog): void {
  const summary = describeWorklog(worklog);
  console.log(`Worklog ${summary.id} on ${issueKey}: ${summary.timeSpent} started ${summary.started}`);
  if (summary.comment) console.log(`  ${snippet(summary.comment, 200)}`);
}

export async function runDeleteWorklog(
  issueKeyArg: string,
  worklogIdArg: string,
  opts: DeleteWorklogOptions
): Promise<void> {
  const worklogId = parseNumericId(worklogIdArg, 'worklog id');
  const { parsed, client, baseUrl } = await openIssueSession(issueKeyArg, opts.org);
  const worklog = await client.getWorklog(parsed.key, worklogId);
  const url = worklogUrl(baseUrl, parsed.key, worklog.id);
  const asJson = shouldOutputJson(opts);

  if (opts.dryRun) {
    if (asJson) {
      printJson({ dryRun: true, issueKey: parsed.key, url, ...describeWorklog(worklog) });
      return;
    }
    console.log('Dry run — would delete:');
    printWorklogSummary(parsed.key, worklog);
    return;
  }

  if (!asJson) printWorklogSummary(parsed.key, worklog);
  const confirmed = await confirmOrAbort(`Delete worklog ${worklog.id} from ${parsed.key}?`, {
    yes: opts.yes,
  });
  if (!confirmed) {
    if (asJson) {
      printJson({ issueKey: parsed.key, id: worklog.id, deleted: false, url });
      return;
    }
    console.log('Aborted — no worklog deleted.');
    return;
  }

  await client.deleteWorklog(parsed.key, worklogId);
  if (asJson) {
    printJson({ issueKey: parsed.key, id: worklog.id, deleted: true, url });
    return;
  }
  console.log(`Deleted worklog ${worklog.id} from ${parsed.key}`);
}

type WorklogChanges = {
  timeSpentSeconds?: number;
  started?: string;
  comment?: string;
};

function toCommentBody(description: string, noWiki?: boolean): string {
  return noWiki ? description : markdownToWiki(description);
}

function parseWorklogChanges(opts: EditWorklogOptions): WorklogChanges {
  const changes: WorklogChanges = {
    timeSpentSeconds: opts.duration === undefined ? undefined : parseDuration(opts.duration),
    started: opts.started === undefined ? undefined : formatStartedForJira(parseDate(opts.started, '--started')),
    comment: opts.description === undefined ? undefined : toCommentBody(opts.description, opts.noWiki),
  };
  if (Object.values(changes).every((value) => value === undefined)) {
    throw new Error('Nothing to change — pass a [duration], --started and/or --description.');
  }
  return changes;
}

function mergePayload(existing: JiraWorklog, changes: WorklogChanges): Partial<WorklogWritePayload> {
  const payload: Partial<WorklogWritePayload> = {
    started: changes.started ?? existing.started,
    timeSpentSeconds: changes.timeSpentSeconds ?? existing.timeSpentSeconds,
  };
  return changes.comment === undefined ? payload : { ...payload, comment: changes.comment };
}

function summarizePayload(id: string, payload: Partial<WorklogWritePayload>) {
  const seconds = payload.timeSpentSeconds ?? 0;
  return {
    id,
    started: payload.started,
    timeSpent: formatDurationHuman(seconds),
    timeSpentSeconds: seconds,
    ...(payload.comment === undefined ? {} : { comment: payload.comment }),
  };
}

function printPayloadSummary(summary: ReturnType<typeof summarizePayload>): void {
  console.log(`  timeSpent: ${summary.timeSpent}`);
  console.log(`  started:   ${summary.started}`);
  if (summary.comment !== undefined) console.log(`  comment:   ${snippet(summary.comment, 200)}`);
}

export async function runEditWorklog(
  issueKeyArg: string,
  worklogIdArg: string,
  opts: EditWorklogOptions
): Promise<void> {
  const worklogId = parseNumericId(worklogIdArg, 'worklog id');
  const changes = parseWorklogChanges(opts);
  const { parsed, client, baseUrl } = await openIssueSession(issueKeyArg, opts.org);
  const existing = await client.getWorklog(parsed.key, worklogId);
  const payload = mergePayload(existing, changes);
  const summary = summarizePayload(existing.id, payload);
  const url = worklogUrl(baseUrl, parsed.key, existing.id);
  const asJson = shouldOutputJson(opts);

  if (opts.dryRun) {
    if (asJson) {
      printJson({ dryRun: true, issueKey: parsed.key, id: existing.id, url, worklog: summary });
      return;
    }
    console.log(`Dry run — would update worklog ${existing.id} on ${parsed.key}:`);
    printPayloadSummary(summary);
    return;
  }

  await client.updateWorklog(parsed.key, worklogId, payload);
  if (asJson) {
    printJson({ issueKey: parsed.key, id: existing.id, updated: true, url, worklog: summary });
    return;
  }
  console.log(`✓ Updated worklog ${existing.id} on ${parsed.key}`);
  printPayloadSummary(summary);
  console.log(`  ${url}`);
}
