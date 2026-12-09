import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JiraClient } from '../lib/jiraClient.js';
import { rewriteAdfMedia } from '../lib/adfMedia.js';
import {
  assertAttachmentPathsExist,
  findMissingAttachmentPaths,
  mediaSpecsFrom,
  prepareAttachments,
  respecifiedMediaFrom,
  reuseJson,
  unsavedUploads,
} from './attachEmbeds.js';

let tmp: string;

beforeEach(async () => {
  tmp = await mkdtemp(join(tmpdir(), 'jirallm-attach-'));
});

afterEach(async () => {
  await rm(tmp, { recursive: true, force: true });
});

function fakeClient() {
  const uploadAttachment = vi.fn(async (_key: string, file: string) => [
    { id: '1', filename: file.split('/').pop(), size: 1 },
  ]);
  return { client: { uploadAttachment, fetchIssueAttachments: async () => [] } as unknown as JiraClient, uploadAttachment };
}

describe('findMissingAttachmentPaths', () => {
  it('lists every missing --attach and media path once', () => {
    const isFile = (path: string) => path === 'ok.txt';
    expect(
      findMissingAttachmentPaths(
        { attach: ['ok.txt', 'gone.txt'], media: [{ path: 'gone.txt' }, { path: 'lost.png', caption: 'c' }] },
        isFile
      )
    ).toEqual(['gone.txt', 'lost.png']);
  });
});

describe('assertAttachmentPathsExist', () => {
  it('throws one error naming all missing paths', () => {
    expect(() =>
      assertAttachmentPathsExist({ attach: ['a.txt'], media: [{ path: 'b.png' }] }, () => false)
    ).toThrow(/a\.txt, b\.png/);
  });

  it('passes when every path exists', () => {
    expect(() => assertAttachmentPathsExist({ attach: ['a.txt'] }, () => true)).not.toThrow();
  });
});

describe('mediaSpecsFrom', () => {
  it('parses unquoted captions against the injected file check', () => {
    const isFile = (path: string) => path === 'shot.png';
    expect(mediaSpecsFrom({ attachImages: ['shot.png:Po poprawce'] }, isFile)).toEqual([
      { path: 'shot.png', caption: 'Po poprawce' },
    ]);
  });
});

describe('prepareAttachments preflight', () => {
  it('uploads nothing when a later media spec path is missing', async () => {
    const present = join(tmp, 'present.txt');
    await writeFile(present, 'x');
    const { client, uploadAttachment } = fakeClient();

    await expect(
      prepareAttachments(
        client,
        'PROJ-1',
        'body',
        { attach: [present], attachImages: [join(tmp, 'missing.png'), join(tmp, 'gone.webm')] },
        false
      )
    ).rejects.toThrow(/missing\.png.*gone\.webm/);
    expect(uploadAttachment).not.toHaveBeenCalled();
  });

  it('accepts an unquoted caption for an existing file and uploads it', async () => {
    const shot = join(tmp, 'shot.png');
    await writeFile(shot, 'not really a png');
    const { client, uploadAttachment } = fakeClient();
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    const prepared = await prepareAttachments(
      client,
      'PROJ-1',
      'body',
      { attachImages: [`${shot}:Krok 2: wynik`] },
      false
    );

    expect(uploadAttachment).toHaveBeenCalledWith('PROJ-1', shot);
    expect(prepared.media[0].caption).toBe('Krok 2: wynik');
  });
});

