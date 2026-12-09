import { existsSync, statSync } from 'node:fs';
import { isVideoFile } from 'framewise';
import { readImageSize, type ImageSize } from './imageSize.js';
import { readVideoSize } from './videoSize.js';

export type AdfMark = { type: string; attrs?: Record<string, unknown> };

export type AdfNode = {
  type: string;
  attrs?: Record<string, unknown>;
  content?: AdfNode[];
  marks?: AdfMark[];
  text?: string;
};

export type AdfDocument = {
  version: number;
  type: string;
  content: AdfNode[];
};

export const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp']);

export const IMAGE_LAYOUTS = [
  'center',
  'align-start',
  'align-end',
  'wrap-left',
  'wrap-right',
  'wide',
  'full-width',
] as const;

export type ImageLayout = (typeof IMAGE_LAYOUTS)[number];

export const DEFAULT_IMAGE_LAYOUT: ImageLayout = 'align-start';
export const DEFAULT_IMAGE_WIDTH = 50;

export const MEDIA_KINDS = ['image', 'video', 'file'] as const;

export type MediaKind = (typeof MEDIA_KINDS)[number];

export type MediaSpec = { path: string; caption?: string };

export type EmbeddedMedia = {
  marker: string;
  filename: string;
  attachmentName?: string;
  source: string;
  kind: MediaKind;
  caption?: string;
  size?: ImageSize;
};

export type MediaLayoutOptions = { layout: ImageLayout; width: number };

export function isImageFile(filename: string): boolean {
  const ext = filename.split('.').pop()?.toLowerCase() ?? '';
  return IMAGE_EXTENSIONS.has(ext);
}

export function mediaKind(filename: string): MediaKind {
  if (isImageFile(filename)) return 'image';
  if (isVideoFile(filename)) return 'video';
  return 'file';
}

/** Images and videos get sized inline; everything else renders as a compact tile. */
export function isSizedMedia(kind: MediaKind): boolean {
  return kind !== 'file';
}

export function parseImageLayout(value?: string): ImageLayout {
  if (value === undefined) return DEFAULT_IMAGE_LAYOUT;
  const match = IMAGE_LAYOUTS.find((l) => l === value);
  if (!match) {
    throw new Error(
      `Invalid --image-layout "${value}". Allowed values: ${IMAGE_LAYOUTS.join(', ')}.`
    );
  }
  return match;
}

export function parseImageWidth(value?: string): number {
  if (value === undefined) return DEFAULT_IMAGE_WIDTH;
  const width = Number(value);
  if (!Number.isInteger(width) || width < 1 || width > 100) {
    throw new Error(`Invalid --image-width "${value}". Expected an integer between 1 and 100.`);
  }
  return width;
}

export type FileCheck = (path: string) => boolean;

export function isExistingFile(path: string): boolean {
  if (!existsSync(path)) return false;
  return statSync(path).isFile();
}

function withCaption(path: string, caption: string): MediaSpec {
  return caption ? { path, caption } : { path };
}

function parseQuotedMediaSpec(spec: string): MediaSpec | null {
  const match = /^(.*?):"([\s\S]*)"$/.exec(spec);
  if (!match) return null;
  const [, path, caption] = match;
  if (!path) return null;
  return withCaption(path, caption);
}

function parseUnquotedMediaSpec(spec: string, isFile: FileCheck): MediaSpec | null {
  const colon = spec.indexOf(':');
  if (colon <= 0) return null;
  if (isFile(spec)) return null;
  const path = spec.slice(0, colon);
  if (!isFile(path)) return null;
  return withCaption(path, spec.slice(colon + 1));
}

export function parseMediaSpec(spec: string, isFile: FileCheck = isExistingFile): MediaSpec {
  return parseQuotedMediaSpec(spec) ?? parseUnquotedMediaSpec(spec, isFile) ?? { path: spec };
}

export const MEDIA_MARKER_PATTERN = /^⟦jirallm-media-\d+⟧$/;

export function mediaMarker(index: number): string {
  return `⟦jirallm-media-${index}⟧`;
}

export function isMediaMarkerLine(line: string): boolean {
  return MEDIA_MARKER_PATTERN.test(line.trim());
}

function basename(filePath: string): string {
  return filePath.split(/[\\/]/).pop() ?? filePath;
}

