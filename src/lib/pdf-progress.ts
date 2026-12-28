type TaskRun = { taskIdentifier: string; status: string };
const failed = new Set([
  "FAILED",
  "CRASHED",
  "CANCELED",
  "SYSTEM_FAILURE",
  "EXPIRED",
  "TIMED_OUT",
]);

export function pdfProgress<T extends TaskRun>(runs: T[]) {
  const parent = runs.find((run) => run.taskIdentifier === "process-pdf");
  const html = runs.filter((run) => run.taskIdentifier === "generate-html");
  const htmlRun =
    html.find((run) => run.status === "COMPLETED") ??
    html.find((run) => run.status === "EXECUTING");
  // Older workers completed the parent even when HTML generation failed.
  const failedRun =
    parent && failed.has(parent.status)
      ? parent
      : parent?.status === "COMPLETED" &&
          html.length > 0 &&
          html.every((run) => failed.has(run.status))
        ? html[0]
        : undefined;
  return { htmlRun, failedRun };
}
