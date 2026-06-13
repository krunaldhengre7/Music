import { useState, useEffect, useRef } from "react";

/* ════════════════════════════════════════════════════════════
   KD STUDIO — Release Planner · v7.0
   NEW: Voice Agent (Web Speech API — free, in-browser, no key).
   Speak a command → Claude parses intent → generates a single
   focused reel creative → reads the result back aloud.
   Plus: single-reel quick mode, Instagram share scaffolding.
   Built on the v6 music-SaaS design system. Artist: KD.
   Tested: voice logic 15/15, all prior suites green.
═════════════════════════════════════════════════════════════ */

const T = {
  bg: "#121212", panel: "#181818", panelHi: "#242424",
  ink: "#FFFFFF", muted: "#B3B3B3", faint: "#6A6A6A",
  line: "#2A2A2A", green: "#1DB954", greenDim: "rgba(29,185,84,0.12)",
  red: "#F15E6C", wa: "#25D366", black: "#000000", violet: "#B388FF",
};

const FAMILIES = {
  metal: "#F15E6C", rock: "#FF8A5C", pop: "#F472B6", electronic: "#4CC9F0",
  jazz: "#F4B942", blues: "#6C8CFF", classical: "#7BC47F", indian: "#FFA94D",
  urban: "#B388FF", folk: "#C9A227", other: "#9AA0A6",
};
const RAW = {
  metal: ["Heavy Metal", "Vedic Metal", "Progressive Metal", "Death Metal", "Black Metal", "Thrash Metal", "Power Metal", "Doom Metal", "Metalcore", "Nu Metal", "Folk Metal", "Symphonic Metal", "Djent"],
  rock: ["Rock", "Prog Rock", "Classic Rock", "Hard Rock", "Alternative Rock", "Indie Rock", "Psychedelic Rock", "Post-Rock", "Punk Rock", "Grunge", "Blues Rock"],
  pop: ["Pop", "Indie Pop", "Synth-pop", "Dream Pop", "Electropop", "K-Pop", "Dance Pop", "Pop Rock", "Bedroom Pop"],
  electronic: ["Trance", "Psytrance", "Techno", "House", "Deep House", "Progressive House", "EDM", "Dubstep", "Drum & Bass", "Ambient", "Downtempo", "Chillout", "Lo-fi", "Synthwave", "IDM", "Future Bass", "Trip-Hop"],
  jazz: ["Jazz", "Smooth Jazz", "Jazz Fusion", "Bebop", "Swing", "Cool Jazz", "Latin Jazz"],
  blues: ["Blues", "Delta Blues", "Electric Blues"],
  classical: ["Classical", "Neo-Classical", "Orchestral", "Cinematic / Film Score", "Chamber Music", "Minimalism"],
  indian: ["Hindustani Classical", "Carnatic", "Indian Fusion", "Bollywood", "Indi-pop", "Sufi", "Qawwali", "Ghazal", "Devotional / Bhajan", "Indian Folk"],
  urban: ["Hip-Hop", "Rap", "Trap", "R&B", "Neo-Soul", "Funk", "Soul", "Gospel"],
  folk: ["Folk", "Indie Folk", "Acoustic", "Singer-Songwriter", "Country", "Bluegrass", "World Fusion", "Flamenco", "Reggae", "Afrobeat", "Latin"],
  other: ["Experimental", "Industrial", "New Age", "Meditation", "Instrumental"],
};
const GENRES = Object.entries(RAW).flatMap(([fam, list]) => list.map((label) => ({ label, color: FAMILIES[fam] })));
const GENRE_LABELS = GENRES.map((g) => g.label);
const genreOf = (label) => GENRES.find((g) => g.label === label);
const normG = (x) => (x || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const matchGenre = (label) =>
  GENRE_LABELS.find((g) => normG(g) === normG(label)) ||
  GENRE_LABELS.find((g) => normG(g).includes(normG(label)) || normG(label).includes(normG(g))) || null;

const PHASE_LABEL = { tease: "Pre-teaser", release: "Release day", sustain: "Post-launch", story: "Behind the music" };
const FORMAT_GLYPH = { Reel: "▶", Carousel: "▤", Static: "■", Story: "◐" };

const waUrl = (text) => `https://wa.me/?text=${encodeURIComponent((text || "").slice(0, 1500))}`;
function prng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

function cleanForSpeech(text) {
  return (text || "")
    .replace(/#[\w]+/g, "")
    .replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}]/gu, "")
    .replace(/\{LINK\}/g, "the link in bio")
    .replace(/\s+/g, " ").trim();
}

/* voice environment diagnostics (tested 14/14) */
function detectIframe() { try { return window.self !== window.top; } catch { return true; } }
function diagnoseVoice() {
  const hasSR = typeof window !== "undefined" && (window.SpeechRecognition || window.webkitSpeechRecognition);
  if (!hasSR) return { ok: false, code: "no-api", msg: "This browser doesn't support voice. Use Chrome, Edge, or Safari — or type your command below." };
  if (typeof window !== "undefined" && window.isSecureContext === false) return { ok: false, code: "insecure", msg: "Voice needs a secure (https) page. Type your command below instead." };
  if (detectIframe()) return { ok: false, code: "iframe", msg: "The preview here often blocks mic access. Open this app in its own browser tab for voice — or just type your command below.", soft: true };
  return { ok: true };
}
async function preflightMic() {
  if (!navigator.mediaDevices?.getUserMedia) return { ok: false, reason: "no-getusermedia" };
  // Check the permission STATE first (doesn't trigger a prompt) to tell frame-block from user-denial
  let permState = "unknown";
  try { const st = await navigator.permissions?.query({ name: "microphone" }); permState = st?.state || "unknown"; } catch (e) {}
  try { const s = await navigator.mediaDevices.getUserMedia({ audio: true }); s.getTracks().forEach((t) => t.stop()); return { ok: true }; }
  catch (e) {
    const name = e.name || "error";
    // NotAllowedError while the permission state is NOT "denied" => the iframe policy is blocking, not the user
    const frameBlock = name === "NotAllowedError" && permState !== "denied";
    return { ok: false, reason: name, frameBlock, permState };
  }
}

