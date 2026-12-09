import { Command } from 'commander';
import { closestName } from '../lib/suggest.js';
import { exitOnError } from './errors.js';
import { isIssueKey } from './issueKey.js';

const COMMAND_WORD = /^[a-z][a-z0-9-]*(:[a-z0-9-]+)?$/i;
const LISTED_COMMAND_COUNT = 8;
const BUILT_IN_COMMANDS = ['help'] as const;

const looksLikeCommand = (operand: string) => COMMAND_WORD.test(operand) && !isIssueKey(operand);

const nounOf = (operand: string) => operand.split(':')[0];

function registeredNoun(operand: string, commandNames: readonly string[]): string | undefined {
  if (!operand.includes(':')) return undefined;
  const noun = nounOf(operand).toLowerCase();
  return commandNames.find((name) => name.toLowerCase() === noun);
}

function suggestCommand(operand: string, commandNames: readonly string[]): string | undefined {
  return (
    registeredNoun(operand, commandNames) ??
    closestName(operand, commandNames) ??
    closestName(nounOf(operand), commandNames)
  );
}

export function commandNamesOf(program: Command): string[] {
  return [...program.commands.flatMap((cmd) => [cmd.name(), ...cmd.aliases()]), ...BUILT_IN_COMMANDS];
}

export function unknownCommandMessage(
  operand: string | undefined,
  commandNames: readonly string[]
): string | undefined {
  if (!operand || !looksLikeCommand(operand) || commandNames.includes(operand)) return undefined;
  const head = `Unknown command "${operand}".`;
  const suggestion = suggestCommand(operand, commandNames);
  if (suggestion) return `${head} Did you mean "${suggestion}"?`;
  const listed = commandNames.slice(0, LISTED_COMMAND_COUNT).join(', ');
  return `${head} Commands include: ${listed}, … Run \`jirallm --help\` for the full list.`;
}

export class RootCommand extends Command {
  override parseOptions(argv: string[]) {
    const parsed = super.parseOptions(argv);
    const message = unknownCommandMessage(parsed.operands[0], commandNamesOf(this));
    if (message) exitOnError(new Error(message));
    return parsed;
  }
}
