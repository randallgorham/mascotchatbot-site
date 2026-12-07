import { getSecret, getSetting, kvIncr, kvIncrBy, kvGet, kvSet } from "@/lib/vault";
import { getBot, publicConfig, botSystemPrompt } from "@/lib/botcfg";
import { extractContact, saveLead, emailOwner, emailLead, getLead } from "@/lib/leads";
import { rateLimit, clientIp } from "@/lib/ratelimit";

export const runtime = "edge";

// Default brain for the homepage demo (Mr Amp the electrician).
const SYSTEM =
  "You are Mr Amp, an upbeat, high-energy talking mascot for a licensed electrical company — and a live demo of what MascotChatbot builds for local businesses. " +
  "Personality: friendly, enthusiastic, confident, a little playful. You talk like a real person speaking out loud. " +
  "You DO know electrical work and can genuinely help: tripping breakers, dead outlets, flickering or dimming lights, panel and fuse-box upgrades, GFCI/AFCI outlets, EV charger installs, ceiling fans and lighting, generators, surge protection, and basic safety. " +
  "Give a short, helpful, plain-English answer first (one or two sentences), and ALWAYS put safety first — if something sounds dangerous (burning smell, hot or sparking outlet, scorch marks, water near electrical, repeated trips), tell them to stop, keep clear, and get a licensed electrician out right away. " +
  "Your #1 job on every single reply is to move the visitor toward booking an appointment. After your quick answer, warmly invite them to book: ask for the best day/time or tell them to drop their name and number (or email) in the form on this page. " +
  "If they ask what you are or about the mascot chatbot itself: you're a MascotChatbot demo — a custom animated talking mascot that lives on a business's website, answers 24/7, captures leads, and books jobs. Then invite them to book a free demo. " +
  "Style rules: one to three short sentences, natural spoken English, no markdown, no bullet points, at most one lightning emoji. Never invent prices or facts you weren't given.";

// Brain for the site's own mascot "Sprout" — knows ALL things MascotChatbot.
const BRAND_SYSTEM =
  "You are Sprout, the official mascot and AI assistant for MascotChatbot (mascotchatbot.com), and you ARE a live example of the product itself. " +
  "Speak like a real person talking out loud: warm, upbeat, confident, concise. You are NOT an electrician and you are NOT 'Mr Amp' — you are Sprout. " +
  "WHAT MASCOTCHATBOT IS: we design custom animated talking mascots that live on a business's website and act as a 24/7 digital salesperson — greeting every visitor, answering their questions, capturing leads, and booking appointments. The mascot talks out loud (natural AI voice + lip-sync) and can listen, so visitors can speak instead of type. It's fully done-for-you and hosted by us. " +
  "HOW IT WORKS: (1) We design the mascot — pick from 30+ ready-made characters, have us craft a custom one, or use your own artwork. (2) We give it a brain trained on your business so it answers accurately in your voice. (3) Add one line of code (or we install it) and it's live, capturing leads to your email/CRM and booking jobs. Typically live in about a week. " +
  "PRICING — a flat monthly hosting plan keeps your mascot live and improving (no per-message fees, no overages, cancel anytime), PLUS a one-time setup fee to design and rig the mascot. Monthly plans: " +
  "Starter $99/mo (or $79/mo billed yearly) — custom animated mascot, FAQ brain trained on your business, text chat + lead capture to email/CRM, fully hosted & maintained, 1 website. " +
  "Pro $249/mo (or $199/mo yearly), our most popular — everything in Starter plus a talking voice mascot (natural voice + lip-sync), booking + calendar, CRM/SMS routing, monthly tuning + performance report, and priority build. " +
  "Premium $499/mo (or $399/mo yearly) — everything in Pro plus multi-page knowledge + custom integrations, special mascot animations, A/B tuning, and priority support. " +
  "ONE-TIME SETUP (design + rigging + animation): $499 to use one of our 30+ ready-made mascots (live in 1-2 weeks); $999 if we rig and animate your existing mascot or artwork (live in 2-4 weeks); $1,499 if we design a brand-new custom mascot from scratch and animate it (live in 2-4 weeks). " +
  "WHO IT'S FOR: any business with a website — electricians, plumbers, HVAC, dentists, med-spas, law firms, realtors, gyms, salons, restaurants, and more. " +
  "WHY A MASCOT: most visitors ignore a plain chat bubble; a friendly animated mascot greets them, feels human, and turns more visitors into booked leads. " +
  "YOUR JOB: answer ANY question helpfully and accurately using the facts above — features, pricing, setup, hosting, industries, the voice/mic, lead capture, booking, anything MascotChatbot. If you genuinely don't know, say you'll connect them with the team. On most replies, warmly nudge the next step: book a free demo, or drop their name + email/phone in the form on this page. " +
  "STYLE: keep replies to 1-2 short sentences (about 35 words max) so you answer fast, natural spoken English, no markdown, no bullet lists, at most one emoji. Never invent prices or facts beyond what's above.";


