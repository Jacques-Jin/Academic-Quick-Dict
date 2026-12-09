import { ApiError, getApiBaseUrl, readErrorMessage } from './api';

export interface SseEvent {
  event: string;
  data: unknown;
}

export interface SseOptions {
  onEvent: (event: SseEvent) => void;
  signal?: AbortSignal;
}

/**
 * 读一条 SSE 流直到服务端关闭。
 * 服务端把每条事件写成 `event: 名字\ndata: JSON\n\n`，这里按空行切块。
 */
export async function readSse(path: string, options: SseOptions): Promise<void> {
  const res = await fetch(`${getApiBaseUrl()}${path}`, {
    headers: { accept: 'text/event-stream' },
    signal: options.signal,
  });
  if (!res.ok) throw new ApiError(await readErrorMessage(res), res.status);
  if (!res.body) throw new ApiError('扫描流不可用', 500);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    for (let at = buffer.indexOf('\n\n'); at >= 0; at = buffer.indexOf('\n\n')) {
      const block = buffer.slice(0, at);
      buffer = buffer.slice(at + 2);
      options.onEvent(parseBlock(block));
    }
  }
}

function parseBlock(block: string): SseEvent {
  const lines = block.split('\n');
  const name = lines.find((line) => line.startsWith('event: '))?.slice(7) ?? 'message';
  const payload = lines.find((line) => line.startsWith('data: '))?.slice(6) ?? '';
  let data: unknown = null;
  if (payload !== '') {
    try {
      data = JSON.parse(payload);
    } catch {
      data = payload;
    }
  }
  return { event: name, data };
}
