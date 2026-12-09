import type { JiraClient } from '../lib/jiraClient.js';
import {
  KEPT_REASONS,
  planAttachmentCleanup,
  referencedAttachmentIds,
  type AttachmentRef,
  type CleanupPlan,
  type KeptAttachment,
} from '../lib/attachmentRefs.js';

export type CleanupError = { id: string; filename?: string; error: string };

export type CleanupOutcome = {
  deletedAttachments: AttachmentRef[];
  keptAttachments: KeptAttachment[];
  cleanupErrors: CleanupError[];
};

export type RemovalPreview = { attachmentsToDelete: AttachmentRef[]; keptAttachments: KeptAttachment[] };

export type ReplacementPreview = { attachmentsToCheck: AttachmentRef[]; keptAttachments: KeptAttachment[] };

type ReferenceScope = { excludeCommentId?: string; excludeDescription?: boolean };

type CleanupClient = Pick<JiraClient, 'fetchAttachmentReferences' | 'fetchIssueComments' | 'deleteAttachment'>;

const EMPTY_PLAN: CleanupPlan = { toDelete: [], kept: [] };

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function describeAttachment({ id, filename }: { id: string; filename?: string }): string {
  return filename ? `${filename} (${id})` : id;
}

export async function readIssueReferences(
  client: CleanupClient,
  issueKey: string,
  scope: ReferenceScope = {}
) {
  const [issue, comments] = await Promise.all([
    client.fetchAttachmentReferences(issueKey),
    client.fetchIssueComments(issueKey, { rendered: true }),
  ]);
  const commentHtml = comments
    .filter((comment) => comment.id !== scope.excludeCommentId)
    .map((comment) => comment.renderedBody);
  const descriptionHtml = scope.excludeDescription ? [] : [issue.renderedDescription];
  return {
    attachments: issue.attachments,
    referenced: referencedAttachmentIds([...descriptionHtml, ...commentHtml]),
  };
}

async function planExcluding(
  client: CleanupClient,
  issueKey: string,
  candidates: ReadonlySet<string>,
  scope: ReferenceScope
): Promise<CleanupPlan> {
  if (candidates.size === 0) return EMPTY_PLAN;
  const refs = await readIssueReferences(client, issueKey, scope);
  return planAttachmentCleanup({ candidates, ...refs, reason: KEPT_REASONS.referencedElsewhere });
}

export async function previewRemovalCleanup(
  client: CleanupClient,
  issueKey: string,
  candidates: ReadonlySet<string>,
  scope: ReferenceScope
): Promise<RemovalPreview> {
  const plan = await planExcluding(client, issueKey, candidates, scope);
  return { attachmentsToDelete: plan.toDelete, keptAttachments: plan.kept };
}

export async function previewReplacementCleanup(
  client: CleanupClient,
  issueKey: string,
  candidates: ReadonlySet<string>,
  scope: ReferenceScope
): Promise<ReplacementPreview> {
  const plan = await planExcluding(client, issueKey, candidates, scope);
  return { attachmentsToCheck: plan.toDelete, keptAttachments: plan.kept };
}

async function tryDelete(
  client: Pick<JiraClient, 'deleteAttachment'>,
  attachment: AttachmentRef
): Promise<CleanupError | undefined> {
  try {
    await client.deleteAttachment(attachment.id);
    return undefined;
  } catch (err) {
    return { ...attachment, error: errorMessage(err) };
  }
}

async function deleteEach(
  client: Pick<JiraClient, 'deleteAttachment'>,
  attachments: ReadonlyArray<AttachmentRef>
): Promise<CleanupError[]> {
  const errors: CleanupError[] = [];
  for (const attachment of attachments) {
    const error = await tryDelete(client, attachment);
    if (error) errors.push(error);
  }
  return errors;
}

function warnCleanupErrors(errors: CleanupError[]): void {
  for (const error of errors) {
    console.warn(`Warning: could not delete orphaned attachment ${describeAttachment(error)}: ${error.error}`);
  }
}

