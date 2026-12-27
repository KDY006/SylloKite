import { NextResponse, type NextRequest } from "next/server";
import { serverAuth } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const tokenHash = request.nextUrl.searchParams.get("token_hash");
  const supabase = await serverAuth();
  const result = code
    ? await supabase?.auth.exchangeCodeForSession(code)
    : tokenHash
      ? await supabase?.auth.verifyOtp({ token_hash: tokenHash, type: "email" })
      : undefined;
  const path = result && !result.error ? "/dashboard" : "/?auth=login&confirmation=failed";
  const response = NextResponse.redirect(new URL(path, request.url));
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