async function readMediaSize(filePath: string, kind: MediaKind): Promise<ImageSize | undefined> {
  if (kind === 'image') return readImageSize(filePath);
  if (kind === 'video') return readVideoSize(filePath);
  return undefined;
}

export async function describeMedia(
  filePath: string,
  caption: string | undefined,
  index: number
): Promise<EmbeddedMedia> {
  const kind = mediaKind(filePath);
  const size = await readMediaSize(filePath, kind);
  return { marker: mediaMarker(index), filename: basename(filePath), source: filePath, kind, caption, size };
}

export function buildMediaEmbedBlock(media: EmbeddedMedia[]): string {
  return media.map((item) => `${item.marker}\n\n[^${item.attachmentName ?? item.filename}]`).join('\n\n');
}

/**
 * Positional placeholder the author writes in the body, e.g. `@@media:demo.webm@@`.
 * Deliberately punctuation that survives both markdown→wiki conversion and `--no-wiki`.
 */
const PLACEHOLDER_PATTERN = /^[^\S\n]*@@media:([^@\n]+)@@[^\S\n]*$/gm;

export type PlacementResult = { body: string; placed: EmbeddedMedia[]; warnings: string[] };

function matchesPlaceholder(item: EmbeddedMedia, name: string): boolean {
  const wanted = name.trim().toLowerCase();
  return (
    item.filename.toLowerCase() === wanted ||
    item.source.toLowerCase() === wanted ||
    basename(item.source).toLowerCase() === wanted
  );
}

/** Replaces `@@media:<name>@@` placeholder lines with the embed block for that file. */
export function placeMediaMarkers(body: string, media: EmbeddedMedia[]): PlacementResult {
  const placed: EmbeddedMedia[] = [];
  const warnings: string[] = [];
  const available = [...media];

  const replaced = body.replace(PLACEHOLDER_PATTERN, (match, name: string) => {
    const index = available.findIndex((item) => matchesPlaceholder(item, name));
    if (index === -1) {
      warnings.push(`No attached file matches placeholder "@@media:${name.trim()}@@" — left as text.`);
      return match;
    }
    const [item] = available.splice(index, 1);
    placed.push(item);
    return buildMediaEmbedBlock([item]);
  });

  return { body: replaced, placed, warnings };
}

function paragraphText(node: AdfNode): string {
  if (node.type !== 'paragraph') return '';
  return (node.content ?? []).map((child) => child.text ?? '').join('').trim();
}

function mediaChildren(node: AdfNode): AdfNode[] {
  if (node.type !== 'mediaGroup' && node.type !== 'mediaSingle') return [];
  return (node.content ?? []).filter((child) => child.type === 'media');
}

function buildMediaNode(media: AdfNode, item: EmbeddedMedia): AdfNode {
  const attrs: Record<string, unknown> = {
    type: media.attrs?.type ?? 'file',
    id: media.attrs?.id,
    collection: media.attrs?.collection ?? '',
    alt: item.filename,
  };
  const width = item.size?.width ?? media.attrs?.width;
  const height = item.size?.height ?? media.attrs?.height;
  if (width !== undefined && height !== undefined) {
    attrs.width = width;
    attrs.height = height;
  }
  return { type: 'media', attrs };
}

function buildMediaSingle(
  media: AdfNode,
  item: EmbeddedMedia,
  options: MediaLayoutOptions
): AdfNode {
  return {
    type: 'mediaSingle',
    attrs: { layout: options.layout, width: options.width },
    content: [buildMediaNode(media, item)],
  };
}

function buildCaptionParagraph(caption: string): AdfNode {
  return {
    type: 'paragraph',
    content: [{ type: 'text', text: caption, marks: [{ type: 'em' }] }],
  };
}

export type RewriteResult = { doc: AdfDocument; warnings: string[]; replaced: number };

