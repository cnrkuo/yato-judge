import { ArkErrors, type Type } from 'arktype';

export interface ModelConfig {
  model: string;
  fallbacks: string[];
  apiKey: string;
  baseUrl?: string;
}

export class ModelError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ModelError';
  }
}

interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

const DEFAULT_BASE_URL = 'https://openrouter.ai/api/v1';
const RETRY_DELAYS = [2000, 8000];

/** One chat completion whose reply must match `schema`. */
export async function complete<T>(
  config: ModelConfig,
  request: { system: string; user: string; schemaName: string; schema: Type<T> },
  deps: { fetch?: typeof fetch; sleep?: (ms: number) => Promise<void> } = {},
): Promise<T> {
  const callFetch = deps.fetch ?? fetch;
  const sleep =
    deps.sleep ??
    ((ms: number) => {
      const { promise, resolve } = Promise.withResolvers<void>();
      setTimeout(resolve, ms);
      return promise;
    });
  const url = `${config.baseUrl ?? DEFAULT_BASE_URL}/chat/completions`;
  const messages: ChatMessage[] = [
    { role: 'system', content: request.system },
    { role: 'user', content: request.user },
  ];
  const jsonSchema = request.schema.toJsonSchema();

  const send = async (): Promise<string> => {
    let retriesLeft = RETRY_DELAYS.length;

    for (;;) {
      const response = await callFetch(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: config.model,
          models: [config.model, ...config.fallbacks],
          messages,
          response_format: {
            type: 'json_schema',
            json_schema: { name: request.schemaName, strict: false, schema: jsonSchema },
          },
          provider: { require_parameters: true },
          temperature: 0.2,
        }),
      });

      if (response.ok) {
        const payload = (await response.json()) as {
          choices?: { message?: { content?: unknown } }[];
        };
        const content = payload.choices?.[0]?.message?.content;
        if (typeof content !== 'string') throw new ModelError('OpenRouter reply had no message content');
        return content;
      }

      if ((response.status === 429 || response.status >= 500) && retriesLeft > 0) {
        await sleep(RETRY_DELAYS[RETRY_DELAYS.length - retriesLeft] ?? 0);
        retriesLeft--;
        continue;
      }

      throw new ModelError(`OpenRouter answered ${response.status}`);
    }
  };

  for (let attempt = 0; attempt < 2; attempt++) {
    const content = await send();
    let reason: string;
    try {
      const outcome = request.schema(JSON.parse(content));
      if (!(outcome instanceof ArkErrors)) return outcome as T;
      reason = outcome.summary;
    } catch (error) {
      reason = error instanceof Error ? error.message : String(error);
    }

    if (attempt === 1) throw new ModelError(`OpenRouter reply was not valid: ${reason}`);
    messages.push({ role: 'assistant', content });
    messages.push({
      role: 'user',
      content: `Your reply was not valid: ${reason}. Reply again with only the JSON object.`,
    });
  }

  throw new ModelError('OpenRouter reply was not valid');
}
