import { createBrowserClient as createSSRBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";

let client: SupabaseClient | undefined;

/**
 * Returns a singleton Supabase browser client for use in Client Components.
 * Creating multiple instances causes multiple WebSocket connections, so we
 * keep a single instance per browser context.
 */
export function createBrowserClient(): SupabaseClient {
  if (!client) {
    client = createSSRBrowserClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)!,
    );
  }
  return client;
}
