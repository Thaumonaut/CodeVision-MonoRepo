'use client';

import dynamic from 'next/dynamic';
import type { MarkdownSectionEditorRef } from './MarkdownSectionEditor';

export type { MarkdownSectionEditorRef };

export const MarkdownSectionEditorDynamic = dynamic(
  () => import('./MarkdownSectionEditor').then(m => m.MarkdownSectionEditor),
  {
    ssr: false,
    loading: () => (
      <div
        className="w-full rounded-lg border border-white/10 bg-[#252525] p-3 min-h-[120px] animate-pulse"
        aria-hidden
      />
    ),
  },
);
