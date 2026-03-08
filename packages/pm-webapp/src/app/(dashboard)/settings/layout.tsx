import { getUserOrgs } from "@/lib/auth/index";
import { SettingsTabs } from "./SettingsTabs";

export default async function SettingsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const orgs = await getUserOrgs();
  const isAdmin = orgs.length > 0 && orgs[0].role === "admin";

  const tabs = [
    { href: "/settings/team", label: "Team" },
    ...(isAdmin
      ? [
          { href: "/settings/policy", label: "Policy" },
          { href: "/settings/ai", label: "AI" },
          { href: "/settings/git", label: "Git" },
        ]
      : []),
    { href: "/settings/account", label: "Account" },
  ];

  return (
    <div className="max-w-3xl mx-auto px-6 py-8">
      <h1 className="text-xl font-semibold text-white mb-6">Settings</h1>
      <SettingsTabs tabs={tabs} />
      {children}
    </div>
  );
}
