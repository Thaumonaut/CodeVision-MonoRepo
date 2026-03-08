import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getUser } from "@/lib/auth/index";
import { createServerClient } from "@/lib/supabase/server";
import { PasswordChangeForm } from "./PasswordChangeForm";
import { SignOutButton } from "./SignOutButton";
import { DeleteAccountButton } from "./DeleteAccountButton";

const inputClass =
  "w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm text-white placeholder:text-white/30 focus:outline-none focus:border-white/30";

export default async function AccountSettingsPage() {
  const user = await getUser();
  if (!user) redirect("/login");

  const displayName =
    (user.user_metadata?.display_name as string | undefined) ?? "";
  const isEmailProvider = user.app_metadata?.provider === "email";

  async function updateDisplayName(formData: FormData) {
    "use server";
    const name = (formData.get("displayName") as string | null)?.trim();
    if (!name) return;
    const client = createServerClient();
    await client.auth.updateUser({ data: { display_name: name } });
    revalidatePath("/settings/account");
  }

  return (
    <div className="flex flex-col gap-10">
      <section>
        <h2 className="text-sm font-medium text-white mb-1">Display Name</h2>
        <p className="text-xs text-white/40 mb-4">
          This is how your name appears to teammates.
        </p>
        <form action={updateDisplayName} className="flex gap-2 max-w-sm">
          <input
            name="displayName"
            type="text"
            defaultValue={displayName}
            required
            placeholder="Your Name"
            className={inputClass}
          />
          <button
            type="submit"
            className="px-4 py-2 bg-white text-black text-sm font-medium rounded-lg hover:bg-white/90 transition-colors whitespace-nowrap"
          >
            Save
          </button>
        </form>
      </section>

      <section className="border-t border-white/10 pt-8">
        <h2 className="text-sm font-medium text-white mb-1">Email</h2>
        <p className="text-sm text-white/40">{user.email}</p>
      </section>

      {isEmailProvider && (
        <section className="border-t border-white/10 pt-8">
          <PasswordChangeForm />
        </section>
      )}

      <section className="border-t border-white/10 pt-8">
        <h2 className="text-sm font-medium text-white mb-3">Sign Out</h2>
        <SignOutButton />
      </section>

      <section className="border-t border-white/10 pt-8">
        <h2 className="text-sm font-medium text-white mb-1">Delete Account</h2>
        <p className="text-xs text-white/40 mb-4">
          Permanently remove your account and all associated data.
        </p>
        <DeleteAccountButton />
      </section>
    </div>
  );
}
