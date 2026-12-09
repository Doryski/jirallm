import { loadOrgProfile, resolveOptionalProjectKey } from '../../lib/config.js';
import { JiraClient, type JiraCreateField } from '../../lib/jiraClient.js';
import { slimField, slimRequiredField } from '../../lib/slimMeta.js';
import { resolveOrg } from '../resolveOrg.js';
import { printJson, shouldOutputJson } from '../jsonOutput.js';

export type FieldsOptions = {
  org?: string;
  project?: string;
  type?: string;
  json?: boolean;
  pick?: string;
  raw?: boolean;
};

type FieldsClient = Pick<JiraClient, 'getCreateFields' | 'listFields'>;

const slimCreateField = (field: JiraCreateField) => ({
  ...slimRequiredField(field),
  required: field.required,
});

function printCreateFields(type: string, custom: JiraCreateField[]): void {
  if (custom.length === 0) {
    console.log(`No custom fields on the ${type} create screen.`);
    return;
  }
  console.log(`${custom.length} custom field(s) on the ${type} create screen:`);
  for (const f of custom) {
    const req = f.required ? ' (required)' : '';
    console.log(`  ${f.name} [${f.fieldId}]${req}`);
    if (f.allowedValues?.length) {
      console.log(`    options: ${f.allowedValues.join(', ')}`);
    }
  }
}

async function runCreateFields(
  client: FieldsClient,
  projectKey: string,
  type: string,
  opts: FieldsOptions
): Promise<void> {
  const fields = await client.getCreateFields(projectKey, type);
  const custom = fields.filter((f) => f.fieldId.startsWith('customfield_'));

  if (shouldOutputJson(opts)) {
    printJson(opts.raw ? custom : custom.map(slimCreateField), opts);
    return;
  }
  printCreateFields(type, custom);
}

async function runCustomFieldList(client: FieldsClient, opts: FieldsOptions): Promise<void> {
  const all = await client.listFields();
  const custom = all.filter((f) => f.custom);

  if (shouldOutputJson(opts)) {
    printJson(opts.raw ? custom : custom.map(slimField), opts);
    return;
  }
  if (custom.length === 0) {
    console.log('No custom fields found.');
    return;
  }
  console.log(`${custom.length} custom field(s):`);
  for (const f of custom) {
    console.log(`  ${f.name} [${f.id}]`);
  }
  console.log('\nUse --type <issueType> to see allowed values for select fields.');
}

export async function runFields(opts: FieldsOptions): Promise<void> {
  const org = resolveOrg(undefined, opts.org, opts.project);
  const profile = await loadOrgProfile({ org });
  const client = new JiraClient(profile.config, profile.apiToken);
  const projectKey = resolveOptionalProjectKey(profile.org, opts.project);

  if (!opts.type) {
    await runCustomFieldList(client, opts);
    return;
  }
  if (!projectKey) {
    throw new Error(
      `Cannot resolve a project for --type on org "${profile.org.name}". ` +
        'Pass --project (-P) to select one.'
    );
  }
  await runCreateFields(client, projectKey, opts.type, opts);
}
