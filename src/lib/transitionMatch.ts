import type { JiraTransition } from './jiraClient.js';
import { closestName, normalizeLabel } from './suggest.js';

type Label = (transition: JiraTransition) => string;

const MIN_PARTIAL_LENGTH = 3;
const NEGATION_TOKENS = ['not', 'no', 'non', 'never', 'nie'] as const;

const toLabel: Label = (transition) => transition.to.name;
const nameLabel: Label = (transition) => transition.name;

const quote = (value: string) => `"${value}"`;

const uniqueById = (transitions: readonly JiraTransition[]) => [
  ...new Map(transitions.map((transition) => [transition.id, transition])).values(),
];

const tokenize = (value: string) => normalizeLabel(value).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

const isNegation = (token: string) => NEGATION_TOKENS.some((negation) => negation === token);

const runsAt = (labelTokens: readonly string[], wanted: readonly string[], start: number) =>
  wanted.every((token, offset) => labelTokens[start + offset] === token);

const findRunStart = (labelTokens: readonly string[], wanted: readonly string[]) =>
  labelTokens.findIndex((_, start) => runsAt(labelTokens, wanted, start));

const extraTokens = (labelTokens: readonly string[], start: number, length: number) => [
  ...labelTokens.slice(0, start),
  ...labelTokens.slice(start + length),
];

function isWholeWordMatch(label: string, wanted: readonly string[]): boolean {
  const labelTokens = tokenize(label);
  const start = findRunStart(labelTokens, wanted);
  if (start < 0) return false;
  return !extraTokens(labelTokens, start, wanted.length).some(isNegation);
}

const findExact = (transitions: readonly JiraTransition[], target: string, label: Label) =>
  transitions.find((transition) => normalizeLabel(label(transition)) === target);

const findWholeWords = (transitions: readonly JiraTransition[], wanted: readonly string[], label: Label) =>
  uniqueById(transitions.filter((transition) => isWholeWordMatch(label(transition), wanted)));

const leadToOneStatus = (candidates: readonly JiraTransition[]) =>
  new Set(candidates.map((candidate) => normalizeLabel(candidate.to.name))).size === 1;

const describeTransition = (transition: JiraTransition) =>
  `${quote(transition.name)} → ${quote(transition.to.name)}`;

function ambiguousError(
  candidates: readonly JiraTransition[],
  requested: string,
  issueKey: string
): Error {
  const listed = candidates.map(describeTransition).join(', ');
  return new Error(
    `Status "${requested}" is ambiguous on ${issueKey}; it matches: ${listed}. Use the full status name.`
  );
}

function noMatchError(
  transitions: readonly JiraTransition[],
  requested: string,
  issueKey: string
): Error {
  const statuses = [...new Set(transitions.map(toLabel))];
  const candidates = [...new Set([...statuses, ...transitions.map(nameLabel)])];
  const suggestion = closestName(requested, candidates);
  const hint = suggestion ? ` Did you mean ${quote(suggestion)}?` : '';
  const available = statuses.length
    ? ` Available statuses: ${statuses.map(quote).join(', ')}.`
    : ' No transitions are available.';
  return new Error(`No transition to "${requested}" available on ${issueKey}.${hint}${available}`);
}

function matchByWholeWords(
  transitions: readonly JiraTransition[],
  target: string,
  requested: string,
  issueKey: string
): JiraTransition | undefined {
  if (target.length < MIN_PARTIAL_LENGTH) return undefined;
  const wanted = tokenize(target);
  if (wanted.length === 0) return undefined;
  for (const label of [toLabel, nameLabel]) {
    const candidates = findWholeWords(transitions, wanted, label);
    if (candidates.length === 0) continue;
    if (candidates.length === 1 || leadToOneStatus(candidates)) return candidates[0];
    throw ambiguousError(candidates, requested, issueKey);
  }
  return undefined;
}

export function matchTransition(
  transitions: readonly JiraTransition[],
  requested: string,
  issueKey: string
): JiraTransition {
  const target = normalizeLabel(requested);
  if (!target) throw noMatchError(transitions, requested, issueKey);
  const exact = findExact(transitions, target, toLabel) ?? findExact(transitions, target, nameLabel);
  if (exact) return exact;
  const partial = matchByWholeWords(transitions, target, requested, issueKey);
  if (partial) return partial;
  throw noMatchError(transitions, requested, issueKey);
}
