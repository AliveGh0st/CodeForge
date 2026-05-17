"use client";

import { Children, useMemo, useState, useTransition } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Trash2, ChevronRight, ChevronDown } from "lucide-react";
import { toast } from "sonner";
import { updateTaskStatus, deleteTask } from "@/app/actions/tasks";
import type { Task } from "@/lib/db/schema";

const STATUS_OPTIONS: Array<{ value: Task["status"]; label: string }> = [
  { value: "backlog", label: "待办" },
  { value: "todo", label: "就绪" },
  { value: "doing", label: "进行中" },
  { value: "review", label: "评审" },
  { value: "done", label: "完成" },
];

const PRIORITY_COLORS: Record<Task["priority"], string> = {
  urgent: "bg-red-500/20 text-red-600 border-red-500/30",
  high: "bg-orange-500/20 text-orange-600 border-orange-500/30",
  medium: "bg-blue-500/20 text-blue-600 border-blue-500/30",
  low: "bg-zinc-500/20 text-zinc-500 border-zinc-500/30",
};

const LEVEL_ACCENTS = ["bg-primary/50", "bg-primary/35", "bg-primary/25", "bg-border", "bg-border"];

export function TaskRow({
  task,
  depth,
  children,
}: {
  task: Task;
  depth: number;
  children?: React.ReactNode;
}) {
  const [pending, start] = useTransition();
  const hasChildren = useMemo(() => Children.count(children) > 0, [children]);
  const [expanded, setExpanded] = useState(false);
  const levelAccent = LEVEL_ACCENTS[Math.min(depth, LEVEL_ACCENTS.length - 1)];

  const labels = task.labelsJson ? (JSON.parse(task.labelsJson) as string[]) : [];

  return (
    <div className="relative space-y-2" style={{ marginLeft: `${depth * 20}px` }}>
      {depth > 0 && (
        <>
          <span className="absolute -left-3 top-0 bottom-0 w-px bg-border/70" />
          <span className="absolute -left-3 top-6 h-px w-3 bg-border/70" />
        </>
      )}

      <div
        className="group relative overflow-hidden rounded-xl border border-border/60 bg-background/70 px-3 py-3 shadow-sm transition-all hover:bg-muted/25"
      >
        <span className={`pointer-events-none absolute left-0 top-0 h-full w-1 ${levelAccent}`} />
        <div className="flex items-start gap-3">
          <button
            type="button"
            className={`mt-0.5 h-5 w-5 shrink-0 rounded-sm border border-border/60 text-muted-foreground inline-flex items-center justify-center ${
              hasChildren ? "hover:bg-muted" : "opacity-40 cursor-default"
            }`}
            onClick={(e) => {
              e.stopPropagation();
              if (hasChildren) setExpanded((v) => !v);
            }}
            disabled={!hasChildren}
            title={hasChildren ? (expanded ? "收起子任务" : "展开子任务") : "无子任务"}
          >
            {hasChildren ? (
              expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />
            ) : (
              <ChevronRight className="h-3 w-3 opacity-30" />
            )}
          </button>

          <div className="flex-1 min-w-0 space-y-2">
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                className={`font-medium text-sm whitespace-pre-line break-words text-left ${
                  hasChildren ? "hover:underline underline-offset-4" : ""
                }`}
                onClick={() => hasChildren && setExpanded((v) => !v)}
                title={hasChildren ? (expanded ? "点击收起子任务" : "点击展开子任务") : "无子任务"}
              >
                {task.title}
              </button>
              <Badge variant="outline" className={`text-xs ${PRIORITY_COLORS[task.priority]}`}>
                {task.priority}
              </Badge>
              {labels.map((l) => (
                <Badge key={l} variant="secondary" className="text-xs">{l}</Badge>
              ))}
              {task.estimateHours && (
                <span className="text-xs text-muted-foreground">~{task.estimateHours}h</span>
              )}
              {hasChildren && (
                <span className="text-[11px] text-muted-foreground rounded bg-muted/50 px-1.5 py-0.5">
                  {expanded ? "已展开" : "已收起"}
                </span>
              )}
            </div>

            {task.description && (
              <p className="rounded-md bg-background/60 px-2 py-1.5 text-xs text-muted-foreground whitespace-pre-wrap break-words leading-5">
                {task.description}
              </p>
            )}
          </div>

          <div>
            <Select
              value={task.status}
              onValueChange={(v) =>
                start(async () => {
                  const r = await updateTaskStatus(task.id, v as Task["status"]);
                  if (!r.ok) toast.error(r.error);
                })
              }
            >
              <SelectTrigger className="w-28 h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {STATUS_OPTIONS.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-muted-foreground hover:text-destructive"
            disabled={pending}
            onClick={(e) => {
              e.stopPropagation();
              start(async () => {
                await deleteTask(task.id);
                toast.success("已删除");
              });
            }}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
      {hasChildren && expanded && (
        <div className="ml-3 border-l border-dashed border-border/70 pl-3 space-y-2">
          {children}
        </div>
      )}
    </div>
  );
}
