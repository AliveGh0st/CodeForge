"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Sparkles, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { triggerDecompose } from "@/app/actions/projects";

export function DecomposeTrigger({ projectId }: { projectId: string }) {
  const [open, setOpen] = useState(false);
  const [goal, setGoal] = useState("");
  const [pending, start] = useTransition();
  const router = useRouter();

  function handle() {
    start(async () => {
      const r = await triggerDecompose(projectId, goal);
      if (r.ok) {
        toast.success("已创建开发目标并开始拆解");
        setOpen(false);
        setGoal("");
        router.refresh();
      } else {
        toast.error(r.error);
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <Sparkles className="h-4 w-4 mr-2" />
          创建开发目标
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>创建开发目标</DialogTitle>
          <DialogDescription>
            描述一个里程碑或要实现的功能，Claude 会为该目标生成任务树与执行步骤
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="goal">目标描述</Label>
          <Textarea
            id="goal"
            rows={6}
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            placeholder="例如：添加用户登录功能（OAuth + Email），支持第三方 GitHub 登录，session 存在 Redis 里..."
            disabled={pending}
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>
            取消
          </Button>
          <Button onClick={handle} disabled={pending || !goal.trim()}>
            {pending && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
            创建目标并拆解
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
