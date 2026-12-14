import { q, sql } from "@/lib/analytics/db";
import { ANALYTICS } from "@/lib/analytics/config";
import { findBySlug } from "@/lib/analytics/campaigns";

const MAX_BODY = 16 * 1024;
const MAX_EVENTS = 50;
const MAX_EVENTS_PER_SESSION = 600;
const INITIAL_ACTIVE_ALLOWANCE_MS = 30_000;
const ID_RE = /^[A-Za-z0-9_-]{12,64}$/;
const LABEL_RE = /^[a-z0-9][a-z0-9:_-]{0,47}$/;
const HOST_RE = /^[a-z0-9.-]{1,253}$/;
const BOT_UA = /bot|crawl|spider|slurp|headless|phantom|puppeteer|playwright|selenium|lighthouse|preview|facebookexternalhit|curl|wget|python-requests|httpclient|scanner/i;

const done = () => new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
const bad = (msg: string) => new Response(msg, { status: 400, headers: { "Cache-Control": "no-store" } });

type Clean = { id: string; kind: string; path: string; label: string | null; host: string | null; parent: string | null; active: number; scroll: number };
type InEvent = { id?: unknown; kind?: unknown; path?: unknown; label?: unknown; host?: unknown; parent?: unknown; activeMs?: unknown; scrollPercent?: unknown };

