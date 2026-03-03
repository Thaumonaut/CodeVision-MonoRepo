import { createServerClient as createSSRServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;

/**
 * Creates a Supabase client for use in Server Components, Route Handlers, and
 * middleware. Reads and writes session cookies via Next.js `cookies()`.
 */
export function createServerClient() {
  const cookieStore = cookies();

  return createSSRServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          // `setAll` may be called from a Server Component where cookie
          // mutation is not allowed. Middleware handles the refresh in that
          // case, so this error is safe to ignore.
        }
      },
    },
  });
}

/**
 * Creates a Supabase client using the service role key. This client bypasses
 * RLS and must only be used in server-side code (Route Handlers, Server
 * Actions). Never expose this client or its key to the browser.
 */
export function createServiceRoleClient() {
  if (!supabaseServiceRoleKey) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set");
  }
  return createClient(supabaseUrl, supabaseServiceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
