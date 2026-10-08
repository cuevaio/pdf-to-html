import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { AbortTaskRunError } from "@trigger.dev/sdk/v3";
import { PDFDocument } from "pdf-lib";
import { validatePdfUrl } from "../src/lib/validate-pdf";

async function pdfUrl(pageCount: number) {
  const document = await PDFDocument.create();
  for (let index = 0; index < pageCount; index++) document.addPage();
  return `data:application/pdf;base64,${Buffer.from(await document.save()).toString("base64")}`;
}

describe("server PDF validation", () => {
  test("accepts five pages", async () => {
    await validatePdfUrl(await pdfUrl(5));
  });
  test("rejects six pages without retries", async () => {
    await assert.rejects(validatePdfUrl(await pdfUrl(6)), {
      name: "AbortTaskRunError",
      message: /PDF has 6 pages\. Maximum of 5 pages allowed\./,
    });
  });
  test("rejects malformed PDFs without retries", async () => {
    await assert.rejects(validatePdfUrl("data:application/pdf,invalid"), AbortTaskRunError);
  });
});
