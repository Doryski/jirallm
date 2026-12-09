export type AttachmentRef = { id: string; filename: string };

export type KeptAttachment = AttachmentRef & { reason: string };

export type CleanupPlan = { toDelete: AttachmentRef[]; kept: KeptAttachment[] };

export const KEPT_REASONS = {
  referenced: 'still referenced on the issue',
  referencedElsewhere: 'referenced elsewhere',
} as const;

const ATTACHMENT_URL_PATTERNS = [
  /\/attachment\/(?:content|thumbnail)\/(\d+)/g,
  /\/secure\/(?:attachment|thumbnail)\/(\d+)\//g,
  /data-attachment-id=["'](\d+)["']/g,
] as const;

export function extractAttachmentIds(html: string | undefined): Set<string> {
  if (!html) return new Set();
  return new Set(
    ATTACHMENT_URL_PATTERNS.flatMap((pattern) => [...html.matchAll(pattern)].map((match) => match[1]))
  );
}

export function referencedAttachmentIds(htmls: ReadonlyArray<string | undefined>): Set<string> {
  return new Set(htmls.flatMap((html) => [...extractAttachmentIds(html)]));
}

export function orphanedAttachmentIds(
  before: Iterable<string>,
  referencedAfter: ReadonlySet<string>
): string[] {
  return [...new Set(before)].filter((id) => !referencedAfter.has(id));
}

export function planAttachmentCleanup(input: {
  candidates: Iterable<string>;
  referenced: ReadonlySet<string>;
  attachments: ReadonlyArray<AttachmentRef>;
  reason?: string;
}): CleanupPlan {
  const onIssue = [...new Set(input.candidates)].flatMap((id) => {
    const found = input.attachments.find((attachment) => attachment.id === id);
    return found ? [found] : [];
  });
  const orphaned = new Set(orphanedAttachmentIds(onIssue.map(({ id }) => id), input.referenced));
  const reason = input.reason ?? KEPT_REASONS.referenced;
  return {
    toDelete: onIssue.filter(({ id }) => orphaned.has(id)),
    kept: onIssue.filter(({ id }) => !orphaned.has(id)).map((attachment) => ({ ...attachment, reason })),
  };
}
