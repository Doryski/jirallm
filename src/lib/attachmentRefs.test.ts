import { describe, expect, it } from 'vitest';
import {
  KEPT_REASONS,
  extractAttachmentIds,
  orphanedAttachmentIds,
  planAttachmentCleanup,
  referencedAttachmentIds,
} from './attachmentRefs.js';

describe('extractAttachmentIds', () => {
  it('finds REST content and thumbnail URLs', () => {
    const html =
      '<img src="https://x.atlassian.net/rest/api/3/attachment/content/10010" />' +
      '<img src="/rest/api/2/attachment/thumbnail/10011" />';
    expect(extractAttachmentIds(html)).toEqual(new Set(['10010', '10011']));
  });

  it('finds /secure/attachment and /secure/thumbnail URLs', () => {
    const html =
      '<a href="/secure/attachment/20001/report.pdf">report.pdf</a>' +
      '<img src="https://x/secure/thumbnail/20002/_thumb_20002.png" />';
    expect(extractAttachmentIds(html)).toEqual(new Set(['20001', '20002']));
  });

  it('finds data-attachment-id attributes', () => {
    expect(extractAttachmentIds('<span data-attachment-id="30003"></span>')).toEqual(new Set(['30003']));
  });

  it('collapses duplicates of the same attachment', () => {
    const html =
      '<a href="/secure/attachment/40004/red.png"><img src="/secure/thumbnail/40004/red.png" /></a>' +
      '<img src="/rest/api/3/attachment/content/40004" />';
    expect([...extractAttachmentIds(html)]).toEqual(['40004']);
  });

  it('returns an empty set for missing or attachment-free HTML', () => {
    expect(extractAttachmentIds(undefined).size).toBe(0);
    expect(extractAttachmentIds('<p>plain <a href="/browse/PROJ-1">link</a></p>').size).toBe(0);
  });
});

describe('referencedAttachmentIds', () => {
  it('unions the ids of several HTML fragments', () => {
    expect(
      referencedAttachmentIds(['<img src="/attachment/content/1" />', undefined, '/secure/attachment/2/a.txt'])
    ).toEqual(new Set(['1', '2']));
  });
});

describe('orphanedAttachmentIds', () => {
  it('keeps only ids no longer referenced, once each, in order', () => {
    expect(orphanedAttachmentIds(['1', '2', '1', '3'], new Set(['2']))).toEqual(['1', '3']);
  });
});

describe('planAttachmentCleanup', () => {
  const attachments = [
    { id: '1', filename: 'red.png' },
    { id: '2', filename: 'blue.png' },
  ];

  it('deletes unreferenced candidates and keeps referenced ones with a reason', () => {
    expect(
      planAttachmentCleanup({ candidates: ['1', '2'], referenced: new Set(['2']), attachments })
    ).toEqual({
      toDelete: [{ id: '1', filename: 'red.png' }],
      kept: [{ id: '2', filename: 'blue.png', reason: KEPT_REASONS.referenced }],
    });
  });

  it('ignores candidates that are not attachments of the issue', () => {
    expect(planAttachmentCleanup({ candidates: ['99'], referenced: new Set(), attachments })).toEqual({
      toDelete: [],
      kept: [],
    });
  });

  it('uses a custom kept reason', () => {
    const plan = planAttachmentCleanup({
      candidates: ['2'],
      referenced: new Set(['2']),
      attachments,
      reason: KEPT_REASONS.referencedElsewhere,
    });
    expect(plan.kept[0].reason).toBe('referenced elsewhere');
  });
});
