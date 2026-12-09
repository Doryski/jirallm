import type { JiraClient } from './jiraClient.js';
import {
  BUILT_IN_FIELDS,
  findUnknownFieldNames,
  formatUnresolvedFieldNamesError,
} from './exportFields.js';
import type { CustomFieldDefs, CustomFieldType, FieldSelector } from './exportFields.js';

export type FieldSchema = { type?: string; custom?: string; items?: string };
export type FieldCatalogEntry = { id: string; name?: string; custom?: boolean; schema?: FieldSchema };
export type FieldAlias = { token: string; ids: string[] };
export type CatalogRead = { entries: FieldCatalogEntry[]; problem?: string };
export type AdHocFieldResolution = {
  defs: CustomFieldDefs;
  ambiguous: FieldAlias[];
  unresolved: string[];
};

const WILDCARD_FIELD_IDS = ['*all', '*navigable'] as const;
const WILDCARD_FIELD_ID_SET: ReadonlySet<string> = new Set(WILDCARD_FIELD_IDS);
const DESCRIPTION_FIELD_ID = 'description';
const CUSTOM_FIELD_ID_PREFIX = 'customfield_';
const SPRINT_SCHEMA_MARKER = 'gh-sprint';

const SCHEMA_TYPE_TO_CUSTOM_FIELD_TYPE = {
  option: 'select',
  user: 'user',
  number: 'number',
  array: 'array',
} as const satisfies Record<string, CustomFieldType>;

export const includeOnly = (selector: FieldSelector | undefined) =>
  selector ? { ...selector, exclude: [] } : undefined;

export const isCatalogEntry = (value: unknown): value is FieldCatalogEntry => {
  if (typeof value !== 'object' || value === null) return false;
  return 'id' in value && typeof value.id === 'string';
};

const isJiraApiErrorLike = (err: unknown): err is { status: number; statusText: string } => {
  if (typeof err !== 'object' || err === null) return false;
  return 'isJiraApiError' in err && err.isJiraApiError === true && 'status' in err;
};

const describeCatalogError = (err: unknown) => {
  if (isJiraApiErrorLike(err)) return `HTTP ${err.status} ${err.statusText}`.trim();
  return err instanceof Error ? err.message : String(err);
};

export type FieldCatalogClient = { listFields(): Promise<unknown> };

export async function readFieldCatalog(client: FieldCatalogClient): Promise<CatalogRead> {
  try {
    const response: unknown = await client.listFields();
    if (!Array.isArray(response)) return { entries: [], problem: 'unexpected response shape' };
    const entries = response.filter(isCatalogEntry);
    if (entries.length === 0) return { entries, problem: 'it listed no usable fields' };
    return { entries };
  } catch (err) {
    return { entries: [], problem: describeCatalogError(err) };
  }
}

const isSchemaTypeKey = (type: string): type is keyof typeof SCHEMA_TYPE_TO_CUSTOM_FIELD_TYPE =>
  Object.hasOwn(SCHEMA_TYPE_TO_CUSTOM_FIELD_TYPE, type);

export function inferCustomFieldType(schema: FieldSchema | undefined): CustomFieldType {
  if (schema?.custom?.includes(SPRINT_SCHEMA_MARKER)) return 'sprint';
  const type = schema?.type;
  if (type && isSchemaTypeKey(type)) return SCHEMA_TYPE_TO_CUSTOM_FIELD_TYPE[type];
  return 'scalar';
}

const isFriendlyFieldName = (token: string, customFieldDefs: CustomFieldDefs) => {
  const lowered = token.toLowerCase();
  const names = [...BUILT_IN_FIELDS, ...Object.keys(customFieldDefs)];
  return names.some((name) => name.toLowerCase() === lowered);
};

const findEntriesForAlias = (token: string, catalog: readonly FieldCatalogEntry[]) => {
  const lowered = token.toLowerCase();
  const byId = catalog.filter((field) => field.id.toLowerCase() === lowered);
  if (byId.length > 0) return byId;
  return catalog.filter((field) => field.name?.toLowerCase() === lowered);
};

