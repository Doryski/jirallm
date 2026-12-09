import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/config.js', () => ({
  loadProfile: vi.fn(async () => ({
    config: { baseUrl: 'https://x', userEmail: 'u@x', projectKey: 'PROJ' },
    apiToken: 'tok',
  })),
  findOrgsByProjectKey: vi.fn(() => ['solo']),
}));

const addCommentMock = vi.fn();
const updateCommentMock = vi.fn();
const deleteCommentMock = vi.fn();
const getCommentMock = vi.fn();
const fetchIssueCommentsMock = vi.fn();
const uploadAttachmentMock = vi.fn();
const fetchIssueAttachmentsMock = vi.fn(async () => [] as Array<Record<string, unknown>>);
const hashAttachmentMock = vi.fn();
const updateCommentAdfMock = vi.fn();
const fetchAttachmentReferencesMock = vi.fn();
const deleteAttachmentMock = vi.fn();
vi.mock('../../lib/jiraClient.js', () => ({
  JiraClient: class {
    fetchAttachmentReferences = fetchAttachmentReferencesMock;
    deleteAttachment = deleteAttachmentMock;
    updateCommentAdf = updateCommentAdfMock;
    addComment = addCommentMock;
    updateComment = updateCommentMock;
    deleteComment = deleteCommentMock;
    getComment = getCommentMock;
    fetchIssueComments = fetchIssueCommentsMock;
    uploadAttachment = uploadAttachmentMock;
    fetchIssueAttachments = fetchIssueAttachmentsMock;
    hashAttachment = hashAttachmentMock;
    convertADFToMarkdown = (body: unknown) => (typeof body === 'string' ? body : '');
  },
}));

const confirmOrAbortMock = vi.fn();
vi.mock('../confirm.js', () => ({
  confirmOrAbort: (...args: unknown[]) => confirmOrAbortMock(...args),
}));

vi.mock('../../lib/adfMedia.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/adfMedia.js')>()),
  isExistingFile: () => true,
}));

import { runComment, runCommentList, runDeleteComment, runEditComment } from './comment.js';

let logs: string[];
let writes: string[];
const originalIsTTY = process.stdout.isTTY;

beforeEach(() => {
  logs = [];
  writes = [];
  vi.spyOn(console, 'log').mockImplementation((...a) => {
    logs.push(a.map(String).join(' '));
  });
  vi.spyOn(process.stdout, 'write').mockImplementation((c) => {
    writes.push(String(c));
    return true;
  });
  addCommentMock.mockReset();
  updateCommentMock.mockReset();
  deleteCommentMock.mockReset();
  getCommentMock.mockReset();
  fetchIssueCommentsMock.mockReset();
  uploadAttachmentMock.mockReset();
  fetchIssueAttachmentsMock.mockReset();
  fetchIssueAttachmentsMock.mockResolvedValue([]);
  hashAttachmentMock.mockReset();
  updateCommentAdfMock.mockReset();
  confirmOrAbortMock.mockReset();
  fetchAttachmentReferencesMock.mockReset();
  deleteAttachmentMock.mockReset();
  fetchAttachmentReferencesMock.mockResolvedValue({ attachments: [], renderedDescription: '' });
  deleteAttachmentMock.mockResolvedValue(undefined);
  addCommentMock.mockResolvedValue({ id: 'new-1' });
  confirmOrAbortMock.mockResolvedValue(true);
  Object.defineProperty(process.stdout, 'isTTY', { value: true, configurable: true });
});

afterEach(() => {
  vi.restoreAllMocks();
  Object.defineProperty(process.stdout, 'isTTY', { value: originalIsTTY, configurable: true });
});

describe('runDeleteComment', () => {
  it('dry-run previews the comment via getComment and does NOT delete', async () => {
    getCommentMock.mockResolvedValue({
      id: '55',
      author: { displayName: 'Alice' },
      created: '2026-01-01',
      body: 'the comment text',
    });
    await runDeleteComment('PROJ-1', '55', { dryRun: true });
    expect(getCommentMock).toHaveBeenCalledWith('PROJ-1', '55', { rendered: true });
    expect(deleteCommentMock).not.toHaveBeenCalled();
    expect(confirmOrAbortMock).not.toHaveBeenCalled();
    expect(logs.join('\n')).toContain('the comment text');
    expect(logs.join('\n')).toContain('would delete comment 55');
  });

  it('reads back and confirms before deleting; deletes when confirmed', async () => {
    getCommentMock.mockResolvedValue({
      id: '55',
      author: { displayName: 'Alice' },
      created: '2026-01-01',
      body: 'body',
    });
    confirmOrAbortMock.mockResolvedValue(true);
    await runDeleteComment('PROJ-1', '55', {});
    expect(getCommentMock).toHaveBeenCalledWith('PROJ-1', '55', { rendered: true });
    expect(confirmOrAbortMock).toHaveBeenCalledTimes(1);
    expect(deleteCommentMock).toHaveBeenCalledWith('PROJ-1', '55');
  });

  it('does NOT delete when confirmation is declined', async () => {
    getCommentMock.mockResolvedValue({
      id: '55',
      author: { displayName: 'Alice' },
      created: '2026-01-01',
      body: 'body',
    });
    confirmOrAbortMock.mockResolvedValue(false);
    await runDeleteComment('PROJ-1', '55', {});
    expect(deleteCommentMock).not.toHaveBeenCalled();
    expect(logs.join('\n')).toContain('Aborted');
  });

  it('--yes bypasses confirmation prompt and deletes', async () => {
    getCommentMock.mockResolvedValue({
      id: '55',
      author: { displayName: 'Alice' },
      created: '2026-01-01',
      body: 'body',
    });
    await runDeleteComment('PROJ-1', '55', { yes: true });
    expect(confirmOrAbortMock).toHaveBeenCalledWith(expect.any(String), { yes: true });
    expect(deleteCommentMock).toHaveBeenCalledWith('PROJ-1', '55');
  });

  it('--json dry-run prints structured preview', async () => {
    getCommentMock.mockResolvedValue({
      id: '55',
      author: { displayName: 'Alice' },
      created: '2026-01-01',
      body: 'json body',
    });
    await runDeleteComment('PROJ-1', '55', { dryRun: true, json: true });
    const parsed = JSON.parse(writes.join(''));
    expect(parsed).toMatchObject({ dryRun: true, issueKey: 'PROJ-1', id: '55', body: 'json body' });
    expect(deleteCommentMock).not.toHaveBeenCalled();
  });

  it('--json --yes prints only a JSON result after deleting', async () => {
    getCommentMock.mockResolvedValue({
      id: '55',
      author: { displayName: 'Alice' },
      created: '2026-01-01',
      body: 'json body',
    });
    await runDeleteComment('PROJ-1', '55', { yes: true, json: true });
    expect(deleteCommentMock).toHaveBeenCalledWith('PROJ-1', '55');
    expect(JSON.parse(writes.join(''))).toEqual({ issueKey: 'PROJ-1', id: '55', deleted: true, deletedAttachments: [], keptAttachments: [] });
    expect(logs).toEqual([]);
  });
});

