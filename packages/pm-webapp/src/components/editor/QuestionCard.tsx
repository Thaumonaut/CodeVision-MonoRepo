'use client';

import { useState } from 'react';
import type { QuestionCardEvent, QuestionCardOption } from '@/lib/types';

interface QuestionCardProps extends Omit<QuestionCardEvent, 'type'> {
  onAnswer: (value: string) => void;
  isStreaming: boolean;
}

export function QuestionCard({
  questionId,
  question,
  step,
  totalSteps,
  extensionStepsRemaining = 0,
  section,
  options = [],
  allowFreeText = false,
  onAnswer,
  isStreaming,
}: QuestionCardProps) {
  const [freeText, setFreeText] = useState('');

  const handleChipClick = (value: string) => {
    if (!isStreaming) onAnswer(value);
  };

  const handleFreeTextSubmit = () => {
    const trimmed = freeText.trim();
    if (trimmed && !isStreaming) {
      onAnswer(trimmed);
      setFreeText('');
    }
  };

  return (
    <div className="rounded-lg border border-white/10 bg-[#252525] p-4 text-white">
      <div className="mb-2 flex items-center gap-2 text-xs text-white/50">
        <span>
          {step} / {totalSteps}
        </span>
        {extensionStepsRemaining > 0 && (
          <span className="rounded px-1.5 py-0.5 bg-white/10 text-white/40">
            +{extensionStepsRemaining} optional
          </span>
        )}
      </div>
      <p className="mb-3 font-semibold text-white">{question}</p>
      {options.length > 0 && (
        <div className="mb-3 flex flex-wrap gap-2">
          {(options as QuestionCardOption[]).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => handleChipClick(opt.value)}
              disabled={isStreaming}
              className="rounded-lg border border-white/20 px-3 py-1.5 text-sm text-white/90 transition-colors hover:border-[#6a4fff] hover:bg-[#f0edff]/10 hover:text-[#6a4fff] disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {opt.label}
            </button>
          ))}
        </div>
      )}
      {allowFreeText && (
        <div className="flex gap-2">
          <input
            type="text"
            value={freeText}
            onChange={(e) => setFreeText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleFreeTextSubmit();
              }
            }}
            placeholder="Type your answer…"
            disabled={isStreaming}
            className="flex-1 rounded-lg border border-white/10 bg-[#1e1e1e] px-3 py-2 text-sm text-white placeholder-white/30 focus:border-white/30 focus:outline-none disabled:opacity-50"
          />
          <button
            type="button"
            onClick={handleFreeTextSubmit}
            disabled={isStreaming || !freeText.trim()}
            className="rounded-lg bg-white/10 px-3 py-2 text-sm text-white hover:bg-white/20 disabled:opacity-30 disabled:cursor-not-allowed"
          >
            Send
          </button>
        </div>
      )}
    </div>
  );
}
