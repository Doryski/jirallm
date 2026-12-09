import { loadOrgProfile } from '../../lib/config.js';
import { JiraClient } from '../../lib/jiraClient.js';
import { resolveOrg } from '../resolveOrg.js';
import { printJson, shouldOutputJson } from '../jsonOutput.js';

export type MeOptions = {
  org?: string;
  json?: boolean;
  pick?: string;
};

export async function runMe(opts: MeOptions): Promise<void> {
  const profile = await loadOrgProfile({ org: resolveOrg(undefined, opts.org) });
  const client = new JiraClient(profile.config, profile.apiToken);
  const user = await client.getCurrentUser();

  if (shouldOutputJson(opts)) {
    printJson(user, opts);
    return;
  }
  console.log(`Display name: ${user.displayName}`);
  console.log(`Account ID:   ${user.accountId}`);
  if (user.emailAddress) console.log(`Email:        ${user.emailAddress}`);
}