describe('runComment', () => {
  it('uses English chunk headers with (reply) marker', async () => {
    const body = 'first paragraph here.\n\nsecond paragraph here.';
    await runComment('PROJ-1', { text: body, noWiki: true, maxChars: '25', replyTo: '10009' });
    const bodies = addCommentMock.mock.calls.map((c) => c[1] as string);
    expect(bodies.length).toBeGreaterThan(1);
    expect(bodies[0]).toContain('_Part 1/');
    expect(bodies[0]).toContain('(reply)');
    expect(bodies[1]).toContain('_Part 2/');
    expect(bodies.join('\n')).not.toMatch(/Część|replika/);
  });

  it('--json outputs posted comment ids and suppresses progress logs', async () => {
    addCommentMock.mockResolvedValueOnce({ id: 'c-1' });
    await runComment('PROJ-1', { text: 'hello', noWiki: true, json: true });
    const parsed = JSON.parse(writes.join(''));
    expect(parsed.issueKey).toBe('PROJ-1');
    expect(parsed.posted[0].id).toBe('c-1');
    expect(parsed.posted[0].url).toBe('https://x/browse/PROJ-1?focusedCommentId=c-1');
    expect(logs.join('\n')).not.toContain('Posting');
  });

  it('prints a comment URL under each posted chunk', async () => {
    addCommentMock.mockResolvedValueOnce({ id: '101' });
    await runComment('PROJ-1', { text: 'hello', noWiki: true });
    expect(logs).toContain('    https://x/browse/PROJ-1?focusedCommentId=101');
  });

  it('dry-run does not post', async () => {
    await runComment('PROJ-1', { text: 'hello', noWiki: true, dryRun: true });
    expect(addCommentMock).not.toHaveBeenCalled();
    expect(logs.join('\n')).toContain('dry-run');
  });

  it('--attach uploads files and embeds them (images as thumbnails, others as links)', async () => {
    uploadAttachmentMock.mockImplementation(async (_key: string, file: string) => [
      { id: `id-${file}`, filename: file.split('/').pop(), size: 1 },
    ]);
    await runComment('PROJ-1', {
      text: 'summary body',
      noWiki: true,
      attach: ['/tmp/shot.png', '/tmp/verification.md'],
    });
    expect(uploadAttachmentMock).toHaveBeenCalledTimes(2);
    const posted = addCommentMock.mock.calls.map((c) => c[1] as string).join('\n');
    expect(posted).toContain('summary body');
    expect(posted).toContain('!shot.png|thumbnail!');
    expect(posted).toContain('[^verification.md]');
  });

  it('--attach in dry-run embeds by basename without uploading', async () => {
    await runComment('PROJ-1', {
      text: 'summary body',
      noWiki: true,
      dryRun: true,
      json: true,
      attach: ['/tmp/shot.png'],
    });
    expect(uploadAttachmentMock).not.toHaveBeenCalled();
    const parsed = JSON.parse(writes.join(''));
    expect(parsed.attachments).toEqual(['shot.png']);
    expect(parsed.chunks.map((c: { body: string }) => c.body).join('\n')).toContain(
      '!shot.png|thumbnail!'
    );
  });

  it('--attach-images rewrites the posted comment into mediaSingle + em caption', async () => {
    uploadAttachmentMock.mockImplementation(async (_key: string, file: string) => [
      { id: `id-${file}`, filename: file.split('/').pop(), size: 1 },
    ]);
    getCommentMock.mockImplementation(async () => ({
      id: 'new-1',
      author: { displayName: 'Alice' },
      created: '2026-01-01',
      body: {
        version: 1,
        type: 'doc',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'summary body' }] },
          { type: 'paragraph', content: [{ type: 'text', text: '⟦jirallm-media-0⟧' }] },
          {
            type: 'mediaGroup',
            content: [{ type: 'media', attrs: { type: 'file', id: 'uuid-1', collection: '' } }],
          },
        ],
      },
    }));

    await runComment('PROJ-1', {
      text: 'summary body',
      noWiki: true,
      attachImages: ['/tmp/shot.png:"Nowe pole"'],
      imageLayout: 'align-start',
      imageWidth: '50',
    });

    const posted = addCommentMock.mock.calls[0][1] as string;
    expect(posted).toContain('⟦jirallm-media-0⟧');
    expect(posted).toContain('[^shot.png]');

    const [issueKey, commentId, adf] = updateCommentAdfMock.mock.calls[0];
    expect(issueKey).toBe('PROJ-1');
    expect(commentId).toBe('new-1');
    expect(adf.content[1]).toEqual({
      type: 'mediaSingle',
      attrs: { layout: 'align-start', width: 50 },
      content: [
        { type: 'media', attrs: { type: 'file', id: 'uuid-1', collection: '', alt: 'shot.png' } },
      ],
    });
    expect(adf.content[2]).toEqual({
      type: 'paragraph',
      content: [{ type: 'text', text: 'Nowe pole', marks: [{ type: 'em' }] }],
    });
    expect(JSON.stringify(adf)).not.toContain('"caption"');
  });

  it('--attach-images in dry-run touches no network and previews the embeds', async () => {
    await runComment('PROJ-1', {
      text: 'body',
      noWiki: true,
      dryRun: true,
      json: true,
      attachImages: ['/tmp/shot.png:"Podpis"'],
      imageLayout: 'center',
      imageWidth: '80',
    });

    expect(uploadAttachmentMock).not.toHaveBeenCalled();
    expect(addCommentMock).not.toHaveBeenCalled();
    expect(updateCommentAdfMock).not.toHaveBeenCalled();
    const parsed = JSON.parse(writes.join(''));
    expect(parsed.embeddedImages).toEqual([
      { filename: 'shot.png', kind: 'image', caption: 'Podpis', layout: 'center', width: 80 },
    ]);
  });

  it('rejects an invalid --image-layout or --image-width before calling Jira', async () => {
    await expect(
      runComment('PROJ-1', { text: 'x', attachImages: ['/tmp/a.png'], imageLayout: 'sideways' })
    ).rejects.toThrow(/Invalid --image-layout/);
    await expect(
      runComment('PROJ-1', { text: 'x', attachImages: ['/tmp/a.png'], imageWidth: '900' })
    ).rejects.toThrow(/between 1 and 100/);
    expect(uploadAttachmentMock).not.toHaveBeenCalled();
    expect(addCommentMock).not.toHaveBeenCalled();
  });

  it('embeds a non-image passed to --attach-images as a compact mediaGroup tile', async () => {
    uploadAttachmentMock.mockImplementation(async (_key: string, file: string) => [
      { id: `id-${file}`, filename: file.split('/').pop(), size: 1 },
    ]);
    getCommentMock.mockImplementation(async () => ({
      id: 'new-1',
      author: { displayName: 'Alice' },
      created: '2026-01-01',
      body: {
        version: 1,
        type: 'doc',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'body' }] },
          { type: 'paragraph', content: [{ type: 'text', text: '⟦jirallm-media-0⟧' }] },
          {
            type: 'mediaGroup',
            content: [{ type: 'media', attrs: { type: 'file', id: 'uuid-f', collection: '' } }],
          },
        ],
      },
    }));

    await runComment('PROJ-1', { text: 'body', noWiki: true, attachImages: ['/tmp/report.txt'] });

    const posted = addCommentMock.mock.calls[0][1] as string;
    expect(posted).toContain('[^report.txt]');
    expect(posted).toContain('⟦jirallm-media-0⟧');

    const [, , adf] = updateCommentAdfMock.mock.calls[0];
    expect(adf.content[1]).toEqual({
      type: 'mediaGroup',
      content: [
        { type: 'media', attrs: { type: 'file', id: 'uuid-f', collection: '', alt: 'report.txt' } },
      ],
    });
  });

  it('places media at an @@media:...@@ placeholder instead of appending it', async () => {
    uploadAttachmentMock.mockImplementation(async (_key: string, file: string) => [
      { id: `id-${file}`, filename: file.split('/').pop(), size: 1 },
    ]);
    getCommentMock.mockResolvedValue({
      id: 'new-1',
      author: { displayName: 'Alice' },
      created: '2026-01-01',
      body: { version: 1, type: 'doc', content: [] },
    });
    await runComment('PROJ-1', {
      text: 'intro\n\n@@media:shot.png@@\n\noutro',
      noWiki: true,
      attachImages: ['/tmp/shot.png'],
    });

    const posted = addCommentMock.mock.calls[0][1] as string;
    expect(posted).toBe('intro\n\n⟦jirallm-media-0⟧\n\n[^shot.png]\n\noutro');
  });
});

