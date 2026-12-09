#!/usr/bin/env node
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { realpathSync } from 'node:fs';
import { Command, InvalidArgumentError, Option } from 'commander';
import updateNotifier from 'update-notifier';
import { JiraExporter } from '../lib/exporter.js';
import { listOrgs, loadProfile } from '../lib/config.js';
import { resolveOrgInteractive } from './resolveOrg.js';
import { parseIssueKeyArgs } from './issueKey.js';
import {
  DEFAULT_IMAGE_LAYOUT,
  DEFAULT_IMAGE_WIDTH,
  IMAGE_LAYOUTS,
} from '../lib/adfMedia.js';
import { DEFAULT_DESCRIPTION_FORMAT, DESCRIPTION_FORMATS } from '../lib/descriptionFormat.js';
import { exitOnError } from './errors.js';
import { runInit } from './commands/init.js';
import { runAuthSet, runAuthRm, runAuthList, runAuthStatus } from './commands/auth.js';
import { runOrgsList, runOrgsRemove, runProjectRemove } from './commands/orgs.js';
import { runDoctor } from './commands/doctor.js';
import { runSetup } from './commands/setup.js';
import {
  runComment,
  runCommentList,
  runDeleteComment,
  runEditComment,
} from './commands/comment.js';
import { runBoardIssues } from './commands/board.js';
import { pickTargetStatus, runTransition } from './commands/transition.js';
import { RootCommand } from './unknownCommand.js';
import { runWorklog } from './commands/worklog.js';
import { runDeleteWorklog, runEditWorklog, runWorklogList } from './commands/worklogManage.js';
import { runSearch } from './commands/search.js';
import { runProjects } from './commands/projects.js';
import { runBoards } from './commands/boards.js';
import { runSprints } from './commands/sprints.js';
import { runIssueTypes } from './commands/issuetypes.js';
import { runComponents } from './commands/components.js';
import { runProjectMeta } from './commands/projectMeta.js';
import { runVersions } from './commands/versions.js';
import { runFields } from './commands/fields.js';
import { runLinkTypes } from './commands/linktypes.js';
import { runMe } from './commands/me.js';
import { runUsers } from './commands/users.js';
import { runFetch } from './commands/fetch.js';
import { runCreate } from './commands/create.js';
import { runEdit } from './commands/edit.js';
import { runAssign } from './commands/assign.js';
import { runLink, runLinkRemove } from './commands/link.js';
import { runAttach, runAttachRemove } from './commands/attach.js';
import { runWatchers } from './commands/watchers.js';
import { runUpgrade } from './commands/upgrade.js';
import {
  deriveSelectorMode,
  findUnknownFieldNames,
  formatUnknownFieldNamesError,
  parseFieldsFlag,
  resolveFieldSet,
} from '../lib/exportFields.js';
import type { CustomFieldDefs, FieldSelector } from '../lib/exportFields.js';
import { assertSecureBaseUrl, isSameOrigin } from '../lib/baseUrl.js';
import { VIDEO_FRAME_LIMITS, integerInRangeProblem, type IntegerRange } from '../lib/configSchema.js';
import { readTokenFromStdin } from './stdin.js';
import {
  dryRunOption,
  jsonOption,
  keepAttachmentsOption,
  orgOption,
  pickOption,
  projectOption,
  rawOption,
  yesOption,
} from './options.js';

type ExportFlags = {
  org?: string;
  project?: string;
  outputDir?: string;
  baseUrl?: string;
  userEmail?: string;
  apiToken?: string;
  tokenStdin?: boolean;
  videoFrames: boolean;
  fps?: number;
  maxFrames?: number;
  includeSubtasks?: boolean;
  includeParent?: boolean;
  fields?: string;
  dryRun?: boolean;
  withHistory?: boolean;
  withWorklog?: boolean;
  json?: boolean;
};

/** Drops repeated issue keys case-insensitively, keeping each key's first spelling and position. */
export function dedupeIssueKeys(keys: string[]): string[] {
  const seen = new Set<string>();
  return keys.filter((key) => {
    const normalized = key.toLowerCase();
    if (seen.has(normalized)) return false;
    seen.add(normalized);
    return true;
  });
}

async function resolveOrgAndKeys(
  rawArgs: string[],
  flags: ExportFlags
): Promise<{ org: string; projectKey: string; keys: string[] }> {
  const parsed = parseIssueKeyArgs(rawArgs);
  const keys = dedupeIssueKeys(parsed.keys);

  if (flags.org && parsed.org && flags.org !== parsed.org) {
    throw new Error(
      `--org "${flags.org}" conflicts with the org/ prefix "${parsed.org}/" in the issue keys.`
    );
  }

  const projectKey = flags.project ?? parsed.projectKey;
  const org = await resolveOrgInteractive(parsed.org, flags.org, parsed.projectKey);
  return { org, projectKey, keys };
}

function isAdjustmentSelector(selector: FieldSelector): boolean {
  return selector.mode === 'merge' && !selector.preset;
}

function mergeFieldSelectors(base: FieldSelector, adjustments: FieldSelector): FieldSelector {
  const include = adjustments.include ?? [];
  const exclude = adjustments.exclude ?? [];
  const baseInclude = base.preset ? [] : base.include ?? [];
  const baseExclude = (base.exclude ?? []).filter((name) => !include.includes(name));
  const keepsBaseAsExactSet =
    !base.preset && baseInclude.length > 0 && deriveSelectorMode(base) === 'replace';
  return {
    preset: base.preset,
    include: [...new Set([...baseInclude, ...include])],
    exclude: [...new Set([...baseExclude, ...exclude])],
    mode: keepsBaseAsExactSet ? 'replace' : 'merge',
  };
}

function reportUnknownFieldNames(
  names: string[],
  customFieldDefs: CustomFieldDefs,
  fatal: boolean
): void {
  if (names.length === 0) return;
  const message = formatUnknownFieldNamesError(names, customFieldDefs);
  if (!fatal) {
    console.warn(`Warning: ${message}`);
    return;
  }
  console.error(message);
  process.exit(1);
}

const DEFAULT_EXPORT_FPS = 5;
const DEFAULT_EXPORT_MAX_FRAMES = 10;
const EXPORT_TOKEN_EXAMPLE = '`pbpaste | jirallm PROJ-123 --token-stdin`';
const API_TOKEN_REMOVED_MESSAGE = `--api-token was removed: a token on the command line leaks into shell history and process listings. Pipe it instead with --token-stdin, e.g. ${EXPORT_TOKEN_EXAMPLE}.`;

function integerInRange(range: IntegerRange) {
  return (raw: string): number => {
    const problem = integerInRangeProblem(raw, range);
    if (problem) throw new InvalidArgumentError(`${problem}.`);
    return Number(raw.trim());
  };
}

function readExplicitToken(flags: ExportFlags): string | undefined {
  if (!flags.tokenStdin) return undefined;
  return readTokenFromStdin({ example: EXPORT_TOKEN_EXAMPLE, fallback: 'use the stored token' });
}

function assertBaseUrlOverrideAllowed(
  override: string | undefined,
  configured: string,
  org: string | undefined,
  tokenFromStdin: boolean
): void {
  if (!override || tokenFromStdin || isSameOrigin(override, configured)) return;
  throw new Error(
    `--base-url ${override} does not match the base URL configured for org "${org}" (${configured}). ` +
      'Refusing to send the stored API token to a different host — pipe a token for that host with --token-stdin, or drop --base-url.'
  );
}

