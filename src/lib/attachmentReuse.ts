import { createHash } from 'crypto';
import { createReadStream } from 'fs';
import { extname } from 'path';

export type IssueAttachment = { id: string; filename: string; size?: number; content?: string };

export type UploadTarget =
  | { action: 'reuse'; attachment: IssueAttachment }
  | { action: 'upload'; filename: string };

const nameKey = (name: string) => name.toLowerCase();

export function takenNames(attachments: ReadonlyArray<IssueAttachment>): Set<string> {
  return new Set(attachments.map(({ filename }) => nameKey(filename)));
}

export function uniqueFilename(name: string, taken: ReadonlySet<string>): string {
  if (!taken.has(nameKey(name))) return name;
  const ext = extname(name);
  const stem = name.slice(0, name.length - ext.length);
  let n = 2;
  while (taken.has(nameKey(`${stem}-${n}${ext}`))) n++;
  return `${stem}-${n}${ext}`;
}

export function sameNamedAttachments(
  attachments: ReadonlyArray<IssueAttachment>,
  name: string
): IssueAttachment[] {
  return attachments.filter(({ filename }) => nameKey(filename) === nameKey(name));
}

const byIdAscending = (a: IssueAttachment, b: IssueAttachment) => Number(a.id) - Number(b.id);

export function oldestAttachment(attachments: ReadonlyArray<IssueAttachment>): IssueAttachment | undefined {
  return [...attachments].sort(byIdAscending)[0];
}

export function pickReusable(
  attachments: ReadonlyArray<IssueAttachment>,
  name: string,
  localSize: number
): IssueAttachment | undefined {
  const oldest = oldestAttachment(sameNamedAttachments(attachments, name));
  if (!oldest?.content) return undefined;
  return oldest.size === localSize ? oldest : undefined;
}

export async function sha256Of(chunks: AsyncIterable<Uint8Array | string>): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of chunks) hash.update(chunk);
  return hash.digest('hex');
}

export function sha256File(filePath: string): Promise<string> {
  return sha256Of(createReadStream(filePath));
}
