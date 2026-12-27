import { redirect } from "next/navigation";
import { HistoryScreen } from "@/components/AccountScreens";
import { getAccountId } from "@/lib/supabase/server";

export default async function HistoryPage() {
  if (!await getAccountId()) redirect("/?auth=login");
  return <HistoryScreen />;
}
