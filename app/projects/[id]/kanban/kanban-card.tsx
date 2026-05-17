"use client";

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { Task } from "@/lib/db/schema";
import { GripVertical } from "lucide-react";

const PRIORITY_CLASS: Record<Task["priority"], string> = {
  urgent: "border-l-red-500",
  high: "border-l-orange-500",
  medium: "border-l-blue-500",
  low: "border-l-zinc-400",
};

export function KanbanCard({ task, isOverlay }: { task: Task; isOverlay?: boolean }) {
  const { setNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({
    id: task.id,
  });

  const labels = task.labelsJson ? (JSON.parse(task.labelsJson) as string[]) : [];

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cn(
        "bg-background border border-l-4 rounded-md p-3 shadow-sm group cursor-grab",
        PRIORITY_CLASS[task.priority],
        isDragging && !isOverlay && "opacity-50",
        isOverlay && "shadow-xl rotate-1"
      )}
      {...attributes}
      {...listeners}
    >
      <div className="flex items-start gap-2">
        <GripVertical className="h-3 w-3 text-muted-foreground/50 mt-1 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity" />
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium leading-tight">{task.title}</p>
          {task.description && (
            <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{task.description}</p>
          )}
          {(labels.length > 0 || task.estimateHours) && (
            <div className="flex items-center gap-1 flex-wrap mt-2">
              {labels.slice(0, 3).map((l) => (
                <Badge key={l} variant="secondary" className="text-[10px] px-1 py-0 h-4">
                  {l}
                </Badge>
              ))}
              {task.estimateHours && (
                <span className="text-[10px] text-muted-foreground">~{task.estimateHours}h</span>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
