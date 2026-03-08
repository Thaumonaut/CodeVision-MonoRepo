"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createBrowserClient } from "@/lib/supabase/browser";

type Tab = "signin" | "signup";

interface EmailPasswordFormProps {
  redirectTo?: string;
}

export function EmailPasswordForm({ redirectTo = "/" }: EmailPasswordFormProps) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("signin");

  // Sign in state
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  // Sign up state
  const [signUpDisplayName, setSignUpDisplayName] = useState("");
  const [signUpEmail, setSignUpEmail] = useState("");
  const [signUpPassword, setSignUpPassword] = useState("");
  const [signUpConfirmPassword, setSignUpConfirmPassword] = useState("");

  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const inputClass =
    "w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm text-white placeholder:text-white/30 focus:outline-none focus:border-white/30";

  async function handleSignIn(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError(null);

    const supabase = createBrowserClient();
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (signInError) {
      setError(signInError.message);
      setLoading(false);
      return;
    }

    router.refresh();
    router.push(redirectTo);
  }

  async function handleSignUp(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);

    if (signUpPassword !== signUpConfirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    if (!signUpDisplayName.trim() || !signUpEmail.trim() || !signUpPassword) {
      setError("All fields are required.");
      return;
    }

    setLoading(true);

    const supabase = createBrowserClient();
    const { data, error: signUpError } = await supabase.auth.signUp({
      email: signUpEmail,
      password: signUpPassword,
      options: {
        data: { display_name: signUpDisplayName.trim() },
      },
    });

    if (signUpError) {
      setError(signUpError.message);
      setLoading(false);
      return;
    }

    // If no session was returned, email confirmation is required.
    if (!data.session) {
      setInfo("Account created! Check your email to confirm your address, then sign in.");
      setLoading(false);
      setTab("signin");
      setEmail(signUpEmail);
      return;
    }

    // Session is live — refresh router state so the server sees the new cookies
    // before navigating, then go to onboarding.
    router.refresh();
    router.push("/onboarding");
  }

  return (
    <div>
      <div className="flex border-b border-white/10 mb-5">
        <button
          type="button"
          onClick={() => { setTab("signin"); setError(null); setInfo(null); }}
          className={`pb-3 text-sm font-medium mr-6 transition-colors ${
            tab === "signin"
              ? "text-white border-b-2 border-white"
              : "text-white/40 border-b border-transparent"
          }`}
        >
          Sign In
        </button>
        <button
          type="button"
          onClick={() => { setTab("signup"); setError(null); setInfo(null); }}
          className={`pb-3 text-sm font-medium transition-colors ${
            tab === "signup"
              ? "text-white border-b-2 border-white"
              : "text-white/40 border-b border-transparent"
          }`}
        >
          Create Account
        </button>
      </div>

      {tab === "signin" ? (
        <form onSubmit={handleSignIn} className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <label className="text-xs text-white/50">Email</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoComplete="email"
              placeholder="you@example.com"
              className={inputClass}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-xs text-white/50">Password</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoComplete="current-password"
              placeholder="••••••••"
              className={inputClass}
            />
          </div>
          {info && <p className="text-xs text-green-400">{info}</p>}
          {error && <p className="text-xs text-red-400">{error}</p>}
          <button
            type="submit"
            disabled={loading}
            className="mt-1 w-full bg-white text-black text-sm font-medium py-2 rounded-lg hover:bg-white/90 transition-colors disabled:opacity-50"
          >
            {loading ? "Signing in…" : "Sign in"}
          </button>
        </form>
      ) : (
        <form onSubmit={handleSignUp} className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <label className="text-xs text-white/50">Display Name</label>
            <input
              type="text"
              value={signUpDisplayName}
              onChange={(e) => setSignUpDisplayName(e.target.value)}
              required
              autoComplete="name"
              placeholder="Jane Smith"
              className={inputClass}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-xs text-white/50">Email</label>
            <input
              type="email"
              value={signUpEmail}
              onChange={(e) => setSignUpEmail(e.target.value)}
              required
              autoComplete="email"
              placeholder="you@example.com"
              className={inputClass}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-xs text-white/50">Password</label>
            <input
              type="password"
              value={signUpPassword}
              onChange={(e) => setSignUpPassword(e.target.value)}
              required
              autoComplete="new-password"
              placeholder="••••••••"
              className={inputClass}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-xs text-white/50">Confirm Password</label>
            <input
              type="password"
              value={signUpConfirmPassword}
              onChange={(e) => setSignUpConfirmPassword(e.target.value)}
              required
              autoComplete="new-password"
              placeholder="••••••••"
              className={inputClass}
            />
          </div>
          {error && <p className="text-xs text-red-400">{error}</p>}
          <button
            type="submit"
            disabled={loading}
            className="mt-1 w-full bg-white text-black text-sm font-medium py-2 rounded-lg hover:bg-white/90 transition-colors disabled:opacity-50"
          >
            {loading ? "Creating account…" : "Create Account"}
          </button>
        </form>
      )}
    </div>
  );
}
