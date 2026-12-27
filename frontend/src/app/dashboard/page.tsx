import { redirect } from "next/navigation";
import { LibraryScreen } from "@/components/AccountScreens";
import { getAccountId } from "@/lib/supabase/server";

export default async function DashboardPage() {
  if (!await getAccountId()) redirect("/?auth=login");
  return <LibraryScreen />;
}
