import { cookies } from "next/headers";
import { checkPassword, issueToken, OWNER_COOKIE, OPTOUT_COOKIE, sameOrigin, NO_STORE } from "@/lib/analytics/auth";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return new Response(null, { status: 403 });
  const form = await req.formData().catch(() => null);
  const pw = form?.get("password");
  // Small fixed delay slows guessing; pair with Vercel Firewall rate limiting on this path.
  await new Promise((r) => setTimeout(r, 600));
  if (typeof pw !== "string" || !checkPassword(pw)) {
    return new Response(null, { status: 303, headers: { ...NO_STORE, Location: "/analytics?error=1" } });
  }
  const { value, maxAge } = issueToken();
  const jar = await cookies();
  const secure = new URL(req.url).protocol === "https:";
  jar.set(OWNER_COOKIE, value, { httpOnly: true, secure, sameSite: "strict", path: "/", maxAge });
  // Excludes this browser from the public tracker (persists after logout until cleared).
  jar.set(OPTOUT_COOKIE, "1", { httpOnly: false, secure, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365 });
  return new Response(null, { status: 303, headers: { ...NO_STORE, Location: "/analytics" } });
}
