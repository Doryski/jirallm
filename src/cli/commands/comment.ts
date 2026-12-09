import { readFileSync } from 'fs';
import { loadProfile } from '../../lib/config.js';
import { JiraClient, type JiraComment } from '../../lib/jiraClient.js';
import { markdownToWiki } from '../../lib/markdownToWiki.js';
import { commentUrl } from '../../lib/browseUrl.js';
import { splitIntoChunks } from '../../lib/chunkMarkdown.js';
import { parseIssueKey, parseNumericId } from '../issueKey.js';
import { resolveOrg } from '../resolveOrg.js';
import { printJson, shouldOutputJson } from '../jsonOutput.js';
import { confirmOrAbort } from '../confirm.js';
import { readPipedStdin } from '../stdin.js';
import {
  embedCommentImages,
  prepareAttachments,
  printReuse,
  reuseJson,
  previewMedia,
  respecifiedMediaFrom,
  unsavedUploads,
} from '../attachEmbeds.js';
import {
  cleanupJson,
  deleteOrphanedAttachments,
  previewRemovalCleanup,
  previewReplacementCleanup,
  printCleanupOutcome,
  printRemovalPreview,
  printReplacementPreview,
  withUploadRollback,
} from '../attachmentCleanup.js';
import { extractAttachmentIds } from '../../lib/attachmentRefs.js';
import {
  collectMediaBlocks,
  containsMarkers,
  isAdfDocument,
  preservedNodes,
  selectPreservedBlocks,
  type MediaBlock,
} from '../../lib/adfMedia.js';

export type CommentOptions = {
  file?: string;
  text?: string;
  org?: string;
  maxChars?: string;
  noWiki?: boolean;
  dryRun?: boolean;
  replyTo?: string;
  noThread?: boolean;
  attach?: string[];
  attachImages?: string[];
  attachMedia?: string[];
  imageLayout?: string;
  imageWidth?: string;
  json?: boolean;
};

export type DeleteCommentOptions = {
  org?: string;
  dryRun?: boolean;
  yes?: boolean;
  keepAttachments?: boolean;
  json?: boolean;
};

export type CommentListOptions = {
  org?: string;
  json?: boolean;
  pick?: string;
  rendered?: boolean;
};

export type EditCommentOptions = {
  file?: string;
  text?: string;
  org?: string;
  noWiki?: boolean;
  attach?: string[];
  attachImages?: string[];
  attachMedia?: string[];
  imageLayout?: string;
  imageWidth?: string;
  dropMedia?: boolean;
  keepAttachments?: boolean;
  dryRun?: boolean;
  json?: boolean;
};

const DEFAULT_MAX_CHARS = 25000;

function buildHeader(index: number, total: number, rootId?: string): string {
  if (total <= 1) return '';
  if (index === 0) return `_Part 1/${total}${rootId ? ' (reply)' : ''}._\n\n`;
  return `_Part ${index + 1}/${total}._\n\n`;
}

