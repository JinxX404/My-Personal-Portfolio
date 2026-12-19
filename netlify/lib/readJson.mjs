// Count bytes before decoding. Chunked requests may have no Content-Length.
export async function readJson(req, limit) {
  if (Number(req.headers.get('content-length')) > limit) return { status: 413 };
  const reader = req.body?.getReader?.();
  try {
    if (!reader) {
      const text = await req.text();
      if (new TextEncoder().encode(text).length > limit) return { status: 413 };
      return { data: JSON.parse(text) };
    }
    let bytes = 0;
    let text = '';
    const decoder = new TextDecoder();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) {
        reader.cancel().catch(() => {});
        return { status: 413 };
      }
      text += decoder.decode(value, { stream: true });
    }
    return { data: JSON.parse(text + decoder.decode()) };
  } catch {
    return { status: 400 };
  } finally {
    reader?.releaseLock();
  }
}
