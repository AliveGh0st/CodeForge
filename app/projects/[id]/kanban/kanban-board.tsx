"use client";

import { useState, useTransition } from "react";
import {
  DndContext,
  DragEndEvent,
  DragOverEvent,
  DragOverlay,
  PointerSensor,
  useSensor,
  useSensors,
  type DragStartEvent,
} from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { toast } from "sonner";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import type { Task } from "@/lib/db/schema";
import { reorderTasks } from "@/app/actions/tasks";
import { KanbanCard } from "./kanban-card";

const COLUMNS: Array<{ id: Task["status"]; title: string }> = [
  { id: "backlog", title: "待办" },
  { id: "todo", title: "就绪" },
  { id: "doing", title: "进行中" },
  { id: "review", title: "评审" },
  { id: "done", title: "完成" },
];

type TasksByStatus = Record<Task["status"], Task[]>;

export function KanbanBoard({
  projectId,
  initialTasks,
}: {
  projectId: string;
  initialTasks: TasksByStatus;
}) {
  const [tasks, setTasks] = useState<TasksByStatus>(initialTasks);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [, start] = useTransition();

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } })
  );

  const activeTask = activeId
    ? Object.values(tasks).flat().find((t) => t.id === activeId) ?? null
    : null;

  function findColumnOf(taskId: string): Task["status"] | null {
    for (const status of COLUMNS.map((c) => c.id)) {
      if (tasks[status].some((t) => t.id === taskId)) return status;
    }
    return null;
  }

  function onDragStart(event: DragStartEvent) {
    setActiveId(String(event.active.id));
  }

  function onDragOver(event: DragOverEvent) {
    const { active, over } = event;
    if (!over) return;
    const activeCol = findColumnOf(String(active.id));
    if (!activeCol) return;

    // over.id 可以是另一个任务 id 或列 id（我们用状态作列 id）
    const overId = String(over.id);
    const overCol = COLUMNS.find((c) => c.id === overId)?.id ?? findColumnOf(overId);
    if (!overCol) return;
    if (activeCol === overCol) return;

    setTasks((prev) => {
      const fromList = prev[activeCol].filter((t) => t.id !== active.id);
      const moved = prev[activeCol].find((t) => t.id === active.id);
      if (!moved) return prev;
      const toList = [...prev[overCol], { ...moved, status: overCol }];
      return { ...prev, [activeCol]: fromList, [overCol]: toList };
    });
  }

  function onDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    setActiveId(null);
    if (!over) return;
    const col = findColumnOf(String(active.id));
    if (!col) return;

    // 重排同列内位置
    const colTasks = tasks[col];
    const oldIdx = colTasks.findIndex((t) => t.id === active.id);
    const overId = String(over.id);
    let newIdx = colTasks.findIndex((t) => t.id === overId);
    if (newIdx === -1) newIdx = colTasks.length - 1;

    const reordered = [...colTasks];
    const [moved] = reordered.splice(oldIdx, 1);
    reordered.splice(newIdx, 0, moved);
    setTasks((prev) => ({ ...prev, [col]: reordered }));

    start(async () => {
      const r = await reorderTasks({
        projectId,
        status: col,
        orderedIds: reordered.map((t) => t.id),
      });
      if (!r.ok) toast.error("保存失败");
    });
  }

  return (
    <DndContext
      sensors={sensors}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
    >
      <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-5 gap-4">
        {COLUMNS.map((col) => {
          const list = tasks[col.id];
          return (
            <Card key={col.id} id={col.id} className="bg-muted/30 min-h-[300px]">
              <CardContent className="p-3">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-sm font-semibold">{col.title}</h3>
                  <Badge variant="secondary" className="text-xs">{list.length}</Badge>
                </div>
                <SortableContext
                  id={col.id}
                  items={list.map((t) => t.id)}
                  strategy={verticalListSortingStrategy}
                >
                  <div className="space-y-2 min-h-[200px]">
                    {list.map((t) => (
                      <KanbanCard key={t.id} task={t} />
                    ))}
                    {list.length === 0 && (
                      <p className="text-xs text-muted-foreground text-center py-8">空</p>
                    )}
                  </div>
                </SortableContext>
              </CardContent>
            </Card>
          );
        })}
      </div>
      <DragOverlay>
        {activeTask ? <KanbanCard task={activeTask} isOverlay /> : null}
      </DragOverlay>
    </DndContext>
  );
}
