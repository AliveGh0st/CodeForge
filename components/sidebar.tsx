"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Hammer, LayoutDashboard, Plus, Settings } from "lucide-react";
import { cn } from "@/lib/utils";

const navItems = [
  { href: "/", label: "项目", icon: LayoutDashboard },
  { href: "/projects/new", label: "新建", icon: Plus },
  { href: "/settings", label: "设置", icon: Settings },
];

export function Sidebar() {
  const pathname = usePathname();
  return (
    <aside className="w-60 shrink-0 border-r bg-muted/30 flex flex-col">
      <div className="h-14 flex items-center px-6 border-b">
        <Link href="/" className="flex items-center gap-2 font-semibold">
          <Hammer className="h-5 w-5 text-primary" />
          <span className="text-lg tracking-tight">CodeForge</span>
        </Link>
      </div>
      <nav className="flex-1 p-3 space-y-1">
        {navItems.map((item) => {
          const active = pathname === item.href;
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "flex items-center gap-3 px-3 py-2 rounded-md text-sm transition-colors",
                active
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:bg-background/60 hover:text-foreground"
              )}
            >
              <Icon className="h-4 w-4" />
              {item.label}
            </Link>
          );
        })}
      </nav>
      <div className="p-3 border-t text-xs text-muted-foreground">
        <p>CodeForge MVP · v0.1</p>
      </div>
    </aside>
  );
}
