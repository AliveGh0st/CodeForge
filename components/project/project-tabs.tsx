"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { LayoutGrid, ListTodo, KanbanSquare, History, Sparkles } from "lucide-react";

const tabs = [
  { href: "", label: "概览", icon: LayoutGrid },
  { href: "/goals", label: "开发目标", icon: ListTodo },
  { href: "/kanban", label: "看板", icon: KanbanSquare },
  { href: "/insights", label: "AI 洞察", icon: Sparkles },
  { href: "/history", label: "Agent 历史", icon: History },
];

export function ProjectTabs({ projectId }: { projectId: string }) {
  const pathname = usePathname();
  const base = `/projects/${projectId}`;

  return (
    <nav className="flex gap-1 -mb-4">
      {tabs.map((tab) => {
        const href = base + tab.href;
        const active = tab.href === "" ? pathname === base : pathname.startsWith(href);
        const Icon = tab.icon;
        return (
          <Link
            key={tab.href}
            href={href}
            className={cn(
              "flex items-center gap-2 px-4 py-2 text-sm font-medium border-b-2 transition-colors",
              active
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            )}
          >
            <Icon className="h-4 w-4" />
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
