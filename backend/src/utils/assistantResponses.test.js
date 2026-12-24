import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getManualAnswer } from './assistantResponses.js';

test('links IGU BTech phrases directly to its paper page', () => {
  const answer = getManualAnswer({ question: 'IGU BTech', file: null });
  assert.equal(answer.intent, 'course_link');
  assert.deepEqual(answer.links, [{ label: 'IGU BTech papers', path: '/igu-btech' }]);
});

test('paper solution requests receive the fixed unavailable message', () => {
  const answer = getManualAnswer({ question: 'Give me the solution for this IGU BTech paper', file: null });
  assert.equal(answer.intent, 'solution_unavailable');
  assert.match(answer.reply, /3 din/);
  assert.equal(answer.links[0].path, '/igu-btech');
});

test('uploaded question papers receive the fixed unavailable message', () => {
  const answer = getManualAnswer({ question: '', file: { mimetype: 'application/pdf' } });
  assert.equal(answer.intent, 'solution_unavailable');
});

test('download help links to the university list and sign-in page', () => {
  const answer = getManualAnswer({ question: 'How do I download a paper?', file: null });
  assert.equal(answer.intent, 'paper_help');
  assert.deepEqual(answer.links.map((link) => link.path), ['/university', '/login']);
});

test('unrelated questions receive only the Exam Saarthi scope reminder', () => {
  const answer = getManualAnswer({ question: 'Tell me a joke?', file: null });
  assert.equal(answer.intent, 'out_of_scope');
  assert.match(answer.reply, /Exam Saarthi/);
  assert.deepEqual(answer.links.map((link) => link.path), ['/university']);
});
