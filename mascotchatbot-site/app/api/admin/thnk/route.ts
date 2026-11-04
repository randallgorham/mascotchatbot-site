// Admin-only: a signed THNK Social embed link for this brand.
// THNK Social is the one place posts are planned, approved and published, and where mascot
// chats are stored. The admin's Social and Mascot Chatbot pages show it in a frame.
// Same check as the customers/referrals endpoints: a real session with an owner or admin role.
// THNK_SOCIAL_KEY (a tsk_ site key) lives only in the Vercel env and never reaches a browser.
import { getSessionEmail, getRole, canManage } from "@/lib/auth";

export const runtime = "edge";

const THNK = "https://agents.thnk.biz";
const VIEWS = ["review", "mascot"];

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
}

export async function GET(req: Request) {
  const email = await getSessionEmail(req);
  const role = await getRole(email);
  if (!role || !canManage(role)) return json({ ok: false, error: "Forbidden" }, 403);

  const view = new URL(req.url).searchParams.get("view") || "review";
  if (!VIEWS.includes(view)) return json({ ok: false, error: "Unknown view" }, 400);

  const key = process.env.THNK_SOCIAL_KEY;
  if (!key) return json({ ok: false, error: "THNK_SOCIAL_KEY is not set for this site." }, 503);

  try {
    const r = await fetch(THNK + "/api/social/embed/session", {
      method: "POST",
      cache: "no-store",
      headers: { authorization: "Bearer " + key, "content-type": "application/json" },
      body: JSON.stringify({ view }),
    });
    const j = (await r.json().catch(() => ({}))) as { url?: string; error?: string; expires_in?: number };
    if (!r.ok || !j.url) return json({ ok: false, error: j.error || "THNK answered " + r.status }, 502);
    return json({ ok: true, url: j.url, expires_in: j.expires_in || null });
  } catch (e) {
    return json({ ok: false, error: "Could not reach THNK: " + String((e as Error).message).slice(0, 120) }, 502);
  }
}