describe('prepareAttachments upload tracking', () => {
  it('records each uploaded id with the token it places in the body', async () => {
    const log = join(tmp, 'log.txt');
    const shot = join(tmp, 'shot.png');
    await writeFile(log, 'x');
    await writeFile(shot, 'not really a png');
    const uploadAttachment = vi.fn(async (_key: string, file: string) => [
      { id: file.endsWith('log.txt') ? '11' : '12', filename: file.split('/').pop(), size: 1 },
    ]);
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    const prepared = await prepareAttachments(
      { uploadAttachment, fetchIssueAttachments: async () => [] } as unknown as JiraClient,
      'PROJ-1',
      'body',
      { attach: [log], attachImages: [shot] },
      false
    );

    expect(prepared.uploads).toEqual([
      { id: '11', filename: 'log.txt', token: '[^log.txt]' },
      { id: '12', filename: 'shot.png', token: '⟦jirallm-media-0⟧' },
    ]);
    expect(unsavedUploads(prepared.uploads, ['body [^log.txt]'])).toEqual([prepared.uploads[1]]);
  });

  it('deletes the files already uploaded when a later upload fails, then rethrows', async () => {
    const first = join(tmp, 'first.txt');
    const second = join(tmp, 'second.txt');
    await writeFile(first, 'x');
    await writeFile(second, 'y');
    const uploadAttachment = vi
      .fn()
      .mockResolvedValueOnce([{ id: '21', filename: 'first.txt', size: 1 }])
      .mockRejectedValueOnce(new Error('upload boom'));
    const deleteAttachment = vi.fn(async () => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});

    await expect(
      prepareAttachments(
        { uploadAttachment, deleteAttachment, fetchIssueAttachments: async () => [] } as unknown as JiraClient,
        'PROJ-1',
        'body',
        { attach: [first, second] },
        false
      )
    ).rejects.toThrow('upload boom');
    expect(deleteAttachment).toHaveBeenCalledWith('21');
  });

  it('dry run records no uploads', async () => {
    const shot = join(tmp, 'shot.png');
    await writeFile(shot, 'x');
    const { client, uploadAttachment } = fakeClient();
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    const prepared = await prepareAttachments(client, 'PROJ-1', 'body', { attach: [shot] }, true);

    expect(uploadAttachment).not.toHaveBeenCalled();
    expect(prepared.uploads).toEqual([]);
  });
});

describe('respecifiedMediaFrom', () => {
  it('collects uploaded names, spec paths and captions of the new attachments', () => {
    const prepared = {
      body: '',
      attachedNames: ['log.txt', 'shot.png'],
      media: [
        {
          marker: 'm0',
          filename: 'shot.png',
          source: '/tmp/a/shot.png',
          kind: 'image' as const,
          caption: 'After',
        },
      ],
      layout: { layout: 'align-start' as const, width: 50 },
      uploads: [],
      reused: [],
      renamed: [],
    };

    expect(respecifiedMediaFrom({ attach: ['/tmp/a/log.txt'] }, prepared)).toEqual({
      filenames: ['log.txt', 'shot.png', '/tmp/a/log.txt', '/tmp/a/shot.png'],
      captions: ['After'],
    });
  });
});