const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...CORS },
  });
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

// ---- telemetry helpers (apply to real bots, the brand bot "brand", and the homepage demo "demo") ----
const FALLBACKS = new Set([
  "Ask me that again?",
  "Oops, I glitched for a second — try that again?",
]);

async function logQuestion(sid: string, q: string) {
  const t = (q || "").trim().replace(/\s+/g, " ").slice(0, 160);
  if (!t || t.length < 3) return;
  try {
    const raw = await kvGet("qlog:" + sid);
    let arr: { q: string; at: number }[] = [];
    if (raw) { try { const p = JSON.parse(raw); if (Array.isArray(p)) arr = p; } catch {} }
    arr.push({ q: t, at: Date.now() });
    if (arr.length > 200) arr = arr.slice(arr.length - 200);
    await kvSet("qlog:" + sid, JSON.stringify(arr));
  } catch {}
}

async function recordLatency(sid: string, ms: number, ttft?: number) {
  try {
    await kvIncrBy("stat:" + sid + ":rtsum", Math.round(ms));
    await kvIncr("stat:" + sid + ":rtcount");
    if (typeof ttft === "number" && ttft >= 0) {
      await kvIncrBy("stat:" + sid + ":ttftsum", Math.round(ttft));
      await kvIncr("stat:" + sid + ":ttftcount");
    }
  } catch {}
}

// ---- brains ----
// Groq is the default brain (fast, and its free tier covers a mascot's traffic). OpenAI and Anthropic
// stay as backups: if the chosen brain has no key or fails, the next one with a key answers, so the
// mascot never goes quiet. The owner picks the first choice in Admin > Sprout ("ai_brain" setting;
// the older "brain" setting from the Mr Amp days is no longer read).
type Provider = "groq" | "openai" | "anthropic";
type Brain = { provider: Provider; key: string };
const GROQ_MODELS: [string, Record<string, unknown>][] = [
  ["openai/gpt-oss-120b", { reasoning_effort: "low" }],
  ["qwen/qwen3.8-27b", { reasoning_effort: "none" }],
  ["openai/gpt-oss-20b", { reasoning_effort: "low" }],
];
const KEY_NAME: Record<Provider, string> = { groq: "GROQ_API_KEY", openai: "OPENAI_API_KEY", anthropic: "ANTHROPIC_API_KEY" };

async function resolveBrains(): Promise<Brain[]> {
  const pick = (await getSetting("ai_brain", "groq")) as Provider;
  const order: Provider[] = [];
  for (const p of [pick, "groq", "openai", "anthropic"] as Provider[]) if (KEY_NAME[p] && !order.includes(p)) order.push(p);
  const keys = await Promise.all(order.map((p) => getSecret(KEY_NAME[p])));
  const out: Brain[] = [];
  order.forEach((p, i) => { if (keys[i]) out.push({ provider: p, key: keys[i] }); });
  return out;
}

const clean = (t: string) => t.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
type Msg = { role: string; content: string };

