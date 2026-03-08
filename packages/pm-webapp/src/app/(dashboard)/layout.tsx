import { getUser } from "@/lib/auth/index";
import Link from "next/link";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getUser();

  return (
    <div className="min-h-screen flex flex-col bg-[#1e1e1e]">
      <nav className="flex items-center justify-between px-6 py-3 border-b border-white/10 bg-[#161616]">
        <Link href="/" className="flex items-center gap-2 text-white font-semibold text-base hover:opacity-80 transition-opacity">
          <span className="text-lg">⬡</span>
          <span>CodeVision</span>
        </Link>
        <div className="flex items-center gap-4">
          <Link href="/settings/team" className="text-sm text-white/60 hover:text-white transition-colors">
            Settings
          </Link>
          {user && (
            <span className="text-sm text-white/60 truncate max-w-[200px]">
              {user.email}
            </span>
          )}
          <form action="/api/auth/logout" method="POST">
            <button
              type="submit"
              className="text-xs text-white/40 hover:text-white/70 transition-colors"
            >
              Sign out
            </button>
          </form>
        </div>
      </nav>
      <main className="flex-1">
        {children}
      </main>
    </div>
  );
}
