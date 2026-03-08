"use client";

import { useState } from "react";

const inputClass =
  "bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm text-white placeholder:text-white/30 focus:outline-none focus:border-white/30";

export function InviteForm({ orgId }: { orgId: string }) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"pm" | "engineer" | "admin">("pm");
  const [status, setStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setStatus("loading");
    setErrorMsg(null);

    const res = await fetch("/api/team/invite", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, role, orgId }),
    });

    if (res.ok) {
      setStatus("success");
      setEmail("");
    } else {
      const data = (await res.json()) as { error?: string };
      setErrorMsg(data.error ?? "Failed to send invitation");
      setStatus("error");
    }
  }

  return (
    <div>
      <h3 className="text-sm font-medium text-white mb-3">Invite by Email</h3>
      <form onSubmit={handleSubmit} className="flex gap-2 items-end flex-wrap">
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
          placeholder="colleague@example.com"
          className={`${inputClass} flex-1 min-w-[180px]`}
        />
        <select
          value={role}
          onChange={(e) => setRole(e.target.value as "pm" | "engineer" | "admin")}
          className={`${inputClass} w-32`}
        >
          <option value="pm">PM</option>
          <option value="engineer">Engineer</option>
          <option value="admin">Admin</option>
        </select>
        <button
          type="submit"
          disabled={status === "loading"}
          className="px-4 py-2 bg-white text-black text-sm font-medium rounded-lg hover:bg-white/90 transition-colors disabled:opacity-50"
        >
          {status === "loading" ? "Sending…" : "Send Invite"}
        </button>
      </form>
      {status === "success" && (
        <p className="mt-2 text-xs text-green-400">Invitation sent successfully.</p>
      )}
      {status === "error" && errorMsg && (
        <p className="mt-2 text-xs text-red-400">{errorMsg}</p>
      )}
    </div>
  );
}
