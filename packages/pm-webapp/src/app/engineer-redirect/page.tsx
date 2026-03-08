export default function EngineerRedirectPage() {
  return (
    <div className="min-h-screen bg-[#1e1e1e] flex items-center justify-center px-6">
      <div className="max-w-md w-full text-center">
        <div className="text-4xl mb-6">⬡</div>
        <h1 className="text-xl font-semibold text-white mb-3">
          CodeVision also works in VS Code
        </h1>
        <p className="text-white/50 text-sm leading-relaxed mb-8">
          For implementation work, the VS Code extension gives you handoff
          packages and specifications right in your editor. You can use both
          surfaces — the web app for planning, the extension for implementation.
        </p>
        <a
          href="#"
          className="inline-flex items-center gap-2 px-5 py-2.5 bg-white text-black text-sm font-medium rounded-lg hover:bg-white/90 transition-colors"
        >
          Get the VS Code Extension
        </a>
      </div>
    </div>
  );
}
