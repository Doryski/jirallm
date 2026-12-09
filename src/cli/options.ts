import { Option, type Command } from 'commander';

export const OPTION_SPECS = {
  org: { flags: '-o, --org <name>', description: 'Organization name' },
  project: { flags: '-P, --project <key>', description: 'Project key' },
  json: { flags: '--json', description: 'Output JSON instead of human-readable' },
  jsonErrorsOnly: {
    flags: '--json',
    description: 'Accepted on every command; here it only formats errors as JSON',
  },
  pick: {
    flags: '--pick <paths>',
    description:
      'Print only these comma-separated paths (e.g. key,fields.labels,issues[].key); one string value prints raw. Implies JSON',
  },
  yes: { flags: '-y, --yes', description: 'Skip confirmation prompt' },
  dryRun: { flags: '--dry-run', description: 'Show what would happen without calling Jira' },
  raw: { flags: '--raw', description: 'Output the raw Jira objects instead of the slim JSON shape' },
  keepAttachments: {
    flags: '--keep-attachments',
    description:
      'Keep attachments that were embedded in the replaced/removed content even when nothing references them any more',
  },
} as const;

type OptionName = keyof typeof OPTION_SPECS;
type DescriptionConfig = { description?: string };
type OrgOptionConfig = DescriptionConfig & { required?: boolean };
type JsonOptionConfig = { pick?: boolean };
type JsonDescriptionConfig = { errorsOnly?: boolean };

function buildOption(name: OptionName, { description }: DescriptionConfig = {}) {
  const spec = OPTION_SPECS[name];
  return new Option(spec.flags, description ?? spec.description);
}

export function orgOption({ required = false, description }: OrgOptionConfig = {}) {
  return buildOption('org', { description }).makeOptionMandatory(required);
}

export function projectOption(config: DescriptionConfig = {}) {
  return buildOption('project', config);
}

export function jsonOption({ errorsOnly = false }: JsonDescriptionConfig = {}) {
  return buildOption(errorsOnly ? 'jsonErrorsOnly' : 'json');
}

export function pickOption() {
  return buildOption('pick');
}

export function yesOption(config: DescriptionConfig = {}) {
  return buildOption('yes', config);
}

export function dryRunOption(config: DescriptionConfig = {}) {
  return buildOption('dryRun', config);
}

export function rawOption(config: DescriptionConfig = {}) {
  return buildOption('raw', config);
}

export function keepAttachmentsOption(config: DescriptionConfig = {}) {
  return buildOption('keepAttachments', config);
}

export function addOrgOption(cmd: Command, config: OrgOptionConfig = {}) {
  return cmd.addOption(orgOption(config));
}

export function addProjectOption(cmd: Command, config: DescriptionConfig = {}) {
  return cmd.addOption(projectOption(config));
}

export function addJsonOption(cmd: Command, { pick = false }: JsonOptionConfig = {}) {
  const withJson = cmd.addOption(jsonOption());
  return pick ? withJson.addOption(pickOption()) : withJson;
}

export function addYesOption(cmd: Command, config: DescriptionConfig = {}) {
  return cmd.addOption(yesOption(config));
}

export function addDryRunOption(cmd: Command, config: DescriptionConfig = {}) {
  return cmd.addOption(dryRunOption(config));
}
