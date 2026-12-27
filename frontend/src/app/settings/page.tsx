import { redirect } from "next/navigation";
import { SettingsScreen } from "@/components/SettingsScreen";
import { getAccountId } from "@/lib/supabase/server";

export default async function SettingsPage() {
  if (!(await getAccountId())) redirect("/?auth=login");
  return <SettingsScreen />;
}
