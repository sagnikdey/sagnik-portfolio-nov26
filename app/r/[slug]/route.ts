import { findBySlug, BRIDGE_HEADERS, validDestination } from "@/lib/analytics/campaigns";

export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const c = process.env.DATABASE_URL ? await findBySlug(slug) : null;
  if (!c) return new Response("Not found", { status: 404, headers: BRIDGE_HEADERS });
  if (c.deleted_at) return new Response(null, { status: 204, headers: BRIDGE_HEADERS });
  const dest = validDestination(c.destination) ? c.destination : "/";
  // No visit is counted here; the site tracker records it once the page actually loads.
  const target = new URL(dest, req.url);
  target.searchParams.set("c", c.slug);
  return new Response(null, { status: 302, headers: { ...BRIDGE_HEADERS, Location: target.pathname + target.search } });
}
