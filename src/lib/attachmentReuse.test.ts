import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  oldestAttachment,
  pickReusable,
  sameNamedAttachments,
  sha256File,
  takenNames,
  uniqueFilename,
} from './attachmentReuse.js';

describe('uniqueFilename', () => {
  it('keeps a free name as is', () => {
    expect(uniqueFilename('red.png', new Set(['blue.png']))).toBe('red.png');
  });

  it('appends the smallest free counter starting at 2', () => {
    expect(uniqueFilename('red.png', new Set(['red.png']))).toBe('red-2.png');
    expect(uniqueFilename('red.png', new Set(['red.png', 'red-2.png', 'red-4.png']))).toBe('red-3.png');
  });

  it('compares names case-insensitively', () => {
    expect(uniqueFilename('Red.PNG', takenNames([{ id: '1', filename: 'red.png' }]))).toBe('Red-2.PNG');
  });

  it('handles names without an extension and with several dots', () => {
    expect(uniqueFilename('notes', new Set(['notes']))).toBe('notes-2');
    expect(uniqueFilename('dump.tar.gz', new Set(['dump.tar.gz']))).toBe('dump.tar-2.gz');
  });
});

describe('oldestAttachment', () => {
  it('picks the lowest numeric id', () => {
    const list = [
      { id: '1000', filename: 'a' },
      { id: '999', filename: 'a' },
    ];
    expect(oldestAttachment(list)?.id).toBe('999');
  });
});

describe('sameNamedAttachments', () => {
  it('matches filenames case-insensitively', () => {
    const list = [
      { id: '1', filename: 'Red.png' },
      { id: '2', filename: 'blue.png' },
    ];
    expect(sameNamedAttachments(list, 'red.png')).toEqual([list[0]]);
  });
});

describe('pickReusable', () => {
  const red = (id: string, size: number) => ({ id, filename: 'red.png', size, content: `u/${id}` });

  it('returns the oldest same-named attachment when its size matches', () => {
    expect(pickReusable([red('7', 3), red('5', 3)], 'red.png', 3)?.id).toBe('5');
  });

  it('returns nothing when the oldest has another size, even if a newer one matches', () => {
    expect(pickReusable([red('7', 3), red('5', 4)], 'red.png', 3)).toBeUndefined();
  });

  it('returns nothing without a download url', () => {
    expect(pickReusable([{ id: '5', filename: 'red.png', size: 3 }], 'red.png', 3)).toBeUndefined();
  });
});

describe('sha256File', () => {
  it('hashes the file content', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'jirallm-hash-'));
    const file = join(dir, 'a.txt');
    await writeFile(file, 'hello');
    expect(await sha256File(file)).toBe(createHash('sha256').update('hello').digest('hex'));
    await rm(dir, { recursive: true, force: true });
  });
});
