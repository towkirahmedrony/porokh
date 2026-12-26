import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addLinkRows,
  countsFromRpcRows,
  fetchPaperQuestionCounts,
  type PaperQuestionCountsClient,
} from './paperQuestionCounts';

interface FakeOptions {
  rpcRows?: unknown;
  rpcError?: boolean;
  links?: Array<{ exam_id: string; question_id: string }>;
  failFallback?: boolean;
}

const fakeClient = ({ rpcRows, rpcError, links = [], failFallback }: FakeOptions) => {
  const rpcCalls: string[][] = [];
  const rangeCalls: Array<[number, number]> = [];
  const orderCalls: string[] = [];
  let fromCalls = 0;

  const client: PaperQuestionCountsClient = {
    rpc: async (_fn, args) => {
      rpcCalls.push(args.p_exam_ids);
      return rpcError
        ? { data: null, error: { message: 'PGRST202: function not found' } }
        : { data: rpcRows ?? [], error: null };
    },
    from: () => {
      fromCalls += 1;
      let ids: string[] = [];
      const builder: any = {
        select: () => builder,
        in: (_column: string, values: string[]) => {
          ids = values;
          return builder;
        },
        order: (column: string) => {
          orderCalls.push(column);
          return builder;
        },
        range: async (from: number, to: number) => {
          rangeCalls.push([from, to]);
          if (failFallback) return { data: null, error: { message: 'boom' } };
          const rows = links.filter((link) => ids.includes(link.exam_id));
          return { data: rows.slice(from, to + 1), error: null };
        },
      };
      return builder;
    },
  };

  return {
    client,
    rpcCalls,
    rangeCalls,
    orderCalls,
    fromCalls: () => fromCalls,
  };
};

test('RPC rows become the count map, with string counts coerced', () => {
  const counts = countsFromRpcRows([
    { exam_id: 'paper-a', question_count: 60 },
    { exam_id: 'paper-b', question_count: '45' },
    { exam_id: '', question_count: 10 },
    { exam_id: 'paper-c', question_count: 'not-a-number' },
    { exam_id: null, question_count: 3 },
  ]);

  assert.deepEqual(
    counts,
    new Map([
      ['paper-a', 60],
      ['paper-b', 45],
    ])
  );
  assert.deepEqual(countsFromRpcRows(null), new Map());
});

test('link rows are tallied per exam', () => {
  const counts = addLinkRows(new Map(), [
    { exam_id: 'paper-a' },
    { exam_id: 'paper-a' },
    { exam_id: 'paper-b' },
    { exam_id: null },
  ]);

  assert.deepEqual(
    counts,
    new Map([
      ['paper-a', 2],
      ['paper-b', 1],
    ])
  );
});

test('the RPC result is used directly, without the fallback read', async () => {
  const fake = fakeClient({
    rpcRows: [
      { exam_id: 'paper-a', question_count: 60 },
      { exam_id: 'paper-b', question_count: '45' },
    ],
  });

  const counts = await fetchPaperQuestionCounts(['paper-a', 'paper-b'], fake.client);

  assert.deepEqual(
    counts,
    new Map([
      ['paper-a', 60],
      ['paper-b', 45],
    ])
  );
  assert.equal(fake.fromCalls(), 0);
});

test('a missing RPC falls back to paginated link reads past the 1000-row cap', async () => {
  const links = [
    ...Array.from({ length: 600 }, (_, i) => ({
      exam_id: 'paper-a',
      question_id: `q-a-${i}`,
    })),
    ...Array.from({ length: 401 }, (_, i) => ({
      exam_id: 'paper-b',
      question_id: `q-b-${i}`,
    })),
  ];
  const fake = fakeClient({ rpcError: true, links });

  const counts = await fetchPaperQuestionCounts(['paper-a', 'paper-b'], fake.client);

  assert.deepEqual(
    counts,
    new Map([
      ['paper-a', 600],
      ['paper-b', 401],
    ])
  );
  assert.deepEqual(fake.rangeCalls, [
    [0, 999],
    [1000, 1999],
  ]);
  assert.deepEqual(fake.orderCalls, [
    'exam_id',
    'question_id',
    'exam_id',
    'question_id',
  ]);
});

test('exam ids are chunked at 200 for the RPC', async () => {
  const ids = Array.from({ length: 201 }, (_, i) => `paper-${i}`);
  const fake = fakeClient({ rpcRows: [] });

  await fetchPaperQuestionCounts(ids, fake.client);

  assert.deepEqual(
    fake.rpcCalls.map((chunk) => chunk.length),
    [200, 1]
  );
});

test('a failed count read returns an empty map instead of throwing', async () => {
  const fake = fakeClient({ rpcError: true, failFallback: true });

  const counts = await fetchPaperQuestionCounts(['paper-a'], fake.client);

  assert.deepEqual(counts, new Map());
  assert.deepEqual(await fetchPaperQuestionCounts([]), new Map());
});
