"use client";

import { useState, useMemo } from "react";

/** Canonical catalog aligned with extension BranchNameResolver and spec default v1 */
const PRESETS: Record<string, string> = {
  codevision_default: "cv/{feature}/erd-{erd-id}/v1",
  team_dev: "{engineer}/{feature}-{type}",
  git_flow_feature: "feature/{ticket}-{feature}",
  github_flow: "{feature}/{ticket}",
  ticket_first: "{ticket}/{feature}-{type}",
  type_first: "{type}/{feature}-{erd-id}",
  date_scoped: "cv/{date}/{feature}-{erd-id}",
};

const PRESET_LABELS: Record<string, string> = {
  codevision_default: "CodeVision default",
  team_dev: "Team / dev",
  git_flow_feature: "Git flow feature",
  github_flow: "GitHub flow",
  ticket_first: "Ticket first",
  type_first: "Type first",
  date_scoped: "Date scoped",
};

const TOKEN_BADGES = ["{engineer}", "{feature}", "{erd-id}", "{spec-id}", "{ticket}", "{type}", "{date}"];

const SAMPLE_CONTEXT: Record<string, string> = {
  engineer: "dev1",
  feature: "auth",
  "erd-id": "erd-1",
  "spec-id": "spec-1",
  ticket: "T-123",
  type: "feat",
  date: new Date().toISOString().slice(0, 10).replace(/-/g, ""),
};

function resolvePreview(template: string): string {
  let out = template;
  for (const [key, value] of Object.entries(SAMPLE_CONTEXT)) {
    out = out.replace(new RegExp(`\\{${key.replace(/-/g, "\\-")}\\}`, "g"), value);
  }
  return out
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9/_.-]/g, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "") || "(preview)";
}

interface GitSettingsFormProps {
  defaultBranchTemplate: string;
  defaultPresetName: string | null;
  defaultEnforcePattern: boolean;
}

export function GitSettingsForm({
  defaultBranchTemplate,
  defaultPresetName,
  defaultEnforcePattern,
}: GitSettingsFormProps) {
  const [template, setTemplate] = useState(defaultBranchTemplate);
  const [preset, setPreset] = useState(defaultPresetName ?? "codevision_default");
  const [enforcePattern, setEnforcePattern] = useState(defaultEnforcePattern);

  const preview = useMemo(() => resolvePreview(template), [template]);

  function handlePresetChange(e: React.ChangeEvent<HTMLSelectElement>) {
    const value = e.target.value;
    setPreset(value);
    if (PRESETS[value]) setTemplate(PRESETS[value]);
  }

  return (
    <div className="flex flex-col gap-5 max-w-md">
      <div className="flex flex-col gap-1.5">
        <label className="text-xs text-white/60">Preset</label>
        <select
          name="preset"
          value={preset}
          onChange={handlePresetChange}
          className="bg-white/5 border border-white/10 rounded-lg text-sm text-white px-3 py-2 outline-none focus:border-white/30"
        >
          {Object.entries(PRESET_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-col gap-1.5">
        <label className="text-xs text-white/60">Branch template</label>
        <input
          type="text"
          name="branchTemplate"
          value={template}
          onChange={(e) => setTemplate(e.target.value)}
          className="bg-white/5 border border-white/10 rounded-lg text-sm text-white px-3 py-2 outline-none focus:border-white/30 placeholder:text-white/20"
          placeholder="e.g. cv/{feature}/erd-{erd-id}/v{date}"
        />
        <div className="flex flex-wrap gap-1.5 mt-1">
          {TOKEN_BADGES.map((token) => (
            <span
              key={token}
              className="text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-white/60 border border-white/10"
            >
              {token}
            </span>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <label className="text-xs text-white/60">Live preview</label>
        <input
          type="text"
          readOnly
          value={preview}
          className="bg-white/5 border border-white/10 rounded-lg text-sm text-white/60 px-3 py-2 outline-none cursor-default"
        />
      </div>

      <div className="flex items-center gap-2">
        <input
          type="checkbox"
          name="enforcePattern"
          id="enforcePattern"
          checked={enforcePattern}
          onChange={(e) => setEnforcePattern(e.target.checked)}
          className="rounded border-white/20 bg-white/5 text-white focus:ring-white/30"
        />
        <label htmlFor="enforcePattern" className="text-xs text-white/60">
          Enforce pattern (reject branch names that don’t match the template)
        </label>
      </div>

      <div>
        <button
          type="submit"
          className="px-4 py-2 bg-white text-black text-sm font-medium rounded-lg hover:bg-white/90 transition-colors"
        >
          Save
        </button>
      </div>
    </div>
  );
}
