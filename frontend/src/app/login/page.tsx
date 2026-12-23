import { AuthForm } from "@/components/AuthForm";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ confirmation?: string }> }) {
  return <AuthForm invalidConfirmation={(await searchParams).confirmation === "failed"} />;
}
