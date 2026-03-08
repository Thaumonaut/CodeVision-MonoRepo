"use client";

import { useState } from "react";
import { createBrowserClient } from "@/lib/supabase/browser";

const inputClass =
  "w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm text-white placeholder:text-white/30 focus:outline-none focus:border-white/30";

export function PasswordChangeForm() {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [status, setStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErrorMsg(null);

    if (newPassword !== confirmPassword) {
      setErrorMsg("New passwords do not match.");
      return;
    }

    setStatus("loading");
    const supabase = createBrowserClient();

    // Verify current password first
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user?.email) {
      setErrorMsg("Could not retrieve user information.");
      setStatus("error");
      return;
    }

    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: userData.user.email,
      password: currentPassword,
    });

    if (signInError) {
      setErrorMsg("Current password is incorrect.");
      setStatus("error");
      return;
    }

    const { error: updateError } = await supabase.auth.updateUser({
      password: newPassword,
    });

    if (updateError) {
      setErrorMsg(updateError.message);
      setStatus("error");
      return;
    }

    setStatus("success");
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
  }

  return (
    <div>
      <h3 className="text-sm font-medium text-white mb-3">Change Password</h3>
      <form onSubmit={handleSubmit} className="flex flex-col gap-3 max-w-sm">
        <div className="flex flex-col gap-1">
          <label className="text-xs text-white/50">Current Password</label>
          <input
            type="password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            required
            autoComplete="current-password"
            placeholder="••••••••"
            className={inputClass}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label className="text-xs text-white/50">New Password</label>
          <input
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            required
            autoComplete="new-password"
            placeholder="••••••••"
            className={inputClass}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label className="text-xs text-white/50">Confirm New Password</label>
          <input
            type="password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            required
            autoComplete="new-password"
            placeholder="••••••••"
            className={inputClass}
          />
        </div>
        {errorMsg && <p className="text-xs text-red-400">{errorMsg}</p>}
        {status === "success" && (
          <p className="text-xs text-green-400">Password updated successfully.</p>
        )}
        <button
          type="submit"
          disabled={status === "loading"}
          className="w-fit px-4 py-2 bg-white text-black text-sm font-medium rounded-lg hover:bg-white/90 transition-colors disabled:opacity-50"
        >
          {status === "loading" ? "Updating…" : "Update Password"}
        </button>
      </form>
    </div>
  );
}
