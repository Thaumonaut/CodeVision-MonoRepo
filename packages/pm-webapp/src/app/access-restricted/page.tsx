export default function AccessRestrictedPage() {
  return (
    <div className="min-h-screen bg-[#1e1e1e] flex items-center justify-center px-6">
      <div className="max-w-md w-full text-center">
        <div className="text-4xl mb-6">⬡</div>
        <h1 className="text-xl font-semibold text-white mb-3">
          Access restricted
        </h1>
        <p className="text-white/50 text-sm leading-relaxed">
          Your organization has restricted the web planning surface to PM and
          admin roles. Contact your workspace admin to request access.
        </p>
      </div>
    </div>
  );
}
