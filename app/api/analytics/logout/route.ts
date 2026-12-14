import { cookies } from "next/headers";
import { OWNER_COOKIE, sameOrigin, NO_STORE } from "@/lib/analytics/auth";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return new Response(null, { status: 403 });
  (await cookies()).delete(OWNER_COOKIE);
  return new Response(null, { status: 303, headers: { ...NO_STORE, Location: "/analytics" } });
}
