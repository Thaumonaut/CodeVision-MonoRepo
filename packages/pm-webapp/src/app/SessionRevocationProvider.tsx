"use client";

import { useSessionRevocation } from "@/lib/auth/useSessionRevocation";

interface SessionRevocationProviderProps {
  userId: string;
  children: React.ReactNode;
}

export function SessionRevocationProvider({ userId, children }: SessionRevocationProviderProps) {
  useSessionRevocation(userId);
  return <>{children}</>;
}
