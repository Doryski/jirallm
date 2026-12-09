const trimBase = (baseUrl: string) => baseUrl.replace(/\/+$/, '');

export const issueUrl = (baseUrl: string, key: string) =>
  `${trimBase(baseUrl)}/browse/${encodeURIComponent(key)}`;

export const projectUrl = (baseUrl: string, key: string) => issueUrl(baseUrl, key);

export const commentUrl = (baseUrl: string, key: string, commentId: string | number) =>
  `${issueUrl(baseUrl, key)}?focusedCommentId=${encodeURIComponent(String(commentId))}`;

export const worklogUrl = (baseUrl: string, key: string, worklogId: string | number) =>
  `${issueUrl(baseUrl, key)}?focusedWorklogId=${encodeURIComponent(String(worklogId))}`;
