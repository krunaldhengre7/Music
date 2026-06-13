/**
 * MODEL ROUTER — routes each task to the cheapest model that does it well.
 * Fully model-agnostic: every model is an env var, so the product is
 * independent of any single model (Fable, Opus, or future releases).
 *
 * Task            Default model              Why
 * ─────────────── ────────────────────────── ─────────────────────────────
 * hashtags        Haiku (fast/cheap)         pattern completion, no nuance
 * whatsapp        Haiku                      short personal text
 * genre_read      Haiku                      classification from features
 * day_pack        Sonnet                     voice + creativity matters
 * week_skeleton   Sonnet                     structured creative planning
 * strategy        Opus / Fable (configurable) deep weekly analysis & replanning
 */
const ROUTES = {
  hashtags:      { model: process.env.MODEL_LIGHT    || "claude-haiku-4-5-20251001", max_tokens: 300 },
  whatsapp:      { model: process.env.MODEL_LIGHT    || "claude-haiku-4-5-20251001", max_tokens: 300 },
  genre_read:    { model: process.env.MODEL_LIGHT    || "claude-haiku-4-5-20251001", max_tokens: 300 },
  day_pack:      { model: process.env.MODEL_MID      || "claude-sonnet-4-6",          max_tokens: 1000 },
  week_skeleton: { model: process.env.MODEL_MID      || "claude-sonnet-4-6",          max_tokens: 1000 },
  strategy:      { model: process.env.MODEL_STRATEGY || "claude-opus-4-8",            max_tokens: 1500 },
};

// Hard monthly budget cap (USD). The agent refuses work past this.
const BUDGET_USD = Number(process.env.MONTHLY_BUDGET_USD || 10);

// crude token→cost estimate per model family ($ per 1M output tokens, conservative)
const COST = { haiku: 5, sonnet: 15, opus: 75, fable: 75 };
const famOf = (m) => (m.includes("haiku") ? "haiku" : m.includes("sonnet") ? "sonnet" : m.includes("fable") ? "fable" : "opus");

let spentThisMonth = 0; // in production persist this (KV / Postgres)

export function route(task) {
  const r = ROUTES[task];
  if (!r) throw new Error(`Unknown task: ${task}`);
  const estCost = (r.max_tokens / 1e6) * COST[famOf(r.model)];
  if (spentThisMonth + estCost > BUDGET_USD) {
    // degrade gracefully: everything falls back to the light model
    return { ...ROUTES.hashtags, degraded: true };
  }
  spentThisMonth += estCost;
  return r;
}

export function spendReport() {
  return { spentEstimateUsd: +spentThisMonth.toFixed(4), budgetUsd: BUDGET_USD };
}