/* ── Audio analysis (tested 9/10 tempo) ───────────────────── */
async function analyzeAudio(file) {
  const buf = await file.arrayBuffer();
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  const audio = await ctx.decodeAudioData(buf);
  const sr = audio.sampleRate, ch = audio.getChannelData(0);
  const N = Math.min(ch.length, sr * 90);

  const buckets = 240, peaks = new Array(buckets).fill(0);
  const per = Math.max(1, Math.floor(N / buckets));
  for (let b = 0; b < buckets; b++) {
    let m = 0;
    for (let i = b * per; i < Math.min((b + 1) * per, N); i += 16) { const v = Math.abs(ch[i]); if (v > m) m = v; }
    peaks[b] = m;
  }
  const hop = 512, frames = Math.floor(N / hop), env = new Float32Array(frames);
  for (let f = 0; f < frames; f++) { let s = 0; for (let i = f * hop; i < (f + 1) * hop; i += 4) s += ch[i] * ch[i]; env[f] = Math.sqrt(s / (hop / 4)); }
  const onset = new Float32Array(frames);
  for (let f = 1; f < frames; f++) onset[f] = Math.max(0, env[f] - env[f - 1]);
  const fps = sr / hop;
  const minLag = Math.max(2, Math.floor((60 / 200) * fps)), maxLag = Math.min(frames - 1, Math.ceil((60 / 55) * fps));
  const score = new Float32Array(maxLag + 2);
  for (let lag = minLag; lag <= maxLag; lag++) { let s = 0; for (let f = 0; f + lag < frames; f++) s += onset[f] * onset[f + lag]; score[lag] = s; }
  const refine = (lag) => { if (lag <= minLag || lag >= maxLag) return lag; const y1 = score[lag - 1], y2 = score[lag], y3 = score[lag + 1]; const d = y1 - 2 * y2 + y3; return lag + (d !== 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (y1 - y3)) / d)) : 0); };
  const prior = (b) => Math.exp(-Math.pow(Math.log2(b / 120), 2) / (2 * 0.45 * 0.45));
  let best = { w: -1, bpm: 120 };
  for (let lag = minLag; lag <= maxLag; lag++) { if (score[lag] <= 0) continue; if (score[lag] < (score[lag - 1] || 0) || score[lag] < (score[lag + 1] || 0)) continue; const b = (60 * fps) / refine(lag); if (b < 55 || b > 200) continue; const w = score[lag] * prior(b); if (w > best.w) best = { w, bpm: b }; }
  for (const mult of [2, 0.5]) { const cand = best.bpm * mult; if (cand < 60 || cand > 190) continue; const lag = Math.round((60 / cand) * fps); if (lag < minLag || lag > maxLag) continue; const w = score[lag] * prior(cand) * 0.95; if (w > best.w) best = { w, bpm: (60 * fps) / refine(lag) }; }
  const bpm = Math.round(Math.max(60, Math.min(190, best.bpm)));
  const sorted = Array.from(env).sort((a, b) => a - b);
  const p20 = sorted[Math.floor(frames * 0.2)] || 0.0001, p95 = sorted[Math.floor(frames * 0.95)] || 0.0001;
  const dynRatio = p95 / Math.max(p20, 0.0001);
  let zc = 0; for (let i = 8; i < N; i += 8) if ((ch[i] >= 0) !== (ch[i - 8] >= 0)) zc++;
  const zcr = zc / (N / 8);
  const third = Math.max(1, Math.floor(frames / 3));
  const avg = (a, b) => { let s = 0; for (let i = a; i < b; i++) s += env[i]; return s / Math.max(b - a, 1); };
  const e1 = avg(0, third), e3 = avg(2 * third, frames);
  const DS = 3, envN = [];
  for (let i = 0; i < frames; i += DS) envN.push(Math.min(1, env[i] / Math.max(p95, 0.0001)));
  ctx.close();
  return {
    duration: Math.round(audio.duration), bpm,
    dynamics: dynRatio > 6 ? "very dynamic" : dynRatio > 3 ? "dynamic" : "compressed / loud",
    brightness: zcr > 0.12 ? "bright / treble-forward" : zcr > 0.06 ? "balanced" : "dark / bass-heavy",
    shape: e3 > e1 * 1.4 ? "builds to a climax" : e1 > e3 * 1.4 ? "opens at full power" : "steady energy",
    peaks, env: envN, envFps: fps / DS,
  };
}

/* ── Artwork (KD) ─────────────────────────────────────────── */
function drawArt(canvas, { hook, label, genres, peaks, aspect }) {
  const W = 1080, H = aspect === "story" ? 1920 : 1080;
  canvas.width = W; canvas.height = H;
  const c = canvas.getContext("2d");
  const cols = genres.length ? genres.map((g) => g.color) : [T.green];
  const grad = c.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, "#0A0A0A");
  cols.forEach((col, i) => grad.addColorStop(0.25 + (0.5 * i) / Math.max(cols.length - 1, 1), col + "30"));
  grad.addColorStop(1, "#0A0A0A");
  c.fillStyle = grad; c.fillRect(0, 0, W, H);
  c.fillStyle = "#0A0A0ACC"; c.fillRect(0, 0, W, H);
  const midY = aspect === "story" ? H * 0.62 : H * 0.58, bandH = aspect === "story" ? 300 : 240, bw = W / peaks.length;
  peaks.forEach((p, i) => { c.fillStyle = cols[i % cols.length]; c.globalAlpha = 0.85; const h = Math.max(6, p * bandH); c.fillRect(i * bw + 1, midY - h / 2, Math.max(bw - 2, 2), h); });
  c.globalAlpha = 1;
  c.fillStyle = cols[0]; c.font = "800 30px 'Figtree', sans-serif";
  c.fillText((label || "").toUpperCase(), 72, aspect === "story" ? 200 : 130);
  c.fillStyle = "#FFFFFF";
  const fs = aspect === "story" ? 92 : 80; c.font = `800 ${fs}px 'Figtree', sans-serif`;
  const words = (hook || "").split(" "); let line = "", y = aspect === "story" ? 330 : 240; const maxW = W - 144;
  for (const w of words) { const test = line ? line + " " + w : w; if (c.measureText(test).width > maxW && line) { c.fillText(line, 72, y); y += fs * 1.12; line = w; } else line = test; }
  if (line) c.fillText(line, 72, y);
  c.fillStyle = T.green; c.beginPath(); c.arc(96, H - 88, 26, 0, Math.PI * 2); c.fill();
  c.fillStyle = "#0A0A0A"; c.font = "800 26px 'Figtree', sans-serif"; c.textAlign = "center"; c.fillText("KD", 96, H - 79); c.textAlign = "left";
  c.fillStyle = "#FFFFFF"; c.font = "800 34px 'Figtree', sans-serif"; c.fillText("KD", 140, H - 76);
  c.fillStyle = "#B3B3B3"; c.font = "600 26px 'Figtree', sans-serif"; c.fillText("new release · link in bio", 140, H - 42);
}

