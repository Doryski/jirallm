import { findOrgsByProjectKey, listOrgs, loadOrgProfile } from '../../lib/config.js';
import { extractProjectKeys, scopeJqlToProject } from '../../lib/jqlScope.js';
import { JiraClient } from '../../lib/jiraClient.js';
import type { JiraTaskData } from '../../lib/jiraClient.js';
import {
  parseFieldsFlag,
  resolveFieldSet,
  SEARCH_ALWAYS_FETCH,
  SEARCH_DEFAULT_KEYS,
} from '../../lib/exportFields.js';
import type { CustomFieldDefs, FieldSelector, PresetName } from '../../lib/exportFields.js';
import { assertFieldsKnownToJira, includeOnly } from '../../lib/fieldCatalog.js';
import {
  COMMON_EPIC_FIELDS,
  PROJECTABLE_FIELDS,
  projectIssueFields,
} from '../../lib/fieldProjection.js';
import type { ProjectionContext } from '../../lib/fieldProjection.js';
import { convertADFToMarkdown } from '../../lib/adfToMarkdown.js';
import type { JiraADFContent, JiraADFDocument } from '../../lib/adfToMarkdown.js';
import { parseDescriptionFormat } from '../../lib/descriptionFormat.js';
import type { DescriptionFormat } from '../../lib/descriptionFormat.js';
import { printJson, shouldOutputJson } from '../jsonOutput.js';

export type SearchOptions = {
  jql: string;
  org?: string;
  limit?: string;
  cursor?: string;
  nextPageToken?: string;
  fields?: string;
  descriptionFormat?: string;
  project?: string;
  json?: boolean;
  pick?: string;
};

type SearchScope = Pick<SearchOptions, 'jql' | 'org' | 'project'>;

const uniqueOrgOwning = (projectKeys: string[]) => {
  const orgs = new Set(projectKeys.flatMap((key) => findOrgsByProjectKey(key.toUpperCase())));
  return orgs.size === 1 ? [...orgs][0] : undefined;
};

function unresolvedSearchOrgMessage(jql: string, orgs: string[]): string {
  if (orgs.length === 0) return 'No orgs configured. Run `jirallm init` to add one.';
  return (
    `Cannot tell which org to search for JQL "${jql}". Configured orgs: ${orgs.join(', ')}. ` +
    'Pass --org <name>, or -P <project> to scope the query to a configured project.'
  );
}

function resolveSearchOrg({ jql, org, project }: SearchScope): string {
  if (org) return org;
  const fromProject = project ? uniqueOrgOwning([project]) : undefined;
  if (fromProject) return fromProject;
  const fromJql = uniqueOrgOwning(extractProjectKeys(jql));
  if (fromJql) return fromJql;
  const orgs = listOrgs();
  if (orgs.length === 1) return orgs[0];
  throw new Error(unresolvedSearchOrgMessage(jql, orgs));
}

export function resolveSearchContext(scope: SearchScope) {
  const jql = scope.project ? scopeJqlToProject(scope.jql, scope.project) : scope.jql;
  return { org: resolveSearchOrg(scope), jql };
}

export type SearchRow = Partial<Omit<JiraTaskData, 'key' | 'title'>> & {
  key: string;
  summary: string;
  descriptionAdf?: JiraADFDocument;
} & Record<string, unknown>;

const PROJECTABLE_FIELD_SET: ReadonlySet<string> = new Set(PROJECTABLE_FIELDS);

const DESCRIPTION_KEY = 'description';
const DESCRIPTION_ADF_KEY = 'descriptionAdf';
const DESCRIPTION_ROW_KEYS: ReadonlySet<string> = new Set([DESCRIPTION_KEY, DESCRIPTION_ADF_KEY]);

const parentSuffix = (parent: SearchRow['parent']) => (parent?.key ? ` parent: ${parent.key}` : '');

const isPresent = (value: unknown) => {
  if (value === undefined || value === null || value === '') return false;
  return !(Array.isArray(value) && value.length === 0);
};

function passThroughRawFields(
  rawFields: Record<string, unknown>,
  selectedKeys: readonly string[],
  customFieldDefs: CustomFieldDefs
): Record<string, unknown> {
  const extras: Record<string, unknown> = {};
  for (const key of selectedKeys) {
    if (DESCRIPTION_ROW_KEYS.has(key)) continue;
    if (PROJECTABLE_FIELD_SET.has(key) || key in customFieldDefs) continue;
    if (isPresent(rawFields[key])) extras[key] = rawFields[key];
  }
  return extras;
}

