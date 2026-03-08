"use client";

import { useRouter } from "next/navigation";
import { createBrowserClient } from "@/lib/supabase/browser";

export function SignOutButton() {
  const router = useRouter();

  async function handleSignOut() {
    const supabase = createBrowserClient();
    await supabase.auth.signOut();
    router.push("/login");
  }

  return (
    <button
      type="button"
      onClick={handleSignOut}
      className="px-4 py-2 bg-white/5 border border-white/10 text-sm text-white/70 rounded-lg hover:text-white hover:bg-white/10 transition-colors"
    >
      Sign Out
    </button>
  );
}
