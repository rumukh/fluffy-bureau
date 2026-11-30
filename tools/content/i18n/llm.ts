// JSON answers from a local OpenAI-compatible chat server (llama.cpp llama-server), streamed so a slow
// answer on a busy machine never hits fetch's 5-minute header timeout and an abandoned request
// stops generating on the server.

export interface ChatMessage {
  role: string;
  content: string;
}

export interface ChatJsonRequest<T> {
  url: string;
  messages: ChatMessage[];
  temperature: number;
  /** JSON schema the answer must follow (llama-server constrains generation to it). */
  schema: object;
  maxTokens?: number;
  /** Throws when the answer is unusable; the request is then retried. */
  validate?: (answer: T) => void;
  attempts?: number;
}

export async function chatJson<T>(request: ChatJsonRequest<T>): Promise<T> {
  const attempts = request.attempts ?? 5;
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(`${request.url}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          messages: request.messages,
          temperature: request.temperature,
          top_p: 0.9,
          max_tokens: request.maxTokens ?? 4096,
          stream: true,
          response_format: { type: 'json_schema', json_schema: { name: 'answer', schema: request.schema } },
        }),
        signal: AbortSignal.timeout(40 * 60_000),
      });
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
      let content = '';
      let pending = '';
      const decoder = new TextDecoder();
      const reader = res.body.getReader();
      for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
        pending += decoder.decode(chunk.value, { stream: true });
        let nl: number;
        while ((nl = pending.indexOf('\n')) >= 0) {
          const event = pending.slice(0, nl).trim();
          pending = pending.slice(nl + 1);
          if (!event.startsWith('data:') || event === 'data: [DONE]') continue;
          const data = JSON.parse(event.slice(5)) as { choices?: { delta?: { content?: string } }[]; error?: { message?: string } };
          if (data.error) throw new Error(data.error.message ?? 'server error');
          content += data.choices?.[0]?.delta?.content ?? '';
        }
      }
      const answer = JSON.parse(content) as T;
      request.validate?.(answer);
      return answer;
    } catch (error) {
      if (attempt >= attempts) throw error;
      console.warn(`  retry ${attempt}: ${error instanceof Error ? error.message : String(error)}`);
      await new Promise((r) => setTimeout(r, 5000 * attempt));
    }
  }
}
