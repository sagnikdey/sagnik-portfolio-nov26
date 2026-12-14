import { guard, json, NO_STORE } from "@/lib/analytics/auth";
import { q } from "@/lib/analytics/db";
import { campaignUrls, type CampaignRow } from "@/lib/analytics/campaigns";
import { buildCampaignPdf, findVersion } from "@/lib/analytics/resumes";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await guard(req);
  if (denied) return denied;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return json({ error: "Not found" }, 404);
  const [c] = await q<CampaignRow>(`select * from an_campaigns where id = $1`, [id]);
  if (!c) return json({ error: "Not found" }, 404);
  const version = findVersion(c.resume_version);
  if (!version) return json({ error: "Résumé version missing" }, 500);
  const pdf = await buildCampaignPdf(version, c.resume_sha256, campaignUrls(c.slug));
  return new Response(new Uint8Array(pdf), {
    headers: { ...NO_STORE, "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="Sagnik-Dey-Resume-${c.slug}.pdf"` },
  });
}
