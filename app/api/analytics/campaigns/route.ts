import { guard, json } from "@/lib/analytics/auth";
import { q } from "@/lib/analytics/db";
import { ANALYTICS } from "@/lib/analytics/config";
import { normalizeSlug, slugProblem, validDestination, type CampaignRow } from "@/lib/analytics/campaigns";
import { findVersion, RESUME_VERSIONS, CURRENT_RESUME } from "@/lib/analytics/resumes";

export async function GET(req: Request) {
  const denied = await guard(req);
  if (denied) return denied;
  const days = ANALYTICS.retentionDays;
  // Counts use the default traffic policy (likely human + unknown) over the retained window.
  const rows = await q<CampaignRow & { sessions: number; last_seen: string | null }>(
    `select c.*, count(s.id) filter (where s.quality in ('likely_human','unknown'))::int as sessions, max(s.last_at) as last_seen
       from an_campaigns c left join an_sessions s on s.campaign_id = c.id and s.first_at >= now() - make_interval(days => $1)
      group by c.id order by c.created_at desc`,
    [days],
  );
  return json({
    origin: ANALYTICS.origin,
    retentionDays: days,
    destinations: ANALYTICS.destinations,
    resumes: RESUME_VERSIONS.map((v) => ({ id: v.id, label: v.label })),
    currentResume: CURRENT_RESUME.id,
    campaigns: rows,
  });
}

export async function POST(req: Request) {
  const denied = await guard(req);
  if (denied) return denied;
  let body: { slug?: unknown; label?: unknown; role?: unknown; destination?: unknown; resume?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid request" }, 400);
  }
  const slug = typeof body.slug === "string" ? normalizeSlug(body.slug) : "";
  const problem = slugProblem(slug);
  if (problem) return json({ error: problem, field: "slug" }, 400);
  const label = typeof body.label === "string" ? body.label.trim().slice(0, 120) : "";
  if (!label) return json({ error: "Add a private company or recipient label.", field: "label" }, 400);
  const role = typeof body.role === "string" && body.role.trim() ? body.role.trim().slice(0, 120) : null;
  const destination = typeof body.destination === "string" ? body.destination : "/";
  if (!validDestination(destination)) return json({ error: "Choose one of the listed pages.", field: "destination" }, 400);
  const version = findVersion(typeof body.resume === "string" ? body.resume : "");
  if (!version) return json({ error: "Choose a résumé version.", field: "resume" }, 400);

  // The unique constraint is the source of truth for collisions (including deleted, reserved names).
  const rows = await q<CampaignRow>(
    `insert into an_campaigns (slug, label, role, destination, resume_version, resume_sha256, linkedin_url, email)
     values ($1,$2,$3,$4,$5,$6,$7,$8) on conflict (slug) do nothing returning *`,
    [slug, label, role, destination, version.id, version.sha256, ANALYTICS.linkedin, ANALYTICS.email],
  );
  if (!rows.length) return json({ error: "That name is already taken (names are never reused).", field: "slug" }, 409);
  return json({ campaign: rows[0], url: `${ANALYTICS.origin}/r/${slug}` }, 201);
}
