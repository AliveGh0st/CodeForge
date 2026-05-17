/**
 * Next.js instrumentation hook — runs once on server startup.
 * https://nextjs.org/docs/app/api-reference/file-conventions/instrumentation
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startWorker } = await import("./lib/jobs/worker");
    startWorker();
    console.log("[codeforge] background worker started");
  }
}