describe('runEditComment', () => {
  beforeEach(() => {
    getCommentMock.mockResolvedValue({
      id: '55',
      author: { displayName: 'Alice' },
      created: '2026-01-01',
      body: 'old body',
    });
  });

  it('updates the comment with wiki-converted body from --text', async () => {
    await runEditComment('PROJ-1', '55', { text: '# Title' });
    expect(getCommentMock).toHaveBeenCalledWith('PROJ-1', '55', { rendered: true });
    expect(updateCommentMock).toHaveBeenCalledWith('PROJ-1', '55', 'h1. Title');
    expect(logs.join('\n')).toContain('Updated comment 55');
  });

  it('--no-wiki sends the body as-is', async () => {
    await runEditComment('PROJ-1', '55', { text: '# Title', noWiki: true });
    expect(updateCommentMock).toHaveBeenCalledWith('PROJ-1', '55', '# Title');
  });

  it('dry-run does not call updateComment', async () => {
    await runEditComment('PROJ-1', '55', { text: 'new', noWiki: true, dryRun: true });
    expect(updateCommentMock).not.toHaveBeenCalled();
    expect(logs.join('\n')).toContain('dry-run');
  });

  it('--json outputs structured result', async () => {
    await runEditComment('PROJ-1', '55', { text: 'new', noWiki: true, json: true });
    const parsed = JSON.parse(writes.join(''));
    expect(parsed).toMatchObject({
      issueKey: 'PROJ-1',
      id: '55',
      url: 'https://x/browse/PROJ-1?focusedCommentId=55',
      updated: true,
    });
  });

  it('prints the comment URL after a human update', async () => {
    await runEditComment('PROJ-1', '55', { text: 'new', noWiki: true });
    expect(logs).toContain('  https://x/browse/PROJ-1?focusedCommentId=55');
  });

  it('throws on empty body', async () => {
    await expect(runEditComment('PROJ-1', '55', { text: '   ' })).rejects.toThrow('Empty comment body');
    expect(updateCommentMock).not.toHaveBeenCalled();
  });

  it('--attach uploads files and appends embeds to the updated body', async () => {
    uploadAttachmentMock.mockImplementation(async (_key: string, file: string) => [
      { id: `id-${file}`, filename: file.split('/').pop(), size: 1 },
    ]);
    await runEditComment('PROJ-1', '55', {
      text: 'updated body',
      noWiki: true,
      attach: ['/tmp/after-proof.png', '/tmp/report.md'],
    });
    expect(uploadAttachmentMock).toHaveBeenCalledTimes(2);
    const body = updateCommentMock.mock.calls[0][2] as string;
    expect(body).toContain('updated body');
    expect(body).toContain('!after-proof.png|thumbnail!');
    expect(body).toContain('[^report.md]');
  });

  it('--attach in dry-run embeds by basename without uploading', async () => {
    await runEditComment('PROJ-1', '55', {
      text: 'updated body',
      noWiki: true,
      dryRun: true,
      json: true,
      attach: ['/tmp/after-proof.png'],
    });
    expect(uploadAttachmentMock).not.toHaveBeenCalled();
    expect(updateCommentMock).not.toHaveBeenCalled();
    const parsed = JSON.parse(writes.join(''));
    expect(parsed.attachments).toEqual(['after-proof.png']);
    expect(parsed.body).toContain('!after-proof.png|thumbnail!');
  });

  it('--attach-images rewrites the edited comment into mediaSingle', async () => {
    uploadAttachmentMock.mockImplementation(async (_key: string, file: string) => [
      { id: `id-${file}`, filename: file.split('/').pop(), size: 1 },
    ]);
    getCommentMock.mockResolvedValue({
      id: '55',
      author: { displayName: 'Alice' },
      created: '2026-01-01',
      body: {
        version: 1,
        type: 'doc',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: '⟦jirallm-media-0⟧' }] },
          {
            type: 'mediaGroup',
            content: [{ type: 'media', attrs: { type: 'file', id: 'uuid-9', collection: '' } }],
          },
        ],
      },
    });

    await runEditComment('PROJ-1', '55', {
      text: 'updated body',
      noWiki: true,
      attachImages: ['/tmp/after.png:"Po poprawce"'],
    });

    const [, commentId, adf] = updateCommentAdfMock.mock.calls[0];
    expect(commentId).toBe('55');
    expect(adf.content[0].type).toBe('mediaSingle');
    expect(adf.content[1].content[0]).toEqual({
      type: 'text',
      text: 'Po poprawce',
      marks: [{ type: 'em' }],
    });
  });

  describe('existing embedded media', () => {
    const before = {
      type: 'mediaSingle',
      attrs: { layout: 'center', width: 80 },
      content: [{ type: 'media', attrs: { type: 'file', id: 'uuid-a', collection: '', alt: 'before.png' } }],
    };
    const beforeCaption = {
      type: 'paragraph',
      content: [{ type: 'text', text: 'Before', marks: [{ type: 'em' }] }],
    };
    const log = {
      type: 'mediaGroup',
      content: [{ type: 'media', attrs: { type: 'file', id: 'uuid-b', collection: '' } }],
    };
    const logCaption = {
      type: 'paragraph',
      content: [{ type: 'text', text: 'Server log', marks: [{ type: 'em' }] }],
    };
    const newText = { type: 'paragraph', content: [{ type: 'text', text: 'updated body' }] };

    function adf(...content: unknown[]) {
      return { version: 1, type: 'doc', content };
    }

    function comment(body: unknown) {
      return { id: '55', author: { displayName: 'Alice' }, created: '2026-01-01', body };
    }

    beforeEach(() => {
      getCommentMock.mockReset();
      getCommentMock
        .mockResolvedValueOnce(comment(adf({ type: 'paragraph' }, before, beforeCaption, log, logCaption)))
        .mockResolvedValue(comment(adf(newText)));
      uploadAttachmentMock.mockImplementation(async (_key: string, file: string) => [
        { id: `id-${file}`, filename: file.split('/').pop(), size: 1 },
      ]);
    });

    it('keeps existing media after a text-only edit, verbatim and in order, in one PUT', async () => {
      await runEditComment('PROJ-1', '55', { text: 'updated body', noWiki: true });

      expect(updateCommentMock).toHaveBeenCalledWith('PROJ-1', '55', 'updated body');
      expect(updateCommentAdfMock).toHaveBeenCalledTimes(1);
      const [, , doc] = updateCommentAdfMock.mock.calls[0];
      expect(doc.content).toEqual([newText, before, beforeCaption, log, logCaption]);
    });

    it('does not duplicate a re-specified file matched by alt', async () => {
      getCommentMock.mockReset();
      getCommentMock
        .mockResolvedValueOnce(comment(adf(before, beforeCaption, log, logCaption)))
        .mockResolvedValue(
          comment(
            adf(
              newText,
              { type: 'paragraph', content: [{ type: 'text', text: '⟦jirallm-media-0⟧' }] },
              {
                type: 'mediaGroup',
                content: [{ type: 'media', attrs: { type: 'file', id: 'uuid-new', collection: '' } }],
              }
            )
          )
        );

      await runEditComment('PROJ-1', '55', {
        text: 'updated body',
        noWiki: true,
        attachImages: ['/tmp/before.png'],
      });

      const [, , doc] = updateCommentAdfMock.mock.calls[0];
      const ids = doc.content.map((n: { content?: Array<{ attrs?: { id?: string } }> }) => n.content?.[0]?.attrs?.id);
      expect(ids.filter(Boolean)).toEqual(['uuid-new', 'uuid-b']);
    });

    it('drops a re-specified block matched by caption', async () => {
      await runEditComment('PROJ-1', '55', {
        text: 'updated body',
        noWiki: true,
        dryRun: true,
        json: true,
        attachMedia: ['/tmp/server.log:"Server log"'],
      });

      const parsed = JSON.parse(writes.join(''));
      expect(parsed.preservedMedia).toEqual({
        count: 1,
        blocks: [{ filenames: ['before.png'], caption: 'Before' }],
      });
    });

    it('--drop-media removes existing media and skips the ADF pass', async () => {
      await runEditComment('PROJ-1', '55', { text: 'updated body', noWiki: true, dropMedia: true });

      expect(updateCommentMock).toHaveBeenCalled();
      expect(updateCommentAdfMock).not.toHaveBeenCalled();
      expect(getCommentMock).toHaveBeenCalledTimes(1);
    });

    it('dry run reports preservedMedia without writing', async () => {
      await runEditComment('PROJ-1', '55', { text: 'updated body', noWiki: true, dryRun: true, json: true });

      expect(updateCommentMock).not.toHaveBeenCalled();
      expect(updateCommentAdfMock).not.toHaveBeenCalled();
      const parsed = JSON.parse(writes.join(''));
      expect(parsed.preservedMedia).toEqual({
        count: 2,
        blocks: [
          { filenames: ['before.png'], caption: 'Before' },
          { filenames: [], caption: 'Server log' },
        ],
      });
    });

    it('human dry run lists the kept media', async () => {
      await runEditComment('PROJ-1', '55', { text: 'updated body', noWiki: true, dryRun: true });

      const out = logs.join('\n');
      expect(out).toContain('keeping 2 embedded media block(s)');
      expect(out).toContain('before.png — "Before"');
      expect(out).toContain('unnamed media — "Server log"');
    });

    it('JSON real run reports the preserved count', async () => {
      await runEditComment('PROJ-1', '55', { text: 'updated body', noWiki: true, json: true });

      const parsed = JSON.parse(writes.join(''));
      expect(parsed.preservedMedia.count).toBe(2);
    });
  });
});

