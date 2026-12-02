import { NextResponse, type NextRequest } from "next/server";

/** Cheap edge gate: no session cookie → login. Real session validation happens server-side on every request. */
export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const open = pathname === "/login" || pathname.startsWith("/api/health") || pathname.startsWith("/_next") || pathname.startsWith("/brand/") || pathname === "/icon.svg" || pathname === "/favicon.ico";
  if (open) return NextResponse.next();
  // The software owner's admin area uses its own cookie and its own login page.
  if (pathname === "/admin/login") return NextResponse.next();
  if (pathname === "/admin" || pathname.startsWith("/admin/")) {
    if (!req.cookies.get("lt_admin")?.value) { const url = req.nextUrl.clone(); url.pathname = "/admin/login"; url.search = ""; return NextResponse.redirect(url); }
    return NextResponse.next();
  }
  if (!req.cookies.get("lt_session")?.value) {
    if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    return NextResponse.redirect(url);
  }
  const headers = new Headers(req.headers);
  headers.set("x-pathname", pathname);
  return NextResponse.next({ request: { headers } });
}
export const config = { matcher: ["/((?!_next/static|_next/image).*)"] };