function unverifiedOutcome(candidates: ReadonlySet<string>, err: unknown): CleanupOutcome {
  const error = `could not verify references, nothing deleted: ${errorMessage(err)}`;
  return {
    deletedAttachments: [],
    keptAttachments: [],
    cleanupErrors: [...candidates].map((id) => ({ id, error })),
  };
}

async function planAfterChange(
  client: CleanupClient,
  issueKey: string,
  candidates: ReadonlySet<string>
): Promise<{ plan: CleanupPlan } | { error: unknown }> {
  try {
    const refs = await readIssueReferences(client, issueKey);
    return { plan: planAttachmentCleanup({ candidates, ...refs }) };
  } catch (error) {
    return { error };
  }
}

export async function deleteOrphanedAttachments(
  client: CleanupClient,
  issueKey: string,
  candidates: ReadonlySet<string>
): Promise<CleanupOutcome> {
  if (candidates.size === 0) return { deletedAttachments: [], keptAttachments: [], cleanupErrors: [] };
  const result = await planAfterChange(client, issueKey, candidates);
  if ('error' in result) {
    const outcome = unverifiedOutcome(candidates, result.error);
    warnCleanupErrors(outcome.cleanupErrors);
    return outcome;
  }
  const cleanupErrors = await deleteEach(client, result.plan.toDelete);
  warnCleanupErrors(cleanupErrors);
  const failed = new Set(cleanupErrors.map(({ id }) => id));
  return {
    deletedAttachments: result.plan.toDelete.filter(({ id }) => !failed.has(id)),
    keptAttachments: result.plan.kept,
    cleanupErrors,
  };
}

export function cleanupJson(outcome: CleanupOutcome | undefined) {
  if (!outcome) return {};
  return {
    deletedAttachments: outcome.deletedAttachments,
    keptAttachments: outcome.keptAttachments,
    ...(outcome.cleanupErrors.length > 0 ? { cleanupErrors: outcome.cleanupErrors } : {}),
  };
}

export function printCleanupOutcome(outcome: CleanupOutcome | undefined): void {
  for (const attachment of outcome?.deletedAttachments ?? []) {
    console.log(`  deleted attachment ${describeAttachment(attachment)} (no longer referenced)`);
  }
}

export function printRemovalPreview(preview: RemovalPreview | undefined): void {
  for (const attachment of preview?.attachmentsToDelete ?? []) {
    console.log(`  would delete attachment ${describeAttachment(attachment)} (embedded only here)`);
  }
  printKept(preview?.keptAttachments);
}

export function printReplacementPreview(preview: ReplacementPreview | undefined): void {
  for (const attachment of preview?.attachmentsToCheck ?? []) {
    console.log(
      `  would delete attachment ${describeAttachment(attachment)} unless the new content still embeds it`
    );
  }
  printKept(preview?.keptAttachments);
}

function printKept(kept: KeptAttachment[] | undefined): void {
  for (const attachment of kept ?? []) {
    console.log(`  would keep attachment ${describeAttachment(attachment)} (${attachment.reason})`);
  }
}

export async function rollbackUploads(
  client: Pick<JiraClient, 'deleteAttachment'>,
  uploads: ReadonlyArray<AttachmentRef>
): Promise<void> {
  if (uploads.length === 0) return;
  const errors = await deleteEach(client, uploads);
  for (const error of errors) {
    console.error(
      `Warning: could not roll back uploaded attachment ${describeAttachment(error)}: ${error.error}`
    );
  }
  const removed = uploads.length - errors.length;
  if (removed > 0) console.error(`Rolled back ${removed} uploaded attachment(s) after the error.`);
}

export async function withUploadRollback<T>(
  client: Pick<JiraClient, 'deleteAttachment'>,
  pending: () => ReadonlyArray<AttachmentRef>,
  save: () => Promise<T>
): Promise<T> {
  try {
    return await save();
  } catch (err) {
    await rollbackUploads(client, pending());
    throw err;
  }
}
