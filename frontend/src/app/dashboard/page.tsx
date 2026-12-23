import { redirect } from "next/navigation";
import { LibraryScreen } from "@/components/AccountScreens";
import { getAccountId } from "@/lib/supabase/server";

export default async function DashboardPage() {
  if (!await getAccountId()) redirect("/login");
  return <LibraryScreen />;
}
