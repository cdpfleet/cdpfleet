const BASE_URL = 'https://cdpfleet.com/v1';
const TIMEOUT_MS = 120_000;

// Plain fetch on purpose: the shared httpClient in pieces-common sets NODE_TLS_REJECT_UNAUTHORIZED=0, and these
// requests carry the user's API key.
async function request<T>({ apiKey, method, path, body, file }: RequestParams): Promise<T> {
  let response: Response;
  let bytes: Buffer;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      method,
      headers: { 'x-api-key': apiKey.trim(), ...(body ? { 'content-type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    bytes = Buffer.from(await response.arrayBuffer());
  } catch {
    throw new Error('Could not reach cdpfleet. Try again.');
  }
  if (!response.ok) {
    throw new Error(readMessage(response.status, bytes));
  }
  if (file) {
    return bytes as T;
  }
  return (bytes.length ? JSON.parse(bytes.toString('utf8')) : undefined) as T;
}

// The API answers errors as {error, message}, also when a file was asked for.
function readMessage(status: number, bytes: Buffer): string {
  if (status === 401) {
    return 'The API key is not valid. Copy it again from your cdpfleet dashboard.';
  }
  try {
    const { message, error } = JSON.parse(bytes.toString('utf8')) as { message?: string; error?: string };
    return message ?? error ?? `cdpfleet answered with status ${status}`;
  } catch {
    return `cdpfleet answered with status ${status}`;
  }
}

export const cdpfleetApi = { request };

type RequestParams = {
  apiKey: string;
  method: 'GET' | 'POST' | 'DELETE';
  path: string;
  body?: Record<string, unknown>;
  file?: boolean;
};
