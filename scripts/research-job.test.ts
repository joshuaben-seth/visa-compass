import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { startLocal } from './runtime.ts';

test('research survives reconnects and concurrent starts while a provider request is pending', async () => {
  let release: (() => void) | undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let calls = 0;
  const source = 'https://authority.example/permit';
  const runtime = startLocal({
    bindings: { OPENROUTER_API_KEY: 'test' },
    outboundService: async () => {
      calls++;
      await gate;
      return Response.json({
        output: [
          {
            type: 'message',
            content: [
              {
                type: 'output_text',
                text: '{"language":"en","routes":[],"more":false}',
                annotations: [{ type: 'url_citation', url: source }],
              },
            ],
          },
        ],
      });
    },
  });
  try {
    await runtime.ready;
    const ns = await runtime.getDurableObjectNamespace('RESEARCH_JOBS');
    const reconnect = () =>
      ns.get(
        ns.idFromName('admin'),
      ) as unknown as import('@/routes/api/research/helpers/research-job.ts').ResearchJob;
    const input = {
      country: 'PT',
      model: 'test/model',
      routes: [] as import('@shared/research.ts').ResearchCandidate[],
      completed: [] as string[],
    };
    const [first, second] = await Promise.all([
      reconnect().start(input, 'Portugal'),
      reconnect().start(input, 'Portugal'),
    ]);
    assert.ok(first && second);
    assert.equal(first.id, second.id);
    for (let i = 0; i < 100 && !calls; i++) await delay(50);
    assert.equal(calls, 1);
    assert.equal((await reconnect().status())?.active, true);
    assert.equal((await reconnect().start(input, 'Portugal'))?.id, first.id);
    await reconnect().stop(first.id);
    release?.();
    let result;
    for (let i = 0; i < 100; i++) {
      result = await reconnect().status();
      if (!result?.active) break;
      await delay(50);
    }
    assert.ok(result);
    assert.equal(result.active, false);
    assert.equal(calls, 1);
    assert.deepEqual(result.completed, ['Study']);
    assert.match(result.activity.at(-1)?.message ?? '', /paused/);
  } finally {
    release?.();
    await runtime.dispose();
  }
});
