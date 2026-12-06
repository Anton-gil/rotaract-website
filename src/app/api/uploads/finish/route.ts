import { failureFrom, finishUpload, parseFinish, readUploadRequest } from "@/lib/uploads";

/**
 * Records an upload the browser finished sending to Google.
 *
 * Body: { id, fileId }. Reply: { ok: true, name } or { error }.
 */
export async function POST(request: Request) {
  try {
    const read = await readUploadRequest(request);
    if ("response" in read) return read.response;
    const { name } = await finishUpload(read.user, parseFinish(read.body));
    return Response.json({ ok: true, name }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return failureFrom(e);
  }
}