describe('comment body from a terminal stdin (issue #28: EAGAIN class)', () => {
  const originalStdinIsTTY = process.stdin.isTTY;

  afterEach(() => {
    Object.defineProperty(process.stdin, 'isTTY', { value: originalStdinIsTTY, configurable: true });
  });

  it.each([
    ['comment', () => runComment('PROJ-1', {})],
    ['comment:edit', () => runEditComment('PROJ-1', '55', {})],
  ])('%s without --text/--file on a TTY fails with a one-line hint and calls no Jira API', async (_label, run) => {
    Object.defineProperty(process.stdin, 'isTTY', { value: true, configurable: true });

    await expect(run()).rejects.toThrow(
      'stdin is a terminal — pass --text or --file, or pipe the body (e.g. `cat note.md | jirallm comment PROJ-123`).'
    );
    expect(addCommentMock).not.toHaveBeenCalled();
    expect(getCommentMock).not.toHaveBeenCalled();
    expect(updateCommentMock).not.toHaveBeenCalled();
  });
});

describe('comment id validation', () => {
  const TRAVERSAL_ID = '../../issue/PROJ-9?deleteSubtasks=true';

  it.each([
    ['comment:rm', () => runDeleteComment('PROJ-1', TRAVERSAL_ID, { yes: true })],
    ['comment:rm --dry-run', () => runDeleteComment('PROJ-1', TRAVERSAL_ID, { dryRun: true })],
    ['comment:edit', () => runEditComment('PROJ-1', TRAVERSAL_ID, { text: 'x' })],
    ['comment:edit --dry-run', () => runEditComment('PROJ-1', TRAVERSAL_ID, { text: 'x', dryRun: true })],
  ])('%s rejects a traversal-shaped comment id without calling Jira', async (_label, run) => {
    await expect(run()).rejects.toThrow(
      `Invalid comment id "${TRAVERSAL_ID}". Expected a numeric id`
    );
    expect(getCommentMock).not.toHaveBeenCalled();
    expect(updateCommentMock).not.toHaveBeenCalled();
    expect(deleteCommentMock).not.toHaveBeenCalled();
    expect(logs).toEqual([]);
  });

  it.each([['root-9'], ['1/../2'], [' 5']])('comment rejects a non-numeric --reply-to %j', async (replyTo) => {
    await expect(runComment('PROJ-1', { text: 'hi', replyTo, dryRun: true })).rejects.toThrow(
      /Invalid --reply-to comment id/
    );
    expect(addCommentMock).not.toHaveBeenCalled();
    expect(logs).toEqual([]);
  });

  it('threads a numeric --reply-to onto the first posted chunk', async () => {
    await runComment('PROJ-1', { text: 'hi', noWiki: true, replyTo: '10001' });
    expect(addCommentMock).toHaveBeenCalledWith('PROJ-1', 'hi', '10001');
  });
});

