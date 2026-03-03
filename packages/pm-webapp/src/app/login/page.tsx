import { EmailPasswordForm } from "./EmailPasswordForm";

interface LoginPageProps {
  searchParams: { error?: string; invited?: string; revoked?: string };
}

export default function LoginPage({ searchParams }: LoginPageProps) {
  return (
    <main style={{ maxWidth: "400px", margin: "4rem auto", padding: "1rem" }}>
      <h1>Sign in to CodeVision</h1>

      {searchParams.invited === "true" && (
        <p style={{ color: "green" }}>Invitation accepted. Sign in to continue.</p>
      )}
      {searchParams.revoked === "true" && (
        <p style={{ color: "orange" }}>Your session was revoked. Please sign in again.</p>
      )}
      {searchParams.error && (
        <p style={{ color: "red" }}>Sign-in failed. Please try again.</p>
      )}

      <a
        href="/api/auth/google"
        style={{
          display: "block",
          padding: "0.75rem",
          background: "#4285F4",
          color: "#fff",
          textAlign: "center",
          borderRadius: "4px",
          textDecoration: "none",
          marginBottom: "1.5rem",
        }}
      >
        Sign in with Google
      </a>

      <hr style={{ marginBottom: "1.5rem" }} />

      <EmailPasswordForm />
    </main>
  );
}
