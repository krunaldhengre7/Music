/**
 * /api/cinematic-video — generate a REAL AI music-video clip via fal.ai.
 * Body: {
 *   video_prompt: string,   // the per-day prompt KD Studio already produces
 *   model?: "kling"|"kling-text"|"veo"|"wan"|"ltx",
 *   aspect_ratio?: "9:16"|"16:9"|"1:1",
 *   duration?: 5..10,
 *   image_url?: string,     // optional: your generated artwork as first frame (image-to-video)
 *   refine?: boolean        // if true, Fable rewrites the prompt for max cinematic quality first
 * }
 * Returns { ok, videoUrl, usedPrompt, model }
 *
 * Budget: AI video is the most expensive action. We gate it through the
 * router's strategy-tier budget so a runaway loop can't drain your wallet.
 */
import Anthropic from "@anthropic-ai/sdk";
import { generateVideo, VIDEO_MODELS } from "../lib/falVideo.js";
import { route } from "../lib/router.js";

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const VIDEO_COST_EST = Number(process.env.VIDEO_COST_USD || 0.5);

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  try {
    let { video_prompt, model = "kling", aspect_ratio = "9:16", duration = 5, image_url, refine = true } = req.body || {};
    if (!video_prompt) return res.status(400).json({ error: "video_prompt required" });
    if (!VIDEO_MODELS[model]) model = "kling";

    // Budget gate (reuses the strategy-tier allowance as a proxy for "expensive op")
    const r = route("strategy");
    if (r.degraded) return res.status(402).json({ error: "monthly budget reached — raise MONTHLY_BUDGET_USD or wait for reset" });

    // Optional: Fable refines the prompt into a cinematic shot description
    let usedPrompt = video_prompt;
    if (refine) {
      const msg = await client.messages.create({
        model: r.model, // MODEL_STRATEGY — set to claude-fable-5 for best results
        max_tokens: 300,
        messages: [{
          role: "user",
          content: `Rewrite this into a single vivid cinematic text-to-video prompt for an AI video model (Kling/Veo). Specify: shot type, camera movement, lighting, color palette, mood, and subject motion. No text overlays, no captions. Keep under 80 words, output ONLY the prompt:\n\n"${video_prompt}"`,
        }],
      });
      const txt = msg.content.filter((b) => b.type === "text").map((b) => b.text).join(" ").trim();
      if (txt) usedPrompt = txt;
    }

    const out = await generateVideo({ model, prompt: usedPrompt, aspect_ratio, duration, image_url });
    if (!out.ok) return res.status(502).json({ error: out.reason, usedPrompt, model });
    res.status(200).json({ ok: true, videoUrl: out.videoUrl, usedPrompt, model, estCostUsd: VIDEO_COST_EST });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
}
