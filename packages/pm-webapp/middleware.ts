import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";

const PUBLIC_PATHS = ["/login", "/auth/callback", "/invite", "/api/auth", "/engineer-redirect", "/access-restricted", "/join", "/onboarding"];

export async function middleware(request: NextRequest) {
  let response = NextResponse.next({
    request,
  });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet: { name: string; value: string; options?: CookieOptions }[]) {
          cookiesToSet.forEach(({ name, value }: { name: string; value: string }) => {
            request.cookies.set(name, value);
          });
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }: { name: string; value: string; options?: CookieOptions }) => {
            response.cookies.set(name, value, options);
          });
        },
      },
    },
  );

  // Validates the session on every request and refreshes the token if needed.
  // getUser() is preferred over getSession() because it re-validates with the
  // Supabase Auth server rather than trusting the local cookie alone.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const pathname = request.nextUrl.pathname;
  const isPublicPath = PUBLIC_PATHS.some(
    (p) => pathname === p || pathname.startsWith(p + "/"),
  );

  if (!user && !isPublicPath) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    return NextResponse.redirect(loginUrl);
  }

  if (user && pathname === "/login") {
    const dashboardUrl = request.nextUrl.clone();
    dashboardUrl.pathname = "/";
    return NextResponse.redirect(dashboardUrl);
  }

  // Optional pm_only access gate: redirect non-pm/admin users when the org has restricted web access
  if (user && !isPublicPath) {
    const { data: membership } = await supabase
      .from("team_members")
      .select("role, organizations(web_access_mode)")
      .eq("user_id", user.id)
      .order("org_id", { ascending: true })
      .limit(1)
      .maybeSingle();

    if (membership) {
      const org = Array.isArray(membership.organizations)
        ? membership.organizations[0]
        : membership.organizations;
      const webAccessMode = org?.web_access_mode ?? null;
      const role = membership.role as string;

      if (webAccessMode === "pm_only" && role !== "pm" && role !== "admin") {
        const accessRestrictedUrl = request.nextUrl.clone();
        accessRestrictedUrl.pathname = "/access-restricted";
        return NextResponse.redirect(accessRestrictedUrl);
      }
    }
  }

  return response;
}

export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico, sitemap.xml, robots.txt
     * - files with extensions (e.g. .png, .svg, .jpg)
     */
    "/((?!_next/static|_next/image|favicon\\.ico|sitemap\\.xml|robots\\.txt|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
