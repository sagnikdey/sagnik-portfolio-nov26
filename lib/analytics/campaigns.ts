import "server-only";
import { q } from "./db";
import { ANALYTICS } from "./config";

export const SLUG_RE = /^[a-z](?:[a-z0-9]|-(?=[a-z0-9])){2,31}$/;

export function normalizeSlug(input: string) {
  return input.trim().toLowerCase().replace(/[\s_]+/g, "-").replace(/-+/g, "-");
}

export function slugProblem(slug: string): string | null {
  if (!SLUG_RE.test(slug)) return "Use 3–32 lowercase letters, digits and single hyphens, starting with a letter.";
  if (ANALYTICS.reservedSlugs.includes(slug)) return "That name is reserved.";
  return null;
}

export function validDestination(dest: string) {
  return ANALYTICS.destinations.includes(dest);
}

export function campaignUrls(slug: string) {
  const base = `${ANALYTICS.origin}/r/${slug}`;
  return { website: base, linkedin: `${base}/linkedin`, email: `${base}/email` };
}

export type CampaignRow = {
  id: string;
  slug: string;
  label: string;
  role: string | null;
  destination: string;
  resume_version: string;
  resume_sha256: string;
  linkedin_url: string;
  email: string;
  created_at: string;
  deleted_at: string | null;
};

export async function findBySlug(slug: string) {
  if (!SLUG_RE.test(slug)) return null;
  const rows = await q<CampaignRow>("select * from an_campaigns where slug = $1", [slug]);
  return rows[0] ?? null;
}

export const BRIDGE_HEADERS = {
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex, nofollow",
  "Referrer-Policy": "no-referrer",
};