const ATTACHMENT_FIELD_ID = 'attachment';

type AttachmentMeta = { id: string; filename: string; url?: string };
type RawAttachment = { id: string; filename: string } & Record<string, unknown>;

const isRawAttachment = (value: unknown): value is RawAttachment => {
  if (typeof value !== 'object' || value === null) return false;
  if (!('id' in value) || typeof value.id !== 'string') return false;
  return 'filename' in value && typeof value.filename === 'string';
};

const toAttachmentMeta = ({ id, filename, content }: RawAttachment): AttachmentMeta => ({
  id,
  filename,
  url: typeof content === 'string' ? content : undefined,
});

function attachmentMetadata(rawFields: Record<string, unknown>): AttachmentMeta[] {
  const raw = rawFields[ATTACHMENT_FIELD_ID];
  if (!Array.isArray(raw)) return [];
  return raw.filter(isRawAttachment).map(toAttachmentMeta);
}

type AdfLike = { content: JiraADFContent[] };

const isAdfLike = (value: unknown): value is AdfLike =>
  typeof value === 'object' && value !== null && 'content' in value && Array.isArray(value.content);

const isAdfDocument = (value: unknown): value is JiraADFDocument => {
  if (!isAdfLike(value)) return false;
  if (!('type' in value) || value.type !== 'doc') return false;
  return 'version' in value && typeof value.version === 'number';
};

const renderAdf = (value: AdfLike, attachments: AttachmentMeta[]) =>
  convertADFToMarkdown({ version: 1, type: 'doc', ...value }, attachments);

function adfEntries(
  raw: AdfLike,
  format: DescriptionFormat,
  attachments: AttachmentMeta[]
): Partial<SearchRow> {
  if (!isAdfDocument(raw)) return { description: renderAdf(raw, attachments) };
  if (format === 'adf') return { descriptionAdf: raw };
  const description = renderAdf(raw, attachments);
  if (format === 'both') return { description, descriptionAdf: raw };
  return { description };
}

function descriptionEntries(
  raw: unknown,
  format: DescriptionFormat,
  attachments: AttachmentMeta[]
): Partial<SearchRow> {
  if (!isPresent(raw)) return {};
  if (typeof raw === 'string') return { description: raw };
  if (isAdfLike(raw)) return adfEntries(raw, format, attachments);
  return { description: '' };
}

function formatDescriptionFormatUnusedError(): string {
  return (
    'Unused `--description-format`: the resolved field set has no `description`. `description` is ' +
    'opt-in for `search` — name it explicitly, e.g. `--fields +description`, or drop ' +
    '`--description-format`.'
  );
}

function formatDescriptionOverriddenError(): string {
  return (
    'Conflicting field `description`: this org config maps a custom field to the key ' +
    '`description` (`[orgs.<org>.export.custom_fields]`), which shadows the built-in issue ' +
    'description, so `search` cannot render it. Rename that custom-field key in the org config ' +
    '(e.g. to `descriptionText`), then re-run.'
  );
}

function formatDescriptionOverriddenWarning(): string {
  return (
    'Warning: this org config maps a custom field to the key `description`, which shadows the ' +
    'built-in issue description — rows carry that custom field under `customFields.description` ' +
    'and no rendered description. Rename that custom-field key in the org config to free the name.'
  );
}

const SUBTASKS_KEY = 'subtasks';

const isSubtasksToken = (token: string) => token.trim().toLowerCase() === SUBTASKS_KEY;

const isDescriptionToken = (token: string) => token.trim().toLowerCase() === DESCRIPTION_KEY;

const isExplicitlyIncluded = (
  selector: FieldSelector | undefined,
  matches: (token: string) => boolean
) => Boolean(includeOnly(selector)?.include?.some(matches));

const hasCustomOverride = (customFieldDefs: CustomFieldDefs, name: string) =>
  Object.hasOwn(customFieldDefs, name);

