"use client";

import { useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";

const STORAGE_KEY = "cv-home-view";

interface ViewToggleProps {
  currentView: "list" | "kanban";
}

export function ViewToggle({ currentView }: ViewToggleProps) {
  const router = useRouter();
  const searchParams = useSearchParams();

  useEffect(() => {
    const stored = localStorage.getItem(STORAGE_KEY) as "list" | "kanban" | null;
    if (stored && stored !== currentView) {
      const params = new URLSearchParams(searchParams.toString());
      params.set("view", stored);
      router.replace(`/?${params.toString()}`);
    }
  // Only run on mount — intentionally omitting currentView and searchParams
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleSwitch(view: "list" | "kanban") {
    localStorage.setItem(STORAGE_KEY, view);
    const params = new URLSearchParams(searchParams.toString());
    params.set("view", view);
    router.replace(`/?${params.toString()}`);
  }

  return (
    <div className="flex items-center gap-1 bg-white/5 rounded-lg p-0.5">
      <button
        onClick={() => handleSwitch("list")}
        className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
          currentView === "list"
            ? "bg-white/15 text-white"
            : "text-white/40 hover:text-white/70"
        }`}
      >
        List
      </button>
      <button
        onClick={() => handleSwitch("kanban")}
        className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
          currentView === "kanban"
            ? "bg-white/15 text-white"
            : "text-white/40 hover:text-white/70"
        }`}
      >
        Pipeline
      </button>
    </div>
  );
}
