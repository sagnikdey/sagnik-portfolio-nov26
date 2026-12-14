import "server-only";
import { Params } from "./db";

/* ---------- Time zones (no external date library) ---------- */

function parts(tz: string, ms: number) {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const o: Record<string, number> = {};
  for (const p of f.formatToParts(new Date(ms))) if (p.type !== "literal") o[p.type] = Number(p.value);
  return o as { year: number; month: number; day: number; hour: number; minute: number; second: number };
}
function offset(tz: string, ms: number) {
  const p = parts(tz, ms);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
}
/** Local wall-clock time in `tz` → UTC ms. In a DST gap, resolves forward; in an overlap, the earlier instant. */
export function localToUtc(tz: string, y: number, m: number, d: number, h = 0, mi = 0, s = 0) {
  const guess = Date.UTC(y, m - 1, d, h, mi, s);
  const first = guess - offset(tz, guess);
  return guess - offset(tz, first);
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
function parseDate(s: string | null) {
  const m = s ? DATE_RE.exec(s) : null;
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const check = new Date(Date.UTC(y, mo - 1, d));
  if (check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null;
  return { y, mo, d };
}

export type Period = { start: Date; end: Date; label: string };

export function resolvePeriod(sp: URLSearchParams, tz: string): Period | { error: string } {
  const now = Date.now();
  const kind = sp.get("period") || "relative";
  if (kind === "relative") {
    const amount = Number(sp.get("amount") || 30);
    const unit = sp.get("unit") || "days";
    if (!Number.isInteger(amount) || amount < 1 || amount > 1000) return { error: "Amount must be a whole number from 1 to 1000" };
    let start: number;
    if (unit === "days") start = now - amount * 86_400_000;
    else if (unit === "weeks") start = now - amount * 7 * 86_400_000;
    else if (unit === "months") {
      const p = parts(tz, now);
      const total = p.year * 12 + (p.month - 1) - amount;
      const y = Math.floor(total / 12);
      const mo = (total % 12) + 1;
      const last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
      start = localToUtc(tz, y, mo, Math.min(p.day, last), p.hour, p.minute, p.second);
    } else return { error: "Unit must be days, weeks or months" };
    return { start: new Date(start), end: new Date(now), label: `Past ${amount} ${unit}` };
  }
  if (kind === "from") {
    const d = parseDate(sp.get("from"));
    if (!d) return { error: "Invalid from date" };
    const start = localToUtc(tz, d.y, d.mo, d.d);
    if (start > now) return { error: "From date is in the future" };
    return { start: new Date(start), end: new Date(now), label: `From ${sp.get("from")}` };
  }
  if (kind === "range") {
    const a = parseDate(sp.get("from"));
    const b = parseDate(sp.get("to"));
    if (!a || !b) return { error: "Invalid date range" };
    const start = localToUtc(tz, a.y, a.mo, a.d);
    const nextDay = new Date(Date.UTC(b.y, b.mo - 1, b.d + 1));
    const end = localToUtc(tz, nextDay.getUTCFullYear(), nextDay.getUTCMonth() + 1, nextDay.getUTCDate()); // exclusive local midnight
    if (end <= start) return { error: "End date is before start date" };
    if (start > now) return { error: "Range starts in the future" };
    return { start: new Date(start), end: new Date(Math.min(end, now)), label: `${sp.get("from")} – ${sp.get("to")}` };
  }
  return { error: "Unknown period" };
}

/* ---------- Shared filters ---------- */

export type Filters = { traffic: "humans" | "bots" | "all"; includeUnknowns: boolean; campaign: string };

export function resolveFilters(sp: URLSearchParams): Filters | { error: string } {
  const traffic = (sp.get("traffic") || "humans") as Filters["traffic"];
  if (!["humans", "bots", "all"].includes(traffic)) return { error: "Invalid traffic filter" };
  const includeUnknowns = sp.get("includeUnknowns") !== "0"; // default on
  const campaign = sp.get("campaign") || "all";
  if (campaign !== "all" && campaign !== "none" && !/^[0-9a-f-]{36}$/.test(campaign)) return { error: "Invalid campaign" };
  return { traffic, includeUnknowns, campaign };
}

/** Returns a CTE `fs` of matching sessions and `fe` of their events inside the period. Identical everywhere. */
export function filteredCte(p: Params, f: Filters, period: Period) {
  const start = p.add(period.start.toISOString());
  const end = p.add(period.end.toISOString());
  const conds: string[] = [];
  if (f.traffic === "humans") conds.push(f.includeUnknowns ? `s.quality in ('likely_human','unknown')` : `s.quality = 'likely_human'`);
  if (f.traffic === "bots") conds.push(`s.quality in ('likely_bot','verified_bot')`);
  if (f.campaign === "none") conds.push(`s.campaign_id is null`);
  else if (f.campaign !== "all") conds.push(`s.campaign_id = ${p.add(f.campaign)}`);
  const where = conds.length ? `and ${conds.join(" and ")}` : "";
  return {
    start,
    end,
    cte: `fe as (
        select e.* from an_events e join an_sessions s on s.id = e.session_id
         where e.created_at >= ${start}::timestamptz and e.created_at < ${end}::timestamptz ${where}),
      fs as (
        select s.*, min(fe.created_at) as first_in_period, max(fe.updated_at) as last_in_period
          from an_sessions s join fe on fe.session_id = s.id group by s.id)`,
  };
}

export function pickInterval(sp: URLSearchParams, period: Period) {
  const asked = sp.get("interval") || "auto";
  const spanH = (period.end.getTime() - period.start.getTime()) / 3_600_000;
  const est = { hour: spanH, day: spanH / 24, week: spanH / 168, month: spanH / 730 };
  let unit: "hour" | "day" | "week" | "month" = spanH <= 72 ? "hour" : spanH <= 24 * 180 ? "day" : spanH <= 24 * 900 ? "week" : "month";
  if (asked !== "auto" && asked in est) unit = asked as typeof unit;
  // Coarsen anything that would exceed the server cap.
  const order = ["hour", "day", "week", "month"] as const;
  while (est[unit] > 400 && unit !== "month") unit = order[order.indexOf(unit) + 1];
  return unit;
}

export function csvCell(v: unknown) {
  let s = v == null ? "" : v instanceof Date ? v.toISOString() : String(v);
  if (/^\s*[=+\-@\t\r]/.test(s)) s = `'${s}`; // neutralize spreadsheet formulas
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
