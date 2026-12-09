import { select, isCancel, cancel } from '@clack/prompts';
import { findOrgsByProjectKey, listOrgs, readConfig } from '../lib/config.js';

function orgsOwningProject(projectKey: string | undefined): string[] {
  if (!projectKey) return [];
  return findOrgsByProjectKey(projectKey);
}

function noOrgMessage(projectKey: string | undefined, orgs: string[]): string {
  if (orgs.length === 0) return 'No orgs configured. Run `jirallm init` to add one.';
  const listed = `Configured orgs: ${orgs.join(', ')}.`;
  if (!projectKey) return `No --org given and several orgs are configured. ${listed} Pass --org <name>.`;
  return `Project "${projectKey}" not found in any configured org. ${listed} Pass --org <name>, or run \`jirallm init\` to add the project.`;
}

function onlyConfiguredOrg(projectKey: string | undefined): string {
  const orgs = listOrgs();
  if (orgs.length === 1) return orgs[0];
  throw new Error(noOrgMessage(projectKey, orgs));
}

export function resolveOrg(
  parsedOrg: string | undefined,
  flagOrg: string | undefined,
  projectKey?: string
): string {
  if (flagOrg) return flagOrg;
  if (parsedOrg) return parsedOrg;
  const matches = orgsOwningProject(projectKey);
  if (matches.length === 1) return matches[0];
  if (matches.length === 0) return onlyConfiguredOrg(projectKey);
  throw new Error(
    `Project "${projectKey}" exists in multiple orgs (${matches.join(', ')}). Pass --org.`
  );
}

async function pickOrgInteractively(candidates: string[], projectKey: string): Promise<string> {
  const raw = readConfig();
  const choice = await select({
    message: `Multiple orgs have a "${projectKey}" project. Which one?`,
    options: candidates.map((name) => ({
      value: name,
      label: name,
      hint: raw.orgs?.[name]?.base_url,
    })),
  });
  if (isCancel(choice)) {
    cancel('Cancelled.');
    process.exit(0);
  }
  return choice as string;
}

export async function resolveOrgInteractive(
  parsedOrg: string | undefined,
  flagOrg: string | undefined,
  projectKey?: string
): Promise<string> {
  if (flagOrg) return flagOrg;
  if (parsedOrg) return parsedOrg;

  const matches = orgsOwningProject(projectKey);
  if (matches.length === 0) return onlyConfiguredOrg(projectKey);
  if (matches.length === 1) return matches[0];

  if (!process.stdin.isTTY) {
    throw new Error(
      `Project "${projectKey}" exists in multiple orgs (${matches.join(', ')}). ` +
        `Pass --org or use the org/${projectKey}-N syntax.`
    );
  }
  return pickOrgInteractively(matches, projectKey ?? '');
}
