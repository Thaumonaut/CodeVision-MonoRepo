import { redirect } from "next/navigation";
import { acceptInvitation } from "@/lib/team/invitation";

interface InvitePageProps {
  searchParams: { token?: string; type?: string };
}

export default async function InvitePage({ searchParams }: InvitePageProps) {
  const { token, type } = searchParams;

  if (type !== "invite" || !token) {
    return (
      <main style={{ maxWidth: "400px", margin: "4rem auto", padding: "1rem" }}>
        <h1>Invalid invitation link</h1>
        <p>
          This invitation link is invalid or has expired. Please ask your team
          administrator to resend the invitation.
        </p>
      </main>
    );
  }

  try {
    await acceptInvitation(token);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return (
      <main style={{ maxWidth: "400px", margin: "4rem auto", padding: "1rem" }}>
        <h1>Invitation failed</h1>
        <p>{message}</p>
        <p>
          If this problem persists, please contact{" "}
          <a href="mailto:support@codevision.io">support@codevision.io</a>.
        </p>
      </main>
    );
  }

  redirect("/login?invited=true");
}