describe('runCommentList', () => {
  const sample = [
    { id: '1', author: { displayName: 'Alice' }, created: '2026-01-01', body: 'hello world' },
    { id: '2', author: { displayName: 'Bob' }, created: '2026-01-02', body: 'second one' },
  ];

  it('lists comment id/author/snippet in human output', async () => {
    fetchIssueCommentsMock.mockResolvedValue(sample);
    await runCommentList('PROJ-1', {});
    const out = logs.join('\n');
    expect(out).toContain('PROJ-1 comments (2)');
    expect(out).toContain('Alice');
    expect(out).toContain('hello world');
    expect(out).toContain('Bob');
  });

  it('prints "no comments" when empty', async () => {
    fetchIssueCommentsMock.mockResolvedValue([]);
    await runCommentList('PROJ-1', {});
    expect(logs.join('\n')).toContain('PROJ-1 has no comments.');
  });

  it('--json outputs structured comment list', async () => {
    fetchIssueCommentsMock.mockResolvedValue(sample);
    await runCommentList('PROJ-1', { json: true });
    const parsed = JSON.parse(writes.join(''));
    expect(parsed.issueKey).toBe('PROJ-1');
    expect(parsed.comments).toHaveLength(2);
    expect(parsed.comments[0]).toMatchObject({ id: '1', author: 'Alice', snippet: 'hello world' });
  });

  it('--json includes the full comment body (not just a snippet)', async () => {
    const long = 'x'.repeat(500);
    fetchIssueCommentsMock.mockResolvedValue([
      { id: '1', author: { displayName: 'Alice' }, created: '2026-01-01', body: long },
    ]);
    await runCommentList('PROJ-1', { json: true });
    const parsed = JSON.parse(writes.join(''));
    expect(parsed.comments[0].body).toBe(long);
    expect(parsed.comments[0].snippet.endsWith('…')).toBe(true);
    expect(parsed.comments[0].snippet.length).toBeLessThan(long.length);
  });

  it('--rendered requests renderedBody, includes it per comment, and implies JSON', async () => {
    Object.defineProperty(process.stdout, 'isTTY', { value: true, configurable: true });
    fetchIssueCommentsMock.mockResolvedValue([
      {
        id: '1',
        author: { displayName: 'Alice' },
        created: '2026-01-01',
        body: 'hello',
        renderedBody: '<p>hello</p>',
      },
    ]);
    await runCommentList('PROJ-1', { rendered: true });
    expect(fetchIssueCommentsMock).toHaveBeenCalledWith('PROJ-1', { rendered: true });
    const parsed = JSON.parse(writes.join(''));
    expect(parsed.comments[0]).toMatchObject({ id: '1', renderedBody: '<p>hello</p>' });
  });

  it('omits renderedBody when --rendered is not passed', async () => {
    fetchIssueCommentsMock.mockResolvedValue(sample);
    await runCommentList('PROJ-1', { json: true });
    expect(fetchIssueCommentsMock).toHaveBeenCalledWith('PROJ-1', { rendered: undefined });
    const parsed = JSON.parse(writes.join(''));
    expect(parsed.comments[0]).not.toHaveProperty('renderedBody');
  });

  it('--pick comments[].id prints only the ids and implies JSON', async () => {
    Object.defineProperty(process.stdout, 'isTTY', { value: true, configurable: true });
    fetchIssueCommentsMock.mockResolvedValue(sample);
    await runCommentList('PROJ-1', { pick: 'comments[].id' });
    expect(JSON.parse(writes.join(''))).toEqual(['1', '2']);
    expect(logs).toEqual([]);
  });

  it('--pick applies to the --rendered output', async () => {
    Object.defineProperty(process.stdout, 'isTTY', { value: true, configurable: true });
    fetchIssueCommentsMock.mockResolvedValue([
      { id: '1', author: { displayName: 'Alice' }, created: '2026-01-01', body: 'hi', renderedBody: '<p>hi</p>' },
    ]);
    await runCommentList('PROJ-1', { rendered: true, pick: 'issueKey,comments[].renderedBody' });
    expect(JSON.parse(writes.join(''))).toEqual({
      issueKey: 'PROJ-1',
      'comments[].renderedBody': ['<p>hi</p>'],
    });
  });
});

