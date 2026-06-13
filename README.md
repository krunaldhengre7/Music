# KD Studio — Deploy in ~10 minutes

This is your full app (the website **and** the AI backend) in one folder.
Deploying it gives you the things the in-chat preview can't do:

- 🎙 **Voice input** (the mic works on a real page, not in the sandbox)
- 🎬 **Cinematic AI video** via fal.ai (Kling / Veo)
- 📲 **Free weekly notifications** via Telegram
- 🔒 Your API keys stay **server-side**, never in the browser

You do **not** need to know how to code. Follow the steps in order.

---

## What you need first (one-time, ~3 min)

1. **A GitHub account** — free, at https://github.com/signup
2. **A Vercel account** — free, at https://vercel.com/signup → click **"Continue with GitHub"** (this links them automatically)
3. **Your Anthropic API key** — from https://console.anthropic.com → *API Keys* → *Create Key*. It starts with `sk-ant-`. Copy it somewhere safe.

That's the only required key. fal.ai and Telegram are optional add-ons (steps 6–7).

---

## Step 1 — Put this folder on GitHub

**Easiest way (no command line):**

1. Go to https://github.com/new
2. Repository name: `kd-studio` → keep it **Private** → click **Create repository**
3. On the next page, click **"uploading an existing file"** (a small link in the middle)
4. Drag **everything inside this folder** into the browser window
   - ⚠️ Drag the *contents* (the `src` folder, `api` folder, `package.json`, etc.) — not the outer zip
   - You can skip `node_modules` and `dist` if they exist; they're rebuilt automatically
5. Click **Commit changes**

Your code now lives on GitHub.

---

## Step 2 — Import it into Vercel

1. Go to https://vercel.com/new
2. You'll see your `kd-studio` repo in the list → click **Import**
3. Vercel auto-detects it's a Vite app — **leave every setting as-is**
4. **Before clicking Deploy**, expand the **"Environment Variables"** section (Step 3 below)

---

## Step 3 — Add your key

In that Environment Variables box:

1. Name: `ANTHROPIC_API_KEY`
2. Value: paste your `sk-ant-...` key
3. Click **Add**

(Optional extras — add the same way if you have them: `FAL_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`. See steps 6–7.)

---

## Step 4 — Deploy

1. Click the big **Deploy** button
2. Wait ~60 seconds (it's installing and building — the same build I already tested)
3. You'll get a confetti screen and a URL like `https://kd-studio-xxxx.vercel.app`
4. Click **Visit**

**That's your live app.** Open it on your phone or laptop.

---

## Step 5 — Use voice (now it works)

On your live URL (not the chat preview):

1. Upload a track, name it
2. Tap the 🎙 mic button
3. Your browser asks **"Allow microphone?"** → tap **Allow**
4. Speak: *"Make me a pre-teaser reel"*

The permission prompt appears because it's now **your** page, served over https, with no sandbox blocking the mic. The typed box still works too, anytime.

---

## Step 6 — (Optional) Turn on AI video — fal.ai

1. In Vercel: your project → **Settings → Environment Variables**
2. Add `FAL_KEY` = your fal key (from https://fal.ai/dashboard/keys)
3. Top-right of Vercel → **Deployments** → click the latest → **⋯ → Redeploy** (so the new key loads)
4. In the app, the **"Connect AI video"** panel: paste your Vercel URL → the cinematic Kling/Veo button lights up

⚠️ Rotate the fal key you pasted in chat earlier first — treat it as burned.

---

## Step 7 — (Optional) Free weekly notifications — Telegram

1. On Telegram, message **@BotFather** → send `/newbot` → follow prompts → it gives you a **token**
2. Add `TELEGRAM_BOT_TOKEN` = that token in Vercel env vars
3. Message your new bot once (say "hi"), then open in a browser:
   `https://api.telegram.org/bot<YOUR_TOKEN>/getUpdates`
   → find `"chat":{"id": 123456789` → that number is your chat id
4. Add `TELEGRAM_CHAT_ID` = that number → Redeploy

Every **Sunday 6:30 PM IST**, the agent plans next week and messages you. (Adjust the time in `vercel.json` — the schedule is in UTC.)

---

## Updating the app later

Change a file on GitHub (pencil icon → edit → commit) and Vercel **auto-redeploys** in ~60s. No extra steps.

---

## If something goes wrong

- **Build failed in Vercel** → open the build log; usually a file didn't upload. Re-drag the missing one.
- **App loads but generation errors** → the `ANTHROPIC_API_KEY` is missing or mistyped in env vars. Fix it → Redeploy.
- **Voice still blocked** → make sure you're on the `vercel.app` URL, not the chat preview, and that you tapped **Allow** on the prompt.
- **"Monthly budget reached"** → raise `MONTHLY_BUDGET_USD` in env vars → Redeploy.

---

## What's inside this folder (FYI)

```
src/App.jsx          the whole KD Studio app (voice agent, planner, video engine)
src/main.jsx         React entry point
index.html           page shell
api/generate.js      text generation — routes each task to the cheapest model
api/cinematic-video.js  fal.ai AI video (Fable refines the prompt first)
api/cron-weekly.js   the autonomous Sunday planner + notifier
lib/router.js        model routing + budget cap
lib/notify.js        Telegram / WhatsApp senders
lib/falVideo.js      Kling / Veo / WAN / LTX caller
vercel.json          the weekly cron schedule
.env.example         the list of every setting (copy names into Vercel)
```
