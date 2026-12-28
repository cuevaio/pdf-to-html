import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { AbortTaskRunError } from "@trigger.dev/sdk/v3";
import { PDFDocument } from "pdf-lib";
import { readPdfBytes, validatePdfUrl } from "../src/lib/validate-pdf";

async function pdfUrl(pageCount: number) {
  const document = await PDFDocument.create();
  for (let index = 0; index < pageCount; index++) document.addPage();
  return `data:application/pdf;base64,${Buffer.from(await document.save()).toString("base64")}`;
}

describe("server PDF validation", () => {
  test("both child tasks must receive the validated document", async () => {
    const url = await pdfUrl(2);
    const { digest, bytes } = await validatePdfUrl(url);
    assert.deepEqual((await validatePdfUrl(url, digest)).bytes, bytes);
    await assert.rejects(
      validatePdfUrl(await pdfUrl(3), digest),
      /changed after validation/,
    );
  });
  test("enforces the size limit with and without content-length", async () => {
    const limit = 32 * 1024 * 1024;
    await assert.rejects(
      readPdfBytes(
        new Response("x", { headers: { "content-length": String(limit + 1) } }),
      ),
      /32 MB/,
    );
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(limit));
        controller.enqueue(new Uint8Array(1));
        controller.close();
      },
    });
    await assert.rejects(readPdfBytes(new Response(body)), /32 MB/);
  });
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
    await assert.rejects(
      validatePdfUrl("data:application/pdf,invalid"),
      AbortTaskRunError,
    );
  });
});
