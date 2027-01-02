import { redirect } from "next/navigation";
import { SettingsScreen, type SettingsTab } from "@/components/SettingsScreen";
import { getAccountId } from "@/lib/supabase/server";

const VALID_TABS = new Set<SettingsTab>(["profile", "preferences", "security", "account"]);

export default async function SettingsPage({
  searchParams,
}: {
  searchParams?: Promise<{ tab?: string | string[] }>;
}) {
  if (!(await getAccountId())) redirect("/?auth=login");
  const resolved = searchParams ? await searchParams : undefined;
  const rawTab = Array.isArray(resolved?.tab) ? resolved?.tab[0] : resolved?.tab;
  const initialTab: SettingsTab =
    rawTab && VALID_TABS.has(rawTab as SettingsTab) ? (rawTab as SettingsTab) : "profile";
  return <SettingsScreen initialTab={initialTab} />;
}
