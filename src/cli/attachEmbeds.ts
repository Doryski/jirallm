import { stat } from 'fs/promises';
import { basename } from 'path';
import type { JiraClient } from '../lib/jiraClient.js';
import {
  applyMediaSingle,
  buildMediaEmbedBlock,
  describeMedia,
  isExistingFile,
  isImageFile,
  mediaMarker,
  parseImageLayout,
  parseMediaSpec,
  parseImageWidth,
  placeMediaMarkers,
  type AdfNode,
  type EmbeddedMedia,
  type FileCheck,
  type MediaLayoutOptions,
  type MediaSpec,
  type RespecifiedMedia,
} from '../lib/adfMedia.js';
import type { AttachmentRef } from '../lib/attachmentRefs.js';
import {
  pickReusable,
  sameNamedAttachments,
  sha256File,
  takenNames,
  uniqueFilename,
  type IssueAttachment,
  type UploadTarget,
} from '../lib/attachmentReuse.js';
import { withUploadRollback } from './attachmentCleanup.js';

export type AttachOptions = {
  attach?: string[];
  attachImages?: string[];
  attachMedia?: string[];
  imageLayout?: string;
  imageWidth?: string;
};

export type UploadedRef = AttachmentRef & { token: string };

export type PreparedAttachments = {
  body: string;
  attachedNames: string[];
  media: EmbeddedMedia[];
  layout: MediaLayoutOptions;
  uploads: UploadedRef[];
  reused: AttachmentRef[];
  renamed: RenamedUpload[];
};

export function previewMedia(media: EmbeddedMedia[], layout: MediaLayoutOptions) {
  return media.map((item) => ({
    filename: item.filename,
    kind: item.kind,
    caption: item.caption,
    layout: layout.layout,
    width: layout.width,
    pixels: item.size,
  }));
}

export function reportWarnings(warnings: string[]): void {
  for (const warning of warnings) console.warn(`Warning: ${warning}`);
}

export async function embedCommentImages(
  client: JiraClient,
  issueKey: string,
  commentId: string,
  media: EmbeddedMedia[],
  layout: MediaLayoutOptions,
  preserved: AdfNode[] = []
): Promise<void> {
  const warnings = await applyMediaSingle(
    {
      get: async () => (await client.getComment(issueKey, commentId)).body,
      put: (doc) => client.updateCommentAdf(issueKey, commentId, doc),
    },
    media,
    layout,
    preserved
  );
  reportWarnings(warnings);
}

export async function embedDescriptionImages(
  client: JiraClient,
  issueKey: string,
  media: EmbeddedMedia[],
  layout: MediaLayoutOptions
): Promise<void> {
  const warnings = await applyMediaSingle(
    {
      get: () => client.getIssueDescriptionAdf(issueKey),
      put: (doc) => client.updateIssueDescriptionAdf(issueKey, doc),
    },
    media,
    layout
  );
  reportWarnings(warnings);
}

export function respecifiedMediaFrom(opts: AttachOptions, prepared: PreparedAttachments): RespecifiedMedia {
  const paths = [...(opts.attach ?? []), ...prepared.media.map((item) => item.source)];
  return {
    filenames: [...new Set([...prepared.attachedNames, ...paths])],
    captions: prepared.media.flatMap((item) => (item.caption ? [item.caption] : [])),
  };
}

export function embedForAttachment(filename: string): string {
  return isImageFile(filename) ? `!${filename}|thumbnail!` : `[^${filename}]`;
}

export function resolveMediaLayout(opts: AttachOptions): MediaLayoutOptions {
  return { layout: parseImageLayout(opts.imageLayout), width: parseImageWidth(opts.imageWidth) };
}

export function hasAttachments(opts: AttachOptions): boolean {
  return [opts.attach, opts.attachImages, opts.attachMedia].some((list) => (list?.length ?? 0) > 0);
}

type ReuseClient = Pick<JiraClient, 'uploadAttachment' | 'fetchIssueAttachments' | 'hashAttachment'>;

export type RenamedUpload = { from: string; to: string; id: string };

type PlacedFile = { filename: string; uploaded: AttachmentRef[]; reused?: AttachmentRef; renamedFrom?: string };

