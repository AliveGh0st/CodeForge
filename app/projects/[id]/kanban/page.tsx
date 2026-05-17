import { notFound } from "next/navigation";
import { getProject, getTasksByStatus } from "@/lib/db/queries";
import { KanbanBoard } from "./kanban-board";

export const dynamic = "force-dynamic";

export default async function KanbanPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const project = await getProject(id);
  if (!project) notFound();

  const tasks = await getTasksByStatus(id);
  return (
    <div className="container py-8">
      <KanbanBoard projectId={id} initialTasks={tasks} />
    </div>
  );
}