function formatSubtasksUnsupportedError(): string {
  return (
    'Unsupported field `subtasks`. `search` cannot project it — a Jira search page carries no ' +
    'subtask data, and reading it would cost one extra request per row. Drop `subtasks` from ' +
    '`--fields`, or run `jirallm fetch <KEY> --with-subtasks` for a single issue.'
  );
}

function formatSubtasksDroppedWarning(preset: PresetName | undefined): string {
  const source = preset ? `the \`${preset}\` preset lists` : 'the requested fields include';
  return (
    `Warning: ${source} \`subtasks\`, which \`search\` cannot project — ` +
    'a Jira search page carries no subtask data, so the key is omitted from the rows. Run ' +
    '`jirallm fetch <KEY> --with-subtasks` for a single issue.'
  );
}

function assertSubtasksNotRequested(
  selector: FieldSelector | undefined,
  customFieldDefs: CustomFieldDefs
): void {
  if (hasCustomOverride(customFieldDefs, SUBTASKS_KEY)) return;
  if (!isExplicitlyIncluded(selector, isSubtasksToken)) return;
  throw new Error(formatSubtasksUnsupportedError());
}

const descriptionIsOverridden = (customFieldDefs: CustomFieldDefs) =>
  hasCustomOverride(customFieldDefs, DESCRIPTION_KEY);

const descriptionExplicitlyRequested = (
  selector: FieldSelector | undefined,
  descriptionFormat: string | undefined
) => descriptionFormat !== undefined || isExplicitlyIncluded(selector, isDescriptionToken);

function assertDescriptionNotOverridden(
  selector: FieldSelector | undefined,
  customFieldDefs: CustomFieldDefs,
  descriptionFormat: string | undefined
): void {
  if (!descriptionIsOverridden(customFieldDefs)) return;
  if (!descriptionExplicitlyRequested(selector, descriptionFormat)) return;
  throw new Error(formatDescriptionOverriddenError());
}

function assertDescriptionRequested(
  descriptionFormat: string | undefined,
  friendlyKeys: readonly string[],
  selector: FieldSelector | undefined
): void {
  if (descriptionFormat === undefined) return;
  if (friendlyKeys.includes(DESCRIPTION_KEY)) return;
  if (isExplicitlyIncluded(selector, isDescriptionToken)) return;
  throw new Error(formatDescriptionFormatUnusedError());
}

const leaksSubtasks = (names: readonly string[], customFieldDefs: CustomFieldDefs) =>
  !hasCustomOverride(customFieldDefs, SUBTASKS_KEY) && names.some(isSubtasksToken);

const withoutSubtasks = (names: readonly string[], customFieldDefs: CustomFieldDefs) =>
  hasCustomOverride(customFieldDefs, SUBTASKS_KEY)
    ? [...names]
    : names.filter((name) => !isSubtasksToken(name));

async function resolveProjectionContext(
  client: JiraClient,
  friendlyKeys: readonly string[],
  customFieldDefs: CustomFieldDefs
): Promise<ProjectionContext> {
  const sprintFieldId = friendlyKeys.includes('sprint')
    ? customFieldDefs.sprint?.id ?? (await client.detectSprintFieldId())
    : undefined;
  const storyPointsFieldId = friendlyKeys.includes('storyPoints')
    ? customFieldDefs.storyPoints?.id ?? (await client.detectStoryPointsFieldId())
    : undefined;
  const epicFieldId = friendlyKeys.includes('epic')
    ? customFieldDefs.epic?.id ?? (await client.detectEpicLinkFieldId())
    : undefined;
  return { sprintFieldId, storyPointsFieldId, epicFieldId, customFieldDefs };
}

function epicFallbackIds(friendlyKeys: readonly string[], ctx: ProjectionContext) {
  if (ctx.epicFieldId) return [];
  if (!friendlyKeys.includes('epic')) return [];
  return [...COMMON_EPIC_FIELDS];
}

function withDiscoveredIds(
  jiraFieldIds: readonly string[],
  friendlyKeys: readonly string[],
  ctx: ProjectionContext
): string[] {
  const extra = [
    ...[ctx.sprintFieldId, ctx.storyPointsFieldId, ctx.epicFieldId].filter(
      (id): id is string => Boolean(id)
    ),
    ...epicFallbackIds(friendlyKeys, ctx),
  ];
  if (extra.length === 0) return [...jiraFieldIds];
  return [...new Set([...jiraFieldIds, ...extra])];
}

