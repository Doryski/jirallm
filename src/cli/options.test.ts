import { Command } from 'commander';
import { describe, expect, it } from 'vitest';
import {
  OPTION_SPECS,
  addDryRunOption,
  addJsonOption,
  addOrgOption,
  addProjectOption,
  addYesOption,
  jsonOption,
  keepAttachmentsOption,
  rawOption,
} from './options.js';

const parse = (cmd: Command, args: string[]) => cmd.exitOverride().parse(args, { from: 'user' }).opts();
const findOption = (cmd: Command, long: string) => cmd.options.find((option) => option.long === long);

describe('option helpers', () => {
  it('addOrgOption registers -o/--org with the shared description and returns the command', () => {
    const cmd = new Command('x');
    expect(addOrgOption(cmd)).toBe(cmd);
    expect(findOption(cmd, '--org')?.description).toBe(OPTION_SPECS.org.description);
    expect(findOption(cmd, '--org')?.mandatory).toBe(false);
    expect(parse(cmd, ['-o', 'acme'])).toEqual({ org: 'acme' });
  });

  it('addOrgOption honours required and a description override', () => {
    const cmd = addOrgOption(new Command('x'), { required: true, description: 'Custom' });
    expect(findOption(cmd, '--org')?.mandatory).toBe(true);
    expect(findOption(cmd, '--org')?.description).toBe('Custom');
    expect(() => parse(cmd, [])).toThrow(/required option/);
  });

  it('addProjectOption registers -P/--project', () => {
    const cmd = addProjectOption(new Command('x'), { description: 'Filter' });
    expect(findOption(cmd, '--project')?.description).toBe('Filter');
    expect(parse(cmd, ['-P', 'PROJ'])).toEqual({ project: 'PROJ' });
  });

  it('addJsonOption registers --json only by default', () => {
    const cmd = addJsonOption(new Command('x'));
    expect(findOption(cmd, '--json')).toBeDefined();
    expect(findOption(cmd, '--pick')).toBeUndefined();
    expect(parse(cmd, ['--json'])).toEqual({ json: true });
  });

  it('addJsonOption({ pick: true }) also registers --pick', () => {
    const cmd = addJsonOption(new Command('x'), { pick: true });
    expect(parse(cmd, ['--pick', 'key,fields.labels'])).toEqual({ pick: 'key,fields.labels' });
  });

  it('addYesOption and addDryRunOption register their flags', () => {
    const cmd = addDryRunOption(addYesOption(new Command('x')), { description: 'Plan only' });
    expect(findOption(cmd, '--dry-run')?.description).toBe('Plan only');
    expect(findOption(cmd, '--yes')?.description).toBe(OPTION_SPECS.yes.description);
    expect(parse(cmd, ['-y', '--dry-run'])).toEqual({ yes: true, dryRun: true });
  });

  it('rawOption builds --raw with the shared description', () => {
    const cmd = new Command('x').addOption(rawOption());
    expect(findOption(cmd, '--raw')?.description).toBe(OPTION_SPECS.raw.description);
    expect(parse(cmd, ['--raw'])).toEqual({ raw: true });
  });

  it('keepAttachmentsOption builds --keep-attachments with the shared description', () => {
    const cmd = new Command('x').addOption(keepAttachmentsOption());
    expect(findOption(cmd, '--keep-attachments')?.description).toBe(OPTION_SPECS.keepAttachments.description);
    expect(parse(cmd, ['--keep-attachments'])).toEqual({ keepAttachments: true });
  });

  it('jsonOption({ errorsOnly: true }) keeps --json but says it only formats errors', () => {
    const cmd = new Command('x').addOption(jsonOption({ errorsOnly: true }));
    expect(findOption(cmd, '--json')?.description).toBe(OPTION_SPECS.jsonErrorsOnly.description);
    expect(findOption(new Command('y').addOption(jsonOption()), '--json')?.description).toBe(
      OPTION_SPECS.json.description
    );
    expect(parse(cmd, ['--json'])).toEqual({ json: true });
  });

  it('creates fresh Option objects per command', () => {
    const first = addJsonOption(new Command('a'));
    const second = addJsonOption(new Command('b'));
    expect(findOption(first, '--json')).not.toBe(findOption(second, '--json'));
  });
});