async function runExport(rawArgs: string[], flags: ExportFlags, program: Command): Promise<void> {
  if (flags.apiToken !== undefined) {
    console.error(API_TOKEN_REMOVED_MESSAGE);
    process.exit(1);
  }

  if (rawArgs.length === 0) {
    if (listOrgs().length > 0) {
      program.outputHelp();
      process.exit(0);
    }
    await runInit();
    process.exit(0);
  }

  let baseUrl = flags.baseUrl;
  let userEmail = flags.userEmail;
  let projectKey = flags.project;
  let outputDir = flags.outputDir ?? './jira-export';
  let includeSubtasks = flags.includeSubtasks ?? false;
  const includeParent = flags.includeParent ?? false;
  let videoEnabled = flags.videoFrames;
  let fps = flags.fps ?? DEFAULT_EXPORT_FPS;
  let maxFrames = flags.maxFrames ?? DEFAULT_EXPORT_MAX_FRAMES;
  const flagSelector = flags.fields ? parseFieldsFlag(flags.fields) : undefined;
  let fieldSelector = flagSelector;
  let customFieldDefs: CustomFieldDefs | undefined;

  let keys: string[];
  let org: string | undefined = flags.org;

  try {
    const resolved = await resolveOrgAndKeys(rawArgs, flags);
    org = resolved.org;
    projectKey = resolved.projectKey;
    keys = resolved.keys;
  } catch (err) {
    console.error((err as Error).message);
    process.exit(1);
  }

  let apiToken: string | undefined;
  try {
    if (baseUrl !== undefined) assertSecureBaseUrl(baseUrl);
    apiToken = readExplicitToken(flags);
  } catch (err) {
    exitOnError(err);
  }
  const tokenFromStdin = apiToken !== undefined;

  if (!(baseUrl && userEmail && apiToken)) {
    try {
      const resolved = await loadProfile({ org, project: projectKey });
      assertBaseUrlOverrideAllowed(baseUrl, resolved.config.baseUrl, org, tokenFromStdin);
      baseUrl = baseUrl ?? resolved.config.baseUrl;
      userEmail = userEmail ?? resolved.config.userEmail;
      projectKey = projectKey ?? resolved.project.key;
      apiToken = apiToken ?? resolved.apiToken;
      if (!flags.outputDir && resolved.project.outputDir) {
        outputDir = resolved.project.outputDir;
      }
      if (flags.includeSubtasks === undefined && resolved.org.includeSubtasks !== undefined) {
        includeSubtasks = resolved.org.includeSubtasks;
      }
      if (resolved.org.export) {
        const configSelector = resolved.org.export.fieldSelector;
        if (configSelector && !flagSelector) {
          fieldSelector = configSelector;
        }
        if (configSelector && flagSelector && isAdjustmentSelector(flagSelector)) {
          fieldSelector = mergeFieldSelectors(configSelector, flagSelector);
        }
        if (resolved.org.export.customFieldDefs) {
          customFieldDefs = resolved.org.export.customFieldDefs;
        }
      }
      if (resolved.org.videoFrames) {
        if (resolved.org.videoFrames.enabled === false && flags.videoFrames !== false) {
          videoEnabled = false;
        }
        if (flags.fps === undefined && resolved.org.videoFrames.fps !== undefined) {
          fps = resolved.org.videoFrames.fps;
        }
        if (flags.maxFrames === undefined && resolved.org.videoFrames.maxFrames !== undefined) {
          maxFrames = resolved.org.videoFrames.maxFrames;
        }
      }
    } catch (err) {
      console.error((err as Error).message);
      process.exit(1);
    }
  }

  const fieldDefs = customFieldDefs ?? {};
  const unknownFromFlag = findUnknownFieldNames(flagSelector, fieldDefs);
  const unknownFromConfig = findUnknownFieldNames(fieldSelector, fieldDefs).filter(
    (name) => !unknownFromFlag.includes(name)
  );
  reportUnknownFieldNames(unknownFromFlag, fieldDefs, true);
  reportUnknownFieldNames(unknownFromConfig, fieldDefs, false);

  if (flags.dryRun) {
    const resolved = resolveFieldSet(fieldSelector, customFieldDefs ?? {});
    console.log('Dry run — no Jira calls or file writes will be performed.');
    console.log(`Org:           ${org}`);
    console.log(`Project:       ${projectKey}`);
    console.log(`Base URL:      ${baseUrl}`);
    console.log(`Output dir:    ${outputDir}`);
    console.log(`Include subtasks: ${includeSubtasks}`);
    console.log(`Include parent:   ${includeParent}`);
    console.log(`With history:  ${flags.withHistory ?? false}`);
    console.log(`With worklog:  ${flags.withWorklog ?? false}`);
    console.log(
      `Video frames:  ${videoEnabled ? `enabled (fps=${fps}, maxFrames=${maxFrames})` : 'disabled'}`
    );
    console.log(`Issues (${keys.length}): ${keys.join(', ')}`);
    console.log(`Field preset:  ${fieldSelector?.preset ?? '(default)'}`);
    if (fieldSelector?.include?.length) console.log(`  include:     ${fieldSelector.include.join(', ')}`);
    if (fieldSelector?.exclude?.length) console.log(`  exclude:     ${fieldSelector.exclude.join(', ')}`);
    console.log(`Frontmatter fields: ${resolved.friendlyKeys.join(', ')}`);
    console.log(`Jira fields requested: ${resolved.jiraFieldIds.join(', ')}`);
    if (customFieldDefs && Object.keys(customFieldDefs).length > 0) {
      console.log(`Custom fields: ${Object.keys(customFieldDefs).join(', ')}`);
    }
    return;
  }

  const exporter = new JiraExporter(
    { baseUrl: baseUrl!, projectKey: projectKey!, userEmail: userEmail! },
    apiToken!
  );

  const parentsSuffix = includeParent ? ' (plus parents)' : '';
  console.log(`Exporting ${keys.length} issue(s)${parentsSuffix} to ${outputDir}...`);

  const result = await exporter.exportIssues(keys, {
    outputDir,
    includeSubtasks,
    includeParent,
    fieldSelector,
    customFieldDefs,
    videoFrames: { enabled: videoEnabled, fps, maxFrames },
    withHistory: flags.withHistory,
    withWorklog: flags.withWorklog,
  });

  type Item = (typeof result.imported)[number];
  const printItem = (item: Item) => {
    console.log(`    - ${item.key}: ${item.path}`);
    if (item.attachmentCount > 0) {
      console.log(`        attachments: ${item.attachmentCount}`);
    }
  };

  console.log('\nExport summary:');
  if (result.imported.length > 0) {
    console.log(`  Imported (${result.imported.length}):`);
    for (const item of result.imported) printItem(item);
  }
  if (result.updated.length > 0) {
    console.log(`  Updated (${result.updated.length}):`);
    for (const item of result.updated) printItem(item);
  }
  if (result.failed.length > 0) {
    console.log(`  Failed (${result.failed.length}):`);
    for (const { key, error } of result.failed) console.log(`    - ${key}: ${error}`);
    process.exit(1);
  }
}

