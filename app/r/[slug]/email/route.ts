import { findBySlug, BRIDGE_HEADERS } from "@/lib/analytics/campaigns";
import { emailBridge } from "@/lib/analytics/bridge";

export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const c = process.env.DATABASE_URL ? await findBySlug(slug) : null;
  if (!c) return new Response("Not found", { status: 404, headers: BRIDGE_HEADERS });
  if (c.deleted_at) return new Response(null, { status: 204, headers: BRIDGE_HEADERS });
  return new Response(emailBridge(c.slug, c.email), { headers: { ...BRIDGE_HEADERS, "Content-Type": "text/html; charset=utf-8" } });
}
