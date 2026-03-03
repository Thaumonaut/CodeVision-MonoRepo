import type { WebviewToHostMessage } from "./types/rpc.js";

declare function acquireVsCodeApi(): {
  postMessage(msg: WebviewToHostMessage): void;
};

// acquireVsCodeApi() must only be called once per webview lifetime.
// All modules should import this singleton rather than calling it themselves.
export const vscodeApi = acquireVsCodeApi();
