/**
 * /api/cron-weekly — THE AUTONOMOUS AGENT.
 * Vercel cron fires this every Sunday 18:30 IST (13:00 UTC, see vercel.json).
 * It plans next week's content unprompted and pushes it to Telegram/WhatsApp.
 *
 * Flow: strategy model reviews the artist brief + (optionally) last week's
 * notes → drafts the 7-day skeleton → light model writes the notification.
 * Swap MODEL_STRATEGY to claude-fable-5 for the deepest weekly reasoning,
 * or any other model — the agent doesn't care. That's the independence.
 */
import Anthropic from "@anthropic-ai/sdk";
import { route } from "../lib/router.js";
import { notify } from "../lib/notify.js";

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const BRIEF = process.env.ARTIST_BRIEF ||
  "Krunal Dhengre — independent Indian composer/producer/storyteller. One identity, many sonic worlds (Vedic metal, prog, jazz, trance...). Audience: music lovers + aspiring musicians, India-first.";

export default async function handler(req, res) {
  // Protect the endpoint: Vercel cron sends this header automatically
  if (process.env.CRON_SECRET && req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) {
    return res.status(401).json({ error: "unauthorized" });
  }
  try {
    const r = route("strategy");
    const msg = await client.messages.create({
      model: r.model,
      max_tokens: r.max_tokens,
      messages: [{
        role: "user",
        content: `${BRIEF}\n\nPlan next week's Instagram (Mon–Sun): for each day give format (Reel/Carousel/Static/Story), a <12-word hook, and a one-line angle. Mix ≥3 Reels. Then one strategic note for the week. Keep the whole thing under 250 words, formatted as a clean WhatsApp-style message with day names in *bold*.`,
      }],
    });
    const planText = msg.content.filter((b) => b.type === "text").map((b) => b.text).join("\n");
    const sent = await notify(`🎵 *Your week is composed* (auto-planned by ${r.model})\n\n${planText}`);
    res.status(200).json({ ok: true, sent, model: r.model });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
}