export const findIdsForAlias = (token: string, catalog: readonly FieldCatalogEntry[]) =>
  findEntriesForAlias(token, catalog).map((field) => field.id);

export function formatAlias({ token, ids }: FieldAlias): string {
  if (ids.length === 1) return `"${token}" → "${ids[0]}"`;
  const quoted = ids.map((id) => `"${id}"`).join(', ');
  return `"${token}" → ${quoted} (${ids.length} fields share that name — pick one)`;
}

export function formatFieldNamesNotIdsError(aliases: readonly FieldAlias[]): string {
  const label = aliases.length > 1 ? 'fields' : 'field';
  const quoted = aliases.map(({ token }) => `"${token}"`).join(', ');
  const listed = aliases.map(formatAlias).join(', ');
  return (
    `Unknown ${label} ${quoted}. \`search\` matches raw Jira field IDs, not display names — ` +
    `pass the id instead: ${listed}.`
  );
}

export function formatAmbiguousFieldNamesError(aliases: readonly FieldAlias[]): string {
  const label = aliases.length > 1 ? 'fields' : 'field';
  const listed = aliases.map(formatAlias).join(', ');
  return `Ambiguous ${label}: ${listed}. Pass the field id instead, e.g. --fields "+${aliases[0].ids[0]}".`;
}

export const catalogNames = (catalog: readonly FieldCatalogEntry[]) =>
  catalog.map((field) => field.name).filter((name): name is string => Boolean(name));

const isCustomCatalogEntry = (field: FieldCatalogEntry) =>
  field.custom === true || field.id.toLowerCase().startsWith(CUSTOM_FIELD_ID_PREFIX);

export function resolveAdHocFieldDefs(
  tokens: readonly string[],
  catalog: readonly FieldCatalogEntry[]
): AdHocFieldResolution {
  const customCatalog = catalog.filter(isCustomCatalogEntry);
  const matched = tokens.map((token) => ({ token, entries: findEntriesForAlias(token, customCatalog) }));
  const defs: CustomFieldDefs = Object.fromEntries(
    matched
      .filter(({ entries }) => entries.length === 1)
      .map(({ token, entries: [entry] }) => [
        token,
        { id: entry.id, type: inferCustomFieldType(entry.schema) },
      ])
  );
  const ambiguous = matched
    .filter(({ entries }) => entries.length > 1)
    .map(({ token, entries }) => ({ token, ids: entries.map((field) => field.id) }));
  const unresolved = matched.filter(({ entries }) => entries.length === 0).map(({ token }) => token);
  return { defs, ambiguous, unresolved };
}

export async function assertFieldsKnownToJira(
  client: JiraClient,
  selector: FieldSelector | undefined,
  customFieldDefs: CustomFieldDefs
): Promise<void> {
  const unknown = findUnknownFieldNames(includeOnly(selector), customFieldDefs).filter(
    (name) => !WILDCARD_FIELD_ID_SET.has(name.toLowerCase()) && name !== DESCRIPTION_FIELD_ID
  );
  if (unknown.length === 0) return;

  const { entries, problem } = await readFieldCatalog(client);
  if (problem) {
    console.warn(
      `Warning: could not verify --fields against this Jira instance (${problem}) — ` +
        'proceeding without checking the requested field names.'
    );
    return;
  }

  const catalogIds = entries.map((field) => field.id);
  const unresolved = unknown.filter((name) => !catalogIds.includes(name));
  if (unresolved.length === 0) return;

  const aliases = unresolved
    .filter((token) => !isFriendlyFieldName(token, customFieldDefs))
    .map((token) => ({ token, ids: findIdsForAlias(token, entries) }))
    .filter(({ ids }) => ids.length > 0);
  const aliased = new Set(aliases.map(({ token }) => token));
  const unmatched = unresolved.filter((name) => !aliased.has(name));

  const messages = [
    aliases.length > 0 ? formatFieldNamesNotIdsError(aliases) : '',
    unmatched.length > 0
      ? formatUnresolvedFieldNamesError(unmatched, catalogIds, customFieldDefs)
      : '',
  ].filter(Boolean);
  throw new Error(messages.join('\n'));
}
