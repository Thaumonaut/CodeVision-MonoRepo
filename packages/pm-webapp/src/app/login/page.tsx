import { EmailPasswordForm } from "./EmailPasswordForm";

interface LoginPageProps {
  searchParams: { error?: string; invited?: string; revoked?: string; redirect?: string };
}

export default function LoginPage({ searchParams }: LoginPageProps) {
  const redirectTo = searchParams.redirect ?? "/";
  const safeRedirect = redirectTo.startsWith("/") ? redirectTo : "/";
  const googleHref = `/api/auth/google?next=${encodeURIComponent(safeRedirect)}`;

  return (
    <div className="min-h-screen bg-[#1e1e1e] flex items-center justify-center">
      <div className="bg-[#252525] border border-white/10 rounded-2xl p-8 w-full max-w-sm">
        <div className="mb-6">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-lg text-white">⬡</span>
            <span className="text-base font-semibold text-white">CodeVision</span>
          </div>
          <p className="text-xs text-white/40">Sign in to your workspace</p>
        </div>

        {searchParams.invited === "true" && (
          <div className="mb-4 px-3 py-2 bg-green-500/10 border border-green-500/20 rounded-lg text-xs text-green-400">
            Invitation accepted. Sign in to continue.
          </div>
        )}
        {searchParams.revoked === "true" && (
          <div className="mb-4 px-3 py-2 bg-yellow-500/10 border border-yellow-500/20 rounded-lg text-xs text-yellow-400">
            Your session was revoked. Please sign in again.
          </div>
        )}
        {searchParams.error && (
          <div className="mb-4 px-3 py-2 bg-red-500/10 border border-red-500/20 rounded-lg text-xs text-red-400">
            Sign-in failed. Please try again.
          </div>
        )}

        <a
          href={googleHref}
          className="flex items-center justify-center gap-2 w-full px-4 py-2 bg-white/5 border border-white/10 rounded-lg text-sm text-white hover:bg-white/10 transition-colors mb-5"
        >
          <svg width="16" height="16" viewBox="0 0 18 18" fill="none">
            <path d="M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844a4.14 4.14 0 0 1-1.796 2.716v2.259h2.908c1.702-1.567 2.684-3.875 2.684-6.615z" fill="#4285F4"/>
            <path d="M9 18c2.43 0 4.467-.806 5.956-2.184l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 0 0 9 18z" fill="#34A853"/>
            <path d="M3.964 10.706A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.706V4.962H.957A8.996 8.996 0 0 0 0 9c0 1.452.348 2.827.957 4.038l3.007-2.332z" fill="#FBBC05"/>
            <path d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 0 0 .957 4.962L3.964 7.294C4.672 5.163 6.656 3.58 9 3.58z" fill="#EA4335"/>
          </svg>
          Continue with Google
        </a>

        <div className="flex items-center gap-3 mb-5">
          <div className="flex-1 h-px bg-white/10" />
          <span className="text-xs text-white/30">or</span>
          <div className="flex-1 h-px bg-white/10" />
        </div>

        <EmailPasswordForm redirectTo={safeRedirect} />
      </div>
    </div>
  );
}