function cleanPath(p: unknown) {
  if (typeof p !== "string" || !p.startsWith("/") || p.startsWith("//") || p.length > 200) return null;
  const path = p.split(/[?#]/)[0].replace(/\/+$/, "") || "/";
  return /^[A-Za-z0-9/_.-]+$/.test(path) ? path : null;
}
const int = (v: unknown, max: number) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.min(Math.floor(v), max) : 0);

function deviceOf(ua: string) {
  if (/ipad|tablet/i.test(ua) || (/android/i.test(ua) && !/mobile/i.test(ua))) return "tablet";
  if (/mobi|iphone|android/i.test(ua)) return "mobile";
  if (/windows|macintosh|linux|cros/i.test(ua)) return "desktop";
  return "unknown";
}
function header(req: Request, name: string) {
  const v = req.headers.get(name);
  if (!v) return null;
  try {
    return decodeURIComponent(v).slice(0, 80);
  } catch {
    return null;
  }
}

export async function POST(req: Request) {
  if (!process.env.DATABASE_URL) return done();
  // Privacy signals are honored on the server too.
  if (req.headers.get("dnt") === "1" || req.headers.get("sec-gpc") === "1") return done();
  if (req.headers.get("cookie")?.includes("an_optout=1")) return done();

  // Same-site browser submissions only (not bot authentication: headers can be forged).
  const fetchSite = req.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin") return new Response(null, { status: 403 });
  const origin = req.headers.get("origin");
  if (origin) {
    try {
      if (new URL(origin).host !== new URL(req.url).host) return new Response(null, { status: 403 });
    } catch {
      return new Response(null, { status: 403 });
    }
  }
  const ctype = req.headers.get("content-type") || "";
  if (!/^(application\/json|text\/plain)/.test(ctype)) return new Response(null, { status: 415 });

  const raw = await req.text();
  if (raw.length > MAX_BODY) return new Response(null, { status: 413 });
  let body: { version?: unknown; sessionId?: unknown; campaign?: unknown; referrer?: unknown; interacted?: unknown; automation?: unknown; events?: unknown };
  try {
    body = JSON.parse(raw);
  } catch {
    return bad("invalid json");
  }
  if (body.version !== 1 || typeof body.sessionId !== "string" || !ID_RE.test(body.sessionId)) return bad("invalid session");
  if (!Array.isArray(body.events) || body.events.length === 0 || body.events.length > MAX_EVENTS) return bad("invalid events");
  const sessionId = body.sessionId;

  // Campaign attribution: validated server-side; a deleted campaign suppresses collection entirely.
  let campaignId: string | null = null;
  if (body.campaign != null) {
    if (typeof body.campaign !== "string") return bad("invalid campaign");
    const c = await findBySlug(body.campaign);
    if (c?.deleted_at) return done();
    campaignId = c?.id ?? null;
  }
  const existing = await q<{ campaign_id: string | null; deleted: boolean; n: number }>(
    `select s.campaign_id, (c.deleted_at is not null) as deleted,
            (select count(*)::int from an_events e where e.session_id = s.id) as n
       from an_sessions s left join an_campaigns c on c.id = s.campaign_id where s.id = $1`,
    [sessionId],
  );
  if (existing[0]?.deleted) return done();
  if (existing[0] && existing[0].n > MAX_EVENTS_PER_SESSION) return new Response(null, { status: 429 });

  const ua = req.headers.get("user-agent") || ""; // evaluated transiently, never stored
  const botReason = body.automation === true ? "Browser reported automation (webdriver)" : BOT_UA.test(ua) ? "Crawler or automation client pattern" : !ua ? "No browser user agent" : null;

  let referrer: string | null = null;
  if (typeof body.referrer === "string" && HOST_RE.test(body.referrer) && body.referrer !== new URL(req.url).hostname) referrer = body.referrer;

  // Vercel sets these at its edge and overwrites client-supplied values; absent elsewhere.
  const onVercel = Boolean(process.env.VERCEL);
  const country = onVercel ? header(req, "x-vercel-ip-country") : null;
  const region = onVercel ? header(req, "x-vercel-ip-country-region") : null;
  const city = onVercel ? header(req, "x-vercel-ip-city") : null;

  const events = (body.events as InEvent[]).flatMap((e): Clean[] => {
    if (!e || typeof e.id !== "string" || !ID_RE.test(e.id)) return [];
    const path = cleanPath(e.path);
    if (!path) return [];
    const kind = e.kind;
    if (kind === "page" || kind === "section") {
      const label = kind === "section" && typeof e.label === "string" && LABEL_RE.test(e.label) ? e.label : null;
      if (kind === "section" && !label) return [];
      const parent = typeof e.parent === "string" && ID_RE.test(e.parent) ? e.parent : null;
      return [{ id: e.id, kind, path, label, host: null, parent, active: int(e.activeMs, 6 * 3600_000), scroll: int(e.scrollPercent, 100) }];
    }
    if (kind === "click" && typeof e.label === "string" && LABEL_RE.test(e.label)) return [{ id: e.id, kind, path, label: e.label, host: null, parent: null, active: 0, scroll: 0 }];
    if (kind === "outbound" && typeof e.host === "string" && HOST_RE.test(e.host)) {
      const label = typeof e.label === "string" && LABEL_RE.test(e.label) ? e.label : null;
      return [{ id: e.id, kind, path, label, host: e.host, parent: null, active: 0, scroll: 0 }];
    }
    return [];
  });
  if (events.length === 0) return bad("no valid events");

  const interacted = body.interacted === true && events.some((e) => e.kind === "click" || e.kind === "outbound" || e.active >= 2000);

  const db = sql();
  const stmts = [
    db.query(
      `insert into an_sessions (id, campaign_id, referrer_host, device, country, region, city, bot_signal)
       values ($1, $2, $3, $4, $5, $6, $7, $8)
       on conflict (id) do update set last_at = now(),
         bot_signal = coalesce(an_sessions.bot_signal, excluded.bot_signal)`,
      [sessionId, campaignId, referrer, deviceOf(ua), country, region, city, botReason],
    ),
    ...events.map((e) =>
      e.kind === "page" || e.kind === "section"
        ? db.query(
            `insert into an_events (id, session_id, kind, path, label, parent_id, active_ms, scroll_pct)
             values ($1, $2, $3, $4, $5, $6, least($7::int, ${INITIAL_ACTIVE_ALLOWANCE_MS}), $8)
             on conflict (id) do update set
               active_ms = greatest(an_events.active_ms, least($7::int,
                 (extract(epoch from (now() - an_events.created_at)) * 1000)::int + ${INITIAL_ACTIVE_ALLOWANCE_MS})),
               scroll_pct = greatest(an_events.scroll_pct, excluded.scroll_pct),
               updated_at = now()
             where an_events.session_id = excluded.session_id and an_events.kind = excluded.kind`,
            [e.id, sessionId, e.kind, e.path, e.label, e.parent, e.active, e.scroll],
          )
        : db.query(
            `insert into an_events (id, session_id, kind, path, label, outbound_host) values ($1, $2, $3, $4, $5, $6)
             on conflict (id) do nothing`,
            [e.id, sessionId, e.kind, e.path, e.label, e.host],
          ),
    ),
    db.query(
      `update an_sessions set
         interacted = interacted or $2,
         quality = case when bot_signal is not null then 'likely_bot'
                        when interacted or $2 then 'likely_human' else 'unknown' end,
         quality_reason = case when bot_signal is not null then bot_signal
                        when interacted or $2 then 'Interaction plus a click or 2s+ active time (heuristic)'
                        else 'Not enough evidence yet' end
       where id = $1`,
      [sessionId, interacted],
    ),
  ];
  await db.transaction(stmts);

  if (Math.random() < 0.02) await maybePrune();
  return done();
}

async function maybePrune() {
  const claimed = await q(
    `update an_meta set value = now()::text where key = 'last_prune' and value::timestamptz < now() - interval '1 day' returning 1`,
  );
  if (!claimed.length) return;
  const days = ANALYTICS.retentionDays;
  await q(`delete from an_events where created_at < now() - make_interval(days => $1)`, [days]);
  await q(`delete from an_sessions s where last_at < now() - make_interval(days => $1) and not exists (select 1 from an_events e where e.session_id = s.id)`, [days]);
}
