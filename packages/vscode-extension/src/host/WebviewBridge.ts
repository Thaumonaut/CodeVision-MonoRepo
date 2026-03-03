import * as vscode from "vscode";
import type { HostToWebviewMessage, WebviewToHostMessage } from "../types/rpc.js";
import { isWebviewToHostMessage } from "../types/rpc.js";

export class WebviewBridge {
  constructor(private readonly webview: vscode.Webview) {}

  postMessage(msg: HostToWebviewMessage): void {
    void this.webview.postMessage(msg);
  }

  onMessage(handler: (msg: WebviewToHostMessage) => void): vscode.Disposable {
    return this.webview.onDidReceiveMessage((raw: unknown) => {
      if (isWebviewToHostMessage(raw)) {
        handler(raw);
      } else {
        console.warn("[CodeVision] WebviewBridge: received unknown message type", raw);
      }
    });
  }
}
