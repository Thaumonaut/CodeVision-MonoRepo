import * as vscode from "vscode";
import { WebviewBridge } from "./WebviewBridge.js";
import type { Engine } from "../engine/index.js";
import type { DashboardState } from "../types/rpc.js";

/**
 * Called each time a new panel or view is created. Receives the fresh bridge,
 * registers message handlers, and returns disposables that are cleaned up when
 * the panel/view is disposed.
 */
export type BridgeSetupCallback = (bridge: WebviewBridge) => vscode.Disposable[];

export class DashboardPanel {
  static currentPanel: DashboardPanel | undefined;

  private readonly panel: vscode.WebviewPanel;
  readonly bridge: WebviewBridge;
  private readonly disposables: vscode.Disposable[] = [];

  private constructor(
    panel: vscode.WebviewPanel,
    private readonly context: vscode.ExtensionContext,
    private readonly engine: Engine,
    initialState: DashboardState,
    onSetupBridge: BridgeSetupCallback,
  ) {
    this.panel = panel;
    this.bridge = new WebviewBridge(panel.webview);

    panel.webview.html = this.getWebviewContent(panel.webview);

    setTimeout(() => {
      this.bridge.postMessage({
        type: "STATE_UPDATE",
        requestId: crypto.randomUUID(),
        timestamp: Date.now(),
        dashboardState: initialState,
      });
      if (!initialState.initialized) {
        this.bridge.postMessage({
          type: "SHOW_WELCOME_STATE",
          requestId: crypto.randomUUID(),
          timestamp: Date.now(),
        });
      }
    }, 100);

    // Register bridge handlers; disposables are tracked so they are cleaned
    // up automatically when the panel is disposed.
    const bridgeDisposables = onSetupBridge(this.bridge);
    this.disposables.push(...bridgeDisposables);

    panel.onDidDispose(
      () => {
        DashboardPanel.currentPanel = undefined;
        this.disposables.forEach((d) => d.dispose());
      },
      null,
      this.disposables,
    );
  }

  static createOrShow(
    context: vscode.ExtensionContext,
    engine: Engine,
    initialState: DashboardState,
    onSetupBridge: BridgeSetupCallback,
  ): DashboardPanel {
    if (DashboardPanel.currentPanel) {
      DashboardPanel.currentPanel.panel.reveal(vscode.ViewColumn.One);
      return DashboardPanel.currentPanel;
    }

    const webviewDistUri = vscode.Uri.joinPath(context.extensionUri, "dist", "webview");

    const panel = vscode.window.createWebviewPanel(
      "codevision.missionDashboard",
      "Mission Dashboard",
      vscode.ViewColumn.One,
      {
        enableScripts: true,
        localResourceRoots: [webviewDistUri],
        retainContextWhenHidden: true,
      },
    );

    DashboardPanel.currentPanel = new DashboardPanel(panel, context, engine, initialState, onSetupBridge);
    return DashboardPanel.currentPanel;
  }

  private getWebviewContent(webview: vscode.Webview): string {
    const webviewDistUri = vscode.Uri.joinPath(this.context.extensionUri, "dist", "webview");
    const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(webviewDistUri, "assets", "index.js"));
    const styleUri = webview.asWebviewUri(vscode.Uri.joinPath(webviewDistUri, "assets", "index.css"));

    const nonce = crypto.randomUUID().replace(/-/g, "");

    return /* html */ `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta
      http-equiv="Content-Security-Policy"
      content="default-src 'none'; style-src ${webview.cspSource} 'nonce-${nonce}'; script-src 'nonce-${nonce}';"
    />
    <link rel="stylesheet" href="${styleUri}" />
    <title>Mission Dashboard</title>
  </head>
  <body>
    <div id="root"></div>
    <script nonce="${nonce}" src="${scriptUri}"></script>
  </body>
</html>`;
  }
}

/**
 * Provides the Mission Dashboard as a WebviewView in the activity bar.
 * Uses the same HTML/bridge setup as DashboardPanel so both surfaces share
 * identical behaviour.
 */
export class MissionDashboardViewProvider implements vscode.WebviewViewProvider {
  static readonly viewType = "codevision.missionDashboard";

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly initialState: DashboardState,
    private readonly onSetupBridge: BridgeSetupCallback,
  ) {}

  resolveWebviewView(webviewView: vscode.WebviewView): void {
    const webviewDistUri = vscode.Uri.joinPath(this.context.extensionUri, "dist", "webview");

    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [webviewDistUri],
    };

    const bridge = new WebviewBridge(webviewView.webview);
    webviewView.webview.html = this.getWebviewContent(webviewView.webview);

    setTimeout(() => {
      bridge.postMessage({
        type: "STATE_UPDATE",
        requestId: crypto.randomUUID(),
        timestamp: Date.now(),
        dashboardState: this.initialState,
      });
      if (!this.initialState.initialized) {
        bridge.postMessage({
          type: "SHOW_WELCOME_STATE",
          requestId: crypto.randomUUID(),
          timestamp: Date.now(),
        });
      }
    }, 100);

    const bridgeDisposables = this.onSetupBridge(bridge);

    webviewView.onDidDispose(() => {
      bridgeDisposables.forEach((d) => d.dispose());
    });
  }

  private getWebviewContent(webview: vscode.Webview): string {
    const webviewDistUri = vscode.Uri.joinPath(this.context.extensionUri, "dist", "webview");
    const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(webviewDistUri, "assets", "index.js"));
    const styleUri = webview.asWebviewUri(vscode.Uri.joinPath(webviewDistUri, "assets", "index.css"));

    const nonce = crypto.randomUUID().replace(/-/g, "");

    return /* html */ `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta
      http-equiv="Content-Security-Policy"
      content="default-src 'none'; style-src ${webview.cspSource} 'nonce-${nonce}'; script-src 'nonce-${nonce}';"
    />
    <link rel="stylesheet" href="${styleUri}" />
    <title>Mission Dashboard</title>
  </head>
  <body>
    <div id="root"></div>
    <script nonce="${nonce}" src="${scriptUri}"></script>
  </body>
</html>`;
  }
}
