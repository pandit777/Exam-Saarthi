import assert from 'node:assert/strict';
import express from 'express';
import { once } from 'node:events';
import { after, test } from 'node:test';

process.env.SUPABASE_URL = 'https://supabase.test';
process.env.SUPABASE_ANON_KEY = 'test-anon-key';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key';

const realFetch = globalThis.fetch;
let savedQuestion;
globalThis.fetch = async (input, options = {}) => {
  const target = typeof input === 'string' ? input : input.url;
  if (target.startsWith('https://supabase.test/')) {
    const url = new URL(target);
    if (url.pathname === '/rest/v1/assistant_questions') {
      savedQuestion = JSON.parse(options.body);
      return new Response(JSON.stringify({
        ...savedQuestion,
        id: '00000000-0000-4000-8000-000000000001',
        created_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 259200000).toISOString(),
      }), {
        status: 201,
        headers: { 'content-type': 'application/json', 'content-range': '0-0/*' },
      });
    }
    throw new Error(`Unexpected mock Supabase URL: ${url.pathname}`);
  }
  return realFetch(input, options);
};

const { default: assistantRoutes } = await import('./assistant.js');
after(() => {
  globalThis.fetch = realFetch;
});

test('automatically saves an assistant question without a save checkbox', async (context) => {
  const app = express();
  app.use('/api/assistant', assistantRoutes);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  context.after(() => new Promise((resolve) => server.close(resolve)));

  const formData = new FormData();
  formData.set('question', 'IGU BTech');
  const response = await realFetch(`http://127.0.0.1:${server.address().port}/api/assistant/ask`, {
    method: 'POST',
    body: formData,
  });
  const result = await response.json();

  assert.equal(response.status, 201);
  assert.equal(savedQuestion.question_text, 'IGU BTech');
  assert.equal(savedQuestion.intent, 'course_link');
  assert.equal(result.success, true);
  assert.match(result.expiresAt, /^\d{4}-\d{2}-\d{2}T/);
});
