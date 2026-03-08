import Link from "next/link";

interface WorkspaceSidebarProps {
  projectName: string;
  projectId: string;
  chronicleCount: number;
  prdCount: number;
  activeSection: "chronicles" | "prds" | "context";
}

export function WorkspaceSidebar({
  projectName,
  projectId,
  chronicleCount,
  prdCount,
  activeSection,
}: WorkspaceSidebarProps) {
  const navItems = [
    {
      key: "chronicles" as const,
      label: "Chronicles",
      count: chronicleCount,
      href: `/projects/${projectId}?section=chronicles`,
    },
    {
      key: "prds" as const,
      label: "PRDs",
      count: prdCount,
      href: `/projects/${projectId}?section=prds`,
    },
    {
      key: "context" as const,
      label: "Project Context",
      count: undefined as number | undefined,
      href: `/projects/${projectId}/context`,
    },
  ];

  return (
    <aside className="w-56 flex-shrink-0 bg-[#161616] border-r border-white/10 flex flex-col h-full">
      {/* Header */}
      <div className="px-4 py-4 border-b border-white/10">
        <Link href="/" className="block text-white/40 text-xs hover:text-white/70 mb-1.5 transition-colors">
          ← Projects
        </Link>
        <p className="text-white text-sm font-medium truncate" title={projectName}>
          {projectName}
        </p>
      </div>

      {/* Nav */}
      <nav className="flex flex-col gap-0.5 p-2 flex-1">
        {navItems.map((item) => {
          const isActive = activeSection === item.key;
          return (
            <Link
              key={item.key}
              href={item.href}
              className={`flex items-center justify-between px-3 py-2 rounded-lg text-sm transition-colors ${
                isActive
                  ? "bg-white/10 text-white font-medium"
                  : "text-white/50 hover:text-white hover:bg-white/5"
              }`}
            >
              <span>{item.label}</span>
              {item.count !== undefined && (
                <span
                  className={`text-xs px-1.5 py-0.5 rounded-full ${
                    isActive
                      ? "bg-white/15 text-white/80"
                      : "bg-white/5 text-white/30"
                  }`}
                >
                  {item.count}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      {/* Bottom */}
      <div className="p-2 border-t border-white/10">
        <Link
          href={`/projects/${projectId}/settings`}
          className="flex items-center px-3 py-2 rounded-lg text-sm text-white/40 hover:text-white/70 hover:bg-white/5 transition-colors"
        >
          Settings
        </Link>
      </div>
    </aside>
  );
}
