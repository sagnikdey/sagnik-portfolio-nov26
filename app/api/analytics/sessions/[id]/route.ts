import { guard, json } from "@/lib/analytics/auth";
import { q } from "@/lib/analytics/db";
import { ANALYTICS } from "@/lib/analytics/config";
import { resolvePeriod } from "@/lib/analytics/report";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await guard(req);
  if (denied) return denied;
  const { id } = await params;
  if (!/^[A-Za-z0-9_-]{12,64}$/.test(id)) return json({ error: "Not found" }, 404);
  const period = resolvePeriod(new URL(req.url).searchParams, ANALYTICS.timezone);
  if ("error" in period) return json({ error: period.error }, 400);
  const [session] = await q(
    `select s.id, s.first_at, s.last_at, s.referrer_host, s.device, s.country, s.region, s.city, s.quality, s.quality_reason,
            c.slug, c.label as recipient
       from an_sessions s left join an_campaigns c on c.id = s.campaign_id where s.id = $1`,
    [id],
  );
  if (!session) return json({ error: "Not found" }, 404);
  const events = await q(
    `select id, kind, path, label, outbound_host, parent_id, active_ms, scroll_pct, created_at, updated_at,
            count(*) over ()::int as total
       from an_events where session_id = $1 and created_at >= $2 and created_at < $3 order by created_at limit 500`,
    [id, period.start.toISOString(), period.end.toISOString()],
  );
  const [all] = await q<{ n: number }>(`select count(*)::int as n from an_events where session_id = $1`, [id]);
  return json({ session, events, eventsInPeriod: events.length, eventsTotal: all.n });
}
