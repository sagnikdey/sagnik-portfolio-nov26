import { guard, json, NO_STORE } from "@/lib/analytics/auth";
import { q, Params } from "@/lib/analytics/db";
import { ANALYTICS } from "@/lib/analytics/config";
import { resolvePeriod, resolveFilters, filteredCte, csvCell } from "@/lib/analytics/report";

const PAGE = 50;
const EXPORT_CAP = 20_000;

export async function GET(req: Request) {
  const denied = await guard(req);
  if (denied) return denied;
  const sp = new URL(req.url).searchParams;
  const period = resolvePeriod(sp, ANALYTICS.timezone);
  if ("error" in period) return json({ error: period.error }, 400);
  const filters = resolveFilters(sp);
  if ("error" in filters) return json({ error: filters.error }, 400);
  const csv = sp.get("format") === "csv";
  const page = Math.max(0, Math.min(10_000, Number(sp.get("page") || 0) | 0));
  const limit = csv ? EXPORT_CAP + 1 : PAGE;

  const p = new Params();
  const { cte } = filteredCte(p, filters, period);
  const rows = await q<Record<string, unknown>>(
    `with ${cte}
     select fs.id, fs.first_at, fs.first_in_period, fs.last_in_period, c.slug, c.label as recipient, fs.referrer_host,
            fs.country, fs.region, fs.city, fs.device, fs.quality, fs.quality_reason,
            (select coalesce(sum(active_ms),0) from fe where fe.session_id = fs.id and fe.kind = 'page')::bigint as active_ms,
            (select count(*) from fe where fe.session_id = fs.id and fe.kind = 'page')::int as pages,
            (select path from fe where fe.session_id = fs.id and fe.kind = 'page' order by created_at desc limit 1) as last_page,
            count(*) over ()::int as total
       from fs left join an_campaigns c on c.id = fs.campaign_id
      order by fs.first_in_period desc, fs.id
      limit ${limit} offset ${csv ? 0 : page * PAGE}`,
    p.values,
  );
  const total = (rows[0]?.total as number) ?? 0;

  if (csv) {
    const truncated = rows.length > EXPORT_CAP;
    const cols = ["id", "first_at", "first_in_period", "last_in_period", "slug", "recipient", "referrer_host", "country", "region", "city", "device", "quality", "quality_reason", "active_ms", "pages", "last_page"];
    const meta = [
      `# Sessions export · ${period.label} · ${period.start.toISOString()} to ${period.end.toISOString()} · timezone ${ANALYTICS.timezone}`,
      `# Traffic ${filters.traffic}${filters.traffic === "humans" ? (filters.includeUnknowns ? " + unknown" : " only") : ""} · campaign ${filters.campaign}`,
      truncated ? `# Limited to the most recent ${EXPORT_CAP} of ${total} sessions` : `# ${total} sessions`,
    ];
    const body = [...meta, cols.join(","), ...rows.slice(0, EXPORT_CAP).map((r) => cols.map((c) => csvCell(r[c])).join(","))].join("\n");
    return new Response(body, {
      headers: { ...NO_STORE, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="sessions-${new Date().toISOString().slice(0, 10)}.csv"` },
    });
  }
  return json({ total, page, pageSize: PAGE, sessions: rows.map(({ total: _t, ...r }) => ({ ...r, active_ms: Number(r.active_ms) })) });
}
