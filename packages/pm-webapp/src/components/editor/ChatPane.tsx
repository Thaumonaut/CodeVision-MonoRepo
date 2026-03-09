'use client';

import { useEffect, useRef, useState } from 'react';
import { createBrowserClient } from '@/lib/supabase/browser';
import type { ChatMessage, ChecklistItem, DocumentPatch, QuestionCardEvent, QuestionCardOption } from '@/lib/types';
import { QuestionCard } from './QuestionCard';
import { QuarantineBanner } from './QuarantineBanner';

function validateQuestionCard(event: unknown): event is { questionId: string; question: string; step?: number; totalSteps?: number; extensionStepsRemaining?: number; section: string; options?: unknown[]; allowFreeText?: boolean } {
  if (!event || typeof event !== 'object') return false;
  const e = event as Record<string, unknown>;
  return typeof e.questionId === 'string' && typeof e.question === 'string' && typeof e.section === 'string';
}

function validateDocumentPatch(event: unknown): event is { patch_id: string; base_revision: number; seq: number; section: string; field?: string; value: string } {
  if (!event || typeof event !== 'object') return false;
  const e = event as Record<string, unknown>;
  return typeof e.patch_id === 'string' && typeof e.base_revision === 'number' && typeof e.seq === 'number' && typeof e.section === 'string' && typeof e.value === 'string';
}

function validateChecklistUpdate(event: unknown): event is { item: string; complete: boolean; label?: string } {
  if (!event || typeof event !== 'object') return false;
  const e = event as Record<string, unknown>;
  return typeof e.item === 'string' && typeof e.complete === 'boolean';
}

interface ChatPaneProps {
  documentId: string;
  documentType: 'chronicle' | 'prd';
  projectId: string;
  orgId: string;
  contentSnapshot: Record<string, string>;
  currentRevision: number;
  checklistItems: ChecklistItem[];
  linkedChronicleId?: string;
  mode?: string;
  reviewerComments?: string;
  readOnly?: boolean;
  wizardMode?: boolean;
  onWizardComplete?: () => void;
  onPatchesReceived: (patches: DocumentPatch[]) => void;
  onChecklistUpdates: (updates: ChecklistItem[]) => void;
}

