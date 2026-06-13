/**
 * /api/generate — the frontend calls this instead of the in-artifact endpoint.
 * Body: { task: "week_skeleton"|"day_pack"|"hashtags"|"whatsapp"|"genre_read"|"strategy", prompt: string }
 * The router picks the right model per task; the response shape matches what
 * the artifact's askClaude() expects, so the frontend swap is one URL change.
 */
import Anthropic from "@anthropic-ai/sdk";
import { route, spendReport } from "../lib/router.js";

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  try {
    const { task, prompt } = req.body || {};
    if (!task || !prompt) return res.status(400).json({ error: "task and prompt required" });
    const r = route(task);
    const msg = await client.messages.create({
      model: r.model,
      max_tokens: r.max_tokens,
      messages: [{ role: "user", content: prompt }],
    });
    res.status(200).json({ content: msg.content, model: r.model, degraded: !!r.degraded, spend: spendReport() });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
}
