import { describe, expect, it } from 'vitest';
import type { JiraTransition } from './jiraClient.js';
import { matchTransition } from './transitionMatch.js';

const transition = (id: string, name: string, to: string): JiraTransition => ({
  id,
  name,
  to: { id: `s${id}`, name: to },
});

const workflow = [
  transition('11', 'Start Progress', 'In Progress'),
  transition('21', 'Send to QA', 'QA Testing'),
  transition('31', 'Finish', 'Zakończone'),
  transition('41', 'Done', 'Done'),
];

describe('matchTransition', () => {
  it('matches to.name ignoring case and extra whitespace', () => {
    expect(matchTransition(workflow, '  qa  TESTING ', 'PROJ-1').id).toBe('21');
  });

  it('matches regardless of case for localised names', () => {
    const transitions = [transition('1', 'Testuj', 'Testowanie')];
    expect(matchTransition(transitions, 'testowanie', 'PROJ-1').id).toBe('1');
  });

  it('matches regardless of diacritics', () => {
    expect(matchTransition(workflow, 'zakonczone', 'PROJ-1').id).toBe('31');
  });

  it('prefers an exact to.name over an exact transition name', () => {
    const transitions = [transition('1', 'Review', 'In Review'), transition('2', 'Back', 'Review')];
    expect(matchTransition(transitions, 'review', 'PROJ-1').id).toBe('2');
  });

  it('falls back to an exact transition name', () => {
    expect(matchTransition(workflow, 'start progress', 'PROJ-1').id).toBe('11');
  });

  it('prefers an exact match over a substring match', () => {
    const transitions = [transition('1', 'Go', 'Done Later'), transition('2', 'Close', 'Done')];
    expect(matchTransition(transitions, 'Done', 'PROJ-1').id).toBe('2');
  });

  it('resolves a whole-word to.name match', () => {
    expect(matchTransition(workflow, 'Testing', 'PROJ-1').to.name).toBe('QA Testing');
  });

  it('resolves a whole-word match on a multi-word status', () => {
    expect(matchTransition(workflow, 'progress', 'PROJ-1').to.name).toBe('In Progress');
  });

  it('resolves a whole-word transition-name match', () => {
    expect(matchTransition(workflow, 'send', 'PROJ-1').id).toBe('21');
  });

  it('treats several transitions with the same id as one candidate', () => {
    const transitions = [transition('7', 'Testing', 'QA Testing'), transition('7', 'Testing', 'QA Testing')];
    expect(matchTransition(transitions, 'testing', 'PROJ-1').id).toBe('7');
  });

  it('throws listing candidates when a substring is ambiguous', () => {
    const transitions = [
      transition('1', 'Ask review', 'In Review'),
      transition('2', 'Request', 'Code Review'),
      transition('3', 'Done', 'Done'),
    ];
    expect(() => matchTransition(transitions, 'Review', 'PROJ-1')).toThrow(
      '"Ask review" → "In Review", "Request" → "Code Review"'
    );
  });

  it('treats candidates leading to the same status as one match', () => {
    const transitions = [
      transition('1', 'Approve review', 'In Review'),
      transition('2', 'Reopen review', 'in  review'),
    ];
    expect(matchTransition(transitions, 'Review', 'PROJ-1').id).toBe('1');
  });

  it('does not match a word inside another word', () => {
    const transitions = [transition('1', 'Reject', 'Invalid')];
    expect(() => matchTransition(transitions, 'Valid', 'PROJ-1')).toThrow(
      'No transition to "Valid" available on PROJ-1.'
    );
  });

  it('does not match a partial word', () => {
    expect(() => matchTransition(workflow, 'test', 'PROJ-1')).toThrow('No transition to "test"');
  });

  it.each([
    ['Done', 'Not Done'],
    ['Approved', 'Not Approved'],
    ['Resolved', 'Unresolved'],
    ['Valid', 'Non Valid'],
    ['Fixed', 'Never Fixed'],
    ['Zrobione', 'Nie zrobione'],
    ['Required', 'No longer required'],
  ])('never resolves "%s" to the negated status "%s"', (requested, status) => {
    const transitions = [transition('1', 'Move', status), transition('2', 'Start', 'In Progress')];
    expect(() => matchTransition(transitions, requested, 'PROJ-1')).toThrow(
      /^No transition to .* Available statuses: /
    );
  });

  it('skips a negated candidate and keeps the plain one', () => {
    const transitions = [transition('1', 'Reject', 'Not Done'), transition('2', 'Ship', 'Done Later')];
    expect(matchTransition(transitions, 'done', 'PROJ-1').id).toBe('2');
  });

  it.each(['e', 'qa', '   ', 'do'])('rejects the short request %j without a partial match', (requested) => {
    const transitions = [transition('1', 'Close', 'Closed'), transition('2', 'Send', 'QA Testing')];
    expect(() => matchTransition(transitions, requested, 'PROJ-1')).toThrow(/^No transition to /);
  });

  it('still matches a short request exactly', () => {
    const transitions = [transition('1', 'Send', 'QA'), transition('2', 'Close', 'Closed')];
    expect(matchTransition(transitions, 'qa', 'PROJ-1').id).toBe('1');
  });

  it('throws a one-line error with a suggestion and the available statuses', () => {
    expect(() => matchTransition(workflow, 'In Progrss', 'PROJ-1')).toThrow(
      /^No transition to "In Progrss" available on PROJ-1\. Did you mean "In Progress"\? Available statuses: "In Progress", "QA Testing", "Zakończone", "Done"\.$/
    );
  });

  it('throws without a suggestion when nothing is close', () => {
    expect(() => matchTransition(workflow, 'Blocked', 'PROJ-1')).toThrow(
      'No transition to "Blocked" available on PROJ-1. Available statuses: "In Progress", "QA Testing", "Zakończone", "Done".'
    );
  });
});
