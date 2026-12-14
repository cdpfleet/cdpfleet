import { HttpMethod, httpClient } from '@activepieces/pieces-common';

const BASE_URL = 'https://cdpfleet.com/v1';

async function request<T>({ apiKey, method, path, body, file }: RequestParams): Promise<T> {
  try {
    const response = await httpClient.sendRequest<T>({
      method,
      url: `${BASE_URL}${path}`,
      headers: { 'x-api-key': apiKey.trim() },
      ...(body ? { body } : {}),
      ...(file ? { responseType: 'arraybuffer' } : {}),
      timeout: 120_000,
    });
    return response.body;
  } catch (error) {
    throw new Error(readMessage(error) ?? 'Could not reach cdpfleet. Try again.');
  }
}

// The API answers errors as {error, message}; a file request gets that JSON as bytes.
function readMessage(error: unknown): string | undefined {
  const response = (error as { response?: { status?: number; body?: unknown } }).response;
  if (!response) {
    return undefined;
  }
  if (response.status === 401) {
    return 'The API key is not valid. Copy it again from your cdpfleet dashboard.';
  }
  let body = response.body;
  try {
    if (Buffer.isBuffer(body) || body instanceof ArrayBuffer) {
      body = JSON.parse(Buffer.from(body as ArrayBuffer).toString('utf8'));
    } else if (typeof body === 'string') {
      body = JSON.parse(body);
    }
  } catch {
    body = undefined;
  }
  const { message, error: code } = (body ?? {}) as { message?: string; error?: string };
  return message ?? code ?? `cdpfleet answered with status ${response.status}`;
}

export const cdpfleetApi = { request };

type RequestParams = {
  apiKey: string;
  method: HttpMethod;
  path: string;
  body?: Record<string, unknown>;
  file?: boolean;
};
