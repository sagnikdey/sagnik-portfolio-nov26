import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

export const OWNER_COOKIE = "an_owner";
export const OPTOUT_COOKIE = "an_optout"; // readable by the tracker so the owner's browser is not counted
const TTL_SECONDS = 60 * 60 * 24 * 14;

function secret() {
  const s = process.env.ANALYTICS_SECRET;
  // Missing or weak configuration denies access rather than opening it.
  return s && s.length >= 32 ? s : null;
}

function sign(payload: string, key: string) {
  return createHmac("sha256", key).update(payload).digest("base64url");
}

function safeEqual(a: string, b: string) {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

export function checkPassword(candidate: string) {
  const pw = process.env.ANALYTICS_PASSWORD;
  if (!pw || pw.length < 12 || !secret()) return false;
  return safeEqual(candidate, pw);
}

export function issueToken() {
  const key = secret();
  if (!key) throw new Error("ANALYTICS_SECRET is not configured");
  const exp = Math.floor(Date.now() / 1000) + TTL_SECONDS;
  const payload = `owner.${exp}`;
  return { value: `${payload}.${sign(payload, key)}`, maxAge: TTL_SECONDS };
}

export function verifyToken(token: string | undefined | null) {
  const key = secret();
  if (!key || !token || !process.env.ANALYTICS_PASSWORD) return false;
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "owner") return false;
  const payload = `${parts[0]}.${parts[1]}`;
  if (!safeEqual(sign(payload, key), parts[2])) return false;
  return Number(parts[1]) > Date.now() / 1000;
}

export async function isOwner() {
  const jar = await cookies();
  return verifyToken(jar.get(OWNER_COOKIE)?.value);
}

/** Same-origin check for authenticated mutations (in addition to SameSite=Strict). */
export function sameOrigin(req: Request) {
  const origin = req.headers.get("origin");
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return false;
  if (!origin) return req.method === "GET";
  try {
    return new URL(origin).host === new URL(req.url).host;
  } catch {
    return false;
  }
}

export const NO_STORE = { "Cache-Control": "no-store, private", "X-Robots-Tag": "noindex" };

export function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: NO_STORE });
}

/** Returns a 401/403 Response if the request is not from the verified owner, else null. */
export async function guard(req: Request): Promise<Response | null> {
  if (!(await isOwner())) return json({ error: "Unauthorized" }, 401);
  if (req.method !== "GET" && !sameOrigin(req)) return json({ error: "Forbidden" }, 403);
  return null;
}
