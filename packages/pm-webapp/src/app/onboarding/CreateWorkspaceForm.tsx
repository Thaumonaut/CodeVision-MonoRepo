"use client";

import { useFormState, useFormStatus } from "react-dom";
import { createWorkspace } from "./actions";

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="w-full bg-white text-black text-sm font-medium py-2 rounded-lg hover:bg-white/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
    >
      {pending ? "Creating..." : "Create Workspace"}
    </button>
  );
}

export function CreateWorkspaceForm({ userId }: { userId: string }) {
  const [state, formAction] = useFormState(createWorkspace, null);

  return (
    <form action={formAction} className="flex flex-col gap-3">
      <input type="hidden" name="userId" value={userId} />
      <input
        name="workspaceName"
        type="text"
        required
        placeholder="Acme Corp"
        className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm text-white placeholder:text-white/30 focus:outline-none focus:border-white/30"
      />
      {state?.error && (
        <p className="text-red-400 text-xs">{state.error}</p>
      )}
      <SubmitButton />
    </form>
  );
}
