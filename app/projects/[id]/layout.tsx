import { notFound } from "next/navigation";
import Link from "next/link";
import { getProject } from "@/lib/db/queries";
import { ProjectTabs } from "@/components/project/project-tabs";
import { ArrowLeft, GitBranch } from "lucide-react";
import { DeleteProjectButton } from "./delete-project-button";

export default async function ProjectLayout({
  params,
  children,
}: {
  params: Promise<{ id: string }>;
  children: React.ReactNode;
}) {
  const { id } = await params;
  const project = await getProject(id);
  if (!project) notFound();

  return (
    <div className="flex flex-col h-full min-h-screen">
      <header className="border-b bg-background/60 backdrop-blur">
        <div className="container py-4">
          <Link href="/" className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1 mb-2">
            <ArrowLeft className="h-3 w-3" />
            全部项目
          </Link>
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <h1 className="text-2xl font-bold tracking-tight truncate">{project.name}</h1>
              <p className="text-sm text-muted-foreground flex items-center gap-1 mt-1 truncate">
                <GitBranch className="h-3 w-3 shrink-0" />
                <span className="truncate">{project.gitUrl}</span>
              </p>
            </div>
            <DeleteProjectButton projectId={project.id} projectName={project.name} />
          </div>
          <div className="mt-4">
            <ProjectTabs projectId={project.id} />
          </div>
        </div>
      </header>
      <div className="flex-1">{children}</div>
    </div>
  );
}
