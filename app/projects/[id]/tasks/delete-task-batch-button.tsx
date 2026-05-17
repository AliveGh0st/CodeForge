"use client";

import { useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useRouter, usePathname } from "next/navigation";
import { deleteTaskBatch } from "@/app/actions/tasks";

export function DeleteTaskBatchButton({ batchId, projectId }: { batchId: string; projectId: string }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  const pathname = usePathname();

  function handle() {
    const confirmed = window.confirm("确定要删除这个开发目标吗？此操作会同时删除该目标下的全部步骤任务。");
    if (!confirmed) return;

    start(async () => {
      const r = await deleteTaskBatch(batchId, projectId);
      if (r.ok) {
        toast.success("已删除开发目标");
        const goalsListPath = `/projects/${projectId}/goals`;
        if (pathname !== goalsListPath) {
          router.push(goalsListPath);
        } else {
          router.refresh();
        }
      } else {
        toast.error(r.error);
      }
    });
  }

  return (
    <Button onClick={handle} variant="outline" size="sm" disabled={pending} className="text-destructive hover:text-destructive">
      {pending ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Trash2 className="h-4 w-4 mr-2" />}
      删除目标
    </Button>
  );
}
