import { getEnv } from '../config/env.js';

export async function generateEmbeddings(
  texts: string[],
  fetchImpl: typeof fetch = fetch,
): Promise<number[][]> {
  if (texts.length === 0) return [];
  const env = getEnv();
  if (!env.EMBEDDING_API_KEY) {
    throw new Error('EMBEDDING_API_KEY is not configured');
  }

  const baseUrl = env.EMBEDDING_BASE_URL.replace(/\/+$/, '');
  const response = await fetchImpl(`${baseUrl}/embeddings`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${env.EMBEDDING_API_KEY}`,
    },
    body: JSON.stringify({
      model: env.EMBEDDING_MODEL,
      input: texts,
      dimensions: env.EMBEDDING_DIMENSIONS,
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Embedding API error (${response.status}): ${errText.slice(0, 300)}`);
  }

  const data = (await response.json()) as {
    data: { index: number; embedding: number[] }[];
  };

  return data.data.sort((a, b) => a.index - b.index).map((item) => item.embedding);
}
