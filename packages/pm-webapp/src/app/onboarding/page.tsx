import { redirect } from "next/navigation";
import { getUser, getUserOrgs } from "@/lib/auth/index";
import { CreateWorkspaceForm } from "./CreateWorkspaceForm";

export const dynamic = "force-dynamic";

export default async function OnboardingPage() {
  const user = await getUser();
  if (!user) {
    redirect("/login");
  }

  const orgs = await getUserOrgs();
  if (orgs.length > 0) {
    redirect("/");
  }

  return (
    <div className="min-h-screen bg-[#1e1e1e] flex items-center justify-center">
      <div className="bg-[#252525] border border-white/10 rounded-2xl p-8 w-full max-w-sm">
        <div className="mb-6">
          <h1 className="text-lg font-semibold text-white mb-1">Set up your workspace</h1>
          <p className="text-sm text-white/40">Give your team a name to get started.</p>
        </div>

        <CreateWorkspaceForm userId={user.id} />
      </div>
    </div>
  );
}
