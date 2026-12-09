import type {
  JiraComponent,
  JiraCreateField,
  JiraIssueLinkType,
  JiraIssueType,
  JiraProject,
  JiraStatus,
  JiraVersion,
} from './jiraClient';

type FieldMetaInput = {
  id: string;
  name: string;
  schema?: { type?: string };
};

export const slimIssueType = ({ id, name, subtask }: JiraIssueType) => ({ id, name, subtask });

export const slimComponent = ({ id, name }: JiraComponent) => ({ id, name });

export const slimVersion = ({ id, name, released, archived }: JiraVersion) => ({
  id,
  name,
  released,
  archived,
});

export const slimStatus = ({ id, name, statusCategory }: JiraStatus) => ({
  id,
  name,
  category: statusCategory?.key,
});

export const slimLinkType = ({ id, name, inward, outward }: JiraIssueLinkType) => ({
  id,
  name,
  inward,
  outward,
});

export const slimProject = ({ id, key, name }: JiraProject) => ({ id, key, name });

export const slimField = ({ id, name, schema }: FieldMetaInput) => ({
  id,
  name,
  schemaType: schema?.type ?? null,
});

export const slimRequiredField = ({ fieldId, name, schemaType, allowedValues }: JiraCreateField) => ({
  fieldId,
  name,
  schemaType,
  ...(allowedValues ? { allowedValues } : {}),
});