function commentSnippet(client: JiraClient, comment: JiraComment, max = 200): string {
  const text = client.convertADFToMarkdown(comment.body).replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

function commentBody(client: JiraClient, comment: JiraComment): string {
  return client.convertADFToMarkdown(comment.body).trim();
}

const COMMENT_STDIN_HINT =
  'pass --text or --file, or pipe the body (e.g. `cat note.md | jirallm comment PROJ-123`).';

function readCommentBody(opts: { file?: string; text?: string }): string {
  const body = readBodySource(opts);
  if (!body.trim()) throw new Error('Empty comment body.');
  return body;
}

function readBodySource(opts: { file?: string; text?: string }): string {
  if (opts.file) return readFileSync(opts.file, 'utf-8');
  if (opts.text) return opts.text;
  return readPipedStdin(COMMENT_STDIN_HINT);
}

export async function runComment(issueKeyArg: string, opts: CommentOptions): Promise<void> {
  const parsed = parseIssueKey(issueKeyArg);
  const rootId = opts.replyTo === undefined ? undefined : parseNumericId(opts.replyTo, '--reply-to comment id');
  const org = resolveOrg(parsed.org, opts.org, parsed.projectKey);

  let rawBody = readCommentBody(opts);

  const profile = await loadProfile({ org, project: parsed.projectKey });
  const client = new JiraClient(profile.config, profile.apiToken);

  const applied = await prepareAttachments(client, parsed.key, rawBody, opts, !!opts.dryRun);
  rawBody = applied.body;
  const attachedNames = applied.attachedNames;

  const maxChars = opts.maxChars ? parseInt(opts.maxChars, 10) : DEFAULT_MAX_CHARS;
  const rawChunks = splitIntoChunks(rawBody, maxChars);
  const chunks = opts.noWiki ? rawChunks : rawChunks.map((c) => markdownToWiki(c));

  const asJson = shouldOutputJson(opts);
  const thread = !opts.noThread;

  if (opts.dryRun) {
    const previews = chunks.map((chunk, i) => {
      const fullBody = buildHeader(i, chunks.length, rootId) + chunk;
      return { index: i + 1, total: chunks.length, chars: fullBody.length, parent: rootId, body: fullBody };
    });
    const embeddedImages = previewMedia(applied.media, applied.layout);
    if (asJson) {
      printJson({
        dryRun: true,
        issueKey: parsed.key,
        org,
        attachments: attachedNames,
        embeddedImages,
        chunks: previews,
      });
      return;
    }
    console.log(`Posting ${chunks.length} comment(s) to ${parsed.key} on ${org}...`);
    for (const img of embeddedImages) {
      const px = img.pixels ? ` ${img.pixels.width}x${img.pixels.height}px` : '';
      console.log(
        `  ${img.kind}: ${img.filename} (${img.layout}, ${img.width}%${px})${img.caption ? ` — "${img.caption}"` : ''}`
      );
    }
    for (const p of previews) {
      console.log(
        `--- chunk ${p.index}/${p.total} (${p.chars} chars)${p.parent ? ` reply→${p.parent}` : ''} ---`
      );
      console.log(p.body.slice(0, 300) + (p.body.length > 300 ? '\n...' : ''));
    }
    console.log('(dry-run — no comments posted)');
    return;
  }

  if (!asJson) console.log(`Posting ${chunks.length} comment(s) to ${parsed.key} on ${org}...`);

  const posted: Array<{ id: string; index: number; parent?: string; url: string }> = [];
  const savedBodies: string[] = [];
  await withUploadRollback(
    client,
    () => unsavedUploads(applied.uploads, savedBodies),
    async () => {
      let prevId: string | undefined = rootId;
      for (let i = 0; i < chunks.length; i++) {
        const fullBody = buildHeader(i, chunks.length, rootId) + chunks[i];
        const parentId = thread ? prevId : rootId;
        const result = await client.addComment(parsed.key, fullBody, parentId);
        const url = commentUrl(profile.config.baseUrl, parsed.key, result.id);
        posted.push({ id: result.id, index: i + 1, parent: parentId, url });
        const chunkImages = applied.media.filter((img) => containsMarkers(fullBody, [img]));
        if (chunkImages.length > 0) {
          await embedCommentImages(client, parsed.key, result.id, chunkImages, applied.layout);
        }
        savedBodies.push(rawChunks[i]);
        if (!asJson) {
          console.log(
            `  ✓ Posted comment ${i + 1}/${chunks.length} (id=${result.id}${parentId ? `, parent=${parentId}` : ''})`
          );
          console.log(`    ${url}`);
        }
        prevId = result.id;
      }
    }
  );

  if (asJson) printJson({ issueKey: parsed.key, org, attachments: attachedNames, ...reuseJson(applied), posted });
  if (!asJson) printReuse(applied);
}

export async function runCommentList(
  issueKeyArg: string,
  opts: CommentListOptions
): Promise<void> {
  const parsed = parseIssueKey(issueKeyArg);
  const org = resolveOrg(parsed.org, opts.org, parsed.projectKey);
  const profile = await loadProfile({ org, project: parsed.projectKey });
  const client = new JiraClient(profile.config, profile.apiToken);

  const comments = await client.fetchIssueComments(parsed.key, { rendered: opts.rendered });

  if (opts.rendered || shouldOutputJson(opts)) {
    printJson({
      issueKey: parsed.key,
      comments: comments.map((c) => ({
        id: c.id,
        author: c.author.displayName,
        created: c.created,
        snippet: commentSnippet(client, c),
        body: commentBody(client, c),
        ...(opts.rendered ? { renderedBody: c.renderedBody } : {}),
      })),
    }, opts);
    return;
  }

  if (comments.length === 0) {
    console.log(`${parsed.key} has no comments.`);
    return;
  }

  console.log(`${parsed.key} comments (${comments.length}):`);
  for (const c of comments) {
    console.log(
      `  ${c.id.padEnd(10)}  ${c.author.displayName.padEnd(20)}  ${commentSnippet(client, c, 80)}`
    );
  }
}

function existingMediaBlocks(comment: JiraComment, dropMedia?: boolean): MediaBlock[] {
  if (dropMedia) return [];
  if (!isAdfDocument(comment.body)) return [];
  return collectMediaBlocks(comment.body);
}

function summarizePreserved(blocks: MediaBlock[]) {
  return {
    count: blocks.length,
    blocks: blocks.map(({ filenames, caption }) => ({ filenames, caption })),
  };
}

function describePreservedBlock(block: MediaBlock): string {
  const name = block.filenames.join(', ') || 'unnamed media';
  return block.caption ? `${name} — "${block.caption}"` : name;
}

function printPreserved(blocks: MediaBlock[]): void {
  if (blocks.length === 0) return;
  console.log(`  keeping ${blocks.length} embedded media block(s) from the existing comment:`);
  for (const block of blocks) console.log(`    ${describePreservedBlock(block)}`);
}

export async function runEditComment(
  issueKeyArg: string,
  commentIdArg: string,
  opts: EditCommentOptions
): Promise<void> {
  const parsed = parseIssueKey(issueKeyArg);
  const commentId = parseNumericId(commentIdArg, 'comment id');
  const org = resolveOrg(parsed.org, opts.org, parsed.projectKey);

  const rawBody = readCommentBody(opts);

  const profile = await loadProfile({ org, project: parsed.projectKey });
  const client = new JiraClient(profile.config, profile.apiToken);

  const existing = await client.getComment(parsed.key, commentId, { rendered: true });
  const candidates = cleanupCandidates(existing, opts.keepAttachments);
  const applied = await prepareAttachments(client, parsed.key, rawBody, opts, !!opts.dryRun);
  const body = opts.noWiki ? applied.body : markdownToWiki(applied.body);
  const attachedNames = applied.attachedNames;
  const asJson = shouldOutputJson(opts);
  const preserved = selectPreservedBlocks(
    existingMediaBlocks(existing, opts.dropMedia),
    respecifiedMediaFrom(opts, applied)
  );
  const preservedMedia = summarizePreserved(preserved);

  if (opts.dryRun) {
    const cleanup = opts.keepAttachments
      ? undefined
      : await previewReplacementCleanup(client, parsed.key, candidates, { excludeCommentId: existing.id });
    if (asJson) {
      printJson({
        dryRun: true,
        issueKey: parsed.key,
        org,
        id: existing.id,
        attachments: attachedNames,
        embeddedImages: previewMedia(applied.media, applied.layout),
        preservedMedia,
        ...cleanup,
        chars: body.length,
        body,
      });
      return;
    }
    console.log(`Dry run — would update comment ${existing.id} on ${parsed.key} (${body.length} chars):`);
    printPreserved(preserved);
    printReplacementPreview(cleanup);
    console.log(body.slice(0, 300) + (body.length > 300 ? '\n...' : ''));
    console.log('(dry-run — comment not updated)');
    return;
  }

  await withUploadRollback(
    client,
    () => applied.uploads,
    async () => {
      await client.updateComment(parsed.key, commentId, body);
      await embedCommentImages(
        client,
        parsed.key,
        commentId,
        applied.media,
        applied.layout,
        preservedNodes(preserved)
      );
    }
  );
  const cleanup = await deleteOrphanedAttachments(client, parsed.key, candidates);

  const url = commentUrl(profile.config.baseUrl, parsed.key, existing.id);
  if (asJson) {
    printJson({
      issueKey: parsed.key,
      org,
      id: existing.id,
      url,
      attachments: attachedNames,
      ...reuseJson(applied),
      preservedMedia,
      updated: true,
      ...cleanupJson(opts.keepAttachments ? undefined : cleanup),
    });
    return;
  }
  console.log(`✓ Updated comment ${existing.id} on ${parsed.key}`);
  printReuse(applied);
  printPreserved(preserved);
  printCleanupOutcome(cleanup);
  console.log(`  ${url}`);
}

function cleanupCandidates(comment: JiraComment, keepAttachments?: boolean): Set<string> {
  if (keepAttachments) return new Set();
  return extractAttachmentIds(comment.renderedBody);
}

export async function runDeleteComment(
  issueKeyArg: string,
  commentIdArg: string,
  opts: DeleteCommentOptions
): Promise<void> {
  const parsed = parseIssueKey(issueKeyArg);
  const commentId = parseNumericId(commentIdArg, 'comment id');
  const org = resolveOrg(parsed.org, opts.org, parsed.projectKey);
  const profile = await loadProfile({ org, project: parsed.projectKey });
  const client = new JiraClient(profile.config, profile.apiToken);

  const comment = await client.getComment(parsed.key, commentId, { rendered: true });
  const candidates = cleanupCandidates(comment, opts.keepAttachments);
  const snippet = commentSnippet(client, comment);
  const asJson = shouldOutputJson(opts);

  if (opts.dryRun) {
    const cleanup = opts.keepAttachments
      ? undefined
      : await previewRemovalCleanup(client, parsed.key, candidates, { excludeCommentId: comment.id });
    if (asJson) {
      printJson({
        dryRun: true,
        issueKey: parsed.key,
        id: comment.id,
        author: comment.author.displayName,
        body: snippet,
        ...cleanup,
      });
      return;
    }
    console.log(`Dry run — would delete comment ${comment.id} from ${parsed.key}:`);
    console.log(`  author: ${comment.author.displayName}`);
    console.log(`  ${snippet}`);
    printRemovalPreview(cleanup);
    return;
  }

  if (!asJson) {
    console.log(`Comment ${comment.id} by ${comment.author.displayName}:`);
    console.log(`  ${snippet}`);
  }
  const confirmed = await confirmOrAbort(`Delete comment ${comment.id} from ${parsed.key}?`, {
    yes: opts.yes,
  });
  if (!confirmed) {
    if (asJson) printJson({ issueKey: parsed.key, id: comment.id, deleted: false });
    else console.log('Aborted — no comment deleted.');
    return;
  }

  await client.deleteComment(parsed.key, commentId);
  const cleanup = await deleteOrphanedAttachments(client, parsed.key, candidates);
  if (asJson) {
    printJson({
      issueKey: parsed.key,
      id: commentId,
      deleted: true,
      ...cleanupJson(opts.keepAttachments ? undefined : cleanup),
    });
    return;
  }
  console.log(`Deleted comment ${commentId} from ${parsed.key}`);
  printCleanupOutcome(cleanup);
}
