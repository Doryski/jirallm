import { loadProfile } from '../../lib/config.js';
import { JiraClient } from '../../lib/jiraClient.js';
import { issueUrl } from '../../lib/browseUrl.js';
import { normalizeLabel } from '../../lib/suggest.js';
import { resolveOrg } from '../resolveOrg.js';
import { parseIssueKey } from '../issueKey.js';
import { printJson, shouldOutputJson } from '../jsonOutput.js';

export type TransitionOptions = {
  to: string;
  org?: string;
  list?: boolean;
  dryRun?: boolean;
  json?: boolean;
  pick?: string;
};

export function pickTargetStatus(
  positional: string | undefined,
  flag: string | undefined
): string | undefined {
  if (!positional) return flag;
  if (!flag) return positional;
  if (normalizeLabel(positional) === normalizeLabel(flag)) return flag;
  throw new Error(
    `Conflicting target statuses: "${positional}" (positional) and "${flag}" (--to). Pass only one.`
  );
}

async function listTransitions(client: JiraClient, issueKey: string, opts: TransitionOptions) {
  const transitions = await client.getIssueTransitions(issueKey);
  if (shouldOutputJson(opts)) {
    printJson({ issueKey, transitions }, opts);
    return;
  }
  if (transitions.length === 0) {
    console.log(`No transitions available on ${issueKey}.`);
    return;
  }
  console.log(`Available transitions on ${issueKey}:`);
  for (const t of transitions) {
    console.log(`  "${t.name}" → "${t.to.name}" (id=${t.id})`);
  }
}

export async function runTransition(issueKeyArg: string, opts: TransitionOptions): Promise<void> {
  const parsed = parseIssueKey(issueKeyArg);
  const org = resolveOrg(parsed.org, opts.org, parsed.projectKey);
  const profile = await loadProfile({ org, project: parsed.projectKey });
  const client = new JiraClient(profile.config, profile.apiToken);

  if (opts.list) {
    await listTransitions(client, parsed.key, opts);
    return;
  }

  const result = await client.transitionIssue(parsed.key, opts.to, { dryRun: opts.dryRun });
  const url = issueUrl(profile.config.baseUrl, parsed.key);
  if (shouldOutputJson(opts)) {
    printJson({
      issueKey: parsed.key,
      transition: { id: result.id, name: result.name },
      to: result.toName,
      requested: opts.to,
      url,
      ...(opts.dryRun ? { dryRun: true } : {}),
    }, opts);
    return;
  }
  const summary = `${parsed.key} via "${result.name}" → "${result.toName}"`;
  if (opts.dryRun) {
    console.log(`[dry-run] would transition ${summary}`);
    console.log(url);
    return;
  }
  console.log(`✓ transitioned ${summary}`);
  console.log(url);
}
