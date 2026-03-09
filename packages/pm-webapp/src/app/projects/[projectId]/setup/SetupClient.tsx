"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { ConstitutionSchema, QuestionCardEvent } from "@/lib/types";
import { QuestionCard } from "@/components/editor/QuestionCard";

const SETUP_OPENER =
  "What problem does this project solve, and who is it for? (One or two sentences.)";

const CONSTITUTION_KEYS: (keyof ConstitutionSchema)[] = [
  "architectural",
  "security",
  "design_system",
  "testing",
  "immutability",
];

function normalizeConstitution(
  value: string | Partial<ConstitutionSchema> | undefined
): Partial<ConstitutionSchema> {
  if (value == null) return {};
  if (typeof value === "object") return value;
  if (typeof value === "string" && value.trim()) {
    return { architectural: value };
  }
  return {};
}

interface SetupClientProps {
  projectId: string;
  orgId: string;
  initialDescription?: string;
  initialBrief?: string;
  initialConstitution?: string | Partial<ConstitutionSchema>;
  initialTechStack?: string[];
}

export function SetupClient({
  projectId,
  orgId,
  initialDescription,
  initialBrief = "",
  initialConstitution,
  initialTechStack = [],
}: SetupClientProps) {
  const router = useRouter();
  const [messages, setMessages] = useState<
    Array<{ role: "user" | "assistant"; content: string }>
  >([]);
  const [brief, setBrief] = useState(initialBrief);
  const [constitution, setConstitution] = useState<Partial<ConstitutionSchema>>(
    () => normalizeConstitution(initialConstitution)
  );
  const [techStack, setTechStack] = useState<string[]>(initialTechStack);
  const [input, setInput] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [isFinishing, setIsFinishing] = useState(false);
  const [activeQuestionCard, setActiveQuestionCard] =
    useState<QuestionCardEvent | null>(null);
  const [completedSteps, setCompletedSteps] = useState<
    Array<{ step: number; label: string }>
  >([]);
  const openerSent = useRef(false);

  const parseContextUpdate = useCallback((text: string) => {
    const marker = "[CONTEXT_UPDATE]";
    const idx = text.indexOf(marker);
    if (idx === -1) return;
    const rest = text.slice(idx + marker.length).trim();
    const lineEnd = rest.indexOf("\n");
    const jsonStr = lineEnd === -1 ? rest : rest.slice(0, lineEnd).trim();
    try {
      const data = JSON.parse(jsonStr) as {
        brief?: string;
        constitution?: string | Partial<ConstitutionSchema>;
        tech_stack?: string[];
      };
      if (typeof data.brief === "string" && data.brief)
        setBrief((b) => data.brief || b);
      if (data.constitution != null) {
        if (typeof data.constitution === "string" && data.constitution) {
          setConstitution((c) => ({ ...c, architectural: data.constitution as string }));
        } else if (typeof data.constitution === "object") {
          setConstitution((c) => ({ ...c, ...(data.constitution as Record<string, string>) }));
        }
      }
      if (Array.isArray(data.tech_stack) && data.tech_stack.length > 0)
        setTechStack((t) => {
          const next = new Set(t);
          data.tech_stack!.forEach((s) => next.add(String(s).trim()));
          return [...next];
        });
    } catch {
      // ignore parse errors
    }
  }, []);

  const sendMessage = useCallback(
    async (userContent: string, history: Array<{ role: string; content: string }>) => {
      setMessages((m) => [...m, { role: "user", content: userContent }]);
      setMessages((m) => [...m, { role: "assistant", content: "" }]);
      setActiveQuestionCard(null);
      setIsStreaming(true);
      let streamed = "";
      try {
        const res = await fetch(`/api/projects/${projectId}/context/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            section: "setup",
            userMessage: userContent,
            history,
          }),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          setMessages((m) => {
            const next = [...m];
            next[next.length - 1] = {
              role: "assistant",
              content: (err as { error?: string })?.error ?? `Request failed (${res.status})`,
            };
            return next;
          });
          return;
        }
        const reader = res.body?.getReader();
        const decoder = new TextDecoder();
        if (!reader) return;
        let sseBuffer = "";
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
              if (obj.type === "text_chunk" && obj.token) {
                streamed += obj.token;
                setMessages((m) => {
                  const next = [...m];
                  next[next.length - 1] = {
                    role: "assistant",
                    content: streamed,
                  };
                  return next;
                });
              }
              if (obj.type === "text" && obj.token) {
                streamed += obj.token;
                setMessages((m) => {
                  const next = [...m];
                  next[next.length - 1] = {
                    role: "assistant",
                    content: streamed,
                  };
                  return next;
                });
              }
              if (obj.type === "step_transition" && typeof obj.step === "number") {
                setCompletedSteps((prev) => {
                  if (prev.some((s) => s.step === obj.step)) return prev;
                  return [
                    ...prev,
                    { step: obj.step, label: obj.label ?? "" },
                  ];
                });
              }
              if (obj.type === "question_card") {
                setActiveQuestionCard({
                  type: "question_card",
                  questionId: obj.questionId,
                  question: obj.question,
                  step: obj.step ?? 1,
                  totalSteps: obj.totalSteps ?? 6,
                  extensionStepsRemaining: obj.extensionStepsRemaining ?? 0,
                  section: obj.section ?? "setup",
                  options: obj.options,
                  allowFreeText: obj.allowFreeText ?? true,
                });
              }
              if (obj.type === "complete" && obj.message != null) {
                streamed = obj.message;
                parseContextUpdate(obj.message);
                if (obj.constitution_updates && typeof obj.constitution_updates === "object") {
                  setConstitution((c) => ({ ...c, ...obj.constitution_updates }));
                }
                if (typeof obj.brief_update === "string" && obj.brief_update) {
                  setBrief((b) => obj.brief_update || b);
                }
                if (Array.isArray(obj.tech_stack) && obj.tech_stack.length > 0) {
                  setTechStack((t) => {
                    const next = new Set(t);
                    obj.tech_stack.forEach((s: string) => next.add(String(s).trim()));
                    return [...next];
                  });
                }
                setMessages((m) => {
                  const next = [...m];
                  next[next.length - 1] = { role: "assistant", content: obj.message };
                  return next;
                });
              }
              if (obj.type === "error") {
                setMessages((m) => {
                  const next = [...m];
                  next[next.length - 1] = {
                    role: "assistant",
                    content: obj.message ?? "Error",
                  };
                  return next;
                });
              }
            } catch {
              // skip malformed line
            }
          }
        }
      } finally {
        setIsStreaming(false);
      }
    },
    [projectId, parseContextUpdate],
  );

  useEffect(() => {
    if (openerSent.current) return;
    openerSent.current = true;
    const hasPartialState =
      (typeof initialBrief === 'string' && initialBrief.trim().length > 0) ||
      (Array.isArray(initialTechStack) && initialTechStack.length > 0) ||
      (initialConstitution != null &&
        typeof initialConstitution === 'object' &&
        Object.values(initialConstitution).some(
          (v) => typeof v === 'string' && v.trim().length > 0,
        ));
    let firstMessage: string;
    if (hasPartialState) {
      firstMessage = `I'm returning to continue setting up this project. Here's what we have so far — Project Brief: "${initialBrief || '(none yet)'}". Tech Stack: ${initialTechStack?.join(', ') || '(none yet)'}. Please continue from where we left off.`;
    } else {
      firstMessage = initialDescription?.trim()
        ? `Our project: ${initialDescription}. ${SETUP_OPENER}`
        : SETUP_OPENER;
    }
    sendMessage(firstMessage, []);
  }, []);

  const handleSend = () => {
    const trimmed = input.trim();
    if (!trimmed || isStreaming) return;
    setInput("");
    const history = messages.map((m) => ({ role: m.role, content: m.content }));
    sendMessage(trimmed, history);
  };

  const handleAnswerChip = useCallback(
    (value: string) => {
      const history = messages.map((m) => ({ role: m.role, content: m.content }));
      sendMessage(value, history);
    },
    [messages, sendMessage],
  );

  const handleFinish = async () => {
    setIsFinishing(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/context`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          brief: brief || undefined,
          constitution: Object.keys(constitution).length ? constitution : undefined,
          tech_stack: techStack.length ? techStack : undefined,
        }),
      });
      if (!res.ok) throw new Error("Save failed");
      router.push(`/projects/${projectId}`);
    } catch {
      setIsFinishing(false);
    }
  };

  const constitutionPreview = CONSTITUTION_KEYS.some(
    (k) => constitution[k]?.trim()
  )
    ? CONSTITUTION_KEYS.map(
        (k) => constitution[k]?.trim() && `${k}: ${(constitution[k] ?? "").slice(0, 80)}${(constitution[k] ?? "").length > 80 ? "…" : ""}`
      )
        .filter(Boolean)
        .join("\n\n")
    : "(empty)";

  return (
    <div className="flex h-screen bg-[#1e1e1e]">
      <div className="w-1/2 border-r border-white/10 flex flex-col">
        <div className="flex-1 overflow-auto p-4 space-y-3">
          {messages.map((m, i) => (
            <div
              key={i}
              className={
                m.role === "user"
                  ? "text-right text-white/90 text-sm"
                  : "text-white/80 text-sm whitespace-pre-wrap"
              }
            >
              {m.content || (m.role === "assistant" && isStreaming ? "…" : "")}
            </div>
          ))}
          {completedSteps
            .slice()
            .sort((a, b) => a.step - b.step)
            .map((s) => (
              <div
                key={s.step}
                className="bg-[#1a2a1a] border border-[#2a4a2a] rounded-xl p-4"
              >
                <span className="text-green-400/90 text-sm font-medium">
                  ✓ {s.label || `Step ${s.step} complete`}
                </span>
              </div>
            ))}
          {activeQuestionCard && (
            <div className="pt-2">
              <QuestionCard
                {...activeQuestionCard}
                onAnswer={handleAnswerChip}
                isStreaming={isStreaming}
              />
            </div>
          )}
        </div>
        <div className="p-4 border-t border-white/10 flex gap-2">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
            placeholder="Type your answer…"
            className="flex-1 min-h-[80px] bg-[#252525] border border-white/10 rounded-lg px-3 py-2 text-sm text-white placeholder:text-white/40 focus:outline-none focus:border-white/30 resize-none"
            disabled={isStreaming}
          />
          <button
            type="button"
            onClick={handleSend}
            disabled={isStreaming || !input.trim()}
            className="px-4 py-2 bg-white text-black text-sm font-medium rounded-lg hover:bg-white/90 disabled:opacity-50"
          >
            Send
          </button>
        </div>
      </div>
      <div className="w-1/2 flex flex-col gap-4 p-6 overflow-auto">
        <section className="bg-[#252525] border border-white/10 rounded-xl p-4">
          <h3 className="text-sm font-medium text-white mb-2">Project Brief</h3>
          <pre className="whitespace-pre-wrap text-sm text-white/80 font-sans">
            {brief || "(empty)"}
          </pre>
        </section>
        <section className="bg-[#252525] border border-white/10 rounded-xl p-4">
          <h3 className="text-sm font-medium text-white mb-2">
            Project Constitution
          </h3>
          <pre className="whitespace-pre-wrap text-sm text-white/80 font-sans">
            {constitutionPreview}
          </pre>
        </section>
        <section className="bg-[#252525] border border-white/10 rounded-xl p-4">
          <h3 className="text-sm font-medium text-white mb-2">Tech Stack</h3>
          <div className="flex flex-wrap gap-2">
            {techStack.map((t) => (
              <span
                key={t}
                className="px-2 py-1 rounded-full bg-white/10 text-white/80 text-xs"
              >
                {t}
              </span>
            ))}
            {techStack.length === 0 && (
              <span className="text-white/50 text-sm">(none yet)</span>
            )}
          </div>
        </section>
        <div className="flex gap-3 mt-4">
          <button
            type="button"
            onClick={handleFinish}
            disabled={isFinishing}
            className="px-4 py-2 bg-white text-black text-sm font-medium rounded-lg hover:bg-white/90 disabled:opacity-50"
          >
            {isFinishing ? "Saving…" : "Finish Setup"}
          </button>
          <button
            type="button"
            onClick={() => void handleFinish()}
            disabled={isFinishing}
            className="px-4 py-2 text-white/70 text-sm hover:text-white disabled:opacity-50"
          >
            Skip for now
          </button>
        </div>
      </div>
    </div>
  );
}
