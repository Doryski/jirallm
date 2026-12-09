export type JsonOutputFlags = { json?: boolean; pick?: string };

export function shouldOutputJson(flags: JsonOutputFlags): boolean {
  return Boolean(flags.json) || Boolean(flags.pick) || !process.stdout.isTTY;
}

export function parsePickPaths(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((path) => path.trim())
    .filter((path) => path.length > 0);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function readProperty(value: unknown, name: string): unknown {
  if (!isRecord(value) || !Object.hasOwn(value, name)) return undefined;
  return value[name];
}

type PathStep =
  | { kind: 'property'; name: string }
  | { kind: 'map' }
  | { kind: 'index'; index: number };

const SEGMENT_PATTERN = /^([^[\]]*)((?:\[\d*\])*)$/;
const BRACKET_PATTERN = /\[(\d*)\]/g;

function bracketStep(digits: string): PathStep {
  if (digits === '') return { kind: 'map' };
  return { kind: 'index', index: Number(digits) };
}

function segmentSteps(segment: string): PathStep[] {
  const match = SEGMENT_PATTERN.exec(segment);
  if (!match) return [{ kind: 'property', name: segment }];
  const [, name, brackets] = match;
  const property: PathStep[] = name ? [{ kind: 'property', name }] : [];
  const indexes = [...brackets.matchAll(BRACKET_PATTERN)].map(([, digits]) => bracketStep(digits));
  return [...property, ...indexes];
}

function parsePath(path: string): PathStep[] {
  return path
    .split('.')
    .filter((segment) => segment.length > 0)
    .flatMap(segmentSteps);
}

function readIndex(value: unknown, index: number): unknown {
  if (!Array.isArray(value) || index >= value.length) return null;
  return value[index] ?? null;
}

function resolveSteps(value: unknown, steps: PathStep[]): unknown {
  if (steps.length === 0) return value ?? null;
  const [step, ...rest] = steps;
  if (step.kind === 'property') return resolveSteps(readProperty(value, step.name) ?? null, rest);
  if (step.kind === 'index') return resolveSteps(readIndex(value, step.index), rest);
  if (!Array.isArray(value)) return null;
  return value.map((item) => resolveSteps(item, rest));
}

export function selectPath(value: unknown, path: string): unknown {
  return resolveSteps(value, parsePath(path));
}

export function selectPaths(value: unknown, paths: string[]): Record<string, unknown> {
  return Object.fromEntries(paths.map((path) => [path, selectPath(value, path)]));
}

function pickedOutput(value: unknown, paths: string[]): unknown {
  if (paths.length === 0) return value;
  if (paths.length === 1) return selectPath(value, paths[0]);
  return selectPaths(value, paths);
}

export function formatJsonOutput(value: unknown, flags: JsonOutputFlags = {}): string {
  const paths = parsePickPaths(flags.pick);
  const output = pickedOutput(value, paths);
  if (paths.length === 1 && typeof output === 'string') return output;
  return JSON.stringify(output, null, 2);
}

export function printJson(value: unknown, flags: JsonOutputFlags = {}): void {
  process.stdout.write(formatJsonOutput(value, flags) + '\n');
}
