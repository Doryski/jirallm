export const MAX_SUGGESTION_LENGTH = 64;

export function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const substitution = previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1);
      row[j] = Math.min(previous[j] + 1, row[j - 1] + 1, substitution);
    }
    previous = row;
  }
  return previous[b.length];
}

export function normalizeLabel(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[łŁ]/g, 'l')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

const toLower = (value: string) => value.toLowerCase();

function closestBy(
  name: string,
  candidates: readonly string[],
  normalize: (value: string) => string
): string | undefined {
  const target = normalize(name);
  if (target.length > MAX_SUGGESTION_LENGTH) return undefined;
  const tolerance = target.length <= 4 ? 1 : 2;
  let best: { candidate: string; distance: number } | undefined;
  for (const candidate of candidates) {
    const normalized = normalize(candidate);
    if (Math.abs(normalized.length - target.length) > tolerance) continue;
    const distance = editDistance(target, normalized);
    if (distance > tolerance) continue;
    if (best && best.distance <= distance) continue;
    best = { candidate, distance };
  }
  return best?.candidate;
}

export function closestFieldName(name: string, candidates: readonly string[]): string | undefined {
  return closestBy(name, candidates, toLower);
}

export function closestName(name: string, candidates: readonly string[]): string | undefined {
  return closestBy(name, candidates, normalizeLabel);
}

export function formatSuggestionHint(
  pairs: readonly (readonly [string, string])[],
  single: boolean
): string {
  if (pairs.length === 0) return '';
  if (single) return ` Did you mean "${pairs[0][1]}"?`;
  const listed = pairs.map(([from, to]) => `"${from}" → "${to}"`).join(', ');
  return ` Did you mean: ${listed}?`;
}
