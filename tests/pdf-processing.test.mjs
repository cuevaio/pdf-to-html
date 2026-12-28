import assert from "node:assert/strict";
import { mock, test } from "bun:test";
import { PDFDocument } from "pdf-lib";
import { AbortTaskRunError } from "@trigger.dev/sdk/v3";

const deleted = [];
const writes = [];
let batchResult;
let htmlResult;
let ocrInput;
let tasks;
mock.module("@trigger.dev/sdk/v3", () => ({
  AbortTaskRunError,
  schemaTask: (task) => task,
  logger: { log() {}, error() {} },
  batch: {
    triggerAndWait: async (input) => {
      tasks = input;
      return batchResult;
    },
  },
}));
mock.module("uploadthing/server", () => ({
  UTApi: class {
    async deleteFiles(keys) {
      deleted.push(...keys);
    }
  },
  UTFile: class {},
}));
mock.module("pdf-to-img", () => ({
  pdf: () => assert.fail("changed input reached the renderer"),
}));
mock.module("@mistralai/mistralai", () => ({
  Mistral: class {
    ocr = {
      process: async (input) => {
        ocrInput = input;
        return { pages: [] };
      },
    };
  },
}));
mock.module("../src/lib/redis", () => ({
  redis: { set: (...args) => writes.push(args) },
}));
mock.module("../src/trigger/generate-html.task", () => ({
  generateHtmlTask: { triggerAndWait: async () => htmlResult },
}));
const { processPdfTask } = await import("../src/trigger/process-pdf.task");
const { getMarkdownTask } = await import("../src/trigger/get-markdown.task");
const { getScreenshotsTask } =
  await import("../src/trigger/get-screenshots.task");
const pdf = await PDFDocument.create();
pdf.addPage();
const url = `data:application/pdf;base64,${Buffer.from(await pdf.save()).toString("base64")}`;
const run = () =>
  processPdfTask.run({ url }, { ctx: { run: { tags: ["test"] } } });
const images = {
  ok: true,
  taskIdentifier: "get-screenshots",
  output: [{ pageIndex: 0, url: "https://example.test/f/temp.png" }],
};

test("a rejected sibling cleans uploads and both children check the original bytes", async () => {
  batchResult = {
    runs: [{ ok: false, error: { message: "changed" } }, images],
  };
  await assert.rejects(run(), /changed/);
  assert.deepEqual(deleted, ["temp.png"]);
  assert.equal(tasks.length, 2);
  for (const task of [getMarkdownTask, getScreenshotsTask]) {
    const { payload } = tasks.find((child) => child.id === task.id);
    assert.match(payload.digest, /^[a-f0-9]{64}$/);
    await assert.rejects(
      task.run({ ...payload, url: "data:application/pdf,changed" }),
      /changed after validation/,
    );
  }
  assert.equal(ocrInput, undefined);
  await getMarkdownTask.run(tasks[1].payload);
  assert.equal(ocrInput.document.documentUrl, url);
});

test("terminal HTML failure propagates without writing a result", async () => {
  batchResult = {
    runs: [
      images,
      {
        ok: true,
        taskIdentifier: "get-markdown",
        output: [{ pageIndex: 0, markdown: "page" }],
      },
    ],
  };
  htmlResult = { ok: false, error: { message: "conversion stopped" } };
  await assert.rejects(run(), /conversion stopped/);
  assert.deepEqual(writes, []);
  htmlResult = { ok: true, output: "converted" };
  await run();
  assert.deepEqual(writes, [["test", "converted"]]);
});
