import { failureFrom, nextVersion, parseNext, readUploadRequest } from "@/lib/uploads";

/**
 * What the next version of a document will be called and where it will go,
 * for the confirmation before the Report Studio saves a report to Drive.
 * Reads only: nothing is made in Drive.
 *
 * Body: { event: slug, type: "report", ext: "pdf" }
 * Reply: { name, version, folder }, or { error }.
 */
export async function POST(request: Request) {
  try {
    const read = await readUploadRequest(request);
    if ("response" in read) return read.response;
    const next = await nextVersion(read.user, parseNext(read.body));
    return Response.json(next, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return failureFrom(e);
  }
}