export function buildProgram(): Command {
const program = new RootCommand();
program.enablePositionalOptions();

const pkg = createRequire(import.meta.url)('../../package.json') as {
  name: string;
  description: string;
  version: string;
};

program.name(pkg.name).description(pkg.description).version(pkg.version);

const notifier = updateNotifier({ pkg, updateCheckInterval: 1000 * 60 * 60 * 24 });
if (!process.argv.includes('--json')) {
  notifier.notify({
    defer: true,
    isGlobal: true,
    message: `Update available {currentVersion} → {latestVersion}\nRun \`${pkg.name} upgrade\` to update.`,
  });
}

function exportOptions(): Option[] {
  return [
    orgOption({ description: 'Organization name from config (auto-resolved from issue prefix if unique)' }),
    projectOption({ description: 'Project key override' }),
    new Option('--output-dir <path>', 'Output directory (default: ./jira-export)'),
    new Option(
      '--base-url <url>',
      "Jira base URL (overrides config; https only). A host other than the org's configured one requires --token-stdin"
    ),
    new Option('--user-email <email>', 'Jira user email (overrides config)'),
    new Option(
      '--token-stdin',
      'Read the API token from piped stdin instead of the keychain — a switch that takes no value (e.g. `pbpaste | jirallm PROJ-123 --token-stdin`)'
    ),
    new Option('--api-token <token>').hideHelp(),
    new Option('--no-video-frames', 'Disable video frame extraction'),
    new Option(
      '--fps <n>',
      `Frame extraction FPS (${VIDEO_FRAME_LIMITS.fps.min}-${VIDEO_FRAME_LIMITS.fps.max}, default ${DEFAULT_EXPORT_FPS})`
    ).argParser(integerInRange(VIDEO_FRAME_LIMITS.fps)),
    new Option(
      '--max-frames <n>',
      `Max frames kept per video (${VIDEO_FRAME_LIMITS.maxFrames.min}-${VIDEO_FRAME_LIMITS.maxFrames.max}, default ${DEFAULT_EXPORT_MAX_FRAMES})`
    ).argParser(integerInRange(VIDEO_FRAME_LIMITS.maxFrames)),
    new Option('--include-subtasks', 'Fetch subtask metadata (may already be enabled via org config).'),
    new Option(
      '--include-parent',
      'Also export the parent issue as its own bundle, walking the whole ancestor chain (without this, the parent only appears as a `parent:` frontmatter line).'
    ),
    new Option(
      '--fields <list>',
      'Comma-separated friendly field names to include in frontmatter. Use +name to add a field to the current set and -name to remove one, or "all" | "default" | "minimal". Unrecognised names are an error.'
    ),
    new Option('--with-history', 'Include full field-change history (not just status changes)'),
    new Option('--with-worklog', 'Include worklogs'),
    dryRunOption({ description: 'Resolve config & print plan without calling Jira or writing files' }),
    jsonOption({ errorsOnly: true }),
  ];
}

function addExportOptions(cmd: Command, { hidden = false } = {}): Command {
  return exportOptions().reduce(
    (target, option) => target.addOption(hidden ? option.hideHelp() : option),
    cmd
  );
}

addExportOptions(
  program.argument('[issue-keys...]', 'Jira issue keys to export, e.g. PROJ-123 or acme/PROJ-123'),
  { hidden: true }
)
  .action(async (keys: string[], flags: ExportFlags) => {
    await runExport(keys, flags, program);
  })
  .addHelpText(
    'after',
    `
Org: from an acme/ prefix, -o, the issue/project key, or the only configured org.
Read output is JSON when piped. Flags go AFTER the command name.
--pick a,b.c,items[].key prints only those fields (one string prints raw).

Examples:
  $ jirallm PROJ-123                  # export; see \`jirallm export --help\`
  $ jirallm fetch PROJ-123 --pick url
  $ jirallm search 'statusCategory != Done' -P PROJ --pick issues[].key
  $ jirallm transition PROJ-123 "In Review"
  $ jirallm comment PROJ-123 --file ./note.md
  $ jirallm create -P PROJ -t Task -s "Title" -d "Body"
  $ jirallm project:meta PROJ -t Bug
  $ jirallm comment:ls PROJ-123 --pick comments[].id

Run \`jirallm <command> --help\` for command options.
`
  );

addExportOptions(program.command('export [issue-keys...]'))
  .summary('Export issues as bundles')
  .description('Export issues as LLM-ready context bundles (same as the default command).')
  .action(async (keys: string[], flags: ExportFlags) => {
    await runExport(keys, flags, program);
  })
  .addHelpText(
    'after',
    `
Examples:
  $ jirallm export PROJ-123                   # org auto-resolved from the PROJ prefix
  $ jirallm export acme/PROJ-123              # disambiguate when several orgs have PROJ
  $ jirallm export PROJ-123 PROJ-124 --output-dir ./context
  $ jirallm export PROJ-123 --fps 2 --max-frames 6
  $ jirallm export PROJ-123 --no-video-frames --include-parent
  $ pbpaste | jirallm export PROJ-123 --token-stdin
`
  );

program
  .command('init')
  .summary('Set up an org and token')
  .description('Interactive setup wizard — creates an org or adds a project, and stores the API token in your OS keychain')
  .option('--org <name>', 'Organization name (skips the wizard)')
  .option('--base-url <url>', 'Jira base URL (skips the wizard)')
  .option('--email <email>', 'Jira user email (skips the wizard; prompted for in a terminal when omitted)')
  .option('--project <key>', 'Project key (skips the wizard)')
  .option(
    '--token-stdin',
    'Read the API token from piped stdin — a switch that takes no value (e.g. `pbpaste | jirallm init … --token-stdin`). Without it, the token comes from JIRALLM_API_TOKEN or a masked prompt in a terminal'
  )
  .addOption(yesOption({ description: 'Skip confirmation prompts (skips the wizard)' }))
  .addOption(jsonOption({ errorsOnly: true }))
  .action(
    async (opts: {
      org?: string;
      baseUrl?: string;
      email?: string;
      project?: string;
      tokenStdin?: boolean;
      yes?: boolean;
    }) => {
      await runInit(opts);
    }
  )
  .addHelpText(
    'after',
    `
A token stored in your OS keychain is preferred. As a fallback, the API token may be
supplied via the JIRALLM_API_TOKEN environment variable (or JIRALLM_API_TOKEN_<ORG>
for a specific org) when no keychain token is stored.

Examples:
  $ jirallm init
  $ jirallm init --org acme --base-url https://acme.atlassian.net --email me@acme.com --project PROJ
  $ pbpaste | jirallm init --org acme --base-url https://acme.atlassian.net --email me@acme.com --project PROJ --token-stdin --yes
`
  );

const auth = program.command('auth').summary('Manage API tokens').description('Manage stored API tokens (per organization)');
auth
  .command('set')
  .description('Store/replace the API token for an organization')
  .addOption(orgOption({ required: true }))
  .addOption(jsonOption({ errorsOnly: true }))
  .action(async (opts: { org: string }) => {
    await runAuthSet(opts.org);
  });
auth
  .command('rm')
  .description('Remove the stored API token for an organization')
  .addOption(orgOption({ required: true }))
  .addOption(yesOption())
  .addOption(jsonOption({ errorsOnly: true }))
  .action(async (opts: { org: string; yes?: boolean }) => {
    await runAuthRm(opts.org, { yes: opts.yes });
  });
auth
  .command('list')
  .description('List all orgs and the resolved state of their API tokens')
  .addOption(jsonOption())
  .action(async (opts: { json?: boolean }) => {
    await runAuthList(opts);
  });
auth
  .command('status')
  .description('Show whether a token is resolvable for an org (exits non-zero if missing)')
  .addOption(orgOption({ required: true }))
  .addOption(jsonOption({ errorsOnly: true }))
  .action(async (opts: { org: string }) => {
    await runAuthStatus(opts.org);
  });
auth.addHelpText(
  'after',
  `
Tokens are stored in your OS keychain. As a fallback, an API token may be supplied via
the JIRALLM_API_TOKEN environment variable (or JIRALLM_API_TOKEN_<ORG> for a specific
org) when no keychain token is stored; \`auth status\`/\`auth list\` report which source is used.

Examples:
  $ jirallm auth list
  $ jirallm auth status --org acme
  $ jirallm auth set --org acme
  $ jirallm auth rm --org acme --yes
`
);

const orgs = program.command('orgs').summary('List or remove orgs').description('Inspect or modify organizations and their projects');
orgs
  .command('list', { isDefault: true })
  .description('List all configured organizations and projects')
  .addOption(jsonOption())
  .addOption(pickOption())
  .action(async (opts: { json?: boolean; pick?: string }) => {
    await runOrgsList(opts);
  });
orgs
  .command('rm [org]')
  .description('Remove an organization (and its keychain token) along with all its projects')
  .addOption(orgOption({ description: 'Organization name (alias for the positional)' }))
  .addOption(dryRunOption({ description: 'Show what would be removed without changing config' }))
  .addOption(yesOption())
  .addOption(jsonOption({ errorsOnly: true }))
  .action(async (orgArg: string | undefined, opts: { org?: string; dryRun?: boolean; yes?: boolean }) => {
    const org = orgArg ?? opts.org;
    if (!org) throw new Error('Organization name is required (positional or --org).');
    await runOrgsRemove(org, { yes: opts.yes, dryRun: opts.dryRun });
  });
const orgProject = orgs.command('project').description('Manage projects within an organization');
orgProject
  .command('rm')
  .description('Remove a project from an organization')
  .addOption(orgOption({ description: 'Organization name (auto-resolved from the project key if unique)' }))
  .addOption(projectOption())
  .addOption(new Option('-k, --key <key>', 'Project key (alias for --project)').hideHelp())
  .addOption(yesOption())
  .addOption(jsonOption({ errorsOnly: true }))
  .action(async (opts: { org?: string; project?: string; key?: string; yes?: boolean }) => {
    const projectKey = opts.project ?? opts.key;
    if (!projectKey) throw new Error('Project key is required (-P/--project).');
    await runProjectRemove(opts.org, projectKey, { yes: opts.yes });
  });
orgs.addHelpText(
  'after',
  `
Examples:
  $ jirallm orgs                 # same as \`orgs list\`
  $ jirallm orgs rm acme
  $ jirallm orgs rm --org acme --dry-run
  $ jirallm orgs project rm -P PROJ
  $ jirallm orgs project rm --org acme -P PROJ
`
);

program
  .command('doctor')
  .summary('Check setup and access')
  .description('Check that everything jirallm needs is installed and reachable')
  .addOption(orgOption({ description: 'Organization to use for the Jira reachability check' }))
  .addOption(projectOption({ description: 'Project key to use for the Jira reachability check' }))
  .option('--strict', 'Exit non-zero on warnings as well as failures')
  .addOption(jsonOption())
  .action(async (opts: { org?: string; project?: string; strict?: boolean; json?: boolean }) => {
    await runDoctor({ org: opts.org, project: opts.project, strict: opts.strict, json: opts.json });
  })
  .addHelpText('after', '\nExamples:\n  $ jirallm doctor --org acme\n  $ jirallm doctor --org acme --strict --json\n');

program
  .command('setup')
  .summary('Install ffmpeg')
  .description('Install missing system dependencies (currently: ffmpeg) with cascading consent')
  .option('--bundled', 'Install ffmpeg-static globally instead of system ffmpeg')
  .addOption(yesOption({ description: 'Auto-confirm package-manager install (does NOT auto-confirm Homebrew install)' }))
  .option('--allow-brew', 'Also auto-confirm the Homebrew install step')
  .addOption(dryRunOption({ description: 'Show what would be installed without running any installer' }))
  .addOption(jsonOption({ errorsOnly: true }))
  .action(async (opts: { bundled?: boolean; yes?: boolean; allowBrew?: boolean; dryRun?: boolean }) => {
    await runSetup({ bundled: opts.bundled, yes: opts.yes, allowBrew: opts.allowBrew, dryRun: opts.dryRun });
  })
  .addHelpText(
    'after',
    `
Examples:
  $ jirallm setup
  $ jirallm setup --yes
  $ jirallm setup --bundled
  $ jirallm setup --yes --allow-brew
  $ jirallm setup --dry-run
`
  );

program
  .command('upgrade')
  .summary('Upgrade jirallm')
  .description('Upgrade jirallm to the latest version (auto-detects npm/pnpm/yarn/Homebrew)')
  .addOption(yesOption())
  .option('--check', 'Print whether an update is available without installing (exits non-zero if outdated)')
  .addOption(jsonOption())
  .action(async (opts: { yes?: boolean; check?: boolean; json?: boolean }) => {
    try {
      await runUpgrade(opts);
    } catch (err) {
      exitOnError(err);
    }
  })
  .addHelpText(
    'after',
    `
Examples:
  $ jirallm upgrade
  $ jirallm upgrade --yes
  $ jirallm upgrade --check
`
  );

addImageOptions(
  program
  .command('comment <issue-key>')
  .summary('Post a comment')
  .description('Post a (possibly multi-part) comment on a Jira issue. Markdown converted to Jira wiki by default.')
  .option('-f, --file <path>', 'Read comment body from a file')
  .option('-t, --text <text>', 'Inline comment text (alternative to --file / stdin)')
  .addOption(orgOption())
  .option('--max-chars <n>', 'Max chars per comment chunk (default 25000)')
  .option('--no-wiki', 'Skip markdown→wiki conversion (post body as-is)')
  .option('--reply-to <commentId>', 'Post as reply to an existing comment (threaded)')
  .option('--no-thread', 'When posting multiple chunks, do not chain them as replies')
  .option(
    '--attach <files...>',
    'Upload files and embed them at the end of the comment (images as thumbnails — use --attach-images for full-size images)'
  )
  .addOption(dryRunOption({ description: 'Show what would be posted without calling Jira' }))
  .addOption(jsonOption())
)
  .action(
    async (
      issueKey: string,
      opts: {
        file?: string;
        text?: string;
        org?: string;
        maxChars?: string;
        wiki?: boolean;
        thread?: boolean;
        replyTo?: string;
        attach?: string[];
        attachImages?: string[]; attachMedia?: string[];
        imageLayout?: string;
        imageWidth?: string;
        dryRun?: boolean;
        json?: boolean;
      }
    ) => {
      try {
        await runComment(issueKey, {
          file: opts.file,
          text: opts.text,
          org: opts.org,
          maxChars: opts.maxChars,
          noWiki: opts.wiki === false,
          noThread: opts.thread === false,
          replyTo: opts.replyTo,
          attach: opts.attach,
          attachImages: opts.attachImages,
          attachMedia: opts.attachMedia,
          imageLayout: opts.imageLayout,
          imageWidth: opts.imageWidth,
          dryRun: opts.dryRun,
          json: opts.json,
        });
      } catch (err) {
        exitOnError(err);
      }
    }
  )
  .addHelpText(
    'after',
    `
Examples:
  $ jirallm comment PROJ-123 --file ./summary.md
  $ jirallm comment PROJ-123 -t "Quick note"
  $ cat summary.md | jirallm comment PROJ-123
  $ jirallm comment PROJ-123 --file ./summary.md --dry-run
  $ jirallm comment PROJ-123 --reply-to 10001 -t "follow-up"
  $ jirallm comment PROJ-123 --file ./summary.md --attach shot.png verification.md
  $ jirallm comment PROJ-123 --file ./summary.md --attach-images shot.png:"New config field"
  $ jirallm comment PROJ-123 -t "see below" --attach-images a.png b.png --image-layout center --image-width 80
  $ jirallm comment PROJ-123 --file ./repro.md --attach-media demo.webm:"Repro" trace.har
  # place media where you want it: put @@media:demo.webm@@ on its own line in the body
`
  );

program
  .command('board:issues')
  .summary('List a board column')
  .description('List issues in a board column. Output JSON with --json for piping into other tools.')
  .requiredOption('-b, --board <name>', 'Board name (case-insensitive match)')
  .option('-c, --column <name>', 'Column name (case-insensitive match); lists all columns when omitted')
  .addOption(orgOption({ description: 'Organization name (auto-resolved from -P, or the only configured org)' }))
  .addOption(projectOption({ description: 'Project key override (auto-selected when the org has a single project)' }))
  .option('-a, --assignee <accountIdOrMe>', 'Filter by assignee. Use "me" for the current user.')
  .addOption(jsonOption())
  .addOption(pickOption())
  .action(async (opts: { board: string; column?: string; org: string; project?: string; assignee?: string; json?: boolean }) => {
    try {
      await runBoardIssues(opts);
    } catch (err) {
      exitOnError(err);
    }
  })
  .addHelpText(
    'after',
    `
Examples:
  $ jirallm board:issues -o MyOrg -b "My Board" -c "In Review" -a me --json
  $ jirallm board:issues -o MyOrg -b "My Board" -c "Done"
`
  );

program
  .command('transition <issue-key> [status]')
  .summary('Change issue status')
  .description('Transition a Jira issue to a target status: exact match on to.name, then name, then a unique whole-word partial match of 3+ characters that never picks a negated status like "Not Done" (case- and accent-insensitive).')
  .option('-t, --to <status>', 'Target status name (alternative to the [status] positional)')
  .addOption(orgOption())
  .option('-l, --list', 'List available transitions instead of performing one (a target matches exactly, then by whole words; case- and accent-insensitive)')
  .addOption(dryRunOption({ description: 'Resolve the transition and print it without calling Jira' }))
  .addOption(jsonOption())
  .addOption(pickOption())
  .action(async (issueKey: string, status: string | undefined, opts: { to?: string; org?: string; list?: boolean; dryRun?: boolean; json?: boolean; pick?: string }) => {
    try {
      const to = pickTargetStatus(status, opts.to);
      if (!opts.list && !to) {
        throw new Error('Either a target status (`transition <issue-key> "<status>"` or --to <status>) or --list is required.');
      }
      await runTransition(issueKey, { to: to ?? '', org: opts.org, list: opts.list, dryRun: opts.dryRun, json: opts.json, pick: opts.pick });
    } catch (err) {
      exitOnError(err);
    }
  })
  .addHelpText(
    'after',
    `
Examples:
  $ jirallm transition PROJ-123 "In Review"
  $ jirallm transition PROJ-123 review              # unique whole-word match → "In Review"
  $ jirallm transition PROJ-123 "In Review" --dry-run
  $ jirallm transition PROJ-123 --to "In Review"
  $ jirallm transition PROJ-123 --list
`
  );

program
  .command('worklog [issue-key] [duration]')
  .summary('Log work')
  .description('Log work to Jira. Quick form: `worklog PROJ-123 "1h 30m"`. Batch form: JSON array on stdin or --file.')
  .option('-f, --file <path>', 'Read JSON array from a file (default: stdin)')
  .addOption(orgOption({ description: 'Default org for entries without an org/ prefix or "org" field' }))
  .option('--no-wiki', 'Skip markdown→wiki conversion of description')
  .addOption(dryRunOption({ description: 'Validate and print what would be posted, without calling Jira' }))
  .addOption(jsonOption())
  .action(async (issueKey: string | undefined, duration: string | undefined, opts: { file?: string; org?: string; wiki?: boolean; dryRun?: boolean; json?: boolean }) => {
    try {
      await runWorklog({
        issueKey,
        duration,
        file: opts.file,
        org: opts.org,
        noWiki: opts.wiki === false,
        dryRun: opts.dryRun,
        json: opts.json,
      });
    } catch (err) {
      exitOnError(err);
    }
  })
  .addHelpText(
    'after',
    `
Quick single-entry form logs against "now": \`jirallm worklog PROJ-123 "1h 30m"\`.
For the batch form, pass a JSON array on stdin or via --file.

JSON entry shape (a duration alone is accepted — startTime defaults to now; or supply any 2 of startTime/endTime/duration):
  {
    "issueKey": "PROJ-123",         // required; supports "org/PROJ-123"
    "startTime": "2026-05-23T09:00:00+02:00",
    "endTime":   "2026-05-23T10:30:00+02:00",
    "duration":  "1h 30m",           // seconds | "1h 30m" | "PT1H30M"
    "description": "**markdown** ok",
    "org": "acme",                   // optional per-entry override
    "visibility": { "type": "role", "value": "Developers" }
  }

Examples:
  $ jirallm worklog -f ./worklogs.json
  $ cat worklogs.json | jirallm worklog --dry-run
  $ echo '[{"issueKey":"PROJ-1","startTime":"2026-05-23T09:00:00+02:00","duration":"1h"}]' | jirallm worklog
`
  );

program
  .command('worklog:ls <issue-key>')
  .summary('List worklogs')
  .description('List worklogs on a Jira issue (id, author, started, time spent, comment, url)')
  .addOption(orgOption())
  .option('--mine', 'Only worklogs logged by the current user')
  .addOption(jsonOption())
  .addOption(pickOption())
  .action(async (issueKey: string, opts: { org?: string; mine?: boolean; json?: boolean; pick?: string }) => {
    try {
      await runWorklogList(issueKey, opts);
    } catch (err) {
      exitOnError(err);
    }
  })
  .addHelpText(
    'after',
    `
Examples:
  $ jirallm worklog:ls PROJ-123
  $ jirallm worklog:ls PROJ-123 --mine --json
  $ jirallm worklog:ls PROJ-123 --pick worklogs[].id
`
  );

program
  .command('worklog:rm <issue-key> <worklog-id>')
  .summary('Delete a worklog')
  .description('Delete a worklog from a Jira issue (shows it first, then asks for confirmation)')
  .addOption(orgOption())
  .addOption(dryRunOption({ description: 'Show the worklog that would be deleted without calling Jira' }))
  .addOption(yesOption())
  .addOption(jsonOption())
  .action(async (issueKey: string, worklogId: string, opts: { org?: string; dryRun?: boolean; yes?: boolean; json?: boolean }) => {
    try {
      await runDeleteWorklog(issueKey, worklogId, opts);
    } catch (err) {
      exitOnError(err);
    }
  })
  .addHelpText(
    'after',
    `
Find the worklog id with \`jirallm worklog:ls <issue-key>\`.

Examples:
  $ jirallm worklog:rm PROJ-123 10042 --dry-run
  $ jirallm worklog:rm PROJ-123 10042
  $ jirallm worklog:rm PROJ-123 10042 --yes --json
`
  );

program
  .command('worklog:edit <issue-key> <worklog-id> [duration]')
  .summary('Edit a worklog')
  .description('Edit a worklog: change its duration, start time and/or description (at least one is required)')
  .addOption(orgOption())
  .option('--started <datetime>', 'New start time (ISO 8601, e.g. 2026-05-23T09:00:00+02:00)')
  .option('-d, --description <markdown>', 'New description (markdown; replaces the existing one)')
  .option('--no-wiki', 'Skip markdown→wiki conversion of --description')
  .addOption(dryRunOption({ description: 'Show the updated worklog without calling Jira' }))
  .addOption(jsonOption())
  .action(async (issueKey: string, worklogId: string, duration: string | undefined, opts: { org?: string; started?: string; description?: string; wiki?: boolean; dryRun?: boolean; json?: boolean }) => {
    try {
      await runEditWorklog(issueKey, worklogId, {
        org: opts.org,
        duration,
        started: opts.started,
        description: opts.description,
        noWiki: opts.wiki === false,
        dryRun: opts.dryRun,
        json: opts.json,
      });
    } catch (err) {
      exitOnError(err);
    }
  })
  .addHelpText(
    'after',
    `
Duration accepts seconds, "1h 30m" or "PT1H30M". Unchanged fields keep their current values.

Examples:
  $ jirallm worklog:edit PROJ-123 10042 "2h"
  $ jirallm worklog:edit PROJ-123 10042 --started 2026-05-23T09:00:00+02:00
  $ jirallm worklog:edit PROJ-123 10042 -d "Reviewed **PR #42**" --dry-run
  $ jirallm worklog:edit PROJ-123 10042 "45m" -d "Pairing" --json
`
  );

program
  .command('comment:rm <issue-key> <comment-id>')
  .summary('Delete a comment')
  .description('Delete a comment from a Jira issue')
  .addOption(orgOption())
  .addOption(dryRunOption({ description: 'Show what would be deleted (comment and orphaned attachments) without changing Jira' }))
  .addOption(yesOption())
  .addOption(keepAttachmentsOption())
  .addOption(jsonOption())
  .action(async (issueKey: string, commentId: string, opts: { org?: string; dryRun?: boolean; yes?: boolean; keepAttachments?: boolean; json?: boolean }) => {
    try {
      await runDeleteComment(issueKey, commentId, {
        org: opts.org,
        dryRun: opts.dryRun,
        yes: opts.yes,
        keepAttachments: opts.keepAttachments,
        json: opts.json,
      });
    } catch (err) {
      exitOnError(err);
    }
  })
  .addHelpText(
    'after',
    `
Attachments embedded in the deleted comment are deleted too when nothing else on the
issue (description or another comment) still embeds them. Attachments never embedded in
the comment are not touched. --keep-attachments skips this cleanup. --dry-run lists the
exact attachments that would be deleted (attachmentsToDelete) and kept (keptAttachments).
JSON output reports deletedAttachments, keptAttachments and, on failure, cleanupErrors.

Examples:
  $ jirallm comment:rm PROJ-123 26215
  $ jirallm comment:rm acme/PROJ-123 26215 --dry-run
  $ jirallm comment:rm PROJ-123 26215 --yes
  $ jirallm comment:rm PROJ-123 26215 --yes --keep-attachments
`
  );

program
  .command('comment:ls <issue-key>')
  .summary('List comments')
  .description('List comments on a Jira issue.')
  .addOption(orgOption())
  .addOption(jsonOption())
  .addOption(pickOption())
  .option('--rendered', 'Include renderedBody (Jira-rendered HTML) per comment; implies JSON')
  .action(async (issueKey: string, opts: { org?: string; json?: boolean; pick?: string; rendered?: boolean }) => {
    try {
      await runCommentList(issueKey, { org: opts.org, json: opts.json, pick: opts.pick, rendered: opts.rendered });
    } catch (err) {
      exitOnError(err);
    }
  })
  .addHelpText(
    'after',
    `
--rendered includes each comment's Jira-rendered HTML (renderedBody), so you can
confirm a wiki-markup comment rendered correctly. It implies JSON output.

Examples:
  $ jirallm comment:ls PROJ-123
  $ jirallm comment:ls acme/PROJ-123 --json
  $ jirallm comment:ls PROJ-123 --rendered --pick comments[].renderedBody
  $ jirallm comment:ls PROJ-123 --pick comments[].id
`
  );

addImageOptions(
  program
  .command('comment:edit <issue-key> <comment-id>')
  .summary('Edit a comment')
  .description('Edit an existing comment (replaces its body).')
  .addOption(orgOption())
  .option('-f, --file <path>', 'Read the new comment body (markdown) from a file')
  .option('-t, --text <text>', 'New comment body (markdown) as a string')
  .option('--no-wiki', 'Send the body as-is (skip markdown → wiki conversion)')
  .option(
    '--attach <files...>',
    'Upload files and embed them at the end of the comment (images as thumbnails — use --attach-images for full-size images)'
  )
  .option('--drop-media', 'Drop media already embedded in the comment instead of keeping them')
  .addOption(keepAttachmentsOption())
  .addOption(dryRunOption({ description: 'Show the new body and the attachments to check without changing Jira' }))
  .addOption(jsonOption())
)
  .action(
    async (
      issueKey: string,
      commentId: string,
      opts: {
        org?: string;
        file?: string;
        text?: string;
        wiki?: boolean;
        attach?: string[];
        attachImages?: string[]; attachMedia?: string[];
        imageLayout?: string;
        imageWidth?: string;
        dropMedia?: boolean;
        keepAttachments?: boolean;
        dryRun?: boolean;
        json?: boolean;
      }
    ) => {
      try {
        await runEditComment(issueKey, commentId, {
          org: opts.org,
          file: opts.file,
          text: opts.text,
          noWiki: opts.wiki === false,
          attach: opts.attach,
          attachImages: opts.attachImages,
          attachMedia: opts.attachMedia,
          imageLayout: opts.imageLayout,
          imageWidth: opts.imageWidth,
          dropMedia: opts.dropMedia,
          keepAttachments: opts.keepAttachments,
          dryRun: opts.dryRun,
          json: opts.json,
        });
      } catch (err) {
        exitOnError(err);
      }
    }
  )
  .addHelpText(
    'after',
    `
The new body is read from --file, then --text, then stdin (in that order).
Markdown is converted to Jira wiki markup unless --no-wiki is passed.
--attach uploads new files and appends embeds to the body (existing attachments are kept).
Media already embedded in the comment stay, appended after the new body in their original
order with their layout and width. A media block is replaced instead when a new --attach,
--attach-images or --attach-media spec has the same file name or caption. --drop-media
removes all existing embedded media.
Attachments embedded in the old body that the edit replaces or drops are deleted when
nothing on the issue (description, any comment, the edited comment itself) still embeds
them; attachments never embedded in the comment are not touched. --keep-attachments skips
this cleanup. --dry-run cannot predict the rendered new body, so it lists the candidates as
attachmentsToCheck (deleted unless the new comment still embeds them) plus the ones kept
because another place embeds them. If the update fails, files uploaded by this run are
deleted again. JSON output reports deletedAttachments, keptAttachments and cleanupErrors.

Examples:
  $ jirallm comment:edit PROJ-123 26215 --text "Updated note"
  $ jirallm comment:edit PROJ-123 26215 --file ./fixed.md
  $ jirallm comment:edit PROJ-123 26215 --file ./qa.md --attach after-proof.png
  $ jirallm comment:edit PROJ-123 26215 --file ./qa.md --attach-images after.png:"After the fix"
  $ echo "new body" | jirallm comment:edit acme/PROJ-123 26215
  $ jirallm comment:edit PROJ-123 26215 --text "wip" --dry-run --json
  $ jirallm comment:edit PROJ-123 26215 --text "Text only" --drop-media
  $ jirallm comment:edit PROJ-123 26215 --text "New shot" --attach-media red.png --keep-attachments
`
  );

/** Commander collector for repeatable options (e.g. --field a=1 --field b=2). */
function collect(value: string, previous: string[] = []): string[] {
  return [...previous, value];
}

/** Like `collect`, but rejects a flag swallowed as the value (`--fix-versions --dry-run`). */
function collectName(value: string, previous: string[] = []): string[] {
  if (value.startsWith('--')) {
    throw new InvalidArgumentError(`"${value}" looks like a flag, not a name. Pass a value (use '' to clear).`);
  }
  return collect(value, previous);
}

/** Shared --attach-images / --attach-media / --image-* options (ADF media embedding). */
function addImageOptions(cmd: Command): Command {
  return cmd
    .option(
      '--attach-images <spec...>',
      'Upload media and embed it inline (images/videos sized as ADF mediaSingle, other files as compact tiles). Format: file.png, file.png:"caption" or file.png:caption. All paths are checked before anything is uploaded'
    )
    .option(
      '--attach-media <spec...>',
      'Alias for --attach-images; both accept images, videos and any other file'
    )
    .option(
      '--image-layout <layout>',
      `Layout for sized media: ${IMAGE_LAYOUTS.join('|')} (default: ${DEFAULT_IMAGE_LAYOUT})`
    )
    .option(
      '--image-width <n>',
      `Percent of container width for sized media, 1-100 (default: ${DEFAULT_IMAGE_WIDTH})`
    );
}

program
  .command('search <jql>')
  .summary('Search issues by JQL')
  .description('Search issues by JQL (single page; pass --cursor for next page).')
  .addOption(orgOption({ description: 'Organization name (inferred from -P, the JQL project keys, or the only configured org)' }))
  .addOption(projectOption({ description: 'Scope the JQL to this project: project = KEY AND (<jql>)' }))
  .option('--limit <n>', 'Page size (default 50)')
  .option('--cursor <token>', 'Next page token from prior search')
  .option('--next-page-token <token>', 'Alias for --cursor')
  .option(
    '--fields <list>',
    'Field set to include: preset (all|default|minimal), +add/-drop, or a bare comma list. Unlike fetch/export, search also accepts unmapped raw Jira field IDs (e.g. customfield_10050, environment) — IDs only, not display names; an unrecognised name is verified against this instance once and rejected if no such field exists. `epic` is supported and resolved to this instance\'s Epic Link field id; `subtasks` is not projectable by search — naming it is an error, and it is dropped with a warning when it only arrives from a preset or the configured base'
  )
  .option(
    '--description-format <format>',
    `How an opt-in \`description\` is rendered in JSON rows: ${DESCRIPTION_FORMATS.join('|')} (default: ${DEFAULT_DESCRIPTION_FORMAT}); \`adf\`/\`both\` expose the raw ADF under \`descriptionAdf\``
  )
  .addOption(jsonOption())
  .addOption(pickOption())
  .action(async (jql: string, opts: Omit<import('./commands/search.js').SearchOptions, 'jql'>) => {
    try {
      const { nextPageToken, ...rest } = opts;
      await runSearch({ jql, ...rest, cursor: opts.cursor ?? nextPageToken });
    } catch (err) { exitOnError(err); }
  })
  .addHelpText(
    'after',
    `
JQL must be quoted in your shell (it usually contains spaces and shell metacharacters).
Output JSON includes "nextPageToken" — pass it back via --cursor for the next page.

--fields shapes the JSON rows, not just the Jira request: it uses the same
vocabulary as \`fetch\` (presets, +add/-drop, bare list) and raw Jira field IDs
are normalised too (issuetype → issueType, duedate → dueDate). Those names are
matched case-insensitively on both the add and the drop side, so --fields
"+Epic", "+STORYPOINTS" and "minimal,-Subtasks" all resolve. Two things stay
case-sensitive: an unmapped raw Jira field ID is sent exactly as typed (pass
"customfield_10050" and "environment", not "Environment"), and a configured
custom-field key must be spelled as configured (--fields Team against a
configured \`team\` key is reported as unknown). \`search\` is the only command
that also passes unmapped raw Jira field IDs straight through; \`fetch\` and
\`export\` reject names outside their vocabulary. Without it, rows stay
key/summary/status/assignee/issueType/parent.

A name outside jirallm's vocabulary is checked once against this instance's
field catalog (one extra GET /rest/api/3/field) before the search runs, and the
command fails if no such field exists — so a typo reports itself instead of
returning an empty column. Only raw field IDs are accepted, never display names:
pass "customfield_10050", not "Team". Run \`jirallm fields\` for custom-field
IDs. The \`*all\`/\`*navigable\` wildcards are passed through unchecked, and a
selector made only of known names costs no extra request.

\`parent\` is in the default set, with the same normalised
{key, title, status, issueType, priority} shape \`fetch\` returns (omitted when
the issue has none; issueType/priority are omitted when Jira does not supply
them). Drop it with --fields -parent — that is all --fields does to \`parent\`:
the sub-object's own shape is fixed and does not follow the --fields vocabulary.

\`epic\` is projectable here too: the instance's Epic Link custom field id is
resolved at runtime — the org's \`[orgs.X.export.custom_fields] epic\` override
first, else auto-detected from the field catalog (gh-epic-link schema, or a
field named "Epic Link"), else the common epic custom field IDs — and added to
the request, exactly as \`sprint\` and \`storyPoints\` already are. Either shape
Jira returns is read — an epic object or a bare epic key; the title is omitted
when Jira supplies none. \`sprint\`, \`storyPoints\` and \`epic\` each need the
field catalog when no override pins the id; the read is memoised per client —
its outcome included — so one invocation makes at most one
GET /rest/api/3/field, shared with the catalog check above, whether that read
succeeds or fails.

\`subtasks\` is not projectable here. Jira returns no subtasks in a search page,
so it would cost one extra request per row (up to 50). Naming it explicitly
(--fields subtasks, --fields default,+subtasks) is an error; when it only
arrives implicitly — from a preset (\`minimal\`, \`default\` and \`all\` all
contain it) or the configured base — it is dropped with a warning and the search
runs. The name is matched case-insensitively either way. Use
\`jirallm fetch <KEY> --with-subtasks\`.

\`description\` is opt-in: no preset carries it (not even \`all\`), so it only
lands in the rows when you name it — --fields "+description" or a bare list that
includes it. It is rendered to Markdown, so a search row's \`description\` reads
exactly like \`fetch --json\`'s and is always a string. Pass
--description-format adf to get the lossless ADF document under a separate
\`descriptionAdf\` key instead, or \`both\` for both keys — either way from the
same search request, with no second call. ADF is roughly 2.1x the size of the
Markdown on every row of a page, which is why \`markdown\` is the default and
why the field is not in any preset. Passing --description-format without
\`description\` in the resolved field set is an error rather than a no-op.

Without --org, the org comes from -P, then from project keys in the JQL, then
from the only configured org.

Examples:
  $ jirallm search 'project = PROJ AND statusCategory != Done'   # org inferred from PROJ
  $ jirallm search 'assignee = currentUser() ORDER BY updated DESC' -P PROJ   # → project = PROJ AND (…) ORDER BY …
  $ jirallm search 'assignee = currentUser() AND statusCategory != Done' -o acme --json
  $ jirallm search 'project = PROJ AND sprint in openSprints()' -o acme --limit 25
  $ jirallm search 'project = PROJ' -o acme --cursor eyJsYXN0SXNzdWVLZXkiOi4uLn0= --json
  $ jirallm search 'project = PROJ' -o acme --fields default,+priority,+labels --json
  $ jirallm search 'project = PROJ' -o acme --fields default,+epic --json # epic link per instance
  $ jirallm search 'project = PROJ' -o acme --fields all --json
  $ jirallm search 'project = PROJ' -o acme --fields status --json   # narrow the rows
  $ jirallm search 'parent in (PROJ-100, PROJ-200)' -o acme --json   # group children by row.parent.key
  $ jirallm search 'project = PROJ' -o acme --fields default,+description --json # Markdown, like fetch
`
  );

program
  .command('projects')
  .summary('List projects')
  .description('List projects accessible in an org.')
  .addOption(orgOption({ description: 'Organization name (defaults to the only configured org)' }))
  .option('--query <text>', 'Filter by name/key substring')
  .option('--limit <n>', 'Page size')
  .option('--start-at <n>', 'Pagination offset')
  .addOption(jsonOption())
  .addOption(pickOption())
  .addOption(rawOption())
  .action(async (opts: { org?: string; query?: string; limit?: string; startAt?: string; json?: boolean; pick?: string; raw?: boolean }) => {
    try { await runProjects(opts); } catch (err) { exitOnError(err); }
  })
  .addHelpText(
    'after',
    `
Examples:
  $ jirallm projects -o acme
  $ jirallm projects -o acme --query docs --json
  $ jirallm projects -o acme --limit 50 --start-at 100 --json
`
  );

program
  .command('boards')
  .summary('List agile boards')
  .description('List agile boards in an org.')
  .addOption(orgOption({ description: 'Organization name (auto-resolved from the -P project key when it maps to a unique org)' }))
  .addOption(projectOption({ description: 'Filter by project key' }))
  .option('-t, --type <type>', 'scrum | kanban | simple')
  .option('-n, --name <name>', 'Name substring filter')
  .option('--limit <n>', 'Page size')
  .option('--start-at <n>', 'Pagination offset')
  .addOption(jsonOption())
  .addOption(pickOption())
  .action(async (opts: { org?: string; project?: string; type?: 'scrum' | 'kanban' | 'simple'; name?: string; limit?: string; startAt?: string; json?: boolean }) => {
    try { await runBoards(opts); } catch (err) { exitOnError(err); }
  })
  .addHelpText(
    'after',
    `
When --project is omitted and the org has a single project, that project is used automatically.
The board id printed here is what you pass to \`jirallm sprints <id>\`.

Examples:
  $ jirallm boards -o acme
  $ jirallm boards -o acme -P PROJ -t scrum --json
  $ jirallm boards -o acme -n "Team Alpha" --json
`
  );

program
  .command('sprints <board-id>')
  .summary('List sprints of a board')
  .description('List sprints on a board.')
  .addOption(orgOption({ description: 'Organization name (defaults to the only configured org)' }))
  .option('-s, --state <state>', 'active | future | closed')
  .option('--limit <n>', 'Page size')
  .option('--start-at <n>', 'Pagination offset')
  .addOption(jsonOption())
  .addOption(pickOption())
  .action(async (boardId: string, opts: { org: string; state?: 'active' | 'future' | 'closed'; limit?: string; startAt?: string; json?: boolean }) => {
    try { await runSprints({ boardId, ...opts }); } catch (err) { exitOnError(err); }
  })
  .addHelpText(
    'after',
    `
Get board ids from \`jirallm boards --org <name>\`.

Examples:
  $ jirallm sprints 42 -o acme --state active --json
  $ jirallm sprints 42 -o acme --state closed --limit 20
`
  );

program
  .command('issuetypes')
  .summary('List issue types')
  .description('List issue types (project-scoped if --project provided).')
  .addOption(orgOption({ description: 'Organization name (auto-resolved from the -P project key when it maps to a unique org)' }))
  .addOption(projectOption({ description: 'Project key (auto-selected when the org has a single project)' }))
  .addOption(jsonOption())
  .addOption(pickOption())
  .addOption(rawOption())
  .action(async (opts: { org?: string; project?: string; json?: boolean; pick?: string; raw?: boolean }) => {
    try { await runIssueTypes(opts); } catch (err) { exitOnError(err); }
  })
  .addHelpText(
    'after',
    `
Use this before \`jirallm create\` to discover the valid --type values for a project.

Examples:
  $ jirallm issuetypes -o acme --json
  $ jirallm issuetypes -o acme -P PROJ --json
`
  );

program
  .command('components')
  .summary('List components')
  .description('List components defined on a project.')
  .addOption(orgOption({ description: 'Organization name (auto-resolved from the project key if unique)' }))
  .addOption(projectOption({ description: 'Project key (auto-selected when the org has a single project)' }))
  .addOption(jsonOption())
  .addOption(pickOption())
  .addOption(rawOption())
  .action(async (opts: { org?: string; project?: string; json?: boolean; pick?: string; raw?: boolean }) => {
    try { await runComponents(opts); } catch (err) { exitOnError(err); }
  })
  .addHelpText(
    'after',
    `
The "name" values are what \`jirallm create/edit --components\` expects.

Examples:
  $ jirallm components -o acme -P PROJ
  $ jirallm components -o acme -P PROJ --json
`
  );

program
  .command('project:meta <project-key>')
  .summary('Project metadata for create')
  .description('Show issue types, components, versions, statuses, the sprint field and required fields of a project in one call.')
  .addOption(orgOption({ description: 'Organization name (auto-resolved from the project key if unique)' }))
  .option('-t, --type <issueType>', 'Also list the required create fields for this issue type')
  .addOption(jsonOption())
  .addOption(pickOption())
  .action(async (projectKey: string, opts: { org?: string; type?: string; json?: boolean; pick?: string }) => {
    try { await runProjectMeta({ projectKey, ...opts }); } catch (err) { exitOnError(err); }
  })
  .addHelpText(
    'after',
    `
Use this before \`jirallm create\` to learn every valid --type, --components, --fix-versions
and status value, plus the fields a given issue type requires (project, issuetype and
summary are left out, since create always sets them).

Examples:
  $ jirallm project:meta PROJ --json
  $ jirallm project:meta PROJ -t Bug --pick requiredFields
`
  );

program
  .command('versions')
  .summary('List versions')
  .description('List versions defined on a project.')
  .addOption(orgOption({ description: 'Organization name (auto-resolved from the project key if unique)' }))
  .addOption(projectOption({ description: 'Project key (auto-selected when the org has a single project)' }))
  .addOption(jsonOption())
  .addOption(pickOption())
  .addOption(rawOption())
  .action(async (opts: { org?: string; project?: string; json?: boolean; pick?: string; raw?: boolean }) => {
    try { await runVersions(opts); } catch (err) { exitOnError(err); }
  })
  .addHelpText(
    'after',
    `
The "name" values are what \`jirallm create/edit --fix-versions / --affects-versions\` expect.

Examples:
  $ jirallm versions -o acme -P PROJ
  $ jirallm versions -o acme -P PROJ --json
`
  );

program
  .command('fields')
  .summary('List custom fields')
  .description('List custom fields (and select options with --type) for use with --field.')
  .addOption(orgOption({ description: 'Organization name (auto-resolved from the -P project key when it maps to a unique org)' }))
  .addOption(projectOption({ description: 'Project key (auto-selected when the org has a single project)' }))
  .option('-t, --type <issueType>', 'Show create-screen fields + allowed values for this issue type')
  .addOption(jsonOption())
  .addOption(pickOption())
  .addOption(rawOption())
  .action(async (opts: { org?: string; project?: string; type?: string; json?: boolean; pick?: string; raw?: boolean }) => {
    try { await runFields(opts); } catch (err) { exitOnError(err); }
  })
  .addHelpText(
    'after',
    `
The [customfield_NNNNN] ids are what \`jirallm create/edit --field\` expects.
Add --type Bug to see valid select options (e.g. for Severity, Environment).

Examples:
  $ jirallm fields -o acme -P PROJ
  $ jirallm fields -o acme -P PROJ --type Bug
  $ jirallm fields -o acme -P PROJ --type Bug --json
`
  );

program
  .command('linktypes')
  .summary('List link types')
  .description('List issue link types available in an org.')
  .addOption(orgOption({ description: 'Organization name (defaults to the only configured org)' }))
  .addOption(jsonOption())
  .addOption(pickOption())
  .addOption(rawOption())
  .action(async (opts: { org?: string; json?: boolean; pick?: string; raw?: boolean }) => {
    try { await runLinkTypes(opts); } catch (err) { exitOnError(err); }
  })
  .addHelpText(
    'after',
    `
The "name" column is what \`jirallm link\` expects as <type> (e.g. "Blocks", "Relates").

Examples:
  $ jirallm linktypes -o acme
  $ jirallm linktypes -o acme --json
`
  );

program
  .command('me')
  .summary('Show the current user')
  .description('Show the currently authenticated Jira user.')
  .addOption(orgOption({ description: 'Organization name (defaults to the only configured org)' }))
  .addOption(jsonOption())
  .addOption(pickOption())
  .action(async (opts: { org: string; json?: boolean }) => {
    try { await runMe(opts); } catch (err) { exitOnError(err); }
  })
  .addHelpText(
    'after',
    `
Returns the accountId — use it as --assignee for \`create\` / \`edit\` / \`assign\`,
or pass "me" as a shorthand in commands that resolve it (\`assign\`, \`watchers\`).

Examples:
  $ jirallm me -o acme
  $ jirallm me -o acme --pick accountId
`
  );

program
  .command('users <query>')
  .summary('Look up users')
  .alias('user')
  .description('Look up Jira users by email, display name or accountId prefix.')
  .addOption(orgOption())
  .addOption(projectOption({ description: 'Restrict to users assignable in a project' }))
  .option('--issue <issue-key>', 'Restrict to users assignable on an issue')
  .option('--limit <n>', 'Maximum results (default 50)')
  .addOption(jsonOption())
  .addOption(pickOption())
  .action(async (query: string, opts: { org?: string; project?: string; issue?: string; limit?: string; json?: boolean }) => {
    try { await runUsers({ query, ...opts }); } catch (err) { exitOnError(err); }
  })
  .addHelpText(
    'after',
    `
Output is an array of users — use the accountId as --assignee for \`create\` / \`edit\` /
\`assign\`, as \`watchers --add\`, or to build an [~accountId:...] mention in a comment.
Pass "me" as the query to get the authenticated user (same as \`jirallm me\`).

Examples:
  $ jirallm users someone@example.com -o acme
  $ jirallm users someone@example.com -o acme --pick 0.accountId
  $ jirallm users "Jane Doe" -o acme --json
  $ jirallm users Jane --issue PROJ-123        # only users assignable on that issue
  $ jirallm users Jane -o acme -P PROJ --limit 10
`
  );

program
  .command('fetch <issue-key>')
  .summary('Fetch one issue')
  .description('Fetch a single issue as JSON or pretty text (no file output).')
  .addOption(orgOption())
  .addOption(jsonOption())
  .addOption(pickOption())
  .option('--with-comments', 'Include comments')
  .option('--with-history', 'Include status + field-change history')
  .option('--with-worklog', 'Include worklogs')
  .option('--with-subtasks', 'Include subtask metadata')
  .option('--with-links', 'Include issue links')
  .option('--with-attachments', 'List attachment metadata (does not download)')
  .option('--full', 'Include everything (comments, history, worklog, subtasks, links, attachments)')
  .option(
    '--fields <list>',
    'Field set to include: preset (all|default|minimal), +name to add to the current set, -name to remove from it, or a bare comma list. A custom field can be named by its Jira display name or customfield_N id without config. Unknown or ambiguous names are an error.'
  )
  .option('--raw', 'Output the complete, untransformed Jira field object (all fields; implies JSON)')
  .option('--rendered', 'Include renderedFields (Jira-rendered HTML for description and other fields; implies raw JSON)')
  .option('--expand <list>', 'Comma-separated Jira expand params to pass through on the raw object (implies raw JSON)')
  .action(async (issueKey: string, opts: Omit<import('./commands/fetch.js').FetchOptions, 'issueKey'>) => {
    try { await runFetch({ issueKey, ...opts }); } catch (err) { exitOnError(err); }
  })
  .addHelpText(
    'after',
    `
For the full export bundle (attachments, video frames, on-disk folder),
use the default \`jirallm <key>\` command instead.

By default \`fetch\` returns the "default" field preset (components, labels,
priority, assignee, ...) plus any custom fields configured for the org. Use
--fields to widen or narrow the set, or --raw to dump the untouched Jira
field object (every field, including unconfigured custom fields) — handy for
verifying what actually landed after a create/edit.

With --fields, +name ADDS that field to the current set and -name REMOVES it,
so \`--fields "+priority"\` keeps the default set and adds priority rather than
narrowing to priority alone. A bare comma list replaces the set outright. Names
that match neither a known field nor a configured custom field are rejected
with an error instead of being silently dropped.

--rendered adds a renderedFields object (Jira-rendered HTML) alongside the raw
fields, so you can confirm a wiki-markup body rendered correctly. --expand lets
you pass arbitrary Jira expand params through on the raw object. Both imply raw
JSON output.

Examples:
  $ jirallm fetch PROJ-123 --json
  $ jirallm fetch acme/PROJ-123
  $ jirallm fetch PROJ-123 --with-comments --with-history
  $ jirallm fetch PROJ-123 --full
  $ jirallm fetch PROJ-123 --fields all --json
  $ jirallm fetch PROJ-123 --raw --pick fields.labels
  $ jirallm fetch PROJ-123 --rendered --pick renderedFields.description
  $ jirallm fetch PROJ-123 --expand changelog,renderedFields
  $ jirallm fetch PROJ-123 --pick status,url
`
  );

addImageOptions(
  program
  .command('create')
  .summary('Create an issue')
  .description('Create a new Jira issue.')
  .option(
    '--attach <files...>',
    'Upload files and embed them at the end of the description (images as thumbnails)'
  )
  .addOption(orgOption({ description: 'Organization name (auto-resolved from the project key if unique)' }))
  .addOption(projectOption({ description: 'Project key (auto-selected when the org has a single project)' }))
  .requiredOption('-t, --type <type>', 'Issue type name (e.g. Task, Bug, Story)')
  .requiredOption('-s, --summary <text>', 'Issue summary')
  .option('-d, --description <text>', 'Description (markdown)')
  .option('--description-file <path>', 'Read description (markdown) from a file')
  .option('--no-wiki', 'Send the description as-is (skip markdown → wiki conversion)')
  .option('-a, --assignee <user>', 'Assignee: an accountId, email, display name, or "me"')
  .option('-l, --labels <list>', 'Comma-separated labels')
  .option('--priority <name>', 'Priority name (e.g. High)')
  .option('--parent <key>', 'Parent issue key (for subtasks / epic children)')
  .option('--components <name>', 'Component name (repeatable; pass once per component)', collectName)
  .option('--fix-versions <name>', 'Fix version name (repeatable; pass once per version)', collectName)
  .option('--affects-versions <name>', 'Affects version name (repeatable; pass once per version)', collectName)
  .option(
    '-F, --field <pair>',
    'Set a custom field: friendlyName=value or customfield_NNNNN[:type]=value (repeatable). Use name= or name=null to clear.',
    collect
  )
  .option('--sprint <id>', 'Sprint field: a sprint id, "active" (board\'s active sprint), or "none" to clear')
  .option('--board <name>', 'Board name to disambiguate --sprint active (when the project has several scrum boards)')
  .addOption(dryRunOption({ description: 'Show what would be created without calling Jira' }))
  .addOption(jsonOption())
)
  .action(async (opts: { org?: string; project?: string; type: string; summary: string; description?: string; descriptionFile?: string; wiki?: boolean; assignee?: string; labels?: string; priority?: string; parent?: string; components?: string[]; fixVersions?: string[]; affectsVersions?: string[]; field?: string[]; sprint?: string; board?: string; attach?: string[]; attachImages?: string[]; attachMedia?: string[]; imageLayout?: string; imageWidth?: string; dryRun?: boolean; json?: boolean }) => {
    try {
      await runCreate({
        org: opts.org,
        projectKey: opts.project,
        type: opts.type,
        summary: opts.summary,
        description: opts.description,
        descriptionFile: opts.descriptionFile,
        noWiki: opts.wiki === false,
        assignee: opts.assignee,
        labels: opts.labels,
        priority: opts.priority,
        parent: opts.parent,
        components: opts.components,
        fixVersions: opts.fixVersions,
        affectsVersions: opts.affectsVersions,
        field: opts.field,
        sprint: opts.sprint,
        board: opts.board,
        attach: opts.attach,
        attachImages: opts.attachImages,
        attachMedia: opts.attachMedia,
        imageLayout: opts.imageLayout,
        imageWidth: opts.imageWidth,
        dryRun: opts.dryRun,
        json: opts.json,
      });
    } catch (err) { exitOnError(err); }
  })
  .addHelpText(
    'after',
    `
Run \`jirallm issuetypes -o <org>\` to discover valid --type values.
Run \`jirallm components -o <org> -P <project>\` to discover valid --components names.
Run \`jirallm versions -o <org> -P <project>\` to discover valid --fix-versions / --affects-versions names.
Version flags are checked against the issue type's create screen before the issue is created (skipped on --dry-run).
Run \`jirallm fields -o <org> -P <project> --type Bug\` to discover custom field ids and select options.
Get a user's accountId via \`jirallm me -o <org>\` (for the current user).
--description is markdown; it gets converted to Jira wiki on the way in (pass --no-wiki to send it as-is).

Custom fields:
  Friendly names defined under [orgs.<org>.export.custom_fields] resolve automatically
  (e.g. --field severity=High shapes to the right payload from the configured type).
  For ad-hoc fields use the raw id with an optional type: --field customfield_10050:select=High.

Examples:
  $ jirallm create -o acme -t Task -s "Investigate flaky test"
  $ jirallm create -o acme -P PROJ -t Bug -s "Crash on save" --description-file ./repro.md
  $ jirallm create -o acme -t Task -s "Templated" --description-file ./wiki.txt --no-wiki   # send wiki markup as-is
  $ jirallm create -o acme -t Story -s "Spike X" -l backend,p1 --priority High
  $ jirallm create -o acme -t Sub-task -s "Subtask of PROJ-1" --parent PROJ-1
  $ jirallm create -o acme -t Bug -s "Crash" --components Web --components API --field severity=High --field environment=PROD
  $ jirallm create -o acme -t Bug -s "Crash" --components "Frontend, Web & API"   # a single name containing a comma
  $ jirallm create -o acme -t Bug -s "Crash" --fix-versions 2.4.0 --affects-versions 2.3.1
  $ jirallm create -o acme -t Story -s "Spike X" --sprint 42          # add to a sprint by id
  $ jirallm create -o acme -t Story -s "Spike X" --sprint active      # add to the board's active sprint
  $ jirallm create -o acme -t Bug -s "test" --dry-run --json
  $ jirallm create -o acme -t Bug -s "Crash" --description-file ./repro.md --attach-images repro.png:"Stack trace"
`
  );

addImageOptions(
  program
  .command('edit <issue-key>')
  .summary('Edit an issue')
  .description('Edit fields on an existing Jira issue.')
  .addOption(orgOption())
  .option(
    '--attach <files...>',
    'Upload files and embed them at the end of the new description (images as thumbnails)'
  )
  .option('-s, --summary <text>', 'New summary')
  .option('-d, --description <text>', 'New description (markdown)')
  .option('--description-file <path>', 'Read description (markdown) from a file')
  .option('--no-wiki', 'Send the description as-is (skip markdown → wiki conversion)')
  .option('-a, --assignee <user>', 'Assignee: an accountId, email, display name, or "me"')
  .option('--unassign', 'Unassign the issue (clears assignee)')
  .option('-l, --labels <list>', 'Comma-separated labels (replaces existing)')
  .option('--priority <name>', 'Priority name')
  .option('--parent <key>', 'Parent issue key (reparent / set epic)')
  .option('--due <date>', 'Due date (YYYY-MM-DD)')
  .option('--components <name>', 'Component name (repeatable; replaces existing set)', collectName)
  .option('--fix-versions <name>', "Fix version name (repeatable; replaces existing set; pass '' to clear)", collectName)
  .option('--affects-versions <name>', "Affects version name (repeatable; replaces existing set; pass '' to clear)", collectName)
  .option(
    '-F, --field <pair>',
    'Set a custom field: friendlyName=value or customfield_NNNNN[:type]=value (repeatable). Use name= or name=null to clear.',
    collect
  )
  .option('--sprint <id>', 'Sprint field: a sprint id, "active" (board\'s active sprint), or "none" to clear')
  .option('--board <name>', 'Board name to disambiguate --sprint active (when the project has several scrum boards)')
  .addOption(keepAttachmentsOption())
  .addOption(dryRunOption({ description: 'Show what would change without changing Jira' }))
  .addOption(jsonOption())
)
  .action(async (issueKey: string, opts: { org?: string; summary?: string; description?: string; descriptionFile?: string; wiki?: boolean; assignee?: string; unassign?: boolean; labels?: string; priority?: string; parent?: string; due?: string; components?: string[]; fixVersions?: string[]; affectsVersions?: string[]; field?: string[]; sprint?: string; board?: string; attach?: string[]; attachImages?: string[]; attachMedia?: string[]; imageLayout?: string; imageWidth?: string; keepAttachments?: boolean; dryRun?: boolean; json?: boolean }) => {
    try {
      const { wiki, ...rest } = opts;
      await runEdit({ issueKey, ...rest, noWiki: wiki === false });
    } catch (err) { exitOnError(err); }
  })
  .addHelpText(
    'after',
    `
--labels, --components, --fix-versions and --affects-versions REPLACE the existing sets; there is no
add/remove syntax here. Pass '' to clear a version set (e.g. --fix-versions '').
Run \`jirallm versions -o <org> -P <project>\` to discover valid --fix-versions / --affects-versions names.
Version flags are checked against the issue's edit screen before anything is written (skipped on --dry-run).
--unassign and --assignee are mutually exclusive (use one).
Custom fields work like \`create\`: --field friendlyName=value or --field customfield_NNNNN[:type]=value.
Clear any nullable field with an empty or null value: --field reproductionRate= or --field reproductionRate=null.

Examples:
  $ jirallm edit PROJ-123 --summary "New title"
  $ jirallm edit PROJ-123 --description-file ./updated.md
  $ jirallm edit PROJ-123 --description-file ./wiki.txt --no-wiki   # send wiki markup as-is
  $ jirallm edit PROJ-123 --labels backend,p1 --priority High
  $ jirallm edit PROJ-123 --parent PROJ-1 --due 2026-08-01
  $ jirallm edit PROJ-123 --components Web --components API --field reproductionRate=Always
  $ jirallm edit PROJ-123 --fix-versions 2.4.0 --fix-versions 2.5.0   # move into two releases
  $ jirallm edit PROJ-123 --fix-versions ''      # clear Fix versions
  $ jirallm edit PROJ-123 --sprint 42            # move into sprint 42
  $ jirallm edit PROJ-123 --sprint active        # move into the board's active sprint
  $ jirallm edit PROJ-123 --sprint none          # remove from its sprint
  $ jirallm edit PROJ-123 --field customfield_10020=   # clear any field (e.g. sprint) directly
  $ jirallm edit PROJ-123 --assignee 5ac1234567890abcdef
  $ jirallm edit PROJ-123 --unassign --dry-run --json
  $ jirallm edit PROJ-123 --description-file ./updated.md --attach-images after.png:"After the fix"

--attach / --attach-images only rewrite the description when --description/--description-file
is also given; otherwise the files are uploaded and the description is left alone. With only
attachment flags, the files are uploaded and no field is changed.

Replacing the description (--description/--description-file) deletes attachments that were
embedded in the old description when nothing on the issue (new description, any comment)
still embeds them; attachments never embedded in the description are not touched.
--keep-attachments skips this cleanup. --dry-run lists the candidates as attachmentsToCheck
(deleted unless the new description still embeds them) plus the ones kept because a comment
embeds them. If the update fails, files uploaded by this run are deleted again. JSON output
reports deletedAttachments, keptAttachments and cleanupErrors.
`
  );

program
  .command('assign <issue-key> <assignee>')
  .summary('Assign an issue')
  .description('Assign an issue. Use "me" for the current user, "none" to unassign.')
  .addOption(orgOption())
  .addOption(dryRunOption({ description: 'Show what would change without calling Jira' }))
  .addOption(jsonOption())
  .action(async (issueKey: string, assignee: string, opts: { org?: string; dryRun?: boolean; json?: boolean }) => {
    try { await runAssign({ issueKey, assignee, ...opts }); } catch (err) { exitOnError(err); }
  })
  .addHelpText(
    'after',
    `
<assignee> shortcuts: "me" (current user) or "none"/"-" (unassign).
Any other value is resolved as an email, display name, or accountId.

Examples:
  $ jirallm assign PROJ-123 me
  $ jirallm assign PROJ-123 none
  $ jirallm assign PROJ-123 5ac1234567890abcdef
  $ jirallm assign PROJ-123 me --dry-run --json
`
  );

program
  .command('link <inward-key> <type> <outward-key>')
  .summary('Link two issues')
  .description('Create an issue link (e.g. `link FOO-1 "blocks" FOO-2`).')
  .option('-c, --comment <text>', 'Add a comment when linking')
  .addOption(orgOption())
  .addOption(dryRunOption({ description: 'Show what would be created without calling Jira' }))
  .addOption(jsonOption())
  .action(async (inwardKey: string, type: string, outwardKey: string, opts: { comment?: string; org?: string; dryRun?: boolean; json?: boolean }) => {
    try { await runLink({ inwardKey, type, outwardKey, ...opts }); } catch (err) { exitOnError(err); }
  })
  .addHelpText(
    'after',
    `
<type> is the link-type NAME (e.g. "Blocks", "Relates", "Duplicate"), not the inward/outward label.
Discover the available types with: \`jirallm linktypes -o <org>\`.
--comment is markdown; it gets converted to Jira wiki.

Examples:
  $ jirallm link PROJ-1 "Blocks" PROJ-2
  $ jirallm link PROJ-1 "Relates" PROJ-2 --comment "see also **infra rewrite**"
  $ jirallm link PROJ-1 "Blocks" PROJ-2 --dry-run --json
`
  );

program
  .command('link:rm [issue-key] [link-id]')
  .summary('Remove an issue link')
  .description('Remove an issue link by ID, or by issue key + --to target.')
  .addOption(orgOption({ description: 'Organization name (auto-resolved from the issue/project key if unique)' }))
  .option('--to <key>', 'Remove the link between <issue-key> and this issue key')
  .addOption(dryRunOption({ description: 'Show what would be deleted without calling Jira' }))
  .addOption(jsonOption())
  .action(async (issueKey: string | undefined, linkId: string | undefined, opts: { org?: string; to?: string; dryRun?: boolean; json?: boolean }) => {
    try {
      const target = issueKey ?? linkId;
      if (!target) throw new Error('Provide a link id, or an issue key with --to.');
      await runLinkRemove({ linkId: target, to: opts.to, org: opts.org, dryRun: opts.dryRun, json: opts.json });
    } catch (err) { exitOnError(err); }
  })
  .addHelpText(
    'after',
    `
Get link IDs from the issueLinks array in \`jirallm fetch <key> --json\`.
Alternatively, drop the link between two issues with --to.

Examples:
  $ jirallm link:rm 10042 -o acme
  $ jirallm link:rm 10042 -o acme --dry-run --json
  $ jirallm link:rm PROJ-1 --to PROJ-2
`
  );

program
  .command('attach <issue-key> [files...]')
  .summary('Upload attachments')
  .description('Upload one or more file attachments to an issue. At least one file is required.')
  .addOption(orgOption())
  .addOption(dryRunOption({ description: 'Show what would be uploaded without calling Jira' }))
  .addOption(jsonOption())
  .action(async (issueKey: string, files: string[], opts: { org?: string; dryRun?: boolean; json?: boolean }) => {
    try {
      if (!files || files.length === 0) throw new Error('At least one file is required.');
      await runAttach({ issueKey, files, ...opts });
    } catch (err) { exitOnError(err); }
  })
  .addHelpText(
    'after',
    `
Files are uploaded sequentially; --json returns the aggregated attachments array.
The id from the response is what \`jirallm attach:rm\` takes.

Examples:
  $ jirallm attach PROJ-123 ./screenshot.png
  $ jirallm attach PROJ-123 ./a.png ./b.png ./recording.mp4 --json
  $ jirallm attach PROJ-123 ./screenshot.png --dry-run
`
  );

program
  .command('attach:rm [target] [filename]')
  .summary('Delete an attachment')
  .description('Delete an attachment by ID, or by issue key + filename.')
  .addOption(orgOption({ description: 'Organization name (auto-resolved from the issue/project key if unique)' }))
  .addOption(dryRunOption({ description: 'Show what would be deleted without calling Jira' }))
  .addOption(jsonOption())
  .action(async (target: string | undefined, filename: string | undefined, opts: { org?: string; dryRun?: boolean; json?: boolean }) => {
    try { await runAttachRemove({ target, filename, org: opts.org, dryRun: opts.dryRun, json: opts.json }); } catch (err) { exitOnError(err); }
  })
  .addHelpText(
    'after',
    `
Delete by attachment id (get ids from the attachments array in \`jirallm fetch <key> --json\`);
a bare numeric id needs -o (or an org/KEY) since it cannot infer the org on its own.
Alternatively, delete by issue key + filename — the org is inferred from the key prefix.

Examples:
  $ jirallm attach:rm 99021 -o acme
  $ jirallm attach:rm 99021 -o acme --dry-run --json
  $ jirallm attach:rm PROJ-123 screenshot.png
`
  );

program
  .command('watchers <issue-key>')
  .summary('List or change watchers')
  .description('List, add, or remove watchers on an issue.')
  .addOption(orgOption())
  .option('--add <user>', 'Add watcher: an accountId, email, display name, or "me"')
  .option('--rm <user>', 'Remove watcher: an accountId, email, display name, or "me"')
  .addOption(dryRunOption({ description: 'Show what would change without calling Jira' }))
  .addOption(jsonOption())
  .addOption(pickOption())
  .action(async (issueKey: string, opts: { org?: string; add?: string; rm?: string; dryRun?: boolean; json?: boolean }) => {
    try { await runWatchers({ issueKey, ...opts }); } catch (err) { exitOnError(err); }
  })
  .addHelpText(
    'after',
    `
With no --add/--rm, just lists current watchers.
You can pass both --add and --rm in one call; both run before the final listing.
Pass "me" to add/remove yourself (resolved via \`/myself\`).

Examples:
  $ jirallm watchers PROJ-123 --json
  $ jirallm watchers PROJ-123 --add me
  $ jirallm watchers PROJ-123 --rm 5ac1234567890abcdef
  $ jirallm watchers PROJ-123 --add me --rm 5acOldUser --json
`
  );

  program.configureHelp({ subcommandTerm: commandNames });

  return program;
}

function commandNames(cmd: Command): string {
  return [cmd.name(), ...cmd.aliases()].join('|');
}

function isRunAsEntry(): boolean {
  const invoked = process.argv[1];
  if (invoked === undefined) return false;
  try {
    return import.meta.url === pathToFileURL(realpathSync(invoked)).href;
  } catch {
    return import.meta.url === pathToFileURL(invoked).href;
  }
}

if (isRunAsEntry()) {
  buildProgram()
    .parseAsync(process.argv)
    .catch(exitOnError);
}
