import Link from "next/link";

interface WorkspaceSidebarProps {
  projectName: string;
  projectId: string;
}

export function WorkspaceSidebar({ projectName, projectId }: WorkspaceSidebarProps) {
  const navItems = [
    {
      label: "Features",
      href: `/projects/${projectId}`,
    },
    {
      label: "Project Context",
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
        {navItems.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className="flex items-center px-3 py-2 rounded-lg text-sm transition-colors text-white/50 hover:text-white hover:bg-white/5"
          >
            <span>{item.label}</span>
          </Link>
        ))}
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