const withAttachmentField = (jiraFieldIds: readonly string[], rendersDescription: boolean) =>
  rendersDescription ? [...new Set([...jiraFieldIds, ATTACHMENT_FIELD_ID])] : [...jiraFieldIds];

type RowContext = {
  friendlyKeys: readonly string[];
  ctx: ProjectionContext;
  descriptionFormat: DescriptionFormat;
  rendersDescription: boolean;
};

function buildRow(
  issue: { key: string; fields: Record<string, unknown> },
  { friendlyKeys, ctx, descriptionFormat, rendersDescription }: RowContext
): SearchRow {
  const description = rendersDescription
    ? descriptionEntries(
        issue.fields.description,
        descriptionFormat,
        attachmentMetadata(issue.fields)
      )
    : {};
  const row: SearchRow = {
    key: issue.key,
    summary: (issue.fields.summary as string | undefined) ?? '',
    ...projectIssueFields(issue.fields, friendlyKeys, ctx),
    ...passThroughRawFields(issue.fields, friendlyKeys, ctx.customFieldDefs ?? {}),
    ...description,
  };
  if (friendlyKeys.includes('status') && row.status === undefined) row.status = 'Unknown';
  return row;
}

export async function runSearch(opts: SearchOptions): Promise<void> {
  const descriptionFormat = parseDescriptionFormat(opts.descriptionFormat);
  const { org, jql } = resolveSearchContext(opts);
  const profile = await loadOrgProfile({ org });
  const client = new JiraClient(profile.config, profile.apiToken);

  const customFieldDefs = profile.org.export?.customFieldDefs ?? {};
  const selector = opts.fields ? parseFieldsFlag(opts.fields) : undefined;
  const resolved = resolveFieldSet(selector, customFieldDefs, {
    alwaysFetch: SEARCH_ALWAYS_FETCH,
    defaultKeys: SEARCH_DEFAULT_KEYS,
    passThroughUnknown: true,
  });

  assertSubtasksNotRequested(selector, customFieldDefs);

  if (leaksSubtasks(resolved.friendlyKeys, customFieldDefs)) {
    console.warn(formatSubtasksDroppedWarning(selector?.preset));
  }
  const friendlyKeys = withoutSubtasks(resolved.friendlyKeys, customFieldDefs);
  const jiraFieldIds = withoutSubtasks(resolved.jiraFieldIds, customFieldDefs);

  assertDescriptionNotOverridden(selector, customFieldDefs, opts.descriptionFormat);
  if (descriptionIsOverridden(customFieldDefs)) {
    console.warn(formatDescriptionOverriddenWarning());
  }

  assertDescriptionRequested(opts.descriptionFormat, friendlyKeys, selector);

  await assertFieldsKnownToJira(client, selector, customFieldDefs);

  const rendersDescription =
    friendlyKeys.includes(DESCRIPTION_KEY) && !descriptionIsOverridden(customFieldDefs);
  const ctx = await resolveProjectionContext(client, friendlyKeys, customFieldDefs);
  const limit = opts.limit ? parseInt(opts.limit, 10) : 50;

  const page = await client.searchIssues(jql, {
    fields: withAttachmentField(
      withDiscoveredIds(jiraFieldIds, friendlyKeys, ctx),
      rendersDescription
    ),
    limit,
    nextPageToken: opts.nextPageToken || opts.cursor,
  });

  const rows = page.issues.map((issue) =>
    buildRow(
      { key: issue.key, fields: issue.fields as Record<string, unknown> },
      { friendlyKeys, ctx, descriptionFormat, rendersDescription }
    )
  );

  if (shouldOutputJson(opts)) {
    printJson({ issues: rows, nextPageToken: page.nextPageToken, isLast: page.isLast }, opts);
    return;
  }

  if (rows.length === 0) {
    console.log('No matching issues.');
    return;
  }
  console.log(`${rows.length} issue(s):`);
  for (const r of rows) {
    const assignee = r.assignee ? ` [${r.assignee}]` : '';
    console.log(
      `  ${r.key}  ${r.summary}  (${r.status ?? 'Unknown'})${assignee}${parentSuffix(r.parent)}`
    );
  }
  if (!page.isLast && page.nextPageToken) {
    console.log(`\nMore results — pass --cursor ${page.nextPageToken}`);
  }
}