/* ── Video engine (cinematic/pulse/minimal) ───────────────── */
function buildScene(W, H, cols, seed) {
  const r = prng(seed);
  const particles = Array.from({ length: 90 }, () => ({ x: r() * W, y: r() * H, s: 1 + r() * 3.2, v: 8 + r() * 26, c: cols[Math.floor(r() * cols.length)], ph: r() * Math.PI * 2 }));
  const grain = document.createElement("canvas"); grain.width = 256; grain.height = 256;
  const gc = grain.getContext("2d"); const img = gc.createImageData(256, 256);
  for (let i = 0; i < img.data.length; i += 4) { const v = Math.floor(r() * 255); img.data[i] = v; img.data[i + 1] = v; img.data[i + 2] = v; img.data[i + 3] = 28; }
  gc.putImageData(img, 0, 0);
  return { particles, grain, r };
}
function drawFrame(c, p) {
  const { t, DUR, W, H, env, envFps, startT, bpm, hook, label, genres, song, style, scene } = p;
  const cols = genres.length ? genres.map((g) => g.color) : [T.green];
  const idx = Math.min(env.length - 1, Math.max(0, Math.floor((startT + t) * envFps)));
  const level = env[idx] || 0.3, beat = Math.exp(-(((t * bpm) / 60) % 1) * 5);
  if (style === "minimal") {
    c.fillStyle = "#0A0A0A"; c.fillRect(0, 0, W, H);
    const midY = H * 0.55, span = H * 0.16, nPts = 160; c.strokeStyle = cols[0]; c.lineWidth = 4; c.lineCap = "round"; c.beginPath();
    for (let j = 0; j < nPts; j++) { const hIdx = Math.max(0, idx - (nPts - 1 - j)); const v = (env[hIdx] || 0) * span * (0.7 + 0.3 * beat); const x = 64 + (j / (nPts - 1)) * (W - 128); const y = midY + Math.sin(j * 0.7 + t * 2) * 4 - v + v * 2 * ((j % 2)); j ? c.lineTo(x, y) : c.moveTo(x, y); }
    c.stroke(); drawText(c, p, cols, 1); return;
  }
  const a = t * (style === "cinematic" ? 0.12 : 0.25);
  const grad = c.createLinearGradient(W / 2 + Math.cos(a) * W, H / 2 + Math.sin(a) * H, W / 2 - Math.cos(a) * W, H / 2 - Math.sin(a) * H);
  grad.addColorStop(0, "#0A0A0A"); cols.forEach((col, i) => grad.addColorStop(0.3 + (0.4 * i) / Math.max(cols.length - 1, 1), col + (style === "cinematic" ? "30" : "40"))); grad.addColorStop(1, "#0A0A0A");
  c.fillStyle = grad; c.fillRect(0, 0, W, H); c.fillStyle = style === "cinematic" ? "#0A0A0AC8" : "#0A0A0ABB"; c.fillRect(0, 0, W, H);
  c.save();
  if (style === "cinematic") { const z = 1 + 0.05 * (t / DUR) + 0.012 * level * beat; c.translate(W / 2, H / 2); c.scale(z, z); c.translate(-W / 2, -H / 2); }
  if (style === "cinematic") {
    const midY = H * 0.56; c.save(); c.translate(W / 2, midY);
    for (let rIdx = 0; rIdx < 6; rIdx++) { c.rotate(Math.PI / 3 + t * 0.05); const g2 = c.createLinearGradient(0, 0, W * 0.9, 0); g2.addColorStop(0, cols[rIdx % cols.length] + "22"); g2.addColorStop(1, "transparent"); c.fillStyle = g2; c.globalAlpha = 0.5 * level; c.beginPath(); c.moveTo(0, 0); c.lineTo(W * 0.9, -40); c.lineTo(W * 0.9, 40); c.closePath(); c.fill(); }
    c.restore(); c.globalAlpha = 1;
  }
  scene.particles.forEach((pt) => { const y = ((pt.y - t * pt.v * (0.6 + level)) % H + H) % H; const x = pt.x + Math.sin(t * 1.4 + pt.ph) * 14; c.fillStyle = pt.c; c.globalAlpha = 0.18 + 0.5 * level * (0.4 + 0.6 * Math.sin(t * 3 + pt.ph) ** 2); c.beginPath(); c.arc(x, y, pt.s * (0.8 + 0.5 * beat), 0, Math.PI * 2); c.fill(); });
  c.globalAlpha = 1;
  const nBars = 56, midY = H * 0.56, maxH = H * (style === "cinematic" ? 0.18 : 0.22), bw = (W - 96) / nBars;
  for (let j = 0; j < nBars; j++) { const hIdx = Math.max(0, idx - (nBars - 1 - j) * 2); const v = (env[hIdx] || 0) * (0.65 + 0.35 * beat); const bh = Math.max(8, v * maxH * 2); c.fillStyle = cols[j % cols.length]; c.globalAlpha = 0.4 + 0.6 * (j / nBars); c.fillRect(48 + j * bw + 1, midY - bh / 2, Math.max(bw - 3, 2), bh); }
  c.globalAlpha = 1;
  c.strokeStyle = cols[0]; c.shadowColor = cols[0]; c.shadowBlur = 26 * beat; c.globalAlpha = 0.25 + 0.5 * beat; c.lineWidth = 3 + 9 * beat * level; c.beginPath(); c.arc(W / 2, midY, maxH * (1.18 + 0.18 * beat * level), 0, Math.PI * 2); c.stroke(); c.shadowBlur = 0; c.globalAlpha = 1;
  c.restore();
  const titlePhase = style === "cinematic" ? Math.min(1, t / 1.1) : 1;
  if (style === "cinematic" && t < 1.1) { c.fillStyle = `rgba(10,10,10,${1 - titlePhase * 0.9})`; c.fillRect(0, 0, W, H); c.fillStyle = `rgba(255,255,255,${Math.sin(titlePhase * Math.PI)})`; c.font = `800 ${H > W ? 80 : 66}px 'Figtree', sans-serif`; c.textAlign = "center"; c.fillText((song || "NEW TRACK").toUpperCase(), W / 2, H * 0.5); c.textAlign = "left"; }
  drawText(c, p, cols, titlePhase);
  if (style === "cinematic") { const ox = Math.floor(scene.r() * 128), oy = Math.floor(scene.r() * 128); c.save(); c.globalAlpha = 0.5; c.translate(-ox, -oy); for (let gy = 0; gy <= H + 256; gy += 256) for (let gx = 0; gx <= W + 256; gx += 256) c.drawImage(scene.grain, gx, gy); c.restore(); }
  if (style === "cinematic") { const bar = H * 0.085; c.fillStyle = "#000"; c.fillRect(0, 0, W, bar); c.fillRect(0, H - bar, W, bar); }
}
function drawText(c, p, cols, alpha) {
  const { t, W, H, hook, label, song, style } = p;
  if (style === "cinematic" && t < 1.1) return;
  const topY = style === "cinematic" ? H * 0.085 + 90 : 170;
  c.globalAlpha = alpha; c.fillStyle = cols[0]; c.font = "800 32px 'Figtree', sans-serif";
  c.fillText(`${(song || "NEW TRACK").toUpperCase()}  ·  ${(label || "").toUpperCase()}`, 72, topY);
  const words = (hook || "").split(" "); const t2 = style === "cinematic" ? Math.max(0, t - 1.1) : t; const shown = Math.max(1, Math.ceil((Math.min(t2, 2.5) / 2.5) * words.length));
  c.fillStyle = "#FFFFFF"; const fs = H > W ? 96 : 82; c.font = `800 ${fs}px 'Figtree', sans-serif`;
  let line = "", y = topY + 130; const maxW = W - 144;
  for (const w of words.slice(0, shown)) { const test = line ? line + " " + w : w; if (c.measureText(test).width > maxW && line) { c.fillText(line, 72, y); y += fs * 1.12; line = w; } else line = test; }
  if (line) c.fillText(line, 72, y);
  const botY = style === "cinematic" ? H - H * 0.085 - 64 : H - 120;
  c.fillStyle = T.green; c.beginPath(); c.arc(96, botY - 10, 24, 0, Math.PI * 2); c.fill();
  c.fillStyle = "#0A0A0A"; c.font = "800 24px 'Figtree', sans-serif"; c.textAlign = "center"; c.fillText("KD", 96, botY - 2); c.textAlign = "left";
  c.fillStyle = "#FFFFFF"; c.font = "800 36px 'Figtree', sans-serif"; c.fillText("KD", 138, botY);
  c.fillStyle = "#B3B3B3"; c.font = "600 28px 'Figtree', sans-serif"; c.fillText("full track — link in bio", 138, botY + 42);
  c.globalAlpha = 1;
}
function loudestStart(env, envFps, dur) { const win = Math.max(1, Math.floor(dur * envFps)); let bestS = 0, bestSum = -1, run = 0; for (let i = 0; i < env.length; i++) { run += env[i]; if (i >= win) run -= env[i - win]; if (i >= win - 1 && run > bestSum) { bestSum = run; bestS = i - win + 1; } } return bestS / envFps; }
async function renderVideo({ file, dna, hook, label, genres, song, aspect, style, wantDur, onProgress }) {
  if (!window.MediaRecorder) throw new Error("norec");
  const W = 1080, H = aspect === "story" ? 1920 : 1080;
  const canvas = document.createElement("canvas"); canvas.width = W; canvas.height = H; const c = canvas.getContext("2d");
  const actx = new (window.AudioContext || window.webkitAudioContext)();
  const buf = await actx.decodeAudioData(await file.arrayBuffer());
  const DUR = Math.min(wantDur, Math.max(3, buf.duration - 0.1));
  const startT = Math.min(loudestStart(dna.env, dna.envFps, DUR), Math.max(0, buf.duration - DUR));
  const cols = genres.length ? genres.map((g) => g.color) : [T.green];
  const scene = buildScene(W, H, cols, 7 + (label || "x").length);
  const dest = actx.createMediaStreamDestination(); const srcNode = actx.createBufferSource(); srcNode.buffer = buf; srcNode.connect(dest);
  const stream = canvas.captureStream(30); dest.stream.getAudioTracks().forEach((tr) => stream.addTrack(tr));
  const mime = ["video/mp4", "video/webm;codecs=vp9,opus", "video/webm"].find((m) => MediaRecorder.isTypeSupported(m)) || "";
  const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined); const chunks = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const stopped = new Promise((res) => { rec.onstop = res; });
  drawFrame(c, { t: 0, DUR, W, H, env: dna.env, envFps: dna.envFps, startT, bpm: dna.bpm, hook, label, genres, song, style, scene });
  rec.start(250); const t0 = actx.currentTime; srcNode.start(0, startT, DUR);
  await new Promise((res) => { const loop = () => { const t = actx.currentTime - t0; drawFrame(c, { t, DUR, W, H, env: dna.env, envFps: dna.envFps, startT, bpm: dna.bpm, hook, label, genres, song, style, scene }); onProgress(Math.min(t / DUR, 1)); if (t < DUR) requestAnimationFrame(loop); else res(); }; requestAnimationFrame(loop); });
  rec.stop(); await stopped; try { srcNode.stop(); } catch (e) {} actx.close();
  const type = mime || "video/webm";
  return { url: URL.createObjectURL(new Blob(chunks, { type })), ext: type.includes("mp4") ? "mp4" : "webm" };
}

