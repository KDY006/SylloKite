import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { supabaseKey, supabaseUrl } from "@/lib/supabase/config";

export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const protectedPage =
    path === "/dashboard" ||
    path === "/groups" ||
    path.startsWith("/groups/") ||
    path === "/history" ||
    path === "/settings" ||
    path.startsWith("/workspace/") ||
    path.startsWith("/pack/");
  let response = NextResponse.next({ request });
  let signedIn = false;

  if (supabaseUrl && supabaseKey) {
    const supabase = createServerClient(supabaseUrl, supabaseKey, {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (changes, headers) => {
          for (const { name, value } of changes) request.cookies.set(name, value);
          response = NextResponse.next({ request });
          for (const { name, value, options } of changes) response.cookies.set(name, value, options);
          for (const [name, value] of Object.entries(headers ?? {})) response.headers.set(name, value);
        },
      },
    });
    const { data } = await supabase.auth.getClaims();
    signedIn = Boolean(data?.claims?.sub && data.claims.role === "authenticated" && !data.claims.is_anonymous);
  }

  if (protectedPage && !signedIn) {
    const redirect = NextResponse.redirect(new URL("/?auth=login", request.url));
    for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie);
    response = redirect;
  }
  if (protectedPage || signedIn || response.cookies.getAll().length) {
    response.headers.set("Cache-Control", "private, no-store");
  }
  return response;
}

export const config = {
  matcher: [
    "/",
    "/dashboard",
    "/groups",
    "/groups/:path*",
    "/history",
    "/settings",
    "/workspace/:path*",
    "/pack/:path*",
  ],
};