describe('prepareAttachments with same-named attachments on the issue', () => {
  const RED = 'red pixels';
  const sha = (text: string) => createHash('sha256').update(text).digest('hex');
  const existing = (id: string, size: number) => ({
    id,
    filename: 'red.png',
    size,
    content: `https://x/rest/api/3/attachment/content/${id}`,
  });

  function reuseClient(attachments: ReturnType<typeof existing>[], remote: Record<string, string>) {
    const uploadAttachment = vi.fn(async (_key: string, file: string, name?: string) => [
      { id: '900', filename: name ?? file.split('/').pop(), size: RED.length },
    ]);
    const hashAttachment = vi.fn(async (url: string) => sha(remote[url.split('/').pop() ?? ''] ?? ''));
    const fetchIssueAttachments = vi.fn(async () => attachments);
    const deleteAttachment = vi.fn();
    const client = { uploadAttachment, hashAttachment, fetchIssueAttachments, deleteAttachment };
    return { client: client as unknown as JiraClient, uploadAttachment, hashAttachment, fetchIssueAttachments };
  }

  async function redFile(content = RED) {
    const file = join(tmp, 'red.png');
    await writeFile(file, content);
    return file;
  }

  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  it('reuses the oldest same-named attachment when its content is identical', async () => {
    const file = await redFile();
    const { client, uploadAttachment, hashAttachment } = reuseClient(
      [existing('101', RED.length), existing('100', RED.length)],
      { '100': RED, '101': RED }
    );

    const prepared = await prepareAttachments(client, 'PROJ-1', 'body', { attachMedia: [file] }, false);

    expect(uploadAttachment).not.toHaveBeenCalled();
    expect(hashAttachment).toHaveBeenCalledTimes(1);
    expect(hashAttachment).toHaveBeenCalledWith('https://x/rest/api/3/attachment/content/100');
    expect(prepared.uploads).toEqual([]);
    expect(prepared.reused).toEqual([{ id: '100', filename: 'red.png' }]);
    expect(prepared.body).toContain('[^red.png]');
    expect(reuseJson(prepared)).toEqual({ reusedAttachments: [{ id: '100', filename: 'red.png' }] });
  });

  it('uploads different content under a unique name and keeps the original alt', async () => {
    const file = await redFile();
    const { client, uploadAttachment } = reuseClient(
      [existing('100', RED.length), { ...existing('102', 3), filename: 'red-2.png' }],
      { '100': 'blue pixel' }
    );

    const prepared = await prepareAttachments(client, 'PROJ-1', 'body', { attachMedia: [file] }, false);

    expect(uploadAttachment).toHaveBeenCalledWith('PROJ-1', file, 'red-3.png');
    expect(prepared.body).toContain('[^red-3.png]');
    expect(prepared.body).not.toContain('[^red.png]');
    expect(prepared.attachedNames).toEqual(['red-3.png']);
    expect(prepared.uploads).toEqual([{ id: '900', filename: 'red-3.png', token: prepared.media[0].marker }]);
    expect(reuseJson(prepared)).toEqual({ renamedUploads: [{ from: 'red.png', to: 'red-3.png', id: '900' }] });

    const doc = {
      type: 'doc' as const,
      version: 1,
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: prepared.media[0].marker }] },
        { type: 'mediaGroup', content: [{ type: 'media', attrs: { id: 'm', type: 'file', collection: '' } }] },
      ],
    };
    const rewritten = rewriteAdfMedia(doc, prepared.media, prepared.layout);
    expect(JSON.stringify(rewritten.doc)).toContain('"alt":"red.png"');
  });

  it('skips the download when the sizes differ', async () => {
    const file = await redFile();
    const { client, uploadAttachment, hashAttachment } = reuseClient([existing('100', RED.length + 5)], {});

    const prepared = await prepareAttachments(client, 'PROJ-1', 'body', { attach: [file] }, false);

    expect(hashAttachment).not.toHaveBeenCalled();
    expect(uploadAttachment).toHaveBeenCalledWith('PROJ-1', file, 'red-2.png');
    expect(prepared.body).toContain('!red-2.png|thumbnail!');
    expect(prepared.uploads).toEqual([{ id: '900', filename: 'red-2.png', token: '!red-2.png|thumbnail!' }]);
  });

  it('treats an identical copy that is not the oldest as different', async () => {
    const file = await redFile();
    const { client, uploadAttachment, hashAttachment } = reuseClient(
      [existing('100', 4), existing('101', RED.length)],
      { '101': RED }
    );

    const prepared = await prepareAttachments(client, 'PROJ-1', 'body', { attach: [file] }, false);

    expect(hashAttachment).not.toHaveBeenCalled();
    expect(uploadAttachment).toHaveBeenCalledWith('PROJ-1', file, 'red-2.png');
    expect(prepared.reused).toEqual([]);
  });

  it('uploads under the original name when nothing on the issue shares it', async () => {
    const file = await redFile();
    const { client, uploadAttachment, hashAttachment } = reuseClient([], {});

    const prepared = await prepareAttachments(client, 'PROJ-1', 'body', { attach: [file] }, false);

    expect(hashAttachment).not.toHaveBeenCalled();
    expect(uploadAttachment).toHaveBeenCalledWith('PROJ-1', file);
    expect(reuseJson(prepared)).toEqual({});
  });

  it('never lists the issue attachments on a dry run', async () => {
    const file = await redFile();
    const { client, fetchIssueAttachments } = reuseClient([existing('100', RED.length)], {});

    await prepareAttachments(client, 'PROJ-1', 'body', { attach: [file] }, true);

    expect(fetchIssueAttachments).not.toHaveBeenCalled();
  });
});
