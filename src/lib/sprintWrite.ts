import type { CustomFieldDefs } from './exportFields.js';
import { readFieldCatalog } from './fieldCatalog.js';
import type { JiraBoard, JiraPage, JiraSprint } from './jiraClient.js';

/** The subset of JiraClient that sprint resolution needs — keeps this unit testable. */
export type SprintResolveClient = {
  detectSprintFieldId(): Promise<string | undefined>;
  listFields(): Promise<unknown>;
  listBoards(opts: { projectKey?: string; type?: 'scrum' }): Promise<JiraPage<JiraBoard>>;
  findBoardByName(name: string): Promise<JiraBoard>;
  listSprints(
    boardId: number,
    opts: { state?: 'active' }
  ): Promise<JiraPage<JiraSprint>>;
};

const CUSTOM_FIELD_ID_RE = /^customfield_\d+$/;

/** `--sprint none` / `--sprint null` takes the issue out of its sprint. */
function isClearToken(value: string): boolean {
  return value === 'none' || value === 'null';
}

async function resolveBoardId(
  client: SprintResolveClient,
  projectKey: string,
  boardName?: string
): Promise<number> {
  if (boardName) {
    const board = await client.findBoardByName(boardName);
    return board.id;
  }
  const boards = (await client.listBoards({ projectKey, type: 'scrum' })).values;
  if (boards.length === 0) {
    throw new Error(
      `No scrum board found for project ${projectKey} to resolve --sprint active. Pass --board <name>.`
    );
  }
  if (boards.length > 1) {
    const names = boards.map((b) => b.name).join(', ');
    throw new Error(
      `Multiple scrum boards for project ${projectKey}: ${names}. Pass --board <name> to pick one.`
    );
  }
  return boards[0].id;
}

async function resolveActiveSprintId(
  client: SprintResolveClient,
  projectKey: string,
  boardName?: string
): Promise<number> {
  const boardId = await resolveBoardId(client, projectKey, boardName);
  const page = await client.listSprints(boardId, { state: 'active' });
  const active = page.values.find((s) => s.state === 'active') ?? page.values[0];
  if (!active) {
    throw new Error(`No active sprint on board ${boardId}.`);
  }
  return active.id;
}

export type SprintFieldWrite = { fieldId: string; sprintId: number | null };
export type SprintResolveOptions = {
  projectKey: string;
  board?: string;
  customFieldDefs?: CustomFieldDefs;
};
export type ResolvedSprintFields = {
  customFields: Record<string, unknown> | undefined;
  warnings: string[];
};

const SPRINT_FIELD_CONFIG_HINT =
  'under [orgs.<org>.export.custom_fields] ' +
  'as `sprint = { id = "customfield_NNNNN", type = "sprint" }`, or set it via ' +
  '--field customfield_NNNNN:number=<id>.';

export const SPRINT_NONE_IGNORED_WARNING = '--sprint none ignored: this Jira site has no Sprint field';

export const formatUnreadableCatalogError = (problem: string) =>
  `Could not read the Jira field catalog (${problem}), so the Sprint field cannot be detected. ` +
  `Configure it ${SPRINT_FIELD_CONFIG_HINT}`;

export const NO_SPRINT_FIELD_ERROR =
  'This Jira site has no Sprint field (sprints are not enabled — they need Jira Software ' +
  `with a scrum board). Drop --sprint, or configure the field ${SPRINT_FIELD_CONFIG_HINT}`;

async function findSprintFieldId(
  client: SprintResolveClient,
  opts: SprintResolveOptions
): Promise<string | undefined> {
  const configured = opts.customFieldDefs?.sprint?.id;
  if (configured && CUSTOM_FIELD_ID_RE.test(configured)) return configured;
  return client.detectSprintFieldId();
}

async function readCatalogProblem(client: SprintResolveClient): Promise<string | undefined> {
  const { problem } = await readFieldCatalog(client);
  return problem;
}

const missingSprintFieldError = (problem: string | undefined) =>
  new Error(problem ? formatUnreadableCatalogError(problem) : NO_SPRINT_FIELD_ERROR);

async function resolveSprintId(
  client: SprintResolveClient,
  value: string,
  opts: SprintResolveOptions
): Promise<number | null> {
  if (isClearToken(value)) return null;
  if (value === 'active') return resolveActiveSprintId(client, opts.projectKey, opts.board);
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) {
    throw new Error(`Invalid --sprint "${value}". Expected a sprint id, "active", or "none".`);
  }
  return n;
}

export async function resolveSprintFieldWrite(
  client: SprintResolveClient,
  value: string,
  opts: SprintResolveOptions
): Promise<SprintFieldWrite> {
  const fieldId = await findSprintFieldId(client, opts);
  if (!fieldId) throw missingSprintFieldError(await readCatalogProblem(client));
  return { fieldId, sprintId: await resolveSprintId(client, value, opts) };
}

export async function withResolvedSprint(
  client: SprintResolveClient,
  customFields: Record<string, unknown> | undefined,
  sprint: string | undefined,
  opts: SprintResolveOptions
): Promise<ResolvedSprintFields> {
  if (sprint === undefined) return { customFields, warnings: [] };
  const fieldId = await findSprintFieldId(client, opts);
  if (fieldId) {
    const sprintId = await resolveSprintId(client, sprint, opts);
    return { customFields: { ...(customFields ?? {}), [fieldId]: sprintId }, warnings: [] };
  }
  const problem = await readCatalogProblem(client);
  if (problem || !isClearToken(sprint)) throw missingSprintFieldError(problem);
  return { customFields, warnings: [SPRINT_NONE_IGNORED_WARNING] };
}

