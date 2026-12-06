import { failureFrom, parseStart, readUploadRequest, startUploads } from "@/lib/uploads";

/**
 * Starts an upload: checks the person, the event and the files, finds or makes
 * the Drive folder and returns one Google upload address per file.
 *
 * Body: { event: slug, type: "report" | …, files: [{ name, size, mimeType }] }
 * Reply: { uploads: [{ id, uploadUrl, name }] } in the same order, or { error }.
 */
export async function POST(request: Request) {
  try {
    const read = await readUploadRequest(request);
    if ("response" in read) return read.response;
    const uploads = await startUploads(read.user, parseStart(read.body));
    return Response.json({ uploads }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return failureFrom(e);
  }
}