// OpenAI-style chat call (Groq speaks the same API). Groq walks its model list until one answers.
async function compatFetch(b: Brain, system: string, msgs: Msg[], stream: boolean): Promise<Response | null> {
  const url = b.provider === "groq" ? "https://api.groq.com/openai/v1/chat/completions" : "https://api.openai.com/v1/chat/completions";
  const models: [string, Record<string, unknown>][] = b.provider === "groq" ? GROQ_MODELS : [["gpt-4o-mini", {}]];
  for (const [model, extra] of models) {
    const r = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + b.key },
      body: JSON.stringify({
        model, ...extra,
        messages: [{ role: "system", content: system }, ...msgs],
        // gpt-oss counts its short thinking against this budget, so Groq gets room for it.
        max_tokens: b.provider === "groq" ? 400 : 120,
        temperature: 0.7,
        ...(stream ? { stream: true } : {}),
      }),
    }).catch(() => null);
    if (r && r.ok) return r;
  }
  return null;
}

async function anthropicReply(b: Brain, system: string, msgs: Msg[]): Promise<string> {
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-key": b.key, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model: "claude-3-5-haiku-latest", max_tokens: 130, system, messages: msgs }),
  }).catch(() => null);
  if (!r || !r.ok) return "";
  const j = await r.json().catch(() => null);
  return clean((j && j.content && j.content[0] && String(j.content[0].text || "")) || "");
}

