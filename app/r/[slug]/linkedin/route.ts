import { findBySlug, BRIDGE_HEADERS } from "@/lib/analytics/campaigns";
import { ANALYTICS } from "@/lib/analytics/config";
import { linkedinBridge } from "@/lib/analytics/bridge";

export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const c = process.env.DATABASE_URL ? await findBySlug(slug) : null;
  if (!c) return new Response("Not found", { status: 404, headers: BRIDGE_HEADERS });
  if (c.deleted_at) return new Response(null, { status: 204, headers: BRIDGE_HEADERS });
  let url: URL;
  try {
    url = new URL(c.linkedin_url);
  } catch {
    return new Response("Not found", { status: 404, headers: BRIDGE_HEADERS });
  }
  if (url.protocol !== "https:" || !ANALYTICS.linkedinHosts.includes(url.hostname)) return new Response("Not found", { status: 404, headers: BRIDGE_HEADERS });
  return new Response(linkedinBridge(c.slug, url.toString()), { headers: { ...BRIDGE_HEADERS, "Content-Type": "text/html; charset=utf-8" } });
}
