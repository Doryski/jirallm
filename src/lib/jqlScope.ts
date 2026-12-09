const ORDER_BY = /^order\s+by\b/i;
const WORD_CHAR = /\w/;
const ISSUE_KEY = /\b([A-Z][A-Z0-9_]*)-\d+\b/g;
const PROJECT_EQ = /\bproject\s*=\s*(?:"([^"]+)"|'([^']+)'|([A-Za-z][\w]*))/gi;
const PROJECT_IN = /\bproject\s+in\s*\(([^)]*)\)/gi;

const findOrderByIndexes = (jql: string) => {
  const indexes: number[] = [];
  let quote: string | null = null;
  for (let i = 0; i < jql.length; i += 1) {
    const char = jql[i];
    if (quote) {
      if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }
    const startsWord = i === 0 || !WORD_CHAR.test(jql[i - 1]);
    if (startsWord && ORDER_BY.test(jql.slice(i))) indexes.push(i);
  }
  return indexes;
};

export const splitOrderBy = (jql: string) => {
  const last = findOrderByIndexes(jql).at(-1);
  if (last === undefined) return { where: jql.trim(), orderBy: '' };
  return { where: jql.slice(0, last).trim(), orderBy: jql.slice(last).trim() };
};

export const scopeJqlToProject = (jql: string, key: string) => {
  const { where, orderBy } = splitOrderBy(jql);
  const scoped = where ? `project = ${key} AND (${where})` : `project = ${key}`;
  return orderBy ? `${scoped} ${orderBy}` : scoped;
};

const unquote = (value: string) => value.trim().replace(/^["']|["']$/g, '');

const matchAll = (pattern: RegExp, text: string) => [...text.matchAll(pattern)];

export const extractProjectKeys = (jql: string) => {
  const fromEquals = matchAll(PROJECT_EQ, jql).map((m) => m[1] ?? m[2] ?? m[3]);
  const fromIn = matchAll(PROJECT_IN, jql).flatMap((m) => m[1].split(',').map(unquote));
  const fromIssues = matchAll(ISSUE_KEY, jql).map((m) => m[1]);
  const keys = [...fromEquals, ...fromIn, ...fromIssues]
    .map((key) => key.trim().toUpperCase())
    .filter(Boolean);
  return [...new Set(keys)];
};
