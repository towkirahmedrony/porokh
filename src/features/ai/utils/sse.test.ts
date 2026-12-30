import test from 'node:test';
import assert from 'node:assert/strict';
import { createSseParser, type SseEvent } from './sse';

test('parses SSE events split across arbitrary chunk boundaries', () => {
  const events: SseEvent[] = [];
  const parser = createSseParser((event) => events.push(event));

  parser.push('event: de');
  parser.push('lta\ndata: {"text":"হ্যা');
  parser.push('লো"}\n\nevent: done\r\ndata: {"reply":"হ্যালো"}\r\n\r\n');
  parser.flush();

  assert.deepEqual(events, [
    { event: 'delta', data: '{"text":"হ্যালো"}' },
    { event: 'done', data: '{"reply":"হ্যালো"}' },
  ]);
});

test('ignores comments and joins multi-line data', () => {
  const events: SseEvent[] = [];
  const parser = createSseParser((event) => events.push(event));

  parser.push(': keep-alive\n\nevent: meta\ndata: {"sessionId":"s1"}\ndata: extra\n\n');
  parser.flush();

  assert.deepEqual(events, [{ event: 'meta', data: '{"sessionId":"s1"}\nextra' }]);
});