export function rewriteAdfMedia(
  doc: AdfDocument,
  media: EmbeddedMedia[],
  options: MediaLayoutOptions
): RewriteResult {
  const byMarker = new Map(media.map((item) => [item.marker, item]));
  const seen = new Set<string>();
  const warnings: string[] = [];
  const content: AdfNode[] = [];
  let replaced = 0;
  let openTile: AdfNode | undefined;

  const nodes = doc.content ?? [];
  for (let i = 0; i < nodes.length; i++) {
    const item = byMarker.get(paragraphText(nodes[i]));
    if (!item) {
      openTile = undefined;
      content.push(nodes[i]);
      continue;
    }
    seen.add(item.marker);
    const next = nodes[i + 1];
    const found = next ? mediaChildren(next) : [];
    if (found.length === 0) {
      openTile = undefined;
      warnings.push(`No media node found for "${item.filename}" — left unchanged.`);
      continue;
    }

    const node = buildMediaNode(found[0], item);
    if (isSizedMedia(item.kind)) {
      openTile = undefined;
      content.push(buildMediaSingle(found[0], item, options));
    } else if (openTile) {
      openTile.content = [...(openTile.content ?? []), node];
    } else {
      openTile = { type: 'mediaGroup', content: [node] };
      content.push(openTile);
    }

    if (item.caption) {
      openTile = undefined;
      content.push(buildCaptionParagraph(item.caption));
    }
    const rest = found.slice(1);
    if (rest.length > 0) {
      openTile = undefined;
      content.push({ ...next, content: rest });
    }
    replaced++;
    i++;
  }

  for (const item of media) {
    if (!seen.has(item.marker)) {
      warnings.push(`Marker for "${item.filename}" not found in the published content.`);
    }
  }

  return { doc: { ...doc, content }, warnings, replaced };
}

export function containsMarkers(text: string, media: EmbeddedMedia[]): boolean {
  return media.some((item) => text.includes(item.marker));
}

export function isAdfDocument(value: unknown): value is AdfDocument {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as AdfDocument).type === 'doc' &&
    Array.isArray((value as AdfDocument).content)
  );
}

export type MediaBlock = { nodes: AdfNode[]; filenames: string[]; caption?: string };

export type RespecifiedMedia = { filenames: string[]; captions: string[] };

function isMediaContainer(node: AdfNode): boolean {
  return node.type === 'mediaSingle' || node.type === 'mediaGroup';
}

function isEmphasizedText(node: AdfNode): boolean {
  return node.type === 'text' && (node.marks ?? []).some((mark) => mark.type === 'em');
}

function isCaptionParagraph(node: AdfNode | undefined): node is AdfNode {
  if (node?.type !== 'paragraph') return false;
  const children = node.content ?? [];
  return children.length > 0 && children.every(isEmphasizedText);
}

function mediaAltNames(node: AdfNode): string[] {
  return mediaChildren(node).flatMap((child) => {
    const alt = child.attrs?.alt;
    return typeof alt === 'string' && alt ? [alt] : [];
  });
}

function toMediaBlock(node: AdfNode, next: AdfNode | undefined): MediaBlock {
  const filenames = mediaAltNames(node);
  if (!isCaptionParagraph(next)) return { nodes: [node], filenames };
  return { nodes: [node, next], filenames, caption: paragraphText(next) };
}

export function collectMediaBlocks(doc: AdfDocument): MediaBlock[] {
  const nodes = doc.content ?? [];
  return nodes.flatMap((node, i) => (isMediaContainer(node) ? [toMediaBlock(node, nodes[i + 1])] : []));
}

function isRespecified(block: MediaBlock, filenames: Set<string>, captions: Set<string>): boolean {
  if (block.filenames.some((name) => filenames.has(name))) return true;
  return block.caption !== undefined && captions.has(block.caption);
}

export function selectPreservedBlocks(blocks: MediaBlock[], respecified: RespecifiedMedia): MediaBlock[] {
  const filenames = new Set(respecified.filenames.map(basename));
  const captions = new Set(respecified.captions);
  return blocks.filter((block) => !isRespecified(block, filenames, captions));
}

export function preservedNodes(blocks: MediaBlock[]): AdfNode[] {
  return blocks.flatMap((block) => block.nodes);
}

export async function applyMediaSingle(
  io: { get: () => Promise<unknown>; put: (doc: AdfDocument) => Promise<void> },
  media: EmbeddedMedia[],
  options: MediaLayoutOptions,
  preserved: AdfNode[] = []
): Promise<string[]> {
  if (media.length === 0 && preserved.length === 0) return [];
  const body = await io.get();
  if (!isAdfDocument(body)) {
    return ['Jira did not return an ADF document — media left as attachment cards.'];
  }
  const { doc, warnings, replaced } = rewriteAdfMedia(body, media, options);
  if (replaced === 0 && preserved.length === 0) return warnings;
  await io.put({ ...doc, content: [...doc.content, ...preserved] });
  return warnings;
}