type UploadLedger = {
  known: IssueAttachment[];
  uploads: UploadedRef[];
  reused: AttachmentRef[];
  renamed: RenamedUpload[];
};

async function matchesLocalFile(client: ReuseClient, attachment: IssueAttachment, filePath: string) {
  if (!attachment.content) return false;
  try {
    const [remote, local] = await Promise.all([client.hashAttachment(attachment.content), sha256File(filePath)]);
    return remote === local;
  } catch {
    return false;
  }
}

async function resolveUploadTarget(
  client: ReuseClient,
  known: ReadonlyArray<IssueAttachment>,
  filePath: string
): Promise<UploadTarget> {
  const name = basename(filePath);
  if (sameNamedAttachments(known, name).length === 0) return { action: 'upload', filename: name };
  const { size } = await stat(filePath);
  const candidate = pickReusable(known, name, size);
  if (candidate && (await matchesLocalFile(client, candidate, filePath))) {
    return { action: 'reuse', attachment: candidate };
  }
  return { action: 'upload', filename: uniqueFilename(name, takenNames(known)) };
}

async function uploadAs(client: ReuseClient, issueKey: string, filePath: string, filename: string) {
  if (filename === basename(filePath)) return client.uploadAttachment(issueKey, filePath);
  return client.uploadAttachment(issueKey, filePath, filename);
}

async function placeFile(
  client: ReuseClient,
  issueKey: string,
  known: ReadonlyArray<IssueAttachment>,
  filePath: string
): Promise<PlacedFile & { created: IssueAttachment[] }> {
  const target = await resolveUploadTarget(client, known, filePath);
  if (target.action === 'reuse') {
    const reused = { id: target.attachment.id, filename: target.attachment.filename };
    return { filename: reused.filename, uploaded: [], reused, created: [] };
  }
  const response = await uploadAs(client, issueKey, filePath, target.filename);
  const created = response.flatMap((item) => (item.id === undefined ? [] : [{ ...item, id: String(item.id) }]));
  const filename = created[0]?.filename ?? target.filename;
  const uploaded = created.map(({ id }) => ({ id, filename }));
  const renamedFrom = filename === basename(filePath) ? undefined : basename(filePath);
  return { filename, uploaded, renamedFrom, created };
}

async function placeOrPreview(
  client: ReuseClient,
  issueKey: string,
  ledger: UploadLedger,
  filePath: string,
  dryRun: boolean
): Promise<PlacedFile> {
  if (dryRun) return { filename: basename(filePath), uploaded: [] };
  const { created, ...placed } = await placeFile(client, issueKey, ledger.known, filePath);
  ledger.known.push(...created);
  return placed;
}

function record(ledger: UploadLedger, placed: PlacedFile, token: string): void {
  ledger.uploads.push(...placed.uploaded.map((ref) => ({ ...ref, token })));
  if (placed.reused) ledger.reused.push(placed.reused);
  if (!placed.renamedFrom) return;
  const { renamedFrom } = placed;
  ledger.renamed.push(...placed.uploaded.map(({ id }) => ({ from: renamedFrom, to: placed.filename, id })));
}

export function reuseJson(prepared: Pick<PreparedAttachments, 'reused' | 'renamed'>) {
  return {
    ...(prepared.reused.length > 0 ? { reusedAttachments: prepared.reused } : {}),
    ...(prepared.renamed.length > 0 ? { renamedUploads: prepared.renamed } : {}),
  };
}

export function printReuse(prepared: Pick<PreparedAttachments, 'reused' | 'renamed'>): void {
  for (const { id, filename } of prepared.reused) {
    console.log(`  reused attachment ${filename} (${id}) (identical file already on the issue, not uploaded)`);
  }
  for (const { from, to, id } of prepared.renamed) {
    console.log(`  uploaded ${from} as ${to} (${id}) (a different ${from} is already on the issue)`);
  }
}

export function unsavedUploads(uploads: ReadonlyArray<UploadedRef>, savedBodies: ReadonlyArray<string>) {
  return uploads.filter((upload) => !savedBodies.some((body) => body.includes(upload.token)));
}

