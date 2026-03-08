"use client";

import { useState } from "react";

const inputClass =
  "bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm text-white placeholder:text-white/30 focus:outline-none focus:border-white/30";

export function JoinLinkSection({
  orgId,
  initialUrl,
}: {
  orgId: string;
  initialUrl: string | null;
}) {
  const [url, setUrl] = useState<string | null>(initialUrl);
  const [role, setRole] = useState<"pm" | "engineer" | "admin">("pm");
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  async function handleRegenerate() {
    setLoading(true);
    const res = await fetch("/api/team/join-link", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orgId, defaultRole: role }),
    });
    if (res.ok) {
      const data = (await res.json()) as { url?: string };
      setUrl(data.url ?? null);
    }
    setLoading(false);
  }

  async function handleDisable() {
    setLoading(true);
    const res = await fetch("/api/team/join-link", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orgId }),
    });
    if (res.ok) {
      setUrl(null);
    }
    setLoading(false);
  }

  async function handleCopy() {
    if (!url) return;
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div>
      <h3 className="text-sm font-medium text-white mb-3">Join Link</h3>

      {url ? (
        <div className="flex flex-col gap-2">
          <div className="font-mono text-xs text-white/60 bg-white/5 border border-white/10 rounded-lg px-3 py-2 break-all">
            {url}
          </div>
          <div className="flex gap-2 flex-wrap">
            <button
              type="button"
              onClick={handleCopy}
              disabled={loading}
              className="px-3 py-1.5 text-xs bg-white/10 text-white rounded-lg hover:bg-white/20 transition-colors"
            >
              {copied ? "Copied!" : "Copy"}
            </button>
            <button
              type="button"
              onClick={handleDisable}
              disabled={loading}
              className="px-3 py-1.5 text-xs bg-white/5 text-white/50 border border-white/10 rounded-lg hover:text-white/70 transition-colors"
            >
              {loading ? "…" : "Disable"}
            </button>
          </div>
        </div>
      ) : (
        <p className="text-xs text-white/40 mb-3">No active join link.</p>
      )}

      <div className="mt-3 flex gap-2 items-center flex-wrap">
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
          type="button"
          onClick={handleRegenerate}
          disabled={loading}
          className="px-4 py-2 bg-white text-black text-sm font-medium rounded-lg hover:bg-white/90 transition-colors disabled:opacity-50"
        >
          {loading ? "Generating…" : url ? "Regenerate Link" : "Generate Link"}
        </button>
      </div>
    </div>
  );
}
