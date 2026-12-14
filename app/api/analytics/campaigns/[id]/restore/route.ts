import { guard, json } from "@/lib/analytics/auth";
import { q } from "@/lib/analytics/db";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await guard(req);
  if (denied) return denied;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return json({ error: "Not found" }, 404);
  const rows = await q(`update an_campaigns set deleted_at = null where id = $1 returning id`, [id]);
  return rows.length ? json({ ok: true }) : json({ error: "Not found" }, 404);
}
