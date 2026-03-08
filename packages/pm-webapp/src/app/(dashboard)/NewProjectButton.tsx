"use client";

import { useState } from "react";

interface NewProjectButtonProps {
  orgId: string;
  onSubmit: (formData: FormData) => Promise<void>;
}

export function NewProjectButton({ orgId, onSubmit }: NewProjectButtonProps) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="px-4 py-2 bg-white text-black text-sm font-medium rounded-lg hover:bg-white/90 transition-colors select-none"
      >
        + New Project
      </button>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-[#252525] border border-white/10 rounded-xl p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <p className="text-sm font-medium text-white">New Project</p>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="text-white/60 hover:text-white text-xl leading-none"
                aria-label="Close"
              >
                ×
              </button>
            </div>
            <form
              action={async (formData: FormData) => {
                await onSubmit(formData);
                setOpen(false);
              }}
              className="flex flex-col gap-3"
            >
              <input type="hidden" name="orgId" value={orgId} />
              <input
                name="name"
                placeholder="Project name"
                required
                className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm text-white placeholder:text-white/30 focus:outline-none focus:border-white/30"
              />
              <input
                name="description"
                placeholder="One-line description (optional)"
                className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm text-white placeholder:text-white/30 focus:outline-none focus:border-white/30"
              />
              <div className="flex gap-2">
                <button
                  type="submit"
                  name="setup"
                  value="true"
                  className="flex-1 bg-white text-black text-sm font-medium py-2 rounded-lg hover:bg-white/90 transition-colors"
                >
                  Create & Set Up
                </button>
                <button
                  type="submit"
                  className="flex-1 bg-white/10 text-white text-sm font-medium py-2 rounded-lg hover:bg-white/20 transition-colors border border-white/10"
                >
                  Create & Skip
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
