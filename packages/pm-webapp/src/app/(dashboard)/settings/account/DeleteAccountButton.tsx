"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function DeleteAccountButton() {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleDelete() {
    setLoading(true);
    setError(null);

    const res = await fetch("/api/team/delete-account", { method: "DELETE" });

    if (res.ok) {
      router.push("/login");
    } else {
      const data = (await res.json()) as { error?: string };
      setError(data.error ?? "Failed to delete account.");
      setLoading(false);
    }
  }

  if (!confirming) {
    return (
      <button
        type="button"
        onClick={() => setConfirming(true)}
        className="px-4 py-2 text-sm text-red-400/70 border border-red-400/20 rounded-lg hover:text-red-400 hover:border-red-400/40 transition-colors"
      >
        Delete Account
      </button>
    );
  }

  return (
    <div className="flex flex-col gap-3 max-w-sm">
      <p className="text-sm text-white/70">
        This will permanently delete your account and cannot be undone. Are you sure?
      </p>
      {error && <p className="text-xs text-red-400">{error}</p>}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={handleDelete}
          disabled={loading}
          className="px-4 py-2 bg-red-500/20 border border-red-500/30 text-red-400 text-sm rounded-lg hover:bg-red-500/30 transition-colors disabled:opacity-50"
        >
          {loading ? "Deleting…" : "Yes, Delete My Account"}
        </button>
        <button
          type="button"
          onClick={() => setConfirming(false)}
          disabled={loading}
          className="px-4 py-2 text-sm text-white/50 hover:text-white/70 transition-colors"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
