'use client';

import { useState } from 'react';

interface PrdCreateButtonProps {
  chronicles: { id: string; title: string }[];
  onCreateDocument: (formData: FormData) => Promise<void>;
}

export function PrdCreateButton({ chronicles, onCreateDocument }: PrdCreateButtonProps) {
  const [chronicleId, setChronicleId] = useState<string>(chronicles[0]?.id ?? '');

  return (
    <form action={onCreateDocument} className="flex items-center gap-2">
      <input type="hidden" name="type" value="prd" />
      <input type="hidden" name="chronicleId" value={chronicleId} />
      <select
        value={chronicleId}
        onChange={e => setChronicleId(e.target.value)}
        className="bg-[#252525] border border-white/10 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-white/30 min-w-[180px]"
      >
        {chronicles.map(c => (
          <option key={c.id} value={c.id}>
            {c.title || 'Untitled Chronicle'}
          </option>
        ))}
      </select>
      <button
        type="submit"
        className="px-4 py-2 bg-white text-black text-sm font-medium rounded-lg hover:bg-white/90 transition-colors"
      >
        New PRD
      </button>
    </form>
  );
}
