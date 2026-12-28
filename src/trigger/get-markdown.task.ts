import { Mistral } from "@mistralai/mistralai";
import { schemaTask } from "@trigger.dev/sdk/v3";
import { z } from "zod";
import { validatePdfUrl } from "@/lib/validate-pdf";

const mistral = new Mistral({ apiKey: process.env.MISTRAL_API_KEY });

export const getMarkdownTask = schemaTask({
  id: "get-markdown",
  schema: z.object({
    url: z.string(),
    digest: z.string().length(64),
  }),
  run: async ({ url, digest }) => {
    const { bytes } = await validatePdfUrl(url, digest);

    const resp = await mistral.ocr.process({
      model: "mistral-ocr-latest",
      document: {
        type: "document_url",
        documentUrl: `data:application/pdf;base64,${bytes.toString("base64")}`,
      },
      includeImageBase64: false,
    });

    return resp.pages.map((page) => ({
      pageIndex: page.index,
      markdown: page.markdown,
    }));
  },
});
