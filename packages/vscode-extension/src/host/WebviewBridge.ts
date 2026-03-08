import * as vscode from "vscode";
import type { HostToWebviewMessage, WebviewToHostMessage } from "../types/rpc.js";
import { isWebviewToHostMessage } from "../types/rpc.js";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export class WebviewBridge {
  private supabase: SupabaseClient | null = null;
  private engineerId: string | null = null;
  private engineerName: string | null = null;
  private orgId: string | null = null;

  constructor(private readonly webview: vscode.Webview) {}

  setSupabaseClient(client: SupabaseClient): void {
    this.supabase = client;
  }

  setEngineerContext(engineerId: string, engineerName: string, orgId: string): void {
    this.engineerId = engineerId;
    this.engineerName = engineerName;
    this.orgId = orgId;
  }

  postMessage(msg: HostToWebviewMessage): void {
    void this.webview.postMessage(msg);
  }

  onMessage(handler: (msg: WebviewToHostMessage) => void): vscode.Disposable {
    return this.webview.onDidReceiveMessage(async (raw: unknown) => {
      if (!isWebviewToHostMessage(raw)) {
        console.warn("[CodeVision] WebviewBridge: received unknown message type", raw);
        return;
      }

      if (raw.type === "SOFT_CLAIM_FEATURE") {
        await this.handleSoftClaim(raw.featureId, raw.action);
        return;
      }

      handler(raw);
    });
  }

  private async handleSoftClaim(featureId: string, action: "claim" | "clear"): Promise<void> {
    if (!this.supabase || !this.engineerId || !this.orgId) {
      this.postMessage({
        type: "SOFT_CLAIM_CONFIRMED",
        requestId: crypto.randomUUID(),
        timestamp: Date.now(),
        featureId,
        success: false,
        error: "Not authenticated",
      });
      return;
    }

    try {
      if (action === "claim") {
        const { error } = await this.supabase
          .from("feature_claims")
          .insert({
            org_id: this.orgId,
            feature_id: featureId,
            engineer_id: this.engineerId,
            engineer_name: this.engineerName ?? "Unknown",
            status: "active",
          });

        if (error && error.code !== "23505") {
          throw error;
        }
      } else {
        const { error } = await this.supabase
          .from("feature_claims")
          .update({ status: "cleared" })
          .eq("feature_id", featureId)
          .eq("engineer_id", this.engineerId);

        if (error) throw error;
      }

      this.postMessage({
        type: "SOFT_CLAIM_CONFIRMED",
        requestId: crypto.randomUUID(),
        timestamp: Date.now(),
        featureId,
        success: true,
      });
    } catch (err) {
      this.postMessage({
        type: "SOFT_CLAIM_CONFIRMED",
        requestId: crypto.randomUUID(),
        timestamp: Date.now(),
        featureId,
        success: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
}

export { createClient };
