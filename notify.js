/**
 * FREE NOTIFICATIONS
 * Primary: Telegram Bot API — genuinely free, unlimited, 5-minute setup:
 *   1. Message @BotFather on Telegram → /newbot → copy the token
 *   2. Message your new bot once, then open
 *      https://api.telegram.org/bot<TOKEN>/getUpdates to find your chat_id
 *   3. Set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID env vars
 *
 * Optional: WhatsApp Cloud API (Meta) — has a free tier but requires a Meta
 * Business account + verified number; enable by setting WA_TOKEN/WA_PHONE_ID/WA_TO.
 */
export async function notifyTelegram(text) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) return { ok: false, reason: "telegram not configured" };
  const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text: text.slice(0, 4000), parse_mode: "Markdown" }),
  });
  return { ok: res.ok };
}

export async function notifyWhatsApp(text) {
  const { WA_TOKEN, WA_PHONE_ID, WA_TO } = process.env;
  if (!WA_TOKEN || !WA_PHONE_ID || !WA_TO) return { ok: false, reason: "whatsapp not configured" };
  const res = await fetch(`https://graph.facebook.com/v19.0/${WA_PHONE_ID}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${WA_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to: WA_TO, type: "text", text: { body: text.slice(0, 4000) } }),
  });
  return { ok: res.ok };
}

export async function notify(text) {
  const t = await notifyTelegram(text);
  const w = await notifyWhatsApp(text);
  return { telegram: t.ok, whatsapp: w.ok };
}
