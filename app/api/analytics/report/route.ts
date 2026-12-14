import { guard, json } from "@/lib/analytics/auth";
import { q, Params } from "@/lib/analytics/db";
import { ANALYTICS } from "@/lib/analytics/config";
import { resolvePeriod, resolveFilters, filteredCte, pickInterval } from "@/lib/analytics/report";

const MARKER_CAP = 1000;

export async function GET(req: Request) {
  const denied = await guard(req);
  if (denied) return denied;
  const sp = new URL(req.url).searchParams;
  const tz = ANALYTICS.timezone;
  const period = resolvePeriod(sp, tz);
  if ("error" in period) return json({ error: period.error }, 400);
  const filters = resolveFilters(sp);
  if ("error" in filters) return json({ error: filters.error }, 400);

  const run = <T,>(build: (p: Params, cte: string, start: string, end: string) => string) => {
    const p = new Params();
    const { cte, start, end } = filteredCte(p, filters, period);
    const text = build(p, cte, start, end);
    return q<T>(text, p.values);
  };

  const [totals] = await run<{ visitors: number; pageviews: number; clicks: number; active_ms: string }>(
    (_p, cte) => `with ${cte} select
      (select count(*) from fs)::int as visitors,
      (select count(*) from fe where kind = 'page')::int as pageviews,
      (select count(*) from fe where kind in ('click','outbound'))::int as clicks,
      (select coalesce(sum(active_ms),0) from fe where kind = 'page')::bigint as active_ms`,
  );

  const [pages, sections, clicks, campaigns, audience, quality, coverage] = await Promise.all([
    run((_p, cte) => `with ${cte} select path, count(*)::int as views, coalesce(sum(active_ms),0)::bigint as active_ms,
        round(avg(scroll_pct))::int as avg_scroll, count(distinct session_id)::int as visitors
        from fe where kind = 'page' group by path order by views desc limit 50`),
    run((_p, cte) => `with ${cte} select label, path, count(*)::int as views, coalesce(sum(active_ms),0)::bigint as active_ms
        from fe where kind = 'section' group by label, path order by active_ms desc limit 50`),
    run((_p, cte) => `with ${cte} select kind, coalesce(label, '') as label, coalesce(outbound_host, '') as host, count(*)::int as clicks,
        count(distinct session_id)::int as visitors from fe where kind in ('click','outbound')
        group by kind, label, outbound_host order by clicks desc limit 50`),
    run((_p, cte) => `with ${cte} select c.id, c.slug, c.label, c.role, (c.deleted_at is not null) as deleted, count(*)::int as sessions
        from fs join an_campaigns c on c.id = fs.campaign_id group by c.id order by sessions desc limit 20`),
    run((_p, cte) => `with ${cte}
        select 'country' as dim, coalesce(country, 'Unknown') as value, count(*)::int as n from fs group by 2
        union all select 'region', coalesce(region || ', ' || country, 'Unknown'), count(*)::int from fs group by 2
        union all select 'city', coalesce(city || ', ' || country, 'Unknown'), count(*)::int from fs group by 2
        union all select 'device', device, count(*)::int from fs group by 2
        union all select 'source', case when campaign_id is not null then 'Custom résumé link' else coalesce(referrer_host, 'Direct / unknown') end, count(*)::int from fs group by 2
        order by n desc`),
    run((_p, cte) => `with ${cte} select quality, quality_reason as reason, count(*)::int as n from fs group by 1, 2 order by n desc`),
    q<{ oldest: string | null }>(`select min(created_at) as oldest from an_events`),
  ]);

  let timeline = null;
  if (sp.get("timeline") === "1") {
    const unit = pickInterval(sp, period);
    const bucket = (col: string, tzp: string) => (unit === "hour" ? `date_trunc('hour', ${col})` : `(date_trunc('${unit}', ${col} at time zone ${tzp}) at time zone ${tzp})`);
    const rows = await run<{ b: string; c: boolean; device: string; v: number; p: number; k: number; a: string }>((p, cte) => {
      const tzp = p.add(tz);
      return `with ${cte}, x as (
          select ${bucket("fs.first_in_period", tzp)} as b, fs.campaign_id is not null as c, fs.device, 1 as v, 0 as p, 0 as k, 0::bigint as a from fs
          union all
          select ${bucket("fe.created_at", tzp)}, s.campaign_id is not null, s.device, 0, (fe.kind = 'page')::int,
                 (fe.kind in ('click','outbound'))::int, case when fe.kind = 'page' then fe.active_ms else 0 end
            from fe join an_sessions s on s.id = fe.session_id)
        select b, c, device, sum(v)::int as v, sum(p)::int as p, sum(k)::int as k, sum(a)::bigint as a from x group by 1, 2, 3`;
    });
    const bp = new Params();
    const s = bp.add(period.start.toISOString());
    const e = bp.add(period.end.toISOString());
    const tzp = bp.add(tz);
    const buckets = await q<{ b: string; e: string }>(
      unit === "hour"
        ? `select g as b, g + interval '1 hour' as e from generate_series(date_trunc('hour', ${s}::timestamptz), ${e}::timestamptz, interval '1 hour') g`
        : `select (g at time zone ${tzp}) as b, ((g + interval '1 ${unit}') at time zone ${tzp}) as e
             from generate_series(date_trunc('${unit}', ${s}::timestamptz at time zone ${tzp}), ${e}::timestamptz at time zone ${tzp}, interval '1 ${unit}') g`,
      bp.values,
    );
    const markers = await run<{ id: string; first_at: string; slug: string; label: string; device: string; quality: string; quality_reason: string }>(
      (_p, cte, start, end) => `with ${cte} select fs.id, fs.first_at, c.slug, c.label, fs.device, fs.quality, fs.quality_reason
        from fs join an_campaigns c on c.id = fs.campaign_id
        where fs.first_at >= ${start}::timestamptz and fs.first_at < ${end}::timestamptz order by fs.first_at desc limit ${MARKER_CAP + 1}`,
    );
    timeline = {
      unit,
      buckets: buckets.map((b) => ({ start: b.b, end: b.e })),
      rows,
      markers: markers.slice(0, MARKER_CAP),
      markersTruncated: markers.length > MARKER_CAP,
      markerCap: MARKER_CAP,
    };
  }
  const markerTotal = timeline
    ? (
        await run<{ n: number }>(
          (_p, cte, start, end) => `with ${cte} select count(*)::int as n from fs where campaign_id is not null and first_at >= ${start}::timestamptz and first_at < ${end}::timestamptz`,
        )
      )[0].n
    : null;

  return json({
    period: { start: period.start.toISOString(), end: period.end.toISOString(), label: period.label, timezone: tz },
    filters,
    retention: { days: ANALYTICS.retentionDays, oldestEvent: coverage[0]?.oldest ?? null },
    totals: { ...totals, active_ms: Number(totals.active_ms) },
    pages,
    sections,
    clicks,
    campaigns,
    audience,
    quality,
    timeline: timeline && { ...timeline, markerTotal },
  });
}
