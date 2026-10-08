import { AbortTaskRunError } from "@trigger.dev/sdk/v3";
import { PDFDocument } from "pdf-lib";

export async function validatePdfUrl(url: string): Promise<void> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(
      `Failed to download PDF: ${response.status} ${response.statusText}`,
    );
  }
  const bytes = await response.arrayBuffer();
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
}
