import { describe, expect, it } from 'vitest';
import { commentUrl, issueUrl, projectUrl, worklogUrl } from './browseUrl';

const base = 'https://x.atlassian.net';

describe('browseUrl', () => {
  it('builds an issue url', () => {
    expect(issueUrl(base, 'ABC-1')).toBe('https://x.atlassian.net/browse/ABC-1');
  });

  it('strips trailing slashes from the base', () => {
    expect(issueUrl(`${base}//`, 'ABC-1')).toBe('https://x.atlassian.net/browse/ABC-1');
  });

  it('keeps a context path', () => {
    expect(issueUrl(`${base}/jira/`, 'K-2')).toBe('https://x.atlassian.net/jira/browse/K-2');
  });

  it('builds a project url', () => {
    expect(projectUrl(base, 'ABC')).toBe('https://x.atlassian.net/browse/ABC');
  });

  it('builds a comment url', () => {
    expect(commentUrl(base, 'ABC-1', '10001')).toBe(
      'https://x.atlassian.net/browse/ABC-1?focusedCommentId=10001',
    );
  });

  it('builds a worklog url from a numeric id', () => {
    expect(worklogUrl(base, 'ABC-1', 55)).toBe(
      'https://x.atlassian.net/browse/ABC-1?focusedWorklogId=55',
    );
  });

  it('encodes keys and ids', () => {
    expect(commentUrl(base, 'A B', 'x&y')).toBe(
      'https://x.atlassian.net/browse/A%20B?focusedCommentId=x%26y',
    );
  });
});
