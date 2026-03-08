"use client";

import { useCallback, useState } from "react";
import ReactMarkdown from "react-markdown";
import type { ConstitutionSchema } from "@/lib/types";

const CONSTITUTION_SECTIONS: {
  key: keyof ConstitutionSchema;
  label: string;
  hint: string;
}[] = [
  { key: "architectural", label: "Architectural", hint: "High-level architecture and stack decisions." },
  { key: "security", label: "Security", hint: "Auth, permissions, and security constraints." },
  { key: "design_system", label: "Design System", hint: "UI/UX and component guidelines." },
  { key: "testing", label: "Testing", hint: "Testing strategy and coverage expectations." },
  { key: "immutability", label: "Immutability", hint: "Data and state immutability rules." },
];

type ConstitutionKey = keyof ConstitutionSchema;
type AiChatSection = "brief" | ConstitutionKey | null;

function normalizeConstitution(
  value: string | Partial<ConstitutionSchema> | undefined
): Partial<ConstitutionSchema> {
  if (value == null) return {};
  if (typeof value === "object") return value;
  if (typeof value === "string" && value.trim()) return { architectural: value };
  return {};
}

interface ContextClientProps {
  projectId: string;
  orgId: string;
  brief: string;
  constitution: string | Partial<ConstitutionSchema>;
  techStack: string[];
}

