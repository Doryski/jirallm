import { describe, expect, it } from 'vitest';
import { Command } from 'commander';
import { commandNamesOf, unknownCommandMessage } from './unknownCommand.js';

const COMMANDS = ['export', 'init', 'comment', 'comment:ls', 'comment:rm', 'search', 'transition', 'users', 'user'];

describe('unknownCommandMessage', () => {
  it.each(['PROJ-1', 'proj-1', 'acme/PROJ-1', 'PROJ-1,PROJ-2', 'Proj_2-77'])(
    'leaves issue-key operand %s to the export path',
    (operand) => {
      expect(unknownCommandMessage(operand, COMMANDS)).toBeUndefined();
    }
  );

  it.each([undefined, '', './file.md', 'two words', '-x', '123'])(
    'ignores operand %j that does not look like a command word',
    (operand) => {
      expect(unknownCommandMessage(operand, COMMANDS)).toBeUndefined();
    }
  );

  it('suggests the registered noun before the colon', () => {
    expect(unknownCommandMessage('comment:add', COMMANDS)).toBe(
      'Unknown command "comment:add". Did you mean "comment"?'
    );
  });

  it('matches the noun case-insensitively', () => {
    expect(unknownCommandMessage('Comment:add', COMMANDS)).toContain('Did you mean "comment"?');
  });

  it('falls back to edit distance when the noun is not registered', () => {
    expect(unknownCommandMessage('serach', COMMANDS)).toBe(
      'Unknown command "serach". Did you mean "search"?'
    );
    expect(unknownCommandMessage('transtion:x', COMMANDS)).toContain('Did you mean');
  });

  it('lists a few commands and points at --help when nothing is close', () => {
    const message = unknownCommandMessage('frobnicate', COMMANDS);
    expect(message).toMatch(/^Unknown command "frobnicate"\. Commands include: export, init, comment/);
    expect(message).toContain('Run `jirallm --help`');
  });
});

describe('commandNamesOf', () => {
  it('collects command names and aliases', () => {
    const program = new Command();
    program.command('users').alias('user');
    program.command('search');
    expect(commandNamesOf(program)).toEqual(['users', 'user', 'search', 'help']);
  });
});

describe('registered commands', () => {
  it.each(['comment', 'comment:ls', 'user', 'search'])('never flags registered command %s', (name) => {
    expect(unknownCommandMessage(name, COMMANDS)).toBeUndefined();
  });
});
