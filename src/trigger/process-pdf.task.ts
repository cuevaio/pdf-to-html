import {
  AbortTaskRunError,
  batch,
  logger,
  schemaTask,
} from "@trigger.dev/sdk/v3";
import { UTApi } from "uploadthing/server";
import { z } from "zod";
import { redis } from "@/lib/redis";
import { validatePdfUrl } from "@/lib/validate-pdf";
import { generateHtmlTask } from "./generate-html.task";
import type { getMarkdownTask } from "./get-markdown.task";
import type { getScreenshotsTask } from "./get-screenshots.task";

const utapi = new UTApi();

function taskFailure(error: unknown, fallback: string) {
  const parsed = z.object({ message: z.string() }).safeParse(error);
  return new AbortTaskRunError(
    parsed.success
      ? parsed.data.message
      : typeof error === "string"
        ? error
        : fallback,
  );
}

export const processPdfTask = schemaTask({
  id: "process-pdf",
  schema: z.object({
    url: z.string(),
  }),
  run: async (payload, { ctx }) => {
    const { url } = payload;
    const { digest } = await validatePdfUrl(url);

    const results = await batch.triggerAndWait<
      typeof getScreenshotsTask | typeof getMarkdownTask
    >([
      {
        id: "get-screenshots",
        payload: { url, digest },
        options: {
          tags: ctx.run.tags,
        },
      },
      {
        id: "get-markdown",
        payload: { url, digest },
        options: {
          tags: ctx.run.tags,
        },
      },
    ]);

    let screenshots: {
      pageIndex: number;
      url: string;
    }[] = [];
    let markdown: {
      pageIndex: number;
      markdown: string;
    }[] = [];

    let failure: AbortTaskRunError | undefined;
    for (const result of results.runs) {
      if (result.ok) {
        if (result.taskIdentifier === "get-screenshots") {
          screenshots = result.output;
        } else if (result.taskIdentifier === "get-markdown") {
          markdown = result.output;
        }
      } else {
        // Collect successful uploads even if the failed child is listed first.
        failure ??= taskFailure(
          result.error,
          `Task ${result.taskIdentifier} failed`,
        );
      }
    }
    try {
      if (failure) throw failure;

      if (screenshots.length !== markdown.length) {
        throw new Error(
          `Screenshots and markdown have different lengths: ${screenshots.length} !== ${markdown.length}`,
        );
      }

      const html = await generateHtmlTask.triggerAndWait(
        {
          pages: screenshots.map((screenshot) => ({
            pageIndex: screenshot.pageIndex,
            imageUrl: screenshot.url,
            markdown:
              markdown.find((m) => m.pageIndex === screenshot.pageIndex)
                ?.markdown || "",
          })),
        },
        {
          tags: ctx.run.tags,
        },
      );

      if (!html.ok) throw taskFailure(html.error, "HTML generation failed");
      await redis.set(ctx.run.tags[0], html.output);

      return html;
    } finally {
      if (screenshots.length) {
        const keys = screenshots
          .map(({ url }) => new URL(url).pathname.split("/").pop())
          .filter((key): key is string => Boolean(key));
        await utapi
          .deleteFiles(keys)
          .catch(() =>
            logger.error("Failed to remove temporary PDF screenshots"),
          );
      }
    }
  },
});
