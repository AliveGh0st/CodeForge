import { NextRequest } from "next/server";
import { getAgentRun } from "@/lib/db/queries";
import { progressBus } from "@/lib/jobs/queue";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ runId: string }> }
) {
  const { runId } = await params;

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      let closed = false;
      let poll: ReturnType<typeof setInterval> | null = null;
      let heartbeat: ReturnType<typeof setInterval> | null = null;
      let shutdownTimer: ReturnType<typeof setTimeout> | null = null;
      let unsub: (() => void) | null = null;

      const cleanup = () => {
        if (poll) clearInterval(poll);
        if (heartbeat) clearInterval(heartbeat);
        if (shutdownTimer) clearTimeout(shutdownTimer);
        if (unsub) unsub();
        poll = null;
        heartbeat = null;
        shutdownTimer = null;
        unsub = null;
      };

      const closeStream = () => {
        if (closed) return;
        closed = true;
        cleanup();
        try {
          controller.close();
        } catch {
          // ignore closed-controller races on shutdown
        }
      };

      const completeStream = (status: string) => {
        if (closed) return;
        send("complete", status);
        shutdownTimer = setTimeout(() => {
          closeStream();
        }, 50);
      };

      const fail = (error: unknown) => {
        const message = error instanceof Error ? error.stack || error.message : String(error);
        if (message.includes("Controller is already closed")) {
          closeStream();
          return;
        }
        if (!closed) {
          try {
            controller.enqueue(encoder.encode(`event: error\ndata: ${JSON.stringify(message)}\n\n`));
          } catch {
            // controller may already be closed; keep the raw error for server logs below
          }
        }
        closeStream();
        console.error("[agent-runs/stream]", message);
      };

      const send = (event: string, data: unknown) => {
        if (closed) return;
        try {
          const payload =
            `event: ${event}\ndata: ${typeof data === "string" ? JSON.stringify(data) : JSON.stringify(data)}\n\n`;
          controller.enqueue(encoder.encode(payload));
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          if (message.includes("Controller is already closed")) {
            closeStream();
            return;
          }
          fail(error);
        }
      };

      // 先回放已有日志
      (async () => {
        try {
          const run = await getAgentRun(runId);
        if (!run) {
          send("error", "run not found");
          completeStream("failed");
          return;
        }
        const existingLogs = run.logsJson ? (JSON.parse(run.logsJson) as unknown[]) : [];
        for (const entry of existingLogs) send("log", entry);
        if (run.output) {
          try {
            send("output", JSON.parse(run.output));
          } catch {
            send("output", run.output);
          }
        }
        send("status", run.status);

        if (run.status === "done" || run.status === "failed" || run.status === "cancelled") {
          completeStream(run.status === "done" ? "done" : "failed");
          return;
        }

        // 订阅 bus
        unsub = progressBus.subscribe(runId, (entry) => {
          send("log", entry);
        });

        // 轮询状态（因为 bus 不会发送 status 变化）
        poll = setInterval(async () => {
          try {
            const row = await getAgentRun(runId);
            if (!row) return;
            if (row.status === "done" || row.status === "failed" || row.status === "cancelled") {
              send("status", row.status);
              completeStream(row.status === "done" ? "done" : "failed");
            }
          } catch (error) {
            fail(error);
          }
        }, 1500);

        // Keep-alive heartbeat
        heartbeat = setInterval(() => {
          if (closed) return;
          try {
            controller.enqueue(encoder.encode(": heartbeat\n\n"));
          } catch (error) {
            fail(error);
          }
        }, 15_000);
        } catch (error) {
          fail(error);
        }
      })();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
