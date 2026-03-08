import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth/index";
import { createServerClient, createServiceRoleClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";

interface JoinPageProps {
  searchParams: { token?: string };
}

export default async function JoinPage({ searchParams }: JoinPageProps) {
  const { token } = searchParams;

  if (!token) {
    return <ErrorCard message="Invalid join link — contact your admin." />;
  }

  const serviceClient = createServiceRoleClient();
  const now = new Date().toISOString();

  const { data: joinLink } = await serviceClient
    .from("join_links")
    .select("id, org_id, default_role, token, expires_at, organizations(name)")
    .eq("token", token)
    .eq("is_active", true)
    .or(`expires_at.is.null,expires_at.gt.${now}`)
    .maybeSingle();

  if (!joinLink) {
    return (
      <ErrorCard message="This join link has expired or is no longer valid. Contact your admin for a new link." />
    );
  }

  const user = await getUser();

  if (!user) {
    redirect(`/login?redirect=${encodeURIComponent(`/join?token=${token}`)}`);
  }

  const supabase = createServerClient();

  const { data: existingMember } = await supabase
    .from("team_members")
    .select("user_id")
    .eq("user_id", user.id)
    .eq("org_id", joinLink.org_id)
    .maybeSingle();

  if (existingMember) {
    redirect("/");
  }

  const org = Array.isArray(joinLink.organizations)
    ? joinLink.organizations[0]
    : joinLink.organizations;
  const orgName = (org as { name: string } | null)?.name ?? "this workspace";

  async function acceptJoinLink() {
    "use server";

    if (!token) return;

    const serviceClient = createServiceRoleClient();

    const { data: link } = await serviceClient
      .from("join_links")
      .select("id, org_id, default_role, expires_at")
      .eq("token", token)
      .eq("is_active", true)
      .maybeSingle();

    const nowCheck = new Date().toISOString();
    if (!link || (link.expires_at != null && link.expires_at <= nowCheck)) {
      redirect("/join?error=expired");
    }

    const currentUser = await getUser();
    if (!currentUser) {
      redirect("/login");
    }

    const { error } = await serviceClient.from("team_members").upsert(
      {
        user_id: currentUser.id,
        org_id: link.org_id,
        role: link.default_role,
      },
      { onConflict: "org_id,user_id" },
    );

    if (error) {
      throw new Error(error.message);
    }

    revalidatePath("/");
    redirect("/");
  }

  const roleLabel: Record<string, string> = {
    pm: "PM",
    engineer: "Engineer",
    admin: "Admin",
  };

  return (
    <div className="min-h-screen bg-[#1e1e1e] flex items-center justify-center">
      <div className="bg-[#252525] border border-white/10 rounded-2xl p-8 w-full max-w-sm">
        <div className="mb-6">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-lg text-white">⬡</span>
            <span className="text-base font-semibold text-white">CodeVision</span>
          </div>
          <h1 className="text-lg font-semibold text-white mt-4 mb-1">
            Join {orgName}
          </h1>
          <p className="text-sm text-white/40">
            You&apos;ve been invited to join this workspace.
          </p>
        </div>

        <div className="mb-6 flex items-center gap-2">
          <span className="text-xs text-white/50">Role:</span>
          <span className="bg-white/10 text-white/70 rounded px-2 py-0.5 text-xs">
            {roleLabel[joinLink.default_role] ?? joinLink.default_role}
          </span>
        </div>

        <form action={acceptJoinLink}>
          <button
            type="submit"
            className="w-full bg-white text-black text-sm font-medium py-2 rounded-lg hover:bg-white/90 transition-colors"
          >
            Join Workspace
          </button>
        </form>
      </div>
    </div>
  );
}

function ErrorCard({ message }: { message: string }) {
  return (
    <div className="min-h-screen bg-[#1e1e1e] flex items-center justify-center">
      <div className="bg-[#252525] border border-white/10 rounded-2xl p-8 w-full max-w-sm text-center">
        <p className="text-sm text-white/60">{message}</p>
      </div>
    </div>
  );
}
