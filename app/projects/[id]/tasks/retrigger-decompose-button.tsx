"use client";

import { useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { retriggerDecomposeFromLatestGoal } from "@/app/actions/projects";

export function RetriggerDecomposeButton({ projectId }: { projectId: string }) {
  const [pending, start] = useTransition();
  const router = useRouter();

  function handle() {
    start(async () => {
      const r = await retriggerDecomposeFromLatestGoal(projectId);
      if (r.ok) {
        toast.success("已开始重新拆解");
        router.push(`/projects/${projectId}/goals?runId=${r.runId}`);
        router.refresh();
      } else {
        toast.error(r.error);
      }
    });
  }

  return (
    <Button onClick={handle} variant="outline" disabled={pending}>
      {pending ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <RefreshCw className="h-4 w-4 mr-2" />}
      重新拆解任务
    </Button>
  );
}