export function ContextClient({
  projectId,
  brief: initialBrief,
  constitution: initialConstitution,
  techStack: initialTechStack,
}: ContextClientProps) {
  const [brief, setBrief] = useState(initialBrief);
  const [constitution, setConstitution] = useState<Partial<ConstitutionSchema>>(
    () => normalizeConstitution(initialConstitution)
  );
  const [techStack, setTechStack] = useState<string[]>(initialTechStack);
  const [editingBrief, setEditingBrief] = useState(false);
  const [editingConstitutionKey, setEditingConstitutionKey] = useState<ConstitutionKey | null>(null);
  const [aiChatSection, setAiChatSection] = useState<AiChatSection>(null);
  const [aiInput, setAiInput] = useState("");
  const [aiStreaming, setAiStreaming] = useState(false);
  const [aiProposed, setAiProposed] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [acceptError, setAcceptError] = useState<string | null>(null);

  const handleSave = useCallback(async () => {
    setSaving(true);
    setSaved(false);
    try {
      const res = await fetch(`/api/projects/${projectId}/context`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          brief: brief || undefined,
          constitution: Object.keys(constitution).length ? constitution : undefined,
          tech_stack: techStack,
        }),
      });
      if (!res.ok) throw new Error("Save failed");
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } finally {
      setSaving(false);
    }
  }, [projectId, brief, constitution, techStack]);

  const runAiEdit = useCallback(
    async (section: "brief" | "constitution", constitutionKey?: ConstitutionKey) => {
      const currentContent =
        section === "brief"
          ? brief
          : constitutionKey
            ? (constitution[constitutionKey] ?? "")
            : "";
      if (!aiInput.trim()) return;
      setAiStreaming(true);
      setAiProposed(null);
      try {
        const res = await fetch(`/api/projects/${projectId}/context/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            section,
            constitutionKey: constitutionKey ?? undefined,
            currentContent,
            userMessage: aiInput.trim(),
            history: [],
          }),
        });
        if (!res.ok) throw new Error("Request failed");
        const reader = res.body?.getReader();
        const decoder = new TextDecoder();
        let full = "";
        let sseBuffer = "";
        if (!reader) return;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          sseBuffer += decoder.decode(value, { stream: true });
          const lines = sseBuffer.split("\n");
          sseBuffer = lines.pop() ?? "";
          for (const line of lines) {
            if (!line.startsWith("data: ")) continue;
            try {
              const obj = JSON.parse(line.slice(6).trim());
              if (obj.type === "text_chunk" && obj.token) full += obj.token;
              if (obj.type === "text" && obj.token) full += obj.token;
              if (obj.type === "complete" && obj.message) {
                full = obj.message;
                setAiProposed(full);
              }
            } catch {
              // skip
            }
          }
        }
        if (full && !full.includes("complete")) setAiProposed(full);
      } finally {
        setAiStreaming(false);
      }
    },
    [projectId, brief, constitution, aiInput],
  );

  const acceptProposed = useCallback(async () => {
    if (aiProposed === null || !aiChatSection) return;
    setAcceptError(null);
    setSaving(true);
    try {
      if (aiChatSection === "brief") {
        const res = await fetch(`/api/projects/${projectId}/context`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ brief: aiProposed }),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          setAcceptError((err as { error?: string })?.error ?? "Save failed");
          return;
        }
        setBrief(aiProposed);
      } else {
        const res = await fetch(`/api/projects/${projectId}/context`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            constitution: { ...constitution, [aiChatSection]: aiProposed },
          }),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          setAcceptError((err as { error?: string })?.error ?? "Save failed");
          return;
        }
        setConstitution((c) => ({ ...c, [aiChatSection]: aiProposed }));
      }
      setAiProposed(null);
      setAiChatSection(null);
      setAiInput("");
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } finally {
      setSaving(false);
    }
  }, [projectId, aiChatSection, aiProposed, constitution]);

  const discardProposed = useCallback(() => {
    setAiProposed(null);
    setAiChatSection(null);
    setAiInput("");
  }, []);

  const addTechTag = (tag: string) => {
    const t = tag.trim();
    if (t && !techStack.includes(t)) setTechStack((prev) => [...prev, t]);
  };

  const removeTechTag = (index: number) => {
    setTechStack((prev) => prev.filter((_, i) => i !== index));
  };

  return (
    <div className="flex flex-col h-screen bg-[#1e1e1e] overflow-auto">
      <div className="max-w-3xl mx-auto w-full p-6 space-y-8">
        <div className="flex items-center justify-between">
          <h1 className="text-xl font-semibold text-white">Project Context</h1>
          <div className="flex items-center gap-2">
            {saved && (
              <span className="text-sm text-green-400">Saved</span>
            )}
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="px-4 py-2 bg-white text-black text-sm font-medium rounded-lg hover:bg-white/90 disabled:opacity-50"
            >
              {saving ? "Saving…" : "Save"}
            </button>
          </div>
        </div>

        <section className="bg-[#252525] border border-white/10 rounded-xl p-6">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-medium text-white">Project Brief</h2>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setAiChatSection("brief");
                  setAiProposed(null);
                  setAcceptError(null);
                }}
                className="text-xs px-2 py-1 rounded bg-white/10 text-white/80 hover:bg-white/20"
              >
                Edit with AI
              </button>
              <button
                type="button"
                onClick={() => setEditingBrief((e) => !e)}
                className="text-xs px-2 py-1 rounded bg-white/10 text-white/80 hover:bg-white/20"
              >
                {editingBrief ? "Preview" : "Edit directly"}
              </button>
            </div>
          </div>
          {editingBrief ? (
            <textarea
              value={brief}
              onChange={(e) => setBrief(e.target.value)}
              className="w-full min-h-[120px] bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-white/30"
            />
          ) : (
            <div className="text-sm text-white/80 prose prose-invert max-w-none">
              <ReactMarkdown>{brief || "(empty)"}</ReactMarkdown>
            </div>
          )}
        </section>

        <section className="bg-[#252525] border border-white/10 rounded-xl p-6">
          <h2 className="text-sm font-medium text-white mb-3">
            Project Constitution
          </h2>
          <div className="space-y-4">
            {CONSTITUTION_SECTIONS.map(({ key, label, hint }) => (
              <div key={key}>
                <p className="text-xs uppercase tracking-wider text-white/50">
                  {label}
                </p>
                <p className="text-xs text-white/40 mb-1">{hint}</p>
                <textarea
                  value={constitution[key] ?? ""}
                  onChange={(e) =>
                    setConstitution((c) => ({ ...c, [key]: e.target.value }))
                  }
                  className="w-full min-h-[80px] bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-white/30"
                  placeholder={`${label}…`}
                />
                <button
                  type="button"
                  onClick={() => {
                    setAiChatSection(key);
                    setAiProposed(null);
                    setAcceptError(null);
                  }}
                  className="mt-1 text-xs px-2 py-1 rounded bg-white/10 text-white/80 hover:bg-white/20"
                >
                  Edit with AI
                </button>
              </div>
            ))}
          </div>
        </section>

        <section className="bg-[#252525] border border-white/10 rounded-xl p-6">
          <h2 className="text-sm font-medium text-white mb-3">Tech Stack</h2>
          <div className="flex flex-wrap gap-2">
            {techStack.map((tag, i) => (
              <span
                key={`${tag}-${i}`}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-white/10 text-white/80 text-sm"
              >
                {tag}
                <button
                  type="button"
                  onClick={() => removeTechTag(i)}
                  className="text-white/60 hover:text-white leading-none"
                  aria-label="Remove"
                >
                  ×
                </button>
              </span>
            ))}
            <AddTechTag onAdd={addTechTag} />
          </div>
        </section>

        {aiChatSection && (
          <div className="bg-[#252525] border border-white/10 rounded-xl p-6">
            <h3 className="text-sm font-medium text-white mb-2">
              Edit {aiChatSection === "brief" ? "brief" : aiChatSection} with AI
            </h3>
            <textarea
              value={aiInput}
              onChange={(e) => setAiInput(e.target.value)}
              placeholder="e.g. Add a line about accessibility"
              className="w-full min-h-[80px] bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm text-white placeholder:text-white/40 focus:outline-none focus:border-white/30 mb-2"
              disabled={aiStreaming}
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() =>
                  runAiEdit(
                    aiChatSection === "brief" ? "brief" : "constitution",
                    aiChatSection === "brief" ? undefined : aiChatSection,
                  )
                }
                disabled={aiStreaming || !aiInput.trim()}
                className="px-3 py-1.5 bg-white text-black text-sm rounded-lg hover:bg-white/90 disabled:opacity-50"
              >
                {aiStreaming ? "Applying…" : "Apply"}
              </button>
              {aiProposed !== null && (
                <>
                  <button
                    type="button"
                    onClick={() => void acceptProposed()}
                    disabled={saving}
                    className="px-3 py-1.5 bg-green-600 text-white text-sm rounded-lg hover:bg-green-500 disabled:opacity-50"
                  >
                    {saving ? "Saving…" : "Accept"}
                  </button>
                  <button
                    type="button"
                    onClick={discardProposed}
                    className="px-3 py-1.5 bg-white/10 text-white text-sm rounded-lg hover:bg-white/20"
                  >
                    Discard
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  setAiChatSection(null);
                  setAiInput("");
                  setAiProposed(null);
                  setAcceptError(null);
                }}
                className="px-3 py-1.5 text-white/60 text-sm hover:text-white"
              >
                Close
              </button>
            </div>
            {acceptError && (
              <p className="mt-2 text-sm text-red-400">{acceptError}</p>
            )}
            {aiProposed !== null && (
              <div className="mt-4 p-3 bg-white/5 rounded-lg">
                <p className="text-xs text-white/50 mb-1">Proposed:</p>
                <pre className="whitespace-pre-wrap text-sm text-white/80 font-sans">
                  {aiProposed}
                </pre>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function AddTechTag({
  onAdd,
}: {
  onAdd: (tag: string) => void;
}) {
  const [show, setShow] = useState(false);
  const [value, setValue] = useState("");
  const submit = () => {
    if (value.trim()) {
      onAdd(value.trim());
      setValue("");
      setShow(false);
    }
  };
  if (!show) {
    return (
      <button
        type="button"
        onClick={() => setShow(true)}
        className="px-2 py-1 rounded-full border border-dashed border-white/30 text-white/50 text-sm hover:border-white/50 hover:text-white/70"
      >
        + Add
      </button>
    );
  }
  return (
    <span className="inline-flex items-center gap-1">
      <input
        type="text"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") submit();
          if (e.key === "Escape") setShow(false);
        }}
        placeholder="e.g. React"
        className="w-24 px-2 py-1 rounded bg-white/5 border border-white/10 text-sm text-white placeholder:text-white/40 focus:outline-none"
        autoFocus
      />
      <button
        type="button"
        onClick={submit}
        className="text-white/70 hover:text-white text-sm"
      >
        Add
      </button>
    </span>
  );
}