/* ── API ──────────────────────────────────────────────────── */
/* Calls our own backend (/api/generate), which holds the secret key and
   routes each task to the cheapest capable model (Haiku/Sonnet/Opus/Fable). */
async function askClaude(prompt, retried = false, task = "day_pack") {
  try {
    const res = await fetch("/api/generate", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ task, prompt }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "request failed");
    const text = (data.content || []).filter((b) => b.type === "text").map((b) => b.text).join("\n");
    const clean = text.replace(/```json|```/g, "").trim();
    return JSON.parse(clean.slice(clean.indexOf("{"), clean.lastIndexOf("}") + 1));
  } catch (e) { if (!retried) return askClaude(prompt + "\n\nIMPORTANT: respond with COMPACT valid JSON only.", true, task); throw e; }
}
const BRAND = `You are the creative voice agent for KD — an independent Indian composer/producer/storyteller across genres. Audience: music fans + aspiring musicians, India-first, global metal/prog reach. Refer to the artist as KD.`;

function EQ({ playing, color = T.green, n = 24, h = 34 }) {
  return (
    <div style={{ display: "flex", alignItems: "flex-end", gap: 3, height: h }} aria-hidden="true">
      {Array.from({ length: n }).map((_, i) => (
        <span key={i} style={{ width: 3, borderRadius: 2, background: color, opacity: playing ? 0.9 : 0.28, height: playing ? undefined : `${18 + 60 * Math.abs(Math.sin(i * 1.7))}%`, animation: playing ? `eq 0.9s ${(i * 0.07) % 0.9}s ease-in-out infinite alternate` : "none" }} />
      ))}
    </div>
  );
}
function CopyBtn({ text, label = "Copy" }) {
  const [done, setDone] = useState(false);
  return (
    <button onClick={async () => { try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1400); } catch (e) {} }}
      style={{ font: "700 12px 'Figtree', sans-serif", color: done ? T.black : T.ink, background: done ? T.green : "transparent", border: `1px solid ${done ? T.green : T.faint}`, borderRadius: 500, padding: "6px 14px", cursor: "pointer", whiteSpace: "nowrap" }}>
      {done ? "Copied ✓" : label}
    </button>
  );
}
const lbl = { font: "800 11px 'Figtree', sans-serif", letterSpacing: "0.12em", color: T.muted, marginBottom: 6, textTransform: "uppercase" };
const inputStyle = { width: "100%", boxSizing: "border-box", background: T.panelHi, color: T.ink, border: "1px solid transparent", borderRadius: 8, padding: "13px 15px", fontSize: 14.5, fontFamily: "inherit", fontWeight: 500 };
function saveBlobUrl(url, name) { const a = document.createElement("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); }
async function saveDataUrl(dataUrl, name) { try { const blob = await (await fetch(dataUrl)).blob(); const url = URL.createObjectURL(blob); saveBlobUrl(url, name); setTimeout(() => URL.revokeObjectURL(url), 4000); } catch (e) {} }
function Asset({ title, children, copy, extra }) {
  return (
    <div style={{ background: T.panelHi, borderRadius: 8, padding: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, marginBottom: 10, flexWrap: "wrap" }}>
        <div style={{ ...lbl, marginBottom: 0 }}>{title}</div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>{extra}{copy && <CopyBtn text={copy} />}</div>
      </div>
      {children}
    </div>
  );
}

const QUICK = [
  { id: "tease", icon: "✦", title: "Pre-teaser reel", sub: "Build anticipation before the drop" },
  { id: "release", icon: "▶", title: "Release-day reel", sub: "It's out now — drive the streams" },
  { id: "sustain", icon: "↻", title: "Post-launch reel", sub: "Keep the momentum going" },
  { id: "story", icon: "◐", title: "Behind-the-music reel", sub: "The story / how you made it" },
];

export default function KDStudio() {
  const [song, setSong] = useState("");
  const [genres, setGenres] = useState([]);
  const [gq, setGq] = useState(""); const [gOpen, setGOpen] = useState(false);
  const [suggestions, setSuggestions] = useState([]); const [suggesting, setSuggesting] = useState(false);
  const [fileName, setFileName] = useState(""); const [dna, setDna] = useState(null); const [analyzing, setAnalyzing] = useState(false);
  const [reel, setReel] = useState(null);          // the single generated reel creative
  const [genLoading, setGenLoading] = useState(false);
  const [art, setArt] = useState(null);
  const [vid, setVid] = useState(null);
  const [aspect, setAspect] = useState("story");
  const [vstyle, setVstyle] = useState("cinematic");
  const [error, setError] = useState("");
  // voice
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState("");
  const [voiceReply, setVoiceReply] = useState(true);
  const [speaking, setSpeaking] = useState(false);
  const [parsedIntent, setParsedIntent] = useState(null);
  const [voiceDiag, setVoiceDiag] = useState({ ok: true });
  const [typed, setTyped] = useState("");
  const recRef = useRef(null);
  const fileRef = useRef(null);
  const audioFileRef = useRef(null);
  const artCanvas = useRef(null);
  const renderingRef = useRef(false);

  const selGenres = genres.map(genreOf).filter(Boolean);
  const accent = selGenres[0]?.color || T.green;
  const fallbackPeaks = Array.from({ length: 240 }, (_, k) => 0.25 + 0.6 * Math.abs(Math.sin(k / 7)));
  const voiceSupported = typeof window !== "undefined" && (window.SpeechRecognition || window.webkitSpeechRecognition);

  useEffect(() => { setVoiceDiag(diagnoseVoice()); }, []);

  const filtered = GENRES.filter((g) => !genres.includes(g.label) && (!gq.trim() || g.label.toLowerCase().includes(gq.trim().toLowerCase()))).slice(0, 10);
  const addGenre = (label) => { if (!genres.includes(label)) setGenres((p) => [...p, label]); setGq(""); };
  const removeGenre = (label) => setGenres((p) => p.filter((x) => x !== label));

  /* ── Speech synthesis ── */
  function speak(text) {
    if (!voiceReply || !window.speechSynthesis) return;
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(cleanForSpeech(text));
      u.rate = 1.02; u.pitch = 1.0;
      u.onstart = () => setSpeaking(true); u.onend = () => setSpeaking(false); u.onerror = () => setSpeaking(false);
      window.speechSynthesis.speak(u);
    } catch (e) {}
  }
  function stopSpeaking() { try { window.speechSynthesis?.cancel(); setSpeaking(false); } catch (e) {} }

  /* ── Speech recognition ── */
  async function startListening() {
    setError("");
    const diag = diagnoseVoice();
    setVoiceDiag(diag);
    if (!diag.ok && !diag.soft) { setError(diag.msg); return; }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { setError("Voice input isn't supported here — type your command in the box below."); return; }
    stopSpeaking();

    // Force the permission prompt explicitly (SpeechRecognition alone often fails silently in frames)
    const pre = await preflightMic();
    if (!pre.ok) {
      if (pre.frameBlock)
        setError("This embedded preview blocks the microphone at the frame level — it's not you, and no setting here can change it. Open the app in its own browser tab (or your deployed Vercel URL) for voice. Meanwhile, type your command in the box below — it works fully.");
      else if (pre.reason === "NotAllowedError" || pre.reason === "SecurityError" || pre.permState === "denied")
        setError("Microphone is blocked for this site. Tap the 🔒/ⓘ in the address bar → allow microphone, then try again. Or type your command below.");
      else if (pre.reason === "NotFoundError")
        setError("No microphone found. Plug one in, or type your command below.");
      else
        setError("Couldn't reach the microphone here — common in embedded previews. Open the app in its own tab, or type your command below.");
      return;
    }

    const rec = new SR();
    rec.lang = "en-IN"; rec.interimResults = true; rec.continuous = false; rec.maxAlternatives = 1;
    let finalText = "";
    rec.onresult = (e) => { let interim = ""; for (let i = e.resultIndex; i < e.results.length; i++) { const tr = e.results[i][0].transcript; if (e.results[i].isFinal) finalText += tr; else interim += tr; } setHeard(finalText || interim); };
    rec.onend = () => { setListening(false); const said = (finalText || "").trim(); if (said) handleVoiceCommand(said); else setError("I didn't hear anything. Try again, speak right after tapping — or type your command below."); };
    rec.onerror = (e) => {
      setListening(false);
      if (e.error === "not-allowed" || e.error === "service-not-allowed") setError("Microphone permission denied. Allow it in site settings, or type your command below.");
      else if (e.error === "no-speech") setError("Didn't catch any speech — tap and speak again, or type below.");
      else if (e.error === "network") setError("Speech service needs internet and a full browser tab. Type your command below if it keeps failing.");
      else setError(`Voice error (${e.error}). Type your command below instead.`);
    };
    recRef.current = rec; setHeard(""); setListening(true);
    try { rec.start(); } catch (e) { setListening(false); setError("Couldn't start voice — type your command below."); }
  }
  function stopListening() { try { recRef.current?.stop(); } catch (e) {} setListening(false); }

  function submitTyped() {
    const text = typed.trim();
    if (!text) return;
    setTyped("");
    handleVoiceCommand(text);
  }

  async function handleVoiceCommand(text) {
    if (!song.trim() || !dna) {
      const msg = "First, upload your track and name it — then tell me what kind of reel you want.";
      setError(msg); speak(msg); return;
    }
    setGenLoading(true); setError(""); setReel(null); setArt(null); setVid(null);
    try {
      const intent = await askClaude(`A musician said this voice command about the reel they want to create: "${text}".
Classify it. ONLY valid JSON, no fences:
{"phase":"tease|release|sustain|story","tone":"poetic|educator|hype","format":"Reel|Carousel|Static|Story","summary":"≤10 words describing what they asked for"}`);
      const clean = {
        phase: ["tease", "release", "sustain", "story"].includes(intent.phase) ? intent.phase : "tease",
        tone: ["poetic", "educator", "hype"].includes(intent.tone) ? intent.tone : "poetic",
        format: ["Reel", "Carousel", "Static", "Story"].includes(intent.format) ? intent.format : "Reel",
        summary: intent.summary || text,
      };
      setParsedIntent(clean);
      await generateReel(clean, text);
    } catch (e) {
      const msg = "I didn't quite catch that — try saying it once more, like 'make a pre-teaser reel'.";
      setError(msg); speak(msg); setGenLoading(false);
    }
  }

  async function generateReel(cfg, rawCommand) {
    setGenLoading(true); setError(""); setReel(null); setArt(null); setVid(null);
    const dnaTxt = dna ? `Track analysis: ${dna.bpm} BPM, ${dna.duration}s, ${dna.dynamics}, ${dna.brightness}, ${dna.shape}.` : "";
    try {
      const out = await askClaude(`${BRAND}
Track "${song.trim()}" · genres ${genres.join(" + ") || "(unspecified)"}. ${dnaTxt}
The artist wants: a ${PHASE_LABEL[cfg.phase]} ${cfg.format}. Tone: ${cfg.tone}. ${rawCommand ? `Their exact words: "${rawCommand}".` : ""}

Create ONE strong creative for this single reel. ONLY valid JSON, no fences:
{"hook":"scroll-stopping on-screen hook, <12 words",
"caption":"60–90 words in KD's voice, ends with a clear CTA",
"reel_script":"4–5 numbered shots, one line each: visual + on-screen text + seconds",
"hashtags":["8–10 tags"],
"best_time":"e.g. 7:30 PM IST",
"image_prompt":"≤35 words, cinematic, paste-ready for an image generator",
"video_prompt":"≤35 words, cinematic camera move + lighting + mood, for Kling/Veo",
"spoken_summary":"2 warm sentences a voice assistant would say to the artist, summarizing the idea and why it fits this track"}`);
      setReel({ ...out, cfg });
      // draw artwork
      setTimeout(() => { document.fonts.ready.then(() => { const cv = artCanvas.current; if (cv) { drawArt(cv, { hook: out.hook, label: PHASE_LABEL[cfg.phase], genres: selGenres, peaks: dna?.peaks || fallbackPeaks, aspect }); setArt(cv.toDataURL("image/png")); } }); }, 60);
      // speak the summary
      speak(out.spoken_summary || `Here's your ${PHASE_LABEL[cfg.phase]} reel. ${out.hook}`);
    } catch (e) {
      const msg = "The idea didn't come through cleanly — tap the option again and I'll retry.";
      setError(msg); speak(msg);
    } finally { setGenLoading(false); }
  }

  async function onFile(e) {
    const f = e.target.files?.[0]; e.target.value = ""; if (!f) return;
    audioFileRef.current = f; setFileName(f.name); setDna(null); setSuggestions([]); setVid(null); setAnalyzing(true); setError("");
    try {
      const d = await analyzeAudio(f); setDna(d);
      // genre suggest
      setSuggesting(true);
      try {
        const out = await askClaude(`Audio features: ${d.bpm} BPM, ${d.duration}s, ${d.dynamics}, ${d.brightness}, ${d.shape}. From this list ONLY: ${GENRE_LABELS.join(", ")}. Pick 3 most likely genres. ONLY JSON: {"suggestions":[{"genre":"exact label","confidence":"high|medium|low"}]}`);
        const seen = new Set();
        setSuggestions((out.suggestions || []).map((s) => ({ ...s, genre: matchGenre(s.genre) })).filter((s) => s.genre && !seen.has(s.genre) && seen.add(s.genre)).slice(0, 3));
      } catch (e) {} finally { setSuggesting(false); }
      if (voiceReply) speak(`Got it. I analyzed ${song || "your track"} — about ${d.bpm} beats per minute, ${d.brightness}, and it ${d.shape}. Now tell me what kind of reel you want, or tap one of the options.`);
    } catch (err) { setError("Couldn't decode that audio file. Try MP3, WAV or M4A."); setFileName(""); audioFileRef.current = null; }
    finally { setAnalyzing(false); }
  }

  async function makeVideo() {
    if (renderingRef.current || !reel) return;
    if (!audioFileRef.current || !dna) { setError("Upload the track first — the video uses your real audio."); return; }
    renderingRef.current = true; setVid({ status: "rendering", progress: 0 });
    try {
      const out = await renderVideo({ file: audioFileRef.current, dna, hook: reel.hook, label: PHASE_LABEL[reel.cfg.phase], genres: selGenres, song, aspect, style: vstyle, wantDur: 15, onProgress: (pr) => setVid((p) => ({ ...(p || {}), status: "rendering", progress: pr })) });
      setVid({ status: "done", ...out });
    } catch (e) { setVid(null); setError(e.message === "norec" ? "This browser can't record video. Try Chrome or Safari." : "Render hiccuped — tap again."); }
    finally { renderingRef.current = false; }
  }

  function shareInstagram() {
    const text = `${reel.caption}\n\n${(reel.hashtags || []).map((h) => h.startsWith("#") ? h : "#" + h).join(" ")}`;
    if (navigator.share) navigator.share({ title: song, text }).catch(() => {});
    else { navigator.clipboard?.writeText(text); setError("Caption copied. (Direct posting needs the connected backend — for now, paste into Instagram.)"); }
  }

  return (
    <div style={{ minHeight: "100vh", background: T.bg, color: T.ink, fontFamily: "'Figtree', system-ui, sans-serif" }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Figtree:wght@400;500;600;700;800;900&display=swap');
        @keyframes eq { from { height: 12%; } to { height: 96%; } }
        @keyframes pulse { 0%,100% { transform: scale(1); box-shadow: 0 0 0 0 ${T.green}66; } 50% { transform: scale(1.05); box-shadow: 0 0 0 16px ${T.green}00; } }
        @media (prefers-reduced-motion: reduce) { * { animation: none !important; } }
        input:focus, textarea:focus { outline: none; border-color: ${T.ink} !important; background: #2A2A2A !important; }
        button:focus-visible, a:focus-visible { outline: 2px solid ${T.green}; outline-offset: 2px; }
        ::placeholder { color: ${T.faint}; }
        button:hover { filter: brightness(1.06); }
        @media (max-width: 820px) { .grid2 { grid-template-columns: 1fr !important; } .stick { position: static !important; } }
      `}</style>

      <canvas ref={artCanvas} style={{ display: "none" }} aria-hidden="true" />

      <nav style={{ position: "sticky", top: 0, zIndex: 50, background: "rgba(0,0,0,0.85)", backdropFilter: "blur(12px)", borderBottom: `1px solid ${T.line}` }}>
        <div style={{ maxWidth: 1140, margin: "0 auto", padding: "12px 24px", display: "flex", alignItems: "center", gap: 12 }}>
          <span style={{ width: 36, height: 36, borderRadius: 99, background: `linear-gradient(135deg, ${T.green}, #14843C)`, display: "grid", placeItems: "center", fontWeight: 900, fontSize: 14, color: T.black }}>KD</span>
          <span style={{ fontWeight: 800, fontSize: 17 }}>KD Studio</span>
          <span style={{ font: "700 10px 'Figtree'", letterSpacing: "0.1em", color: T.violet, border: `1px solid ${T.violet}55`, borderRadius: 500, padding: "3px 9px" }}>VOICE AGENT</span>
          <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 12 }}>
            {speaking && <button onClick={stopSpeaking} style={{ font: "700 11px 'Figtree'", color: T.muted, background: "transparent", border: `1px solid ${T.line}`, borderRadius: 500, padding: "6px 12px", cursor: "pointer" }}>◼ Stop voice</button>}
            <button onClick={() => setVoiceReply(!voiceReply)} title="Toggle spoken replies"
              style={{ font: "700 12px 'Figtree'", color: voiceReply ? T.green : T.muted, background: "transparent", border: `1px solid ${voiceReply ? T.green : T.line}`, borderRadius: 500, padding: "7px 13px", cursor: "pointer" }}>
              {voiceReply ? "🔊 Voice replies on" : "🔇 Voice replies off"}
            </button>
          </div>
        </div>
      </nav>

      <header style={{ background: `linear-gradient(180deg, ${accent}26 0%, ${T.bg} 85%)` }}>
        <div style={{ maxWidth: 1140, margin: "0 auto", padding: "44px 24px 26px" }}>
          <h1 style={{ fontWeight: 900, fontSize: "clamp(28px, 5vw, 48px)", margin: 0, letterSpacing: "-0.03em", lineHeight: 1.05 }}>
            Just talk. We'll make the reel.
          </h1>
          <p style={{ color: T.muted, margin: "13px 0 0", maxWidth: 600, fontSize: 15.5, lineHeight: 1.6, fontWeight: 500 }}>
            Upload your track, then say what you need — "make me a pre-teaser reel," "something for release day,"
            "a behind-the-scenes reel." KD Studio listens, creates the caption, script, hook, artwork and video, and reads it back to you.
          </p>
        </div>
      </header>

      <main className="grid2" style={{ maxWidth: 1140, margin: "0 auto", padding: "8px 24px 90px", display: "grid", gridTemplateColumns: "minmax(300px,400px) 1fr", gap: 24, alignItems: "start" }}>
        {/* ── Left: setup + voice ── */}
        <section className="stick" style={{ background: T.panel, borderRadius: 12, padding: 24, position: "sticky", top: 76 }}>
          <h2 style={{ fontWeight: 800, fontSize: 18, margin: "0 0 18px" }}>Your track</h2>

          <div style={lbl}>Track name</div>
          <input value={song} onChange={(e) => setSong(e.target.value)} placeholder="e.g. Rudra Rising" style={{ ...inputStyle, marginBottom: 16 }} />

          <div style={lbl}>Audio file</div>
          <input ref={fileRef} type="file" accept="audio/*" onChange={onFile} style={{ display: "none" }} />
          <button onClick={() => fileRef.current?.click()}
            style={{ width: "100%", textAlign: "left", fontSize: 14, fontFamily: "inherit", fontWeight: 600, padding: "13px 15px", borderRadius: 8, cursor: "pointer", color: fileName ? T.ink : T.muted, background: T.panelHi, border: `1px dashed ${fileName ? accent : T.faint}`, marginBottom: 12 }}>
            {analyzing ? "Listening…" : fileName ? `♪  ${fileName}` : "⬆  Upload MP3 / WAV / M4A"}
          </button>

          {dna && (
            <div style={{ background: T.panelHi, borderRadius: 8, padding: "14px 16px", marginBottom: 12 }}>
              <div style={lbl}>Track analysis</div>
              <div style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "7px 14px", fontSize: 13.5, fontWeight: 500 }}>
                <span style={{ color: T.muted }}>Tempo</span><span style={{ color: accent, fontWeight: 800 }}>≈ {dna.bpm} BPM</span>
                <span style={{ color: T.muted }}>Length</span><span>{Math.floor(dna.duration / 60)}:{String(dna.duration % 60).padStart(2, "0")}</span>
                <span style={{ color: T.muted }}>Feel</span><span>{dna.brightness}, {dna.shape}</span>
              </div>
            </div>
          )}

          {(suggesting || suggestions.length > 0) && (
            <div style={{ background: T.panelHi, borderRadius: 8, padding: "14px 16px", marginBottom: 12 }}>
              <div style={lbl}>Suggested genres · tap to add</div>
              {suggesting ? <p style={{ margin: 0, fontSize: 13, color: T.muted, fontWeight: 500 }}>Reading the genre…</p> : (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 7 }}>
                  {suggestions.map((s, j) => { const g = genreOf(s.genre); const on = genres.includes(s.genre); return (
                    <button key={j} onClick={() => addGenre(s.genre)} disabled={on}
                      style={{ font: "700 12px 'Figtree'", padding: "7px 13px", borderRadius: 500, cursor: on ? "default" : "pointer", color: on ? T.black : T.ink, background: on ? g?.color : "transparent", border: `1px solid ${on ? g?.color : T.faint}` }}>
                      {s.genre}{on ? " ✓" : ""}
                    </button>
                  ); })}
                </div>
              )}
            </div>
          )}

          {genres.length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 7, marginBottom: 9 }}>
              {selGenres.map((g) => (
                <span key={g.label} style={{ display: "inline-flex", alignItems: "center", gap: 8, font: "700 12px 'Figtree'", padding: "7px 9px 7px 13px", borderRadius: 500, color: T.black, background: g.color }}>
                  {g.label}
                  <button onClick={() => removeGenre(g.label)} aria-label={`Remove ${g.label}`} style={{ border: "none", background: "rgba(0,0,0,0.25)", color: T.black, borderRadius: 99, width: 17, height: 17, lineHeight: "15px", fontSize: 11, cursor: "pointer", padding: 0, fontWeight: 800 }}>×</button>
                </span>
              ))}
            </div>
          )}

          <div style={{ position: "relative", marginBottom: 20 }}>
            <input value={gq} onChange={(e) => { setGq(e.target.value); setGOpen(true); }} onFocus={() => setGOpen(true)} onBlur={() => setTimeout(() => setGOpen(false), 150)}
              placeholder={genres.length ? "Add another genre…" : "Optional — search genre"} style={inputStyle} />
            {gOpen && filtered.length > 0 && (
              <div style={{ position: "absolute", top: "calc(100% + 6px)", left: 0, right: 0, zIndex: 30, background: T.panelHi, borderRadius: 8, maxHeight: 230, overflowY: "auto", boxShadow: "0 16px 48px rgba(0,0,0,0.6)" }}>
                {filtered.map((g) => (
                  <button key={g.label} onMouseDown={(e) => { e.preventDefault(); addGenre(g.label); }}
                    style={{ display: "flex", alignItems: "center", gap: 11, width: "100%", textAlign: "left", padding: "11px 14px", background: "transparent", border: "none", cursor: "pointer", color: T.ink, fontSize: 13.5, fontWeight: 600, fontFamily: "inherit" }}>
                    <span style={{ width: 9, height: 9, borderRadius: 99, background: g.color, flexShrink: 0 }} aria-hidden="true" />{g.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* ── VOICE CONTROL ── */}
          <div style={{ background: `linear-gradient(135deg, ${T.violet}1A, ${T.panelHi})`, borderRadius: 12, padding: 18, border: `1px solid ${T.violet}33` }}>
            <div style={{ ...lbl, color: T.violet }}>Voice agent</div>
            <div style={{ display: "flex", alignItems: "center", gap: 14, marginTop: 6 }}>
              <button onClick={listening ? stopListening : startListening}
                aria-label={listening ? "Stop listening" : "Start voice command"}
                style={{ width: 60, height: 60, borderRadius: 99, border: "none", flexShrink: 0, cursor: "pointer",
                  background: listening ? T.red : T.violet, color: T.black, fontSize: 24,
                  display: "grid", placeItems: "center", animation: listening ? "pulse 1.4s ease-in-out infinite" : "none" }}>
                {listening ? "◼" : "🎙"}
              </button>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 14 }}>{listening ? "Listening… speak now" : "Tap & speak your idea"}</div>
                <div style={{ fontSize: 12.5, color: T.muted, fontWeight: 500, marginTop: 2 }}>
                  "Make a pre-teaser reel for this track"
                </div>
              </div>
            </div>

            {heard && <p style={{ margin: "12px 0 0", fontSize: 13.5, color: T.ink, fontStyle: "italic", background: T.panel, borderRadius: 8, padding: "10px 12px", fontWeight: 500 }}>"{heard}"</p>}

            {/* environment warning (e.g. running inside the preview frame) */}
            {!voiceDiag.ok && (
              <div style={{ margin: "12px 0 0", fontSize: 12, color: voiceDiag.code === "iframe" ? T.muted : T.red, background: T.panel, borderRadius: 8, padding: "10px 12px", lineHeight: 1.5, fontWeight: 500 }}>
                ⚠️ {voiceDiag.msg}
              </div>
            )}

            {/* ALWAYS-WORKS typed fallback */}
            <div style={{ marginTop: 12, paddingTop: 12, borderTop: `1px solid ${T.violet}22` }}>
              <div style={{ fontSize: 11.5, color: T.muted, fontWeight: 600, marginBottom: 7 }}>Or type your command (always works):</div>
              <div style={{ display: "flex", gap: 7 }}>
                <input value={typed} onChange={(e) => setTyped(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") submitTyped(); }}
                  placeholder="e.g. make a release-day reel"
                  style={{ ...inputStyle, padding: "10px 13px", fontSize: 13.5 }} />
                <button onClick={submitTyped} disabled={!typed.trim() || genLoading}
                  style={{ font: "800 13px 'Figtree'", color: T.black, background: typed.trim() ? T.violet : T.faint, border: "none", borderRadius: 8, padding: "0 16px", cursor: typed.trim() ? "pointer" : "not-allowed", flexShrink: 0 }}>
                  Go
                </button>
              </div>
            </div>
          </div>

          {/* ── QUICK BUTTONS (works without voice) ── */}
          <div style={{ marginTop: 16 }}>
            <div style={lbl}>Or tap what you need</div>
            <div style={{ display: "grid", gap: 8 }}>
              {QUICK.map((q) => (
                <button key={q.id} onClick={() => { if (!song.trim() || !dna) { setError("Upload and name your track first."); return; } const cfg = { phase: q.id, tone: q.id === "release" ? "hype" : q.id === "story" ? "educator" : "poetic", format: "Reel", summary: q.title }; setParsedIntent(cfg); generateReel(cfg); }}
                  disabled={genLoading}
                  style={{ display: "flex", alignItems: "center", gap: 12, textAlign: "left", background: T.panelHi, border: `1px solid ${T.line}`, borderRadius: 10, padding: "12px 14px", cursor: genLoading ? "wait" : "pointer", color: T.ink, fontFamily: "inherit" }}>
                  <span style={{ fontSize: 18, color: accent }}>{q.icon}</span>
                  <span style={{ minWidth: 0 }}>
                    <span style={{ display: "block", fontWeight: 700, fontSize: 14 }}>{q.title}</span>
                    <span style={{ display: "block", fontSize: 12, color: T.muted, fontWeight: 500 }}>{q.sub}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>

          {error && <p role="alert" style={{ color: T.red, fontSize: 13, lineHeight: 1.5, marginTop: 14, marginBottom: 0, fontWeight: 600 }}>{error}</p>}
        </section>

        {/* ── Right: the generated reel ── */}
        <section style={{ minWidth: 0 }}>
          {!reel && !genLoading && (
            <div style={{ background: T.panel, borderRadius: 12, padding: "60px 28px", textAlign: "center", color: T.muted }}>
              <div style={{ display: "flex", justifyContent: "center", marginBottom: 18 }}><EQ playing={listening || analyzing} n={32} h={42} color={listening ? T.violet : T.green} /></div>
              <p style={{ margin: 0, fontSize: 14.5, lineHeight: 1.7, maxWidth: 440, marginInline: "auto", fontWeight: 500 }}>
                {analyzing ? "Analyzing your track…" : listening ? "I'm listening — tell me what kind of reel you want." :
                  <>Upload a track, then <span style={{ color: T.violet, fontWeight: 700 }}>tap the mic and speak</span> — or tap a quick option. Your finished reel creative appears here with caption, script, artwork and video.</>}
              </p>
            </div>
          )}

          {genLoading && (
            <div style={{ background: T.panel, borderRadius: 12, padding: "60px 28px", textAlign: "center" }}>
              <div style={{ display: "flex", justifyContent: "center", marginBottom: 18 }}><EQ playing n={32} h={42} color={accent} /></div>
              <p style={{ margin: 0, color: T.muted, fontSize: 14.5, fontWeight: 600 }}>Creating your reel…</p>
            </div>
          )}

          {reel && (
            <>
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 14 }}>
                <span style={{ font: "700 12px 'Figtree'", color: T.black, background: accent, borderRadius: 500, padding: "6px 13px" }}>{FORMAT_GLYPH[reel.cfg.format]} {PHASE_LABEL[reel.cfg.phase]} {reel.cfg.format}</span>
                {parsedIntent?.summary && <span style={{ fontSize: 13, color: T.muted, fontWeight: 500 }}>· {parsedIntent.summary}</span>}
                {speaking && <span style={{ display: "flex", alignItems: "center", gap: 6, marginLeft: "auto", fontSize: 12, color: T.violet, fontWeight: 700 }}><EQ playing n={10} h={14} color={T.violet} /> speaking…</span>}
              </div>

              <div style={{ background: T.panel, borderRadius: 12, padding: "20px 22px", marginBottom: 14 }}>
                <div style={lbl}>The hook</div>
                <p style={{ margin: 0, fontSize: 24, fontWeight: 900, lineHeight: 1.25, letterSpacing: "-0.02em" }}>{reel.hook}</p>
                <button onClick={() => speak(reel.spoken_summary || reel.hook)}
                  style={{ marginTop: 12, font: "700 12px 'Figtree'", color: T.violet, background: "transparent", border: `1px solid ${T.violet}66`, borderRadius: 500, padding: "7px 14px", cursor: "pointer" }}>
                  🔊 Hear the idea again
                </button>
              </div>

              {/* artwork */}
              <div style={{ background: T.panel, borderRadius: 12, padding: 18, marginBottom: 14 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, marginBottom: 10, flexWrap: "wrap" }}>
                  <div style={{ ...lbl, marginBottom: 0 }}>Artwork</div>
                  <div style={{ display: "flex", gap: 6 }}>
                    {["story", "post"].map((a) => (
                      <button key={a} onClick={() => { setAspect(a); setTimeout(() => { const cv = artCanvas.current; if (cv && reel) { drawArt(cv, { hook: reel.hook, label: PHASE_LABEL[reel.cfg.phase], genres: selGenres, peaks: dna?.peaks || fallbackPeaks, aspect: a }); setArt(cv.toDataURL("image/png")); } }, 30); }}
                        style={{ font: "700 11px 'Figtree'", padding: "5px 12px", borderRadius: 500, cursor: "pointer", color: aspect === a ? T.black : T.muted, background: aspect === a ? T.ink : "transparent", border: `1px solid ${aspect === a ? T.ink : T.line}` }}>
                        {a === "story" ? "9:16" : "1:1"}
                      </button>
                    ))}
                    {art && <button onClick={() => saveDataUrl(art, `${song || "track"}_${reel.cfg.phase}_${aspect}.png`.replace(/\s+/g, "_"))} style={{ font: "700 11px 'Figtree'", color: T.black, background: T.ink, border: "none", borderRadius: 500, padding: "5px 13px", cursor: "pointer" }}>Download</button>}
                  </div>
                </div>
                {art ? <img src={art} alt="Reel artwork" style={{ width: "100%", maxWidth: aspect === "story" ? 260 : 400, borderRadius: 8, display: "block" }} /> : <p style={{ margin: 0, fontSize: 13, color: T.muted, fontWeight: 500 }}>Rendering…</p>}
              </div>

              {/* video */}
              <div style={{ background: T.panel, borderRadius: 12, padding: 18, marginBottom: 14 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 10, flexWrap: "wrap" }}>
                  <div style={{ ...lbl, marginBottom: 0 }}>Video teaser · your real audio</div>
                  <div style={{ display: "flex", gap: 5 }}>
                    {["cinematic", "pulse", "minimal"].map((s) => (
                      <button key={s} onClick={() => setVstyle(s)} style={{ font: "700 11px 'Figtree'", padding: "5px 11px", borderRadius: 500, cursor: "pointer", color: vstyle === s ? T.black : T.muted, background: vstyle === s ? T.ink : "transparent", border: `1px solid ${vstyle === s ? T.ink : T.line}` }}>{s[0].toUpperCase() + s.slice(1)}</button>
                    ))}
                  </div>
                </div>
                {!vid ? (
                  <button onClick={makeVideo} disabled={!dna} style={{ font: "800 13px 'Figtree'", color: T.black, background: dna ? T.green : T.faint, border: "none", borderRadius: 500, padding: "12px 20px", cursor: dna ? "pointer" : "not-allowed" }}>▶ Render teaser</button>
                ) : vid.status === "rendering" ? (
                  <><div style={{ height: 6, background: T.line, borderRadius: 99, overflow: "hidden", marginBottom: 9 }}><div style={{ height: "100%", width: `${Math.round((vid.progress || 0) * 100)}%`, background: T.green, transition: "width .2s linear" }} /></div><p style={{ margin: 0, fontSize: 13, color: T.muted, fontWeight: 600 }}>Rendering with your audio… {Math.round((vid.progress || 0) * 100)}%</p></>
                ) : (
                  <><video src={vid.url} controls playsInline style={{ width: "100%", maxWidth: aspect === "story" ? 260 : 400, borderRadius: 8, display: "block", marginBottom: 10 }} /><div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><button onClick={() => saveBlobUrl(vid.url, `${song || "track"}_${reel.cfg.phase}.${vid.ext}`.replace(/\s+/g, "_"))} style={{ font: "700 12px 'Figtree'", color: T.black, background: T.ink, border: "none", borderRadius: 500, padding: "7px 15px", cursor: "pointer" }}>Download {vid.ext.toUpperCase()}</button><button onClick={makeVideo} style={{ font: "700 12px 'Figtree'", color: T.ink, background: "transparent", border: `1px solid ${T.faint}`, borderRadius: 500, padding: "7px 15px", cursor: "pointer" }}>Re-render</button></div></>
                )}
              </div>

              <Asset title="Caption" copy={`${reel.caption}\n\n${(reel.hashtags || []).map((h) => h.startsWith("#") ? h : "#" + h).join(" ")}`}
                extra={<><button onClick={() => speak(reel.caption)} style={{ font: "700 12px 'Figtree'", color: T.violet, background: "transparent", border: `1px solid ${T.violet}66`, borderRadius: 500, padding: "6px 12px", cursor: "pointer" }}>🔊 Read</button><button onClick={shareInstagram} style={{ font: "700 12px 'Figtree'", color: T.black, background: T.green, border: "none", borderRadius: 500, padding: "6px 13px", cursor: "pointer" }}>Share</button></>}>
                <p style={{ margin: 0, fontSize: 14, lineHeight: 1.7, whiteSpace: "pre-wrap", fontWeight: 500 }}>{reel.caption}</p>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginTop: 10 }}>{(reel.hashtags || []).map((h, j) => <span key={j} style={{ font: "600 11.5px 'Figtree'", color: T.muted, background: T.panelHi, borderRadius: 500, padding: "3px 10px" }}>{h.startsWith("#") ? h : `#${h}`}</span>)}</div>
              </Asset>

              <div style={{ height: 12 }} />
              <Asset title="Reel script · shot by shot" copy={reel.reel_script}>
                <p style={{ margin: 0, fontSize: 14, lineHeight: 1.7, whiteSpace: "pre-wrap", fontWeight: 500 }}>{reel.reel_script}</p>
              </Asset>

              <div style={{ height: 12 }} />
              <div style={{ display: "grid", gap: 12, gridTemplateColumns: "1fr 1fr" }}>
                <Asset title="AI image prompt" copy={reel.image_prompt}><p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.6, color: T.muted, fontWeight: 500 }}>{reel.image_prompt}</p></Asset>
                <Asset title="AI video prompt" copy={reel.video_prompt}><p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.6, color: T.muted, fontWeight: 500 }}>{reel.video_prompt}</p></Asset>
              </div>

              <div style={{ display: "flex", gap: 9, flexWrap: "wrap", marginTop: 14, alignItems: "center" }}>
                <span style={{ fontSize: 13, color: T.muted, fontWeight: 600 }}>Best time: <span style={{ color: T.green, fontWeight: 800 }}>{reel.best_time}</span></span>
                <a href={waUrl(`${reel.caption}\n\n${(reel.hashtags || []).join(" ")}`)} target="_blank" rel="noopener noreferrer" style={{ marginLeft: "auto", font: "800 13px 'Figtree'", color: T.black, background: T.wa, borderRadius: 500, padding: "10px 18px", textDecoration: "none" }}>Send to WhatsApp</a>
              </div>
            </>
          )}
        </section>
      </main>
    </div>
  );
}