function appendBlocks(body: string, blocks: string[]): string {
  const joined = blocks.filter(Boolean).join('\n\n');
  if (!joined) return body;
  return `${body.replace(/\s+$/, '')}\n\n${joined}\n`;
}

export function mediaSpecsFrom(opts: AttachOptions, isFile: FileCheck = isExistingFile): MediaSpec[] {
  return [...(opts.attachImages ?? []), ...(opts.attachMedia ?? [])].map((spec) =>
    parseMediaSpec(spec, isFile)
  );
}

export function findMissingAttachmentPaths(
  paths: { attach?: string[]; media?: MediaSpec[] },
  isFile: FileCheck = isExistingFile
): string[] {
  const all = [...(paths.attach ?? []), ...(paths.media ?? []).map((spec) => spec.path)];
  return [...new Set(all)].filter((path) => !isFile(path));
}

export function assertAttachmentPathsExist(
  paths: { attach?: string[]; media?: MediaSpec[] },
  isFile: FileCheck = isExistingFile
): void {
  const missing = findMissingAttachmentPaths(paths, isFile);
  if (missing.length === 0) return;
  throw new Error(
    `Attachment file(s) not found: ${missing.join(', ')}. Nothing was uploaded. ` +
      'For a caption use path:"caption" or path:caption.'
  );
}

export function assertAttachOptionsExist(opts: AttachOptions, isFile: FileCheck = isExistingFile): void {
  assertAttachmentPathsExist({ attach: opts.attach, media: mediaSpecsFrom(opts, isFile) }, isFile);
}

export async function prepareAttachments(
  client: JiraClient,
  issueKey: string,
  rawBody: string,
  opts: AttachOptions,
  dryRun: boolean
): Promise<PreparedAttachments> {
  const layout = resolveMediaLayout(opts);
  const specs = mediaSpecsFrom(opts);
  const plainFiles = opts.attach ?? [];
  assertAttachmentPathsExist({ attach: plainFiles, media: specs });

  if (!hasAttachments(opts)) {
    return { body: rawBody, attachedNames: [], media: [], layout, uploads: [], reused: [], renamed: [] };
  }

  const known = dryRun ? [] : await client.fetchIssueAttachments(issueKey);
  const ledger: UploadLedger = { known, uploads: [], reused: [], renamed: [] };
  return withUploadRollback(
    client,
    () => ledger.uploads,
    () => uploadAndPlace(client, { issueKey, rawBody, plainFiles, specs, layout, dryRun }, ledger)
  );
}

async function uploadAndPlace(
  client: ReuseClient,
  input: {
    issueKey: string;
    rawBody: string;
    plainFiles: string[];
    specs: MediaSpec[];
    layout: MediaLayoutOptions;
    dryRun: boolean;
  },
  ledger: UploadLedger
): Promise<PreparedAttachments> {
  const { issueKey, rawBody, plainFiles, specs, layout, dryRun } = input;
  const attachedNames: string[] = [];
  const plainNames: string[] = [];
  for (const file of plainFiles) {
    const result = await placeOrPreview(client, issueKey, ledger, file, dryRun);
    record(ledger, result, embedForAttachment(result.filename));
    plainNames.push(result.filename);
    attachedNames.push(result.filename);
  }

  const media: EmbeddedMedia[] = [];
  for (const spec of specs) {
    const result = await placeOrPreview(client, issueKey, ledger, spec.path, dryRun);
    const marker = mediaMarker(media.length);
    record(ledger, result, marker);
    attachedNames.push(result.filename);
    const described = await describeMedia(spec.path, spec.caption, media.length);
    media.push({ ...described, attachmentName: result.filename, marker });
  }

  const placement = placeMediaMarkers(rawBody, media);
  reportWarnings(placement.warnings);
  const placed = new Set(placement.placed.map((item) => item.marker));
  const trailing = media.filter((item) => !placed.has(item.marker));

  return {
    body: appendBlocks(placement.body, [
      plainNames.map(embedForAttachment).join('\n'),
      buildMediaEmbedBlock(trailing),
    ]),
    attachedNames,
    media,
    layout,
    uploads: [...ledger.uploads],
    reused: [...ledger.reused],
    renamed: [...ledger.renamed],
  };
}
