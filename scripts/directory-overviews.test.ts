import { generateDirectoryOverviews } from '@/routes/api/pathways/helpers/directory-overviews.ts';
import type { Env } from '@workers/env.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startLocal, prepareTestCatalogue } from './runtime.ts';

test('AI overviews are persisted once, refreshed after edits and retried after failures', async () => {
  const runtime = startLocal();
  const original = globalThis.fetch;
  try {
    const db = await prepareTestCatalogue(runtime);
    const env = { DB: db, OPENROUTER_API_KEY: 'fixture' } as Env;
    let calls = 0;
    let fails = false;
    globalThis.fetch = async (input, options) => {
      if (String(input).startsWith('https://www.gov.uk/')) {
        return new Response('<p>Official route guidance for applicants.</p>', {
          headers: { 'Content-Type': 'text/html' },
        });
      }
      assert.equal(String(input), 'https://openrouter.ai/api/v1/responses');
      const request = JSON.parse(String(options?.body));
      assert.match(request.instructions, /Focus the prose on available facts/);
      assert.match(request.instructions, /ONLY in the final sentence/);
      const record = JSON.parse(request.input);
      calls++;
      if (fails) return new Response('', { status: 503 });
      return Response.json({
        status: 'completed',
        output: [
          {
            type: 'message',
            content: [
              {
                type: 'output_text',
                text:
                  record.title +
                  ' supports ' +
                  record.purpose.toLowerCase() +
                  ' in ' +
                  record.country +
                  '. Check the official guidance for the requirements that apply to you.',
              },
            ],
          },
        ],
      });
    };
    await Promise.all([
      generateDirectoryOverviews(env),
      generateDirectoryOverviews(env),
    ]);
    const first = calls;
    assert.ok(first > 0);
    assert.equal(
      await db
        .prepare(
          'SELECT count(*) AS n FROM pathways WHERE published=1 AND directory_overview IS NOT NULL',
        )
        .first('n'),
      first,
    );
    await generateDirectoryOverviews(env);
    assert.equal(calls, first);
    await db
      .prepare(
        "UPDATE pathways SET title='Updated study permit',revision=revision+1 WHERE id='canada-study'",
      )
      .run();
    await generateDirectoryOverviews(env);
    assert.equal(calls, first + 1);
    assert.match(
      (await db
        .prepare(
          "SELECT json_extract(directory_overview,'$.text') AS text FROM pathways WHERE id='canada-study'",
        )
        .first<string>('text')) ?? '',
      /Updated study permit/,
    );
    fails = true;
    await db
      .prepare("UPDATE pathways SET revision=revision+1 WHERE id='canada-study'")
      .run();
    await generateDirectoryOverviews(env);
    const attempts = calls;
    await generateDirectoryOverviews(env);
    assert.equal(calls, attempts);
    assert.ok(
      (await db
        .prepare(
          "SELECT json_extract(directory_overview,'$.nextAt') AS due FROM pathways WHERE id='canada-study'",
        )
        .first<number>('due')) ?? 0 > Date.now(),
    );
  } finally {
    globalThis.fetch = original;
    await runtime.dispose();
  }
});
