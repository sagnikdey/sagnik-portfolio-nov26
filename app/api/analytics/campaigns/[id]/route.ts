import { guard, json } from "@/lib/analytics/auth";
import { q } from "@/lib/analytics/db";

const UUID = /^[0-9a-f-]{36}$/;

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await guard(req);
  if (denied) return denied;
  const { id } = await params;
  if (!UUID.test(id)) return json({ error: "Not found" }, 404);
  const rows = await q(`update an_campaigns set deleted_at = coalesce(deleted_at, now()) where id = $1 returning id, deleted_at`, [id]);
  return rows.length ? json({ ok: true }) : json({ error: "Not found" }, 404);
}