describe('orphaned attachment cleanup', () => {
  const OLD_RED = { id: '100', filename: 'red.png' };
  const NEW_RED = { id: '200', filename: 'red.png' };
  const NOTES = { id: '300', filename: 'notes.txt' };

  const img = (id: string) => `<img src="https://x/rest/api/3/attachment/content/${id}" />`;

  function rendered(id: string, renderedBody: string) {
    return { id, author: { displayName: 'Alice' }, created: '2026-01-01', body: 'text', renderedBody };
  }

  function issueState(input: { description?: string; comments: Array<{ id: string; renderedBody: string }> }) {
    fetchAttachmentReferencesMock.mockResolvedValue({
      attachments: [OLD_RED, NEW_RED, NOTES],
      renderedDescription: input.description ?? '',
    });
    fetchIssueCommentsMock.mockResolvedValue(input.comments.map((c) => rendered(c.id, c.renderedBody)));
  }

  let warnings: string[];
  let errors: string[];

  beforeEach(() => {
    warnings = [];
    errors = [];
    vi.spyOn(console, 'warn').mockImplementation((...a) => {
      warnings.push(a.map(String).join(' '));
    });
    vi.spyOn(console, 'error').mockImplementation((...a) => {
      errors.push(a.map(String).join(' '));
    });
    getCommentMock.mockResolvedValue(rendered('55', `<p>shot</p>${img(OLD_RED.id)}`));
    uploadAttachmentMock.mockResolvedValue([{ ...NEW_RED, size: 1 }]);
  });

  describe('comment:edit', () => {
    it('deletes the replaced attachment once nothing references it', async () => {
      issueState({ comments: [{ id: '55', renderedBody: img(NEW_RED.id) }] });

      await runEditComment('PROJ-1', '55', {
        text: 'new shot',
        noWiki: true,
        attachMedia: ['/tmp/red.png'],
        json: true,
      });

      expect(fetchIssueCommentsMock).toHaveBeenCalledWith('PROJ-1', { rendered: true });
      expect(deleteAttachmentMock).toHaveBeenCalledTimes(1);
      expect(deleteAttachmentMock).toHaveBeenCalledWith(OLD_RED.id);
      const parsed = JSON.parse(writes.join(''));
      expect(parsed.deletedAttachments).toEqual([OLD_RED]);
      expect(parsed.keptAttachments).toEqual([]);
      expect(parsed).not.toHaveProperty('cleanupErrors');
    });

    it('keeps the old attachment when the description still embeds it', async () => {
      issueState({ description: img(OLD_RED.id), comments: [{ id: '55', renderedBody: img(NEW_RED.id) }] });

      await runEditComment('PROJ-1', '55', { text: 'new', noWiki: true, attachMedia: ['/tmp/red.png'], json: true });

      expect(deleteAttachmentMock).not.toHaveBeenCalled();
      const parsed = JSON.parse(writes.join(''));
      expect(parsed.deletedAttachments).toEqual([]);
      expect(parsed.keptAttachments).toEqual([{ ...OLD_RED, reason: 'still referenced on the issue' }]);
    });

    it('keeps the old attachment when another comment embeds it', async () => {
      issueState({
        comments: [
          { id: '55', renderedBody: img(NEW_RED.id) },
          { id: '56', renderedBody: `<a href="/secure/attachment/${OLD_RED.id}/red.png">red</a>` },
        ],
      });

      await runEditComment('PROJ-1', '55', { text: 'new', noWiki: true, attachMedia: ['/tmp/red.png'] });

      expect(deleteAttachmentMock).not.toHaveBeenCalled();
    });

    it('--drop-media deletes the dropped media and prints one line per deletion', async () => {
      issueState({ comments: [{ id: '55', renderedBody: '<p>text only</p>' }] });

      await runEditComment('PROJ-1', '55', { text: 'text only', noWiki: true, dropMedia: true });

      expect(deleteAttachmentMock).toHaveBeenCalledWith(OLD_RED.id);
      expect(logs).toContain('  deleted attachment red.png (100) (no longer referenced)');
    });

    it('never touches attachments that were not embedded in the old body', async () => {
      getCommentMock.mockResolvedValue(rendered('55', '<p>no media</p>'));

      await runEditComment('PROJ-1', '55', { text: 'new', noWiki: true });

      expect(fetchAttachmentReferencesMock).not.toHaveBeenCalled();
      expect(deleteAttachmentMock).not.toHaveBeenCalled();
    });

    it('--keep-attachments skips the cleanup and its reads', async () => {
      issueState({ comments: [{ id: '55', renderedBody: '' }] });

      await runEditComment('PROJ-1', '55', { text: 'new', noWiki: true, dropMedia: true, keepAttachments: true, json: true });

      expect(fetchAttachmentReferencesMock).not.toHaveBeenCalled();
      expect(deleteAttachmentMock).not.toHaveBeenCalled();
      expect(JSON.parse(writes.join(''))).not.toHaveProperty('deletedAttachments');
    });

    it('reports a failed deletion in cleanupErrors and still succeeds', async () => {
      issueState({ comments: [{ id: '55', renderedBody: '' }] });
      deleteAttachmentMock.mockRejectedValue(new Error('403 forbidden'));

      await runEditComment('PROJ-1', '55', { text: 'new', noWiki: true, dropMedia: true, json: true });

      const parsed = JSON.parse(writes.join(''));
      expect(parsed.updated).toBe(true);
      expect(parsed.deletedAttachments).toEqual([]);
      expect(parsed.cleanupErrors).toEqual([{ ...OLD_RED, error: '403 forbidden' }]);
      expect(warnings.join('\n')).toContain('could not delete orphaned attachment red.png (100): 403 forbidden');
    });

    it('deletes nothing when the after-read fails, and reports why', async () => {
      fetchAttachmentReferencesMock.mockRejectedValue(new Error('timeout'));
      fetchIssueCommentsMock.mockResolvedValue([]);

      await runEditComment('PROJ-1', '55', { text: 'new', noWiki: true, dropMedia: true, json: true });

      expect(deleteAttachmentMock).not.toHaveBeenCalled();
      const parsed = JSON.parse(writes.join(''));
      expect(parsed.cleanupErrors[0]).toMatchObject({ id: '100' });
      expect(parsed.cleanupErrors[0].error).toContain('timeout');
    });

    it('rolls back the new upload when the update fails and rethrows the original error', async () => {
      updateCommentMock.mockRejectedValue(new Error('update boom'));

      await expect(
        runEditComment('PROJ-1', '55', { text: 'new', noWiki: true, attachMedia: ['/tmp/red.png'] })
      ).rejects.toThrow('update boom');

      expect(deleteAttachmentMock).toHaveBeenCalledTimes(1);
      expect(deleteAttachmentMock).toHaveBeenCalledWith(NEW_RED.id);
      expect(errors.join('\n')).toContain('Rolled back 1 uploaded attachment(s)');
    });

    it('keeps the original error when the rollback itself fails', async () => {
      updateCommentMock.mockRejectedValue(new Error('update boom'));
      deleteAttachmentMock.mockRejectedValue(new Error('delete boom'));

      await expect(
        runEditComment('PROJ-1', '55', { text: 'new', noWiki: true, attachMedia: ['/tmp/red.png'] })
      ).rejects.toThrow('update boom');

      expect(errors.join('\n')).toContain('could not roll back uploaded attachment red.png (200): delete boom');
    });

    it('dry run lists the candidates to check and those kept elsewhere', async () => {
      getCommentMock.mockResolvedValue(rendered('55', `${img(OLD_RED.id)}${img(NOTES.id)}`));
      issueState({
        comments: [
          { id: '55', renderedBody: `${img(OLD_RED.id)}${img(NOTES.id)}` },
          { id: '56', renderedBody: img(NOTES.id) },
        ],
      });

      await runEditComment('PROJ-1', '55', { text: 'new', noWiki: true, dryRun: true, json: true });

      expect(deleteAttachmentMock).not.toHaveBeenCalled();
      const parsed = JSON.parse(writes.join(''));
      expect(parsed.attachmentsToCheck).toEqual([OLD_RED]);
      expect(parsed.keptAttachments).toEqual([{ ...NOTES, reason: 'referenced elsewhere' }]);
    });
  });

  describe('comment:rm', () => {
    it('deletes media embedded only in the deleted comment', async () => {
      getCommentMock.mockResolvedValue(rendered('55', `${img(OLD_RED.id)}${img(NOTES.id)}`));
      issueState({ comments: [{ id: '56', renderedBody: img(NOTES.id) }] });

      await runDeleteComment('PROJ-1', '55', { yes: true, json: true });

      expect(deleteCommentMock).toHaveBeenCalledWith('PROJ-1', '55');
      expect(deleteAttachmentMock).toHaveBeenCalledTimes(1);
      expect(deleteAttachmentMock).toHaveBeenCalledWith(OLD_RED.id);
      expect(JSON.parse(writes.join(''))).toMatchObject({
        deleted: true,
        deletedAttachments: [OLD_RED],
        keptAttachments: [{ ...NOTES, reason: 'still referenced on the issue' }],
      });
    });

    it('does not clean up when the deletion is declined', async () => {
      confirmOrAbortMock.mockResolvedValue(false);

      await runDeleteComment('PROJ-1', '55', {});

      expect(fetchAttachmentReferencesMock).not.toHaveBeenCalled();
      expect(deleteAttachmentMock).not.toHaveBeenCalled();
    });

    it('--keep-attachments deletes only the comment', async () => {
      await runDeleteComment('PROJ-1', '55', { yes: true, keepAttachments: true });

      expect(deleteCommentMock).toHaveBeenCalled();
      expect(deleteAttachmentMock).not.toHaveBeenCalled();
    });

    it('dry run predicts exactly, excluding the comment itself', async () => {
      getCommentMock.mockResolvedValue(rendered('55', `${img(OLD_RED.id)}${img(NOTES.id)}`));
      issueState({
        description: img(NOTES.id),
        comments: [{ id: '55', renderedBody: `${img(OLD_RED.id)}${img(NOTES.id)}` }],
      });

      await runDeleteComment('PROJ-1', '55', { dryRun: true, json: true });

      expect(deleteCommentMock).not.toHaveBeenCalled();
      expect(deleteAttachmentMock).not.toHaveBeenCalled();
      const parsed = JSON.parse(writes.join(''));
      expect(parsed.attachmentsToDelete).toEqual([OLD_RED]);
      expect(parsed.keptAttachments).toEqual([{ ...NOTES, reason: 'referenced elsewhere' }]);
    });

    it('human dry run prints the attachments it would delete', async () => {
      issueState({ comments: [] });

      await runDeleteComment('PROJ-1', '55', { dryRun: true });

      expect(logs).toContain('  would delete attachment red.png (100) (embedded only here)');
    });
  });

  describe('comment (add)', () => {
    it('rolls back uploads when addComment fails and rethrows', async () => {
      addCommentMock.mockRejectedValue(new Error('add boom'));

      await expect(
        runComment('PROJ-1', { text: 'note', noWiki: true, attach: ['/tmp/red.png'] })
      ).rejects.toThrow('add boom');

      expect(deleteAttachmentMock).toHaveBeenCalledWith(NEW_RED.id);
    });

    it('keeps uploads already saved in a posted chunk when a later chunk fails', async () => {
      uploadAttachmentMock.mockImplementation(async (_key: string, file: string) => [
        file.endsWith('a.png') ? { ...OLD_RED, filename: 'a.png', size: 1 } : { ...NEW_RED, filename: 'b.png', size: 1 },
      ]);
      addCommentMock.mockResolvedValueOnce({ id: 'c1' }).mockRejectedValueOnce(new Error('chunk 2 boom'));
      const body = `${'x'.repeat(50)}\n\n@@media:a.png@@\n\n${'y'.repeat(50)}\n\n@@media:b.png@@`;

      await expect(
        runComment('PROJ-1', {
          text: body,
          noWiki: true,
          maxChars: '80',
          attachMedia: ['/tmp/a.png', '/tmp/b.png'],
        })
      ).rejects.toThrow('chunk 2 boom');

      expect(addCommentMock).toHaveBeenCalledTimes(2);
      expect(deleteAttachmentMock).toHaveBeenCalledTimes(1);
      expect(deleteAttachmentMock).toHaveBeenCalledWith(NEW_RED.id);
    });
  });

  describe('re-uploading a name that already exists on the issue', () => {
    const PIXELS = 'red pixels';
    const content = (id: string) => `https://x/rest/api/3/attachment/content/${id}`;
    let dir: string;
    let file: string;

    beforeEach(async () => {
      dir = await mkdtemp(join(tmpdir(), 'jirallm-reuse-'));
      file = join(dir, 'red.png');
      await writeFile(file, PIXELS);
    });

    afterEach(async () => {
      await rm(dir, { recursive: true, force: true });
    });

    it('comment:edit uploads changed content under a unique name and deletes the replaced original', async () => {
      const RENAMED = { id: '200', filename: 'red-2.png' };
      fetchIssueAttachmentsMock.mockResolvedValue([{ ...OLD_RED, size: 999, content: content(OLD_RED.id) }]);
      uploadAttachmentMock.mockResolvedValue([{ ...RENAMED, size: PIXELS.length }]);
      fetchAttachmentReferencesMock.mockResolvedValue({ attachments: [OLD_RED, RENAMED], renderedDescription: '' });
      fetchIssueCommentsMock.mockResolvedValue([rendered('55', img(RENAMED.id))]);

      await runEditComment('PROJ-1', '55', { text: 'new shot', noWiki: true, attachMedia: [file], json: true });

      expect(hashAttachmentMock).not.toHaveBeenCalled();
      expect(uploadAttachmentMock).toHaveBeenCalledWith('PROJ-1', file, 'red-2.png');
      expect(updateCommentMock.mock.calls[0][2]).toContain('[^red-2.png]');
      expect(deleteAttachmentMock).toHaveBeenCalledTimes(1);
      expect(deleteAttachmentMock).toHaveBeenCalledWith(OLD_RED.id);
      const parsed = JSON.parse(writes.join(''));
      expect(parsed.renamedUploads).toEqual([{ from: 'red.png', to: 'red-2.png', id: '200' }]);
      expect(parsed.deletedAttachments).toEqual([OLD_RED]);
      expect(parsed).not.toHaveProperty('reusedAttachments');
    });

    it('a new comment reuses an identical same-named attachment instead of uploading', async () => {
      fetchIssueAttachmentsMock.mockResolvedValue([{ ...OLD_RED, size: PIXELS.length, content: content(OLD_RED.id) }]);
      hashAttachmentMock.mockResolvedValue(createHash('sha256').update(PIXELS).digest('hex'));

      await runComment('PROJ-1', { text: 'see', noWiki: true, attachMedia: [file], json: true });

      expect(hashAttachmentMock).toHaveBeenCalledWith(content(OLD_RED.id));
      expect(uploadAttachmentMock).not.toHaveBeenCalled();
      expect(addCommentMock.mock.calls[0][1]).toContain('[^red.png]');
      const parsed = JSON.parse(writes.join(''));
      expect(parsed.attachments).toEqual(['red.png']);
      expect(parsed.reusedAttachments).toEqual([OLD_RED]);
    });

    it('never rolls back a reused attachment when posting fails', async () => {
      fetchIssueAttachmentsMock.mockResolvedValue([{ ...OLD_RED, size: PIXELS.length, content: content(OLD_RED.id) }]);
      hashAttachmentMock.mockResolvedValue(createHash('sha256').update(PIXELS).digest('hex'));
      addCommentMock.mockRejectedValue(new Error('add boom'));

      await expect(runComment('PROJ-1', { text: 'see', noWiki: true, attach: [file] })).rejects.toThrow('add boom');

      expect(deleteAttachmentMock).not.toHaveBeenCalled();
    });

    it('human output prints one line per reused attachment', async () => {
      fetchIssueAttachmentsMock.mockResolvedValue([{ ...OLD_RED, size: PIXELS.length, content: content(OLD_RED.id) }]);
      hashAttachmentMock.mockResolvedValue(createHash('sha256').update(PIXELS).digest('hex'));

      await runComment('PROJ-1', { text: 'see', noWiki: true, attach: [file] });

      expect(logs).toContain('  reused attachment red.png (100) (identical file already on the issue, not uploaded)');
    });
  });
});
