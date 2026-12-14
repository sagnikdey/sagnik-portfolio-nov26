import "server-only";
import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { PDFDocument, PDFName, PDFArray, PDFDict, PDFString } from "pdf-lib";

type Rect = [number, number, number, number]; // PDF user space: x1, y1, x2, y2 (origin bottom-left)

export type ResumeVersion = {
  id: string;
  label: string;
  file: string; // file name inside private/resumes/, never under /public
  sha256: string;
  links: { website: { page: number; rect: Rect }; linkedin: { page: number; rect: Rect }; email: { page: number; rect: Rect } };
};

/**
 * Immutable résumé versions. To add one: copy the PDF to private/resumes/, record its sha256,
 * and measure the contact text boxes (e.g. `pdftotext -bbox`; PDF y = pageHeight - yMax..pageHeight - yMin).
 * Never edit an existing entry: saved campaigns point at it.
 */
export const RESUME_VERSIONS: ResumeVersion[] = [
  {
    id: "2026-11",
    label: "Résumé · November 2026",
    file: "resume-2026-11.pdf",
    sha256: "d5ea9b7b95688c80f24d4204988b88100eaf7b53c670032eaed737c6a7078c2e",
    links: {
      email: { page: 0, rect: [215.5, 685.59, 306.78, 701.97] },
      linkedin: { page: 0, rect: [314.94, 685.59, 433.39, 701.97] },
      website: { page: 0, rect: [441.55, 685.59, 509.61, 701.97] },
    },
  },
];

export const CURRENT_RESUME = RESUME_VERSIONS[RESUME_VERSIONS.length - 1];

export function findVersion(id: string) {
  return RESUME_VERSIONS.find((v) => v.id === id) ?? null;
}

function overlaps(a: number[], b: Rect) {
  return !(a[2] < b[0] || a[0] > b[2] || a[3] < b[1] || a[1] > b[3]);
}

/** Builds a campaign copy: same pages and visible text, contact rectangles link to attributed URLs. */
export async function buildCampaignPdf(version: ResumeVersion, expectedSha: string, urls: { website: string; linkedin: string; email: string }) {
  const bytes = await fs.readFile(path.join(process.cwd(), "private", "resumes", path.basename(version.file)));
  const sha = createHash("sha256").update(bytes).digest("hex");
  if (sha !== expectedSha || sha !== version.sha256) throw new Error("Résumé snapshot does not match the saved campaign");

  const doc = await PDFDocument.load(bytes);
  const ctx = doc.context;
  for (const key of ["website", "linkedin", "email"] as const) {
    const { page: pageIndex, rect } = version.links[key];
    const page = doc.getPage(pageIndex);
    let annots = page.node.Annots();
    if (!annots) {
      annots = ctx.obj([]) as PDFArray;
      page.node.set(PDFName.of("Annots"), annots);
    }
    // Remove any existing link annotation over this contact so no stale destination remains clickable.
    for (let i = annots.size() - 1; i >= 0; i--) {
      const a = annots.lookupMaybe(i, PDFDict);
      if (!a || a.get(PDFName.of("Subtype"))?.toString() !== "/Link") continue;
      const r = a.lookupMaybe(PDFName.of("Rect"), PDFArray)?.asArray().map((n) => Number(n.toString()));
      if (r && r.length === 4 && overlaps([Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3])], rect)) annots.remove(i);
    }
    const link = ctx.obj({
      Type: "Annot",
      Subtype: "Link",
      Rect: rect,
      Border: [0, 0, 0],
      A: { Type: "Action", S: "URI", URI: PDFString.of(urls[key]) },
    });
    annots.push(ctx.register(link));
  }
  doc.setModificationDate(new Date());
  return doc.save();
}
