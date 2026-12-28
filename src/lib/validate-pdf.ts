import { createHash } from "node:crypto";
import { AbortTaskRunError } from "@trigger.dev/sdk/v3";
import { PDFDocument } from "pdf-lib";

const maxBytes = 32 * 1024 * 1024;

export async function readPdfBytes(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) throw new AbortTaskRunError("Empty PDF response");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    if (Number(response.headers.get("content-length")) > maxBytes) {
      throw new AbortTaskRunError("PDF exceeds 32 MB");
    }
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) throw new AbortTaskRunError("PDF exceeds 32 MB");
      chunks.push(value);
    }
    return Buffer.concat(chunks, size);
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export async function validatePdfUrl(url: string, expectedDigest?: string) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(
      `Failed to download PDF: ${response.status} ${response.statusText}`,
    );
  }
  const bytes = await readPdfBytes(response);
  const digest = createHash("sha256").update(bytes).digest("hex");
  if (expectedDigest !== undefined && digest !== expectedDigest) {
    throw new AbortTaskRunError(
      "The PDF changed after validation. Submit it again.",
    );
  }
  let pageCount: number;
  try {
    pageCount = (await PDFDocument.load(bytes)).getPageCount();
  } catch {
    throw new AbortTaskRunError(
      "Error reading PDF file. Please ensure it's a valid PDF.",
    );
  }
  if (pageCount > 5) {
    throw new AbortTaskRunError(
      `PDF has ${pageCount} pages. Maximum of 5 pages allowed. Please use a shorter PDF document.`,
    );
  }
  return { bytes, digest };
}