export function ChatPane({
  documentId,
  documentType,
  projectId,
  orgId,
  contentSnapshot,
  currentRevision,
  checklistItems,
  linkedChronicleId,
  mode,
  reviewerComments,
  readOnly = false,
  wizardMode = false,
  onWizardComplete,
  onPatchesReceived,
  onChecklistUpdates,
}: ChatPaneProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [warmingModel, setWarmingModel] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [activeQuestionCard, setActiveQuestionCard] = useState<QuestionCardEvent | null>(null);
  const [quarantine, setQuarantine] = useState<{ reason: string } | null>(null);
  const [suppressedBubbleIndices, setSuppressedBubbleIndices] = useState<Set<number>>(new Set());
  const bottomRef = useRef<HTMLDivElement>(null);
  const firstChunkRef = useRef(false);
  const warmingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const questionBubbleIndexRef = useRef<number | null>(null);

  useEffect(() => {
    const supabase = createBrowserClient();

    async function loadSession() {
      if (documentType === 'prd' && linkedChronicleId) {
        const isContinuation =
          mode === 'continue' ||
          (typeof window !== 'undefined' && window.location.search.includes('mode=continue'));

        if (isContinuation) {
          const { data: chronicleSession } = await supabase
            .from('chat_sessions')
            .select('messages_json')
            .eq('document_id', linkedChronicleId)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();

          if (chronicleSession?.messages_json) {
            const chronicleMessages = chronicleSession.messages_json as ChatMessage[];
            const separator: ChatMessage = {
              role: 'assistant',
              content: "Chronicle approved. Ready to define what we're building?",
              timestamp: new Date().toISOString(),
            };
            setMessages([...chronicleMessages, separator]);
            return;
          }
        }
      }

      const { data: session } = await supabase
        .from('chat_sessions')
        .select('id, messages_json')
        .eq('document_id', documentId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (session) {
        setSessionId(session.id);
        const sessionMessages = (session.messages_json as ChatMessage[]) ?? [];
        if (reviewerComments) {
          const commentsMsg: ChatMessage = {
            role: 'assistant',
            content: `Your reviewer returned this document with the following comments:\n\n${reviewerComments}`,
            timestamp: new Date().toISOString(),
          };
          setMessages([commentsMsg, ...sessionMessages]);
        } else {
          setMessages(sessionMessages);
        }
      } else if (reviewerComments) {
        const commentsMsg: ChatMessage = {
          role: 'assistant',
          content: `Your reviewer returned this document with the following comments:\n\n${reviewerComments}`,
          timestamp: new Date().toISOString(),
        };
        setMessages([commentsMsg]);
      }
    }

    loadSession();
  }, [documentId, documentType, linkedChronicleId, mode, reviewerComments]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  async function sendMessage(userMessage: string) {
    if (!userMessage.trim() || isStreaming || readOnly) return;

    const userMsg: ChatMessage = {
      role: 'user',
      content: userMessage,
      timestamp: new Date().toISOString(),
    };

    setMessages(prev => [...prev, userMsg]);
    setInputValue('');
    setActiveQuestionCard(null);
    setQuarantine(null);
    setIsStreaming(true);
    setWarmingModel(false);
    firstChunkRef.current = false;

    warmingTimerRef.current = setTimeout(() => {
      if (!firstChunkRef.current) {
        setWarmingModel(true);
      }
    }, 4000);

    let streamingContent = '';

    setMessages(prev => {
      questionBubbleIndexRef.current = prev.length;
      return [
        ...prev,
        { role: 'assistant', content: '', timestamp: new Date().toISOString() },
      ];
    });

    try {
      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId,
          documentId,
          projectId,
          documentType,
          message: userMessage,
          contentSnapshot,
          currentRevision,
        }),
      });

      if (!res.ok) {
        let errMsg = `Request failed (${res.status})`;
        try {
          const errBody = await res.json();
          if (errBody?.error) errMsg = errBody.error;
        } catch {
          const text = await res.text();
          if (text) errMsg = text.slice(0, 200);
        }
        setMessages(prev => {
          const next = [...prev];
          next[next.length - 1] = {
            ...next[next.length - 1],
            content: errMsg,
          };
          return next;
        });
        return;
      }

      if (!res.body) {
        setMessages(prev => {
          const next = [...prev];
          next[next.length - 1] = {
            ...next[next.length - 1],
            content: 'No response body from server.',
          };
          return next;
        });
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let sseBuffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        if (!firstChunkRef.current) {
          firstChunkRef.current = true;
          setWarmingModel(false);
          if (warmingTimerRef.current) {
            clearTimeout(warmingTimerRef.current);
          }
        }

        sseBuffer += decoder.decode(value, { stream: true });
        const lines = sseBuffer.split('\n');
        sseBuffer = lines.pop() ?? '';

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue;
          const jsonStr = line.slice(6).trim();
          if (!jsonStr) continue;

          try {
            const event = JSON.parse(jsonStr);

            if (event.type === 'warming') {
              setWarmingModel(true);
            } else if (event.type === 'error') {
              setMessages(prev => {
                const next = [...prev];
                next[next.length - 1] = {
                  ...next[next.length - 1],
                  content: event.message ?? 'The AI service returned an error.',
                };
                return next;
              });
            } else if (event.type === 'text_chunk' || event.type === 'text') {
              streamingContent += event.token ?? '';
              setMessages(prev => {
                const next = [...prev];
                next[next.length - 1] = {
                  ...next[next.length - 1],
                  content: streamingContent,
                };
                return next;
              });
            } else if (event.type === 'question_card') {
              if (!validateQuestionCard(event)) {
                setQuarantine({ reason: 'Invalid question_card structure' });
                continue;
              }
              setActiveQuestionCard({
                type: 'question_card',
                questionId: event.questionId,
                question: event.question,
                step: event.step ?? 0,
                totalSteps: event.totalSteps ?? 0,
                extensionStepsRemaining: event.extensionStepsRemaining ?? 0,
                section: event.section,
                ...(event.options !== undefined ? { options: event.options as QuestionCardOption[] } : {}),
                allowFreeText: event.allowFreeText ?? false,
              });
              const idx = questionBubbleIndexRef.current;
              if (idx != null) {
                setSuppressedBubbleIndices(prev => new Set(prev).add(idx));
              }
            } else if (event.type === 'document_patch') {
              if (!validateDocumentPatch(event)) {
                setQuarantine({ reason: 'Invalid document_patch structure' });
                continue;
              }
              if (!readOnly) {
                onPatchesReceived([{
                  patch_id: event.patch_id,
                  base_revision: event.base_revision,
                  seq: event.seq,
                  section: event.section,
                  field: event.field ?? event.section,
                  value: event.value,
                }]);
              }
            } else if (event.type === 'checklist_update') {
              if (!validateChecklistUpdate(event)) {
                setQuarantine({ reason: 'Invalid checklist_update structure' });
                continue;
              }
              onChecklistUpdates([{ item: event.item, complete: event.complete, ...(event.label !== undefined ? { label: event.label } : {}) }]);
            } else if (event.type === 'wizard_complete') {
              onWizardComplete?.();
            } else if (event.type === 'metadata') {
              const payload = event.payload;
              if (!readOnly && payload?.document_patches?.length) {
                onPatchesReceived(payload.document_patches);
              }
              if (payload?.checklist_updates?.length) {
                onChecklistUpdates(payload.checklist_updates);
              }
            } else if (event.type === 'quarantine') {
              setQuarantine({ reason: event.reason ?? 'Structured output unavailable' });
            } else if (event.type === 'complete') {
              const { document_patches, checklist_updates, message: aiMessage } = event;
              if (aiMessage != null) {
                setMessages(prev => {
                  const next = [...prev];
                  next[next.length - 1] = {
                    ...next[next.length - 1],
                    content: aiMessage,
                  };
                  return next;
                });
              }
              if (!readOnly && document_patches?.length) onPatchesReceived(document_patches);
              if (checklist_updates?.length) onChecklistUpdates(checklist_updates);
            }
          } catch {
            setQuarantine({ reason: 'Malformed structured event' });
          }
        }
      }

      setMessages(prev => {
        const last = prev[prev.length - 1];
        if (last?.role === 'assistant' && !last.content.trim()) {
          const next = [...prev];
          next[next.length - 1] = {
            ...next[next.length - 1],
            content: 'No response received. The AI service may be starting up or unavailable.',
          };
          return next;
        }
        return prev;
      });
    } catch (err) {
      setMessages(prev => {
        const next = [...prev];
        next[next.length - 1] = {
          ...next[next.length - 1],
          content: 'An error occurred. Please try again.',
        };
        return next;
      });
    } finally {
      if (warmingTimerRef.current) {
        clearTimeout(warmingTimerRef.current);
      }
      setIsStreaming(false);
      setWarmingModel(false);
    }

    setMessages(prev => {
      const completedMessages = [...prev];
      void persistSession(completedMessages);
      return completedMessages;
    });
  }

  function handleSend() {
    const trimmed = inputValue.trim();
    if (trimmed) sendMessage(trimmed);
  }

  function handleAnswerChip(value: string) {
    sendMessage(value);
  }

  function handleRegenerate() {
    setQuarantine(null);
    const lastUser = [...messages].reverse().find(m => m.role === 'user');
    if (lastUser?.content) sendMessage(lastUser.content);
  }

  async function persistSession(completedMessages: ChatMessage[]) {
    try {
      const res = await fetch('/api/ai/chat/session', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId,
          documentId,
          documentType,
          orgId,
          messages: completedMessages,
        }),
      });
      const data = await res.json();
      if (data.session_id && !sessionId) {
        setSessionId(data.session_id);
      }
    } catch {
      // ignore session persistence errors
    }
  }

  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 overflow-y-auto p-4 space-y-3 min-h-0">
        {messages.length === 0 && (
          <p className="text-white/30 text-sm text-center mt-8">
            {wizardMode ? "Let's define your new feature. What's the name of this feature, and what problem does it solve?" : 'Ask the AI to help you complete this document.'}
          </p>
        )}
        {messages.map((msg, i) => (
          <div
            key={i}
            className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
            style={suppressedBubbleIndices.has(i) ? { display: 'none' } : undefined}
          >
            <div
              className={`max-w-[85%] rounded-lg px-3 py-2 text-sm whitespace-pre-wrap ${
                msg.role === 'user'
                  ? 'bg-white/10 text-white'
                  : 'bg-[#252525] text-white/80'
              }`}
            >
              {msg.content}
              {msg.role === 'assistant' && isStreaming && i === messages.length - 1 && (
                <span className="inline-block w-1.5 h-3.5 bg-white/40 animate-pulse ml-0.5 align-middle" />
              )}
            </div>
          </div>
        ))}
        {activeQuestionCard && (
          <div className="flex justify-start">
            <QuestionCard
              {...activeQuestionCard}
              onAnswer={handleAnswerChip}
              isStreaming={isStreaming}
            />
          </div>
        )}
        {quarantine && (
          <QuarantineBanner
            reason={quarantine.reason}
            onResume={() => setQuarantine(null)}
            onRegenerate={handleRegenerate}
          />
        )}
        <div ref={bottomRef} />
      </div>

      {warmingModel && (
        <div className="px-4 py-1.5 text-xs text-amber-400 bg-amber-900/20 border-t border-amber-900/30">
          Warming model…
        </div>
      )}

      {readOnly ? (
        <div className="p-3 border-t border-white/10">
          <p className="text-xs text-white/30 text-center">
            Chat is disabled in reviewer mode.
          </p>
        </div>
      ) : (
        <div className="p-3 border-t border-white/10 flex gap-2 items-end">
          <textarea
            rows={1}
            value={inputValue}
            onChange={e => setInputValue(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
            placeholder={wizardMode ? 'Type your answer…' : 'Reply to the AI...'}
            disabled={isStreaming}
            className="flex-1 bg-[#252525] border border-white/10 rounded-lg px-3 py-2 text-sm text-white placeholder-white/30 resize-none focus:outline-none focus:border-white/30 disabled:opacity-50"
          />
          <button
            onClick={handleSend}
            disabled={isStreaming || !inputValue.trim()}
            className="px-3 py-2 bg-white/10 hover:bg-white/20 disabled:opacity-30 disabled:cursor-not-allowed text-white text-sm rounded-lg transition-colors"
          >
            Send
          </button>
        </div>
      )}

      {checklistItems.length > 0 && (
        <div className="px-4 py-3 border-t border-white/10 space-y-1.5">
          <p className="text-xs font-bold uppercase tracking-wider text-white/40 mb-2">
            Readiness Checklist
          </p>
          {checklistItems.map(item => (
            <div key={item.item} className="flex items-center gap-2 text-xs">
              {item.complete ? (
                <span className="text-green-400">✓</span>
              ) : (
                <span className="text-white/30">○</span>
              )}
              <span className={item.complete ? 'text-white/70' : 'text-white/30'}>
                {item.label ?? item.item}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
