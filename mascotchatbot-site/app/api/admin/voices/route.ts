import { getSecret } from "@/lib/vault";
import { getSessionEmail, getRole, canManage } from "@/lib/auth";

export const runtime = "edge";

/**
 * GET /api/admin/voices: the ElevenLabs voices on the account (the owner's "My Voices", including
 * ones added from the library), for Sprout's voice picker in Admin > Sprout. Owner/admin only.
 * Returns name, voice ID, a short description and ElevenLabs' free preview clip, so a voice can be
 * heard before it is chosen without spending any characters.
 */
function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
}

type V = { voice_id: string; name: string; description?: string; preview_url?: string; category?: string; labels?: Record<string, string> };

export async function GET(req: Request) {
  const role = await getRole(await getSessionEmail(req));
  if (!canManage(role)) return json({ ok: false, error: "Not authorized." }, 401);
  const key = await getSecret("ELEVENLABS_API_KEY");
  if (!key) return json({ ok: false, error: "Add your ElevenLabs key in Integrations first." });

  const voices: V[] = [];
  let token = "";
  for (let page = 0; page < 5; page++) {
    const u = new URL("https://api.elevenlabs.io/v2/voices");
    u.searchParams.set("page_size", "100");
    if (token) u.searchParams.set("next_page_token", token);
    const r = await fetch(u.toString(), { headers: { "xi-api-key": key } }).catch(() => null);
    if (!r || !r.ok) {
      if (!voices.length) return json({ ok: false, error: "ElevenLabs didn't answer (" + (r ? r.status : "no connection") + "). Check the key." });
      break;
    }
    const j = (await r.json().catch(() => ({}))) as { voices?: V[]; has_more?: boolean; next_page_token?: string };
    voices.push(...(j.voices || []));
    if (!j.has_more || !j.next_page_token) break;
    token = j.next_page_token;
  }

  const out = voices
    .map((v) => {
      const l = v.labels || {};
      const tags = [l.gender, l.age, l.accent, l.descriptive || l.description, l.use_case || l.use_case].filter(Boolean).join(", ");
      return { id: v.voice_id, name: v.name, note: (v.description || tags || "").slice(0, 140), preview: v.preview_url || "", category: v.category || "" };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  return json({ ok: true, voices: out });
}
