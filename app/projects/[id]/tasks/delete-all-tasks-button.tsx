"use client";

import { useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { deleteAllTasks } from "@/app/actions/tasks";

export function DeleteAllTasksButton({ projectId }: { projectId: string }) {
  const [pending, start] = useTransition();
  const router = useRouter();

  function handle() {
    const confirmed = window.confirm("确定要删除当前项目的全部任务吗？此操作不可恢复。");
    if (!confirmed) return;

    start(async () => {
      const r = await deleteAllTasks(projectId);
      if (r.ok) {
        toast.success("已删除全部任务");
        router.refresh();
      } else {
        toast.error(r.error);
      }
    });
  }

  return (
    <Button onClick={handle} variant="destructive" disabled={pending}>
      {pending ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Trash2 className="h-4 w-4 mr-2" />}
      删除全部任务
    </Button>
  );
}
