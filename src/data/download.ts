export class DownloadError extends Error {
  override readonly name = 'DownloadError';
}

/** `total` is null when the server doesn't say how much there is. */
export type OnProgress = (received: number, total: number | null) => void;

/** The body of `url`, or null when the server has nothing there. Throws when it can't be reached. */
export async function download(
  url: string,
  onProgress?: OnProgress,
): Promise<Uint8Array<ArrayBuffer> | null> {
  const response = await fetch(url);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`${url} answered with status ${response.status}`);
  if (!response.body || !onProgress) return new Uint8Array(await response.arrayBuffer());

  // A compressed response states its compressed length, which says nothing about these bytes.
  const length = response.headers.get('content-encoding')
    ? null
    : response.headers.get('content-length');
  const chunks: Uint8Array[] = [];
  let received = 0;
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    const total = Number(length);
    onProgress(received, total >= received ? total : null);
  }
  const body = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.length;
  }
  return body;
}
