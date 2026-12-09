import { loadOrgProfile } from '../../lib/config.js';
import { JiraClient } from '../../lib/jiraClient.js';
import { projectUrl } from '../../lib/browseUrl.js';
import type { CustomFieldDefs } from '../../lib/exportFields.js';
import {
  slimComponent,
  slimIssueType,
  slimRequiredField,
  slimStatus,
  slimVersion,
} from '../../lib/slimMeta.js';
import { resolveOrg } from '../resolveOrg.js';
import { printJson, shouldOutputJson } from '../jsonOutput.js';

export type ProjectMetaOptions = {
  projectKey: string;
  org?: string;
  type?: string;
  json?: boolean;
  pick?: string;
};

type ProjectMetaClient = Pick<
  JiraClient,
  | 'listIssueTypes'
  | 'listComponents'
  | 'listVersions'
  | 'listStatuses'
  | 'detectSprintFieldId'
  | 'getCreateFields'
>;

const CUSTOM_FIELD_ID_RE = /^customfield_\d+$/;

export const CREATE_SYSTEM_FIELDS = ['project', 'issuetype', 'summary'] as const;

const isSystemField = (fieldId: string) =>
  CREATE_SYSTEM_FIELDS.some((systemId) => systemId === fieldId);

async function resolveSprintFieldId(
  client: ProjectMetaClient,
  customFieldDefs: CustomFieldDefs | undefined
): Promise<string | undefined> {
  const configured = customFieldDefs?.sprint?.id;
  if (configured && CUSTOM_FIELD_ID_RE.test(configured)) return configured;
  return client.detectSprintFieldId();
}

async function readRequiredFields(client: ProjectMetaClient, projectKey: string, type: string) {
  const fields = await client.getCreateFields(projectKey, type);
  return fields.filter((f) => f.required && !isSystemField(f.fieldId)).map(slimRequiredField);
}

type MetaContext = {
  client: ProjectMetaClient;
  org: string;
  baseUrl: string;
  customFieldDefs: CustomFieldDefs | undefined;
};

export async function collectProjectMeta(
  { client, org, baseUrl, customFieldDefs }: MetaContext,
  projectKey: string,
  type: string | undefined
) {
  const [issueTypes, components, versions, statuses, sprintFieldId, requiredFields] =
    await Promise.all([
      client.listIssueTypes(projectKey),
      client.listComponents(projectKey),
      client.listVersions(projectKey),
      client.listStatuses(projectKey),
      resolveSprintFieldId(client, customFieldDefs),
      type ? readRequiredFields(client, projectKey, type) : undefined,
    ]);

  return {
    org,
    project: { key: projectKey, url: projectUrl(baseUrl, projectKey) },
    issueTypes: issueTypes.map(slimIssueType),
    components: components.map(slimComponent),
    versions: versions.map(slimVersion),
    statuses: statuses.map(slimStatus),
    sprintField: sprintFieldId ? { id: sprintFieldId } : null,
    ...(requiredFields ? { requiredFields } : {}),
  };
}

type ProjectMeta = Awaited<ReturnType<typeof collectProjectMeta>>;
type RequiredField = NonNullable<ProjectMeta['requiredFields']>[number];

const joinOrNone = (items: string[]) => (items.length === 0 ? 'none' : items.join(', '));

const issueTypeLabel = ({ name, subtask }: ProjectMeta['issueTypes'][number]) =>
  subtask ? `${name} (subtask)` : name;

function versionLabel({ name, released, archived }: ProjectMeta['versions'][number]): string {
  if (archived) return `${name} [archived]`;
  if (released) return `${name} [released]`;
  return name;
}

function requiredFieldLabel({ fieldId, name, allowedValues }: RequiredField): string {
  const base = `${name} [${fieldId}]`;
  if (!allowedValues?.length) return base;
  return `${base} (options: ${allowedValues.join(', ')})`;
}

export function formatProjectMeta(meta: ProjectMeta, type: string | undefined): string[] {
  const lines = [
    `Project ${meta.project.key} (org ${meta.org}) ${meta.project.url}`,
    `Issue types: ${joinOrNone(meta.issueTypes.map(issueTypeLabel))}`,
    `Components: ${joinOrNone(meta.components.map((c) => c.name))}`,
    `Versions: ${joinOrNone(meta.versions.map(versionLabel))}`,
    `Statuses: ${joinOrNone(meta.statuses.map((s) => s.name))}`,
    `Sprint field: ${meta.sprintField?.id ?? 'none'}`,
  ];
  if (!type || !meta.requiredFields) return lines;
  return [...lines, `Required fields (${type}): ${joinOrNone(meta.requiredFields.map(requiredFieldLabel))}`];
}

export async function runProjectMeta(opts: ProjectMetaOptions): Promise<void> {
  const org = resolveOrg(undefined, opts.org, opts.projectKey);
  const profile = await loadOrgProfile({ org });
  const client = new JiraClient(profile.config, profile.apiToken);

  const meta = await collectProjectMeta(
    {
      client,
      org: profile.org.name,
      baseUrl: profile.config.baseUrl,
      customFieldDefs: profile.org.export?.customFieldDefs,
    },
    opts.projectKey,
    opts.type
  );

  if (shouldOutputJson(opts)) {
    printJson(meta, opts);
    return;
  }
  for (const line of formatProjectMeta(meta, opts.type)) console.log(line);
}
