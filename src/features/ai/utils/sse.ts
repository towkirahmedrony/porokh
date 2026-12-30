/**
 * Minimal SSE parser for the Piku chat stream.
 * Feed decoded text chunks in; complete events are dispatched on blank lines.
 */
export interface SseEvent {
  event: string;
  data: string;
}

const MAX_BUFFER_CHARS = 1_000_000;

export const createSseParser = (onEvent: (event: SseEvent) => void) => {
  let buffer = '';
  let eventName = '';
  let dataLines: string[] = [];

  const dispatch = () => {
    if (dataLines.length > 0 || eventName) {
      onEvent({ event: eventName || 'message', data: dataLines.join('\n') });
    }
    eventName = '';
    dataLines = [];
  };

  const handleLine = (rawLine: string) => {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    if (line === '') {
      dispatch();
      return;
    }
    if (line.startsWith(':')) return;

    const separator = line.indexOf(':');
    const field = separator === -1 ? line : line.slice(0, separator);
    let value = separator === -1 ? '' : line.slice(separator + 1);
    if (value.startsWith(' ')) value = value.slice(1);

    if (field === 'event') eventName = value;
    else if (field === 'data') dataLines.push(value);
  };

  const push = (chunk: string) => {
    if (!chunk) return;
    buffer += chunk;
    if (buffer.length > MAX_BUFFER_CHARS) {
      buffer = buffer.slice(buffer.length - MAX_BUFFER_CHARS);
    }
    let newline = buffer.indexOf('\n');
    while (newline !== -1) {
      handleLine(buffer.slice(0, newline));
      buffer = buffer.slice(newline + 1);
      newline = buffer.indexOf('\n');
    }
  };

  const flush = () => {
    if (buffer.length > 0) {
      handleLine(buffer);
      buffer = '';
    }
    dispatch();
  };

  return { push, flush };
};
