import { readFileSync } from 'fs';
import { loadProfile } from '../../lib/config.js';
import { JiraClient } from '../../lib/jiraClient.js';
import { markdownToWiki } from '../../lib/markdownToWiki.js';
import { worklogUrl } from '../../lib/browseUrl.js';
import { resolveOrg } from '../resolveOrg.js';
import { readPipedStdin } from '../stdin.js';
import { printJson, shouldOutputJson } from '../jsonOutput.js';
import {
  validateAll,
  formatStartedForJira,
  formatDurationHuman,
  type ValidatedWorklog,
} from '../../lib/worklog.js';

export type WorklogOptions = {
  file?: string;
  org?: string;
  noWiki?: boolean;
  dryRun?: boolean;
  json?: boolean;
  issueKey?: string;
  duration?: string;
};

type Resolved = ValidatedWorklog & { resolvedOrg: string };

const WORKLOG_STDIN_HINT =
  'pass <issue-key> <duration> or --file, or pipe a JSON array of entries (e.g. `cat worklogs.json | jirallm worklog`).';

function readEntries(opts: WorklogOptions): unknown[] {
  if (opts.issueKey && opts.duration) {
    return [{ issueKey: opts.issueKey, duration: opts.duration }];
  }
  const raw = opts.file ? readFileSync(opts.file, 'utf-8') : readPipedStdin(WORKLOG_STDIN_HINT);
  if (!raw.trim()) throw new Error('Empty input.');

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`Invalid JSON: ${(err as Error).message}`, { cause: err });
  }
  if (!Array.isArray(parsed)) {
    throw new Error('Input must be a JSON array of worklog entries.');
  }
  if (parsed.length === 0) {
    throw new Error('No worklog entries provided.');
  }
  return parsed;
}

export async function runWorklog(opts: WorklogOptions): Promise<void> {
  const json = shouldOutputJson(opts);
  const parsed = readEntries(opts);

  if (!json) {
    console.log(`Validating ${parsed.length} worklog entr${parsed.length === 1 ? 'y' : 'ies'}...`);
  }
  const { valid, errors } = validateAll(parsed);

  const resolved: Resolved[] = [];
  for (const v of valid) {
    try {
      const org = resolveOrg(v.org, opts.org, v.projectKey);
      resolved.push({ ...v, resolvedOrg: org });
    } catch (err) {
      errors.push({ index: v.index, message: (err as Error).message });
    }
  }

  if (errors.length > 0) {
    if (json) {
      printJson({ ok: false, errors: errors.sort((a, b) => a.index - b.index) });
    } else {
      console.error(`Validation failed for ${errors.length} entr${errors.length === 1 ? 'y' : 'ies'}:`);
      for (const e of errors.sort((a, b) => a.index - b.index)) {
        console.error(`  [${e.index}] ${e.message}`);
      }
    }
    throw new Error('Aborting — fix validation errors and retry.');
  }

  if (!json) {
    console.log(`  ✓ ${resolved.length}/${parsed.length} valid`);
    console.log('');
    console.log(`Posting ${resolved.length} worklog(s)...`);
  }

  type OrgSession = { client: JiraClient; baseUrl: string };
  const sessionCache = new Map<string, OrgSession>();
  const getSession = async (org: string, projectKey: string): Promise<OrgSession> => {
    const cached = sessionCache.get(org);
    if (cached) return cached;
    const profile = await loadProfile({ org, project: projectKey });
    const session = {
      client: new JiraClient(profile.config, profile.apiToken),
      baseUrl: profile.config.baseUrl,
    };
    sessionCache.set(org, session);
    return session;
  };

  type JsonEntry = {
    index: number;
    org: string;
    issueKey: string;
    durationSeconds: number;
    started: string;
    comment?: string;
    ok?: boolean;
    id?: string;
    url?: string;
    error?: string;
  };
  const jsonEntries: JsonEntry[] = [];
  let okCount = 0;
  let failCount = 0;

  for (const entry of resolved.sort((a, b) => a.index - b.index)) {
    const started = formatStartedForJira(entry.started);
    const commentBody = entry.description
      ? opts.noWiki
        ? entry.description
        : markdownToWiki(entry.description)
      : undefined;
    const human = formatDurationHuman(entry.durationSeconds);
    const base: JsonEntry = {
      index: entry.index,
      org: entry.resolvedOrg,
      issueKey: entry.issueKey,
      durationSeconds: entry.durationSeconds,
      started,
      comment: commentBody,
    };

    if (opts.dryRun) {
      jsonEntries.push(base);
      if (!json) {
        console.log(
          `  • [${entry.index}] ${entry.resolvedOrg}/${entry.issueKey}  ${human}  started=${started}` +
            (commentBody ? `  comment="${commentBody.slice(0, 60).replace(/\n/g, ' ')}${commentBody.length > 60 ? '…' : ''}"` : '')
        );
      }
      continue;
    }

    try {
      const { client, baseUrl } = await getSession(entry.resolvedOrg, entry.projectKey);
      const res = await client.addWorklog(entry.issueKey, {
        started,
        timeSpentSeconds: entry.durationSeconds,
        comment: commentBody,
        visibility: entry.visibility,
      });
      const url = worklogUrl(baseUrl, entry.issueKey, res.id);
      okCount++;
      jsonEntries.push({ ...base, ok: true, id: res.id, url });
      if (!json) {
        console.log(`  ✓ [${entry.index}] ${entry.issueKey}  ${human}  (id=${res.id})`);
        console.log(`    ${url}`);
      }
    } catch (err) {
      const message = (err as Error).message;
      failCount++;
      jsonEntries.push({ ...base, ok: false, error: message });
      if (!json) console.log(`  ✗ [${entry.index}] ${entry.issueKey}  ${human}  failed: ${message.split('\n')[0]}`);
    }
  }

  if (opts.dryRun) {
    if (json) {
      printJson({ ok: true, dryRun: true, worklogs: jsonEntries });
    } else {
      console.log('');
      console.log('(dry-run — no worklogs posted)');
    }
    return;
  }

  if (json) {
    printJson({
      ok: failCount === 0,
      dryRun: false,
      worklogs: jsonEntries,
      summary: { posted: okCount, failed: failCount },
    });
  } else {
    console.log('');
    console.log(`Summary: ${okCount} posted, ${failCount} failed.`);
  }
  if (failCount > 0) {
    process.exitCode = 1;
  }
}
