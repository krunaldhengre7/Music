/**
 * fal.ai VIDEO GENERATION
 * One key (FAL_KEY) unlocks Kling, Veo, WAN, LTX and more through one API.
 * fal uses an async queue: submit → poll status → fetch result.
 *
 * Get your key: https://fal.ai/dashboard/keys  → set FAL_KEY env var.
 * Free trial credits on signup; video is pay-per-use after that.
 */

// Friendly name → fal endpoint. Add more from https://fal.ai/models
export const VIDEO_MODELS = {
  // image-to-video (best quality — feeds your generated artwork as the first frame)
  kling:        "fal-ai/kling-video/v2/master/image-to-video",
  // text-to-video (no image needed)
  "kling-text": "fal-ai/kling-video/v2/master/text-to-video",
  veo:          "fal-ai/veo3",
  wan:          "fal-ai/wan-t2v",
  ltx:          "fal-ai/ltx-video",
};

const VALID_AR = ["16:9", "9:16", "1:1"];

export function buildVideoBody({ prompt, aspect_ratio = "9:16", duration = 5, image_url }) {
  if (!prompt) throw new Error("prompt required");
  if (!VALID_AR.includes(aspect_ratio)) aspect_ratio = "9:16";
  const body = {
    prompt: prompt.slice(0, 2000),
    aspect_ratio,
    duration: String(Math.min(Math.max(Number(duration) || 5, 5), 10)),
  };
  if (image_url) body.image_url = image_url; // image-to-video models only
  return body;
}

/**
 * Submit a job and poll until done. Returns { ok, videoUrl } or { ok:false, reason }.
 * Uses fal's REST queue API directly (no SDK dependency needed).
 */
export async function generateVideo({ model = "kling", prompt, aspect_ratio, duration, image_url, maxWaitMs = 180000 }) {
  const key = process.env.FAL_KEY;
  if (!key) return { ok: false, reason: "FAL_KEY not configured" };
  const endpoint = VIDEO_MODELS[model] || VIDEO_MODELS.kling;
  const body = buildVideoBody({ prompt, aspect_ratio, duration, image_url });

  // 1. Submit to the queue
  const submit = await fetch(`https://queue.fal.run/${endpoint}`, {
    method: "POST",
    headers: { Authorization: `Key ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!submit.ok) return { ok: false, reason: `submit failed (${submit.status})` };
  const { request_id, status_url, response_url } = await submit.json();
  if (!request_id) return { ok: false, reason: "no request_id returned" };

  // 2. Poll status
  const started = Date.now();
  const statusUrl = status_url || `https://queue.fal.run/${endpoint}/requests/${request_id}/status`;
  const resultUrl = response_url || `https://queue.fal.run/${endpoint}/requests/${request_id}`;
  while (Date.now() - started < maxWaitMs) {
    await new Promise((r) => setTimeout(r, 3000));
    const st = await fetch(statusUrl, { headers: { Authorization: `Key ${key}` } });
    if (!st.ok) continue;
    const s = await st.json();
    if (s.status === "COMPLETED") {
      const res = await fetch(resultUrl, { headers: { Authorization: `Key ${key}` } });
      const data = await res.json();
      const videoUrl = data?.video?.url || data?.video_url || data?.output?.video?.url;
      return videoUrl ? { ok: true, videoUrl, raw: data } : { ok: false, reason: "completed but no video url" };
    }
    if (s.status === "FAILED" || s.status === "ERROR") return { ok: false, reason: "generation failed" };
    // IN_QUEUE / IN_PROGRESS → keep polling
  }
  return { ok: false, reason: "timeout — try a shorter clip or check fal dashboard" };
}
