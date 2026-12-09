import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { findOrgsMock, listOrgsMock, readConfigMock, selectMock } = vi.hoisted(() => ({
  listOrgsMock: vi.fn(),
  findOrgsMock: vi.fn(),
  readConfigMock: vi.fn(),
  selectMock: vi.fn(),
}));

vi.mock('../lib/config.js', () => ({
  findOrgsByProjectKey: findOrgsMock,
  listOrgs: listOrgsMock,
  readConfig: readConfigMock,
}));

vi.mock('@clack/prompts', () => ({
  select: selectMock,
  isCancel: (v: unknown) => typeof v === 'symbol',
  cancel: vi.fn(),
}));

import { resolveOrg, resolveOrgInteractive } from './resolveOrg.js';

const originalIsTTY = process.stdin.isTTY;

function setTTY(value: boolean): void {
  Object.defineProperty(process.stdin, 'isTTY', { value, configurable: true });
}

beforeEach(() => {
  findOrgsMock.mockReset();
  readConfigMock.mockReset();
  listOrgsMock.mockReset();
  listOrgsMock.mockReturnValue(['a', 'b']);
  selectMock.mockReset();
  readConfigMock.mockReturnValue({ orgs: {} });
});

afterEach(() => {
  Object.defineProperty(process.stdin, 'isTTY', { value: originalIsTTY, configurable: true });
});

describe('resolveOrg (sync)', () => {
  it('prefers flagOrg then parsedOrg', () => {
    expect(resolveOrg('parsed', 'flag', 'PROJ')).toBe('flag');
    expect(resolveOrg('parsed', undefined, 'PROJ')).toBe('parsed');
  });

  it('auto-resolves a single match', () => {
    findOrgsMock.mockReturnValue(['acme']);
    expect(resolveOrg(undefined, undefined, 'PROJ')).toBe('acme');
  });

  it('throws on zero matches listing the configured orgs', () => {
    findOrgsMock.mockReturnValue([]);
    expect(() => resolveOrg(undefined, undefined, 'PROJ')).toThrow(
      /Project "PROJ" not found.*Configured orgs: a, b.*--org/
    );
  });

  it('throws on multiple matches', () => {
    findOrgsMock.mockReturnValue(['a', 'b']);
    expect(() => resolveOrg(undefined, undefined, 'PROJ')).toThrow(/multiple orgs/);
  });

  it('falls back to the only configured org when the project is unknown', () => {
    findOrgsMock.mockReturnValue([]);
    listOrgsMock.mockReturnValue(['solo']);
    expect(resolveOrg(undefined, undefined, 'PROJ')).toBe('solo');
  });

  it.each([undefined, ''])('falls back to the only configured org for project key %j', (key) => {
    listOrgsMock.mockReturnValue(['solo']);
    expect(resolveOrg(undefined, undefined, key)).toBe('solo');
    expect(findOrgsMock).not.toHaveBeenCalled();
  });

  it('asks for --org when no project key is given and several orgs exist', () => {
    expect(() => resolveOrg(undefined, undefined)).toThrow(
      /several orgs are configured\. Configured orgs: a, b\. Pass --org/
    );
  });

  it('does not mention a project when none was given', () => {
    expect(() => resolveOrg(undefined, undefined)).not.toThrow(/Project/);
  });

  it('points at init when no org is configured', () => {
    listOrgsMock.mockReturnValue([]);
    expect(() => resolveOrg(undefined, undefined)).toThrow(/No orgs configured.*jirallm init/);
  });

  it('reads the org list only on the fallback path', () => {
    findOrgsMock.mockReturnValue(['acme']);
    resolveOrg(undefined, undefined, 'PROJ');
    resolveOrg(undefined, 'flag');
    expect(listOrgsMock).not.toHaveBeenCalled();
  });
});

describe('resolveOrgInteractive', () => {
  it('prefers flagOrg then parsedOrg without lookup', async () => {
    expect(await resolveOrgInteractive('parsed', 'flag', 'PROJ')).toBe('flag');
    expect(await resolveOrgInteractive('parsed', undefined, 'PROJ')).toBe('parsed');
    expect(findOrgsMock).not.toHaveBeenCalled();
  });

  it('auto-resolves a single match', async () => {
    findOrgsMock.mockReturnValue(['acme']);
    expect(await resolveOrgInteractive(undefined, undefined, 'PROJ')).toBe('acme');
  });

  it('throws on zero matches with init hint', async () => {
    findOrgsMock.mockReturnValue([]);
    await expect(resolveOrgInteractive(undefined, undefined, 'PROJ')).rejects.toThrow(
      /jirallm init/
    );
  });

  it('falls back to the only configured org on zero matches', async () => {
    findOrgsMock.mockReturnValue([]);
    listOrgsMock.mockReturnValue(['solo']);
    expect(await resolveOrgInteractive(undefined, undefined, 'PROJ')).toBe('solo');
  });

  it('falls back to the only configured org without a project key', async () => {
    listOrgsMock.mockReturnValue(['solo']);
    expect(await resolveOrgInteractive(undefined, undefined)).toBe('solo');
    expect(findOrgsMock).not.toHaveBeenCalled();
  });

  it('prompts to select when multiple matches and TTY', async () => {
    setTTY(true);
    findOrgsMock.mockReturnValue(['a', 'b']);
    selectMock.mockResolvedValue('b');
    expect(await resolveOrgInteractive(undefined, undefined, 'PROJ')).toBe('b');
    expect(selectMock).toHaveBeenCalledTimes(1);
  });

  it('throws when multiple matches and non-TTY', async () => {
    setTTY(false);
    findOrgsMock.mockReturnValue(['a', 'b']);
    await expect(resolveOrgInteractive(undefined, undefined, 'PROJ')).rejects.toThrow(
      /multiple orgs/
    );
    expect(selectMock).not.toHaveBeenCalled();
  });
});
