import { createClient, type Session, type SupabaseClient } from "@supabase/supabase-js";
import * as vscode from "vscode";
import type { SecretStorageService } from "./SecretStorageService.js";

interface SupabaseConfig {
  url: string;
  anonKey: string;
}

function getSupabaseConfig(): SupabaseConfig {
  const config = vscode.workspace.getConfiguration("codevision");
  const url = config.get<string>("supabaseUrl") ?? "";
  const anonKey = config.get<string>("supabaseAnonKey") ?? "";
  return { url, anonKey };
}

/** Seconds before expiry at which we proactively refresh the token. */
const REFRESH_BUFFER_SECONDS = 60;

export class AuthService {
  private supabase: SupabaseClient;

  constructor(private readonly secretStorage: SecretStorageService) {
    const { url, anonKey } = getSupabaseConfig();
    this.supabase = createClient(url, anonKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
  }

  /**
   * Opens the browser-based Google OAuth flow, redirecting back to the
   * extension via a `vscode://codevision/auth-callback` deep link. The
   * extension's URI handler (registered in extension.ts) receives the
   * callback, exchanges the auth code for a session, and stores it.
   *
   * Requires `vscode://codevision/auth-callback` to be added as an allowed
   * redirect URI in the Supabase project dashboard.
   */
  async signIn(): Promise<void> {
    const callbackUri = `${vscode.env.uriScheme}://codevision/auth-callback`;

    const { data, error } = await this.supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: callbackUri,
        skipBrowserRedirect: true,
      },
    });

    if (error || !data.url) {
      void vscode.window.showErrorMessage(`[CodeVision] Sign-in failed: ${error?.message ?? "unknown error"}`);
      return;
    }

    await vscode.env.openExternal(vscode.Uri.parse(data.url));
    void vscode.window.showInformationMessage(
      "Complete sign-in in your browser. Your session will be saved automatically.",
    );
  }

  /**
   * Handles the OAuth callback URI received by the extension's URI handler.
   * Supports both PKCE (`?code=...`) and implicit (`?access_token=...&refresh_token=...`)
   * flows. Stores the resulting session and returns the authenticated user ID,
   * or null on failure.
   */
  async handleCallback(uri: vscode.Uri): Promise<string | null> {
    const params = new URLSearchParams(uri.query);
    const code = params.get("code");
    const accessToken = params.get("access_token");
    const refreshToken = params.get("refresh_token");

    let session: Session | null = null;

    if (code) {
      const { data, error } = await this.supabase.auth.exchangeCodeForSession(code);
      if (error || !data.session) {
        void vscode.window.showErrorMessage(
          `[CodeVision] Sign-in failed: ${error?.message ?? "no session returned"}`,
        );
        return null;
      }
      session = data.session;
    } else if (accessToken && refreshToken) {
      const { data, error } = await this.supabase.auth.setSession({
        access_token: accessToken,
        refresh_token: refreshToken,
      });
      if (error || !data.session) {
        void vscode.window.showErrorMessage(
          `[CodeVision] Sign-in failed: ${error?.message ?? "no session returned"}`,
        );
        return null;
      }
      session = data.session;
    } else {
      void vscode.window.showErrorMessage(
        "[CodeVision] Sign-in failed: callback URI contained no auth code or token.",
      );
      return null;
    }

    await this.storeSession(session);
    void vscode.window.showInformationMessage("[CodeVision] Signed in successfully.");
    return session.user.id;
  }

  /**
   * Reads the stored session, refreshes the token if it is within the refresh
   * buffer window, and returns a valid access token or null.
   */
  async getValidToken(): Promise<string | null> {
    const sessionJson = await this.secretStorage.getSupabaseSession();
    if (!sessionJson) return null;

    let session: Session;
    try {
      session = JSON.parse(sessionJson) as Session;
    } catch {
      return null;
    }

    const nowSeconds = Math.floor(Date.now() / 1000);
    const expiresAt = session.expires_at ?? 0;

    if (expiresAt - nowSeconds > REFRESH_BUFFER_SECONDS) {
      return session.access_token;
    }

    // Token is expiring — attempt refresh.
    const { data, error } = await this.supabase.auth.refreshSession({
      refresh_token: session.refresh_token,
    });

    if (error || !data.session) {
      console.log("[CodeVision] AuthService: token refresh failed, clearing session.", error?.message);
      await this.clearStoredSession();
      return null;
    }

    await this.storeSession(data.session);
    return data.session.access_token;
  }

  /**
   * Signs the user out: invalidates the server-side session, clears local
   * storage, and dispatches an `AUTH_REVOKED` message to the Webview.
   */
  async signOut(): Promise<void> {
    const token = await this.secretStorage.getSupabaseToken();
    if (token) {
      await this.supabase.auth.signOut();
    }
    await this.clearStoredSession();
    void vscode.window.showInformationMessage("[CodeVision] You have been signed out.");
  }

  /** Returns true if a valid (non-expired) token is available. */
  async isAuthenticated(): Promise<boolean> {
    return (await this.getValidToken()) !== null;
  }

  /**
   * Persists a full session object to SecretStorage.
   * Called externally when the extension receives a session via URI handler.
   */
  async storeSession(session: Session): Promise<void> {
    await this.secretStorage.setSupabaseToken(session.access_token);
    await this.secretStorage.setSupabaseSession(JSON.stringify(session));
  }

  private async clearStoredSession(): Promise<void> {
    await this.secretStorage.deleteSupabaseToken();
    await this.secretStorage.deleteSupabaseSession();
  }
}