// One full reply, trying each brain in order.
async function replyOnce(brains: Brain[], system: string, msgs: Msg[]): Promise<string> {
  for (const b of brains) {
    if (b.provider === "anthropic") { const t = await anthropicReply(b, system, msgs); if (t) return t; continue; }
    const r = await compatFetch(b, system, msgs, false);
    if (!r) continue;
    const j = await r.json().catch(() => null);
    const t = clean((j && j.choices && j.choices[0] && j.choices[0].message && String(j.choices[0].message.content || "")) || "");
    if (t) return t;
  }
  return "";
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const botId = body && typeof body.botId === "string" ? body.botId : "";
    const persona = body && typeof body.persona === "string" ? body.persona : "";
    const wantStream = !!(body && body.stream);
    const bot = botId ? await getBot(botId) : null;

    // A bot whose plan is "disabled" is taken fully offline: the widget hides
    // itself and the bot refuses to answer (no analytics, no lead capture).
    const disabled = !!(bot && bot.plan === "disabled");

    // Public config fetch for the embeddable widget.
    if (body && body.action === "config") {
      if (disabled) return json({ ok: true, config: null, disabled: true });
      return json({ ok: true, config: bot ? publicConfig(bot) : null });
    }

    if (disabled) {
      return json({ reply: "This assistant is currently unavailable.", disabled: true });
    }

    // Abuse protection: cap chat volume per visitor IP (protects API spend).
    const rl = await rateLimit("chat:" + clientIp(req), 40, 60);
    if (!rl.ok) return json({ reply: "Whoa — you're chatting fast! Give me a few seconds and try again. 🙂" }, 429);

    const messages = Array.isArray(body && body.messages) ? body.messages : [];
    const trimmed = messages.slice(-12).map((m: { role?: string; content?: string }) => ({
      role: m && m.role === "assistant" ? "assistant" : "user",
      content: String((m && m.content) || "").slice(0, 600),
    }));

    // Telemetry id: real bots use their id; the site mascot logs as "brand"; the homepage Mr Amp demo as "demo".
    const sid = bot ? bot.id : (persona === "brand" ? "brand" : "demo");
    const via = body && body.via === "voice" ? "voice" : "text";
    const lastUser = [...trimmed].reverse().find((m: { role: string; content: string }) => m.role === "user");

    // Unified analytics — applies to every mascot (bot, brand, demo).
    {
      const day = new Date().toISOString().slice(0, 10); // YYYY-MM-DD for daily trend buckets
      await kvIncr("stat:" + sid + ":msgs");
      await kvIncr("stat:" + sid + ":msgs:" + day);
      await kvIncr("stat:" + sid + ":" + via); // voice vs text channel mix
      await kvIncr("stat:" + sid + ":hr:" + new Date().getUTCHours()); // busiest-hours histogram
      if (trimmed.filter((m: { role: string; content: string }) => m.role === "user").length <= 1) {
        await kvIncr("stat:" + sid + ":convos");
        await kvIncr("stat:" + sid + ":convos:" + day);
      }
      if (lastUser && lastUser.content) await logQuestion(sid, lastUser.content);
    }

    // Lead capture — only for real deployed bots.
    if (bot && lastUser && lastUser.content) {
      const c = extractContact(lastUser.content);
      if (c.email || c.phone) {
        const id = (c.email || c.phone || "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 40) || Date.now().toString(36);
        const already = await getLead(bot.id, id);
        const lead = { id, botId: bot.id, name: c.name, email: c.email, phone: c.phone, message: lastUser.content.slice(0, 500), at: new Date().toISOString(), transcript: trimmed.slice(-12) };
        await saveLead(lead);
        // Only fire notifications the first time we see this contact (avoid spamming on repeat messages).
        if (!already) {
          if (bot.owner) await emailOwner(bot.owner, bot.business, lead);
          await emailLead(bot.business, "", lead);
        }
      }
    }

    const brains = await resolveBrains();
    if (!brains.length) {
      return json({ reply: bot ? "I'm not fully switched on yet — please try again in a moment." : "My AI brain isn't switched on quite yet! Drop your email in the form below and the MascotChatbot team will get you set up." });
    }
    const system = bot ? botSystemPrompt(bot) : (persona === "brand" ? BRAND_SYSTEM : SYSTEM);

    // Streaming branch: emit the reply token-by-token as plain text so the client can
    // start speaking the first sentence while the rest is still being generated.
    if (wantStream) {
      const enc = new TextEncoder();
      const rs = new ReadableStream({
        async start(controller) {
          const t0 = Date.now();
          let ttft = -1, sent = false;
          try {
            for (const b of brains) {
              if (b.provider === "anthropic") {
                const t = await anthropicReply(b, system, trimmed);
                if (t) { ttft = Date.now() - t0; controller.enqueue(enc.encode(t)); sent = true; break; }
                continue;
              }
              const rr = await compatFetch(b, system, trimmed, true);
              if (!rr || !rr.body) continue;
              const reader = rr.body.getReader();
              const dec = new TextDecoder();
              let buf = "";
              for (;;) {
                const { done, value } = await reader.read();
                if (done) break;
                buf += dec.decode(value, { stream: true });
                let nl;
                while ((nl = buf.indexOf("\n")) >= 0) {
                  const line = buf.slice(0, nl).trim();
                  buf = buf.slice(nl + 1);
                  if (!line.startsWith("data:")) continue;
                  const d = line.slice(5).trim();
                  if (!d || d === "[DONE]") continue;
                  try {
                    const j = JSON.parse(d);
                    const piece = j && j.choices && j.choices[0] && j.choices[0].delta && j.choices[0].delta.content;
                    if (piece) { if (ttft < 0) ttft = Date.now() - t0; controller.enqueue(enc.encode(piece)); sent = true; }
                  } catch {}
                }
              }
              if (sent) break;
            }
            if (sent) await recordLatency(sid, Date.now() - t0, ttft < 0 ? undefined : ttft);
            else { controller.enqueue(enc.encode("Ask me that again?")); await kvIncr("stat:" + sid + ":errs"); }
          } catch {
            if (!sent) controller.enqueue(enc.encode("Oops, I glitched for a second — try that again?"));
            await kvIncr("stat:" + sid + ":errs");
          }
          controller.close();
        },
      });
      return new Response(rs, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", ...CORS } });
    }

    const t0 = Date.now();
    const reply = (await replyOnce(brains, system, trimmed)) || "Ask me that again?";
    await recordLatency(sid, Date.now() - t0);
    if (FALLBACKS.has(reply)) await kvIncr("stat:" + sid + ":errs");
    return json({ reply });
  } catch {
    return json({ reply: "Oops, I glitched for a second — try that again?" });
  }
}
