"use client";

import { useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { retriggerGoal } from "@/app/actions/tasks";

export function RetriggerGoalButton({ goalId, projectId }: { goalId: string; projectId: string }) {
  const [pending, start] = useTransition();
  const router = useRouter();

  function handleRetriggerGoal() {
    const confirmed = window.confirm("确定要重新拆解这个开发目标吗？旧步骤任务会被清空并重新生成。");
    if (!confirmed) return;

    start(async () => {
      const result = await retriggerGoal(goalId);
      if (result.ok) {
        toast.success("已开始重新拆解该开发目标");
        router.push(`/projects/${projectId}/goals?runId=${result.runId}`);
        router.refresh();
      } else {
        toast.error(result.error);
      }
    });
  }

  return (
    <Button onClick={handleRetriggerGoal} variant="outline" disabled={pending}>
      {pending ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <RefreshCw className="h-4 w-4 mr-2" />}
      重新拆解此目标
    </Button>
  );
}
