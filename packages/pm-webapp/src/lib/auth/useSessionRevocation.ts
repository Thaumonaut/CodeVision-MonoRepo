"use client";

/**
 * useSessionRevocation — required integration point for the root layout.
 *
 * Call this hook from the root layout's client wrapper once the authenticated
 * user's ID is known:
 *
 *   // app/layout-client.tsx (or equivalent)
 *   useSessionRevocation(user.id);
 *
 * The hook subscribes to Realtime INSERT events on `session_revocations`
 * filtered to the current user. When a revocation event is received it signs
 * the user out and hard-redirects to `/login?revoked=true`, invalidating all
 * client-side state. The RLS policy `session_revocations_select_own_user`
 * (migration 20240102000000) must be in place for this subscription to work.
 */

import { useEffect } from "react";
import { createBrowserClient } from "@/lib/supabase/browser";

export function useSessionRevocation(userId: string): void {
  useEffect(() => {
    if (!userId) return;

    const supabase = createBrowserClient();

    const channel = supabase
      .channel(`session_revocations:${userId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "session_revocations",
          filter: `user_id=eq.${userId}`,
        },
        async () => {
          await supabase.auth.signOut();
          // Hard redirect — must bypass Next.js router to ensure all client
          // state (in-memory caches, React context, etc.) is fully discarded.
          window.location.replace("/login?revoked=true");
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [userId]);
}
