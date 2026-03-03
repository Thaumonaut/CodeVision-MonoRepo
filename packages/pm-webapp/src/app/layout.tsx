import type { Metadata } from "next";
import { getUser } from "@/lib/auth/index";
import { SessionRevocationProvider } from "./SessionRevocationProvider";
import "./globals.css";

export const metadata: Metadata = {
  title: "CodeVision",
  description: "AI-powered project handoff & coordination",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await getUser();

  return (
    <html lang="en" className="min-h-screen bg-[#1e1e1e] text-white">
      <body className="min-h-screen">
        {user ? (
          <SessionRevocationProvider userId={user.id}>
            {children}
          </SessionRevocationProvider>
        ) : (
          children
        )}
      </body>
    </html>
  );
}
