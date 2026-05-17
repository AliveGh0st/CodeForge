"use client";

import { useTransition } from "react";
import { Button } from "@/components/ui/button";
import { RefreshCw, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { triggerAnalysis } from "@/app/actions/projects";

export function AnalysisTrigger({ projectId }: { projectId: string }) {
  const [pending, start] = useTransition();
  const router = useRouter();

  function handle() {
    start(async () => {
      const r = await triggerAnalysis(projectId);
      if (r.ok) {
        toast.success("已开始分析");
        router.push(`/projects/${projectId}?runId=${r.runId}`);
        router.refresh();
      }
    });
  }

  return (
    <Button onClick={handle} variant="outline" disabled={pending}>
      {pending ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <RefreshCw className="h-4 w-4 mr-2" />}
      重新分析
    </Button>
  );
}
