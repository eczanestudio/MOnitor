// MOnitor — Cloudflare Worker "posmen" WhatsApp (Fonnte). Firebase kekal pelan Spark.
// Token Fonnte disimpan dalam KV (binding: CFG), BUKAN dalam GitHub / Firestore / halaman awam.
//
// Pembolehubah (Settings → Variables):
//   PROJECT_ID      = kk-gopeng---jadual-mo
//   API_KEY         = apiKey Firebase (sama seperti dalam daftar.html — memang awam)
//   ALLOWED_ORIGINS = https://<nama>.github.io   (boleh beberapa, dipisah koma)
//   DAILY_LIMIT     = 60   (had notis permohonan sehari — pilihan)
// KV namespace binding: CFG
//
// Laluan:
//   POST /notify  {appId}                       — dipanggil daftar.html selepas permohonan disimpan (awam)
//   POST /config  {idToken, token?, ownerPhone?, remindOn?, remindSum?} — simpan / semak tetapan (pemilik sahaja)
//   POST /send    {idToken, target, message}     — hantar mesej dari Konsol (pemilik sahaja)
//   POST /renew   {idToken, cid, col, id}         — notis pembaharuan / bayaran kepada pemilik (admin klinik)
//   POST /nstatus {idToken, ids[]}                — status notis penerimaan bagi permohonan (pemilik sahaja)
//   POST /resend  {idToken, appId}                — hantar semula notis penerimaan kepada pemohon (pemilik sahaja)
//   POST /device  {idToken}                       — status peranti WhatsApp & kuota Fonnte (pemilik sahaja)
//   POST /otp     {telefon}                       — hantar kod OTP percubaan (awam, terhad)
//   POST /otpv    {telefon, kod}                  — sahkan OTP → tiket (awam, terhad)
//   POST /trial   {appId, ticket}                 — cipta klinik percubaan + admin secara automatik (awam, perlu tiket OTP)
//   POST /mcck    {idToken, cid, jenis, tarikh, sesi, sebab} — MO maklum MC / EL: rekod cuti, tolak baki, pilih pengganti OPD (MO sendiri hantar WhatsApp)
//   POST /remind  {idToken, dry?}                 — senarai / hantar peringatan tamat langganan (pemilik sahaja; dry:true = pratonton)
//   Cron (scheduled) — peringatan automatik setiap pagi jika dihidupkan di Konsol → Peringatan (Settings → Triggers → Cron: "0 1 * * *" = 9:00 pagi MYT)
//
// Pilihan tambahan: REMIND = 1 (hidupkan peringatan jika suis di Konsol belum pernah disimpan), TURNSTILE_SECRET (rahsia Turnstile untuk /otp), APP_URL, GUIDE_URL

const FS = env => `https://firestore.googleapis.com/v1/projects/${env.PROJECT_ID}/databases/(default)/documents`;

export default {
  async scheduled(event, env, ctx) { ctx.waitUntil(cronRun(env)); },
  async fetch(req, env) {
    const origin = req.headers.get("Origin") || "";
    const allowed = (env.ALLOWED_ORIGINS || "").split(",").map(s => s.trim()).filter(Boolean);
    const path = new URL(req.url).pathname;
    // Had origin hanya untuk /notify (awam). /config & /send sudah dilindungi log masuk pemilik,
    // jadi Konsol boleh dibuka dari mana-mana alamat (GitHub Pages, fail tempatan, dll.).
    const PUBLIC = ["/notify", "/otp", "/otpv", "/trial"];
    const okOrigin = !PUBLIC.includes(path) || !allowed.length || allowed.includes(origin);
    const cors = { "Access-Control-Allow-Origin": okOrigin ? origin || "*" : "null", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Vary": "Origin" };
    const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (req.method !== "POST") return json({ ok: true, nama: "MOnitor notify" });
    if (!okOrigin) return json({ ok: false, error: `origin "${origin || "tiada"}" tiada dalam ALLOWED_ORIGINS` }, 403);
    let body; try { body = await req.json(); } catch { return json({ ok: false, error: "json" }, 400); }
    try {
      if (path === "/notify") return json(await notify(env, body));
      if (path === "/config") return json(await config(env, body));
      if (path === "/send") return json(await sendOwner(env, body));
      if (path === "/renew") return json(await renew(env, body));
      if (path === "/nstatus") return json(await nstatus(env, body));
      if (path === "/resend") return json(await resend(env, body));
      if (path === "/device") return json(await device(env, body));
      if (path === "/otp") return json(await otpSend(env, { ...body, _ip: req.headers.get("CF-Connecting-IP") || "" }));
      if (path === "/remind") return json(await remindRoute(env, body));
      if (path === "/otpv") return json(await otpVerify(env, body));
      if (path === "/trial") return json(await trial(env, body));
      if (path === "/mcck") return json(await mcck(env, body));
      return json({ ok: false, error: "laluan" }, 404);
    } catch (e) { return json({ ok: false, error: String(e.message || e) }, e.status || 500); }
  }
};

const fail = (m, s = 400) => Object.assign(new Error(m), { status: s });
const phoneWa = t => { let d = String(t || "").replace(/\D/g, ""); if (d.startsWith("0")) d = "6" + d; return d; };
const val = v => v == null ? null : "stringValue" in v ? v.stringValue : "integerValue" in v ? Number(v.integerValue) : "doubleValue" in v ? v.doubleValue : "booleanValue" in v ? v.booleanValue : "timestampValue" in v ? v.timestampValue : null;
/* Ucapan mengikut waktu Malaysia: 12 tengah malam–11:59 pagi, 12–1:59 tengah hari, 2–6:59 petang, 7–11:59 malam */
const ucapan = (t = Date.now()) => { const h = new Date(+t + 8 * 3600e3).getUTCHours(); return "Selamat " + (h < 12 ? "Pagi" : h < 14 ? "Tengah Hari" : h < 19 ? "Petang" : "Malam"); };
const salam = (nama, t) => `Assalamualaikum dan ${ucapan(t)} ${nama}`;
const money = n => "RM" + Number(n || 0).toFixed(2);

async function fonnte(env, target, message) {
  const token = await env.CFG.get("fonnteToken"); if (!token) throw fail("Token Fonnte belum disimpan", 503);
  const fd = new FormData(); fd.append("target", target); fd.append("message", message); fd.append("countryCode", "60");
  const r = await fetch("https://api.fonnte.com/send", { method: "POST", headers: { Authorization: token }, body: fd });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.status === false) throw fail("Fonnte: " + (j.reason || j.detail || r.status), 502);
  return j;
}

/* Pemilik: sahkan ID token Firebase dengan membaca owners/{uid} melalui Firestore REST.
   Firestore sendiri mengesahkan token & rules (owners/{uid} hanya boleh dibaca oleh tuannya). */
async function requireOwner(env, idToken) {
  if (!idToken || typeof idToken !== "string") throw fail("Perlu log masuk", 401);
  let uid; try { uid = JSON.parse(atob(idToken.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).user_id; } catch { throw fail("Token tidak sah", 401); }
  if (!/^[A-Za-z0-9]{10,64}$/.test(uid || "")) throw fail("Token tidak sah", 401);
  const r = await fetch(`${FS(env)}/owners/${uid}`, { headers: { Authorization: "Bearer " + idToken } });
  if (!r.ok) throw fail("Bukan pemilik", 403);
  return uid;
}

async function config(env, b) {
  await requireOwner(env, b.idToken);
  if (typeof b.token === "string" && b.token.trim()) await env.CFG.put("fonnteToken", b.token.trim().slice(0, 200));
  if (b.token === "") await env.CFG.delete("fonnteToken");
  if (typeof b.ownerPhone === "string") await env.CFG.put("ownerPhone", phoneWa(b.ownerPhone));
  const t = await env.CFG.get("fonnteToken"), p = await env.CFG.get("ownerPhone"), rc = await remindCfg(env);
  // KV boleh lewat dikemas kini, jadi pulangkan nilai yang baru disimpan, bukan bacaan semula
  if (typeof b.remindOn === "boolean") { await env.CFG.put("remindOn", b.remindOn ? "1" : "0"); rc.on = b.remindOn; }
  if (typeof b.remindSum === "boolean") { await env.CFG.put("remindSum", b.remindSum ? "1" : "0"); rc.ringkasan = b.remindSum; }
  let cron = null; try { cron = JSON.parse(await env.CFG.get("cronLast") || "null"); } catch {}
  return { ok: true, peringatan: { ...rc, cron }, adaToken: !!t, token: t ? "••••" + t.slice(-4) : "", ownerPhone: p || "", akaunWorker: !!(env.WORKER_EMAIL && env.WORKER_PASS) };
}

async function sendOwner(env, b) {
  await requireOwner(env, b.idToken);
  const target = phoneWa(b.target), message = String(b.message || "");
  if (!/^\d{9,15}$/.test(target)) throw fail("No. telefon tidak sah");
  if (!message || message.length > 4000) throw fail("Mesej kosong / terlalu panjang");
  await fonnte(env, target, message);
  return { ok: true };
}

/* Awam: hanya untuk permohonan yang BARU disimpan (rules membenarkan baca 15 minit pertama),
   sekali sahaja bagi setiap permohonan, dengan had harian. Templat tetap — pemanggil tidak boleh menentukan teks. */
async function notify(env, b) {
  const id = String(b.appId || ""); if (!/^[A-Za-z0-9]{20}$/.test(id)) throw fail("appId tidak sah");
  if (await env.CFG.get("sent:" + id)) return { ok: true, sudah: true };
  const r = await fetch(`${FS(env)}/applications/${id}?key=${env.API_KEY}`);
  if (!r.ok) throw fail("Permohonan tidak dijumpai", 404);
  const f = (await r.json()).fields || {}, g = k => val(f[k]);
  if (g("status") !== "baru") throw fail("Permohonan sudah diproses", 409);
  const day = new Date().toISOString().slice(0, 10), ck = "count:" + day, n = Number(await env.CFG.get(ck) || 0);
  if (n >= Number(env.DAILY_LIMIT || 60)) throw fail("Had harian dicapai", 429);
  await env.CFG.put("sent:" + id, new Date().toISOString(), { expirationTtl: 30 * 86400 });
  await env.CFG.put(ck, String(n + 1), { expirationTtl: 3 * 86400 });

  const { no, pakej, paid, tempoh, msgApp } = appMsg(g, id);
  const owner = await env.CFG.get("ownerPhone");
  const msgOwner = [`🔔 *Tempahan baharu MOnitor*`, `No.: ${no}`, `Klinik: ${g("namaKlinik")} (${g("negeri")})`, `Pemohon: ${g("nama")} · ${g("telefon")}`,
    `Pakej: ${pakej} · ${paid ? tempoh + " bulan · " + money(g("jumlah")) : "Percubaan"}`, g("bukti") ? `Resit: ${g("bukti")}` : null, "", "Semak di Konsol → Permohonan."].filter(x => x !== null).join("\n");
  const out = { ok: true, pemohon: false, pemilik: false };
  try { await fonnte(env, phoneWa(g("telefon")), msgApp); out.pemohon = true; await env.CFG.delete("fail:" + id); } catch (e) { out.ralat = e.message; await env.CFG.put("fail:" + id, JSON.stringify({ sebab: String(e.message || e).slice(0, 200), masa: new Date().toISOString() }), { expirationTtl: 60 * 86400 }); }
  if (owner) { try { await fonnte(env, owner, msgOwner); out.pemilik = true; } catch (e) { out.ralat = out.ralat || e.message; } }
  if (!out.pemohon) await env.CFG.delete("sent:" + id); // benarkan cuba semula jika gagal
  return out;
}

/* Admin klinik: notis kepada pemilik selepas permintaan pembaharuan / naik taraf / "Saya telah bayar" disimpan.
   Dokumen dibaca dengan ID token admin itu sendiri — Firestore rules mengesahkan dia admin klinik tersebut.
   Templat tetap, sekali bagi setiap dokumen, had harian bagi setiap klinik. */
async function renew(env, b) {
  const cid = String(b.cid || ""), col = String(b.col || ""), id = String(b.id || "");
  if (!/^[a-z0-9][a-z0-9-]{1,39}$/.test(cid)) throw fail("Kod klinik tidak sah");
  if (!["requests", "paymentNotices"].includes(col)) throw fail("Jenis tidak sah");
  if (!/^[A-Za-z0-9]{20}$/.test(id)) throw fail("ID tidak sah");
  if (!b.idToken || typeof b.idToken !== "string") throw fail("Perlu log masuk", 401);
  let uid; try { uid = JSON.parse(atob(b.idToken.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).user_id; } catch { throw fail("Token tidak sah", 401); }
  const sk = `rn:${cid}:${id}`; if (await env.CFG.get(sk)) return { ok: true, sudah: true };
  const r = await fetch(`${FS(env)}/clinics/${cid}/${col}/${id}`, { headers: { Authorization: "Bearer " + b.idToken } });
  if (!r.ok) throw fail("Tiada akses / dokumen tidak dijumpai", 403);
  const f = (await r.json()).fields || {}, g = k => val(f[k]);
  if (g("uid") !== uid || g("status") !== "menunggu") throw fail("Dokumen tidak sah", 409);
  const t = Date.parse(g("createdAt") || ""); if (!t || Date.now() - t > 30 * 60e3) throw fail("Dokumen terlalu lama", 409);
  const owner = await env.CFG.get("ownerPhone"); if (!owner) throw fail("No. pemilik belum disimpan", 503);
  const day = new Date().toISOString().slice(0, 10), ck = `rnc:${cid}:${day}`, n = Number(await env.CFG.get(ck) || 0);
  if (n >= 10) throw fail("Had harian dicapai", 429);
  let klinik = cid; try { const c = await fetch(`${FS(env)}/clinics/${cid}?key=${env.API_KEY}`); if (c.ok) klinik = val(((await c.json()).fields || {}).nama) || cid; } catch {}
  const pakej = k => ({ p1: "Pakej 1", p2: "Pakej 2", p3: "Pakej 3" }[k] || k || "—");
  const jenis = g("jenis");
  const msg = (col === "paymentNotices"
    ? [`💳 *Notis bayaran MOnitor*`, `Klinik: ${klinik} (${cid})`, `Admin: ${g("nama")}`, `Jumlah: *${money(g("jumlah"))}*`, `Tarikh: ${g("tarikh") || "—"} · ${g("kaedah") || "—"}`,
       `Rujukan: ${g("rujukan")}`, g("invoiceNo") ? `Invois: ${g("invoiceNo")}` : null, g("catatan") ? `Catatan: ${g("catatan")}` : null, "", "Semak & sahkan di Konsol MOnitor."]
    : [jenis === "naiktaraf" ? `⬆️ *Permintaan naik taraf MOnitor*` : `🔄 *Permintaan pembaharuan MOnitor*`, `Klinik: ${klinik} (${cid})`, `Admin: ${g("nama")}`,
       jenis === "naiktaraf" ? `Pakej: ${pakej(g("pakejLama"))} → *${pakej(g("pakej"))}*` : `Pakej: *${pakej(g("pakej"))}* · ${g("tempoh")} bulan`,
       `Jumlah: *${money(g("jumlah"))}*`, "", "Semak & jana invois di Konsol MOnitor."]).filter(x => x !== null).join("\n");
  await env.CFG.put(sk, "1", { expirationTtl: 30 * 86400 });
  await env.CFG.put(ck, String(n + 1), { expirationTtl: 3 * 86400 });
  try { await fonnte(env, owner, msg); } catch (e) { await env.CFG.delete(sk); throw e; }
  return { ok: true };
}

/* Templat notis penerimaan kepada pemohon (dikongsi oleh /notify dan /resend) */
function appMsg(g, id) {
  const no = g("noPesanan") || id.slice(0, 8).toUpperCase(), tempoh = Number(g("tempoh") || 0), paid = tempoh > 0;
  const pakej = { p1: "Pakej 1", p2: "Pakej 2", p3: "Pakej 3" }[g("pakej")] || g("pakej");
  const msgApp = [`${salam(g("nama"))},`, "", `Terima kasih. Tempahan *MOnitor* anda telah diterima.`, "",
    `No. pesanan: *${no}*`, `Klinik: ${g("namaKlinik")}`, `Pakej: ${pakej} · ${paid ? tempoh + " bulan" : "Percubaan percuma"}`,
    paid ? `Jumlah dibayar: *${money(g("jumlah"))}*` : null, "",
    paid ? "Kami akan menyemak bayaran anda dan *mengesahkan dalam masa 24 jam*. Selepas disahkan, anda akan menerima pautan sistem dan PIN admin melalui WhatsApp ini."
         : "Kami akan menyemak permohonan anda dan *mengesahkan dalam masa 24 jam*. Selepas diluluskan, anda akan menerima pautan sistem dan PIN admin melalui WhatsApp ini.",
    "", "Mesej ini dijana secara automatik."].filter(x => x !== null).join("\n");
  return { no, pakej, paid, tempoh, msgApp };
}

/* Pemilik: status notis penerimaan (dihantar / gagal / tiada rekod) bagi senarai permohonan */
async function nstatus(env, b) {
  await requireOwner(env, b.idToken);
  const ids = (Array.isArray(b.ids) ? b.ids : []).filter(x => /^[A-Za-z0-9]{20}$/.test(String(x))).slice(0, 100);
  const out = {};
  await Promise.all(ids.map(async id => {
    const [sent, fail] = await Promise.all([env.CFG.get("sent:" + id), env.CFG.get("fail:" + id)]);
    let f = null; try { f = fail ? JSON.parse(fail) : null; } catch { f = { sebab: fail }; }
    out[id] = sent ? { st: "ok", masa: sent.length > 1 ? sent : null } : f ? { st: "gagal", sebab: f.sebab, masa: f.masa } : { st: "tiada" };
  }));
  return { ok: true, status: out };
}

/* Pemilik: hantar semula notis penerimaan kepada pemohon (baca permohonan dengan token pemilik — tiada had 15 minit) */
async function resend(env, b) {
  await requireOwner(env, b.idToken);
  const id = String(b.appId || ""); if (!/^[A-Za-z0-9]{20}$/.test(id)) throw fail("appId tidak sah");
  const r = await fetch(`${FS(env)}/applications/${id}`, { headers: { Authorization: "Bearer " + b.idToken } });
  if (!r.ok) throw fail("Permohonan tidak dijumpai", 404);
  const f = (await r.json()).fields || {}, g = k => val(f[k]);
  const tel = phoneWa(g("telefon")); if (!/^\d{9,15}$/.test(tel)) throw fail("No. telefon pemohon tidak sah");
  const { msgApp } = appMsg(g, id);
  try { await fonnte(env, tel, msgApp); }
  catch (e) { await env.CFG.put("fail:" + id, JSON.stringify({ sebab: String(e.message || e).slice(0, 200), masa: new Date().toISOString() }), { expirationTtl: 60 * 86400 }); throw e; }
  await env.CFG.put("sent:" + id, new Date().toISOString(), { expirationTtl: 60 * 86400 }); await env.CFG.delete("fail:" + id);
  return { ok: true };
}

/* Pemilik: status peranti Fonnte (connect / disconnect) dan baki kuota — untuk amaran di Dashboard Konsol */
async function device(env, b) {
  await requireOwner(env, b.idToken);
  const token = await env.CFG.get("fonnteToken"); if (!token) throw fail("Token Fonnte belum disimpan", 503);
  const r = await fetch("https://api.fonnte.com/device", { method: "POST", headers: { Authorization: token } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.status === false) throw fail("Fonnte: " + (j.reason || j.detail || r.status), 502);
  return { ok: true, status: String(j.device_status || "").toLowerCase(), device: j.device || "", quota: j.quota ?? null, expired: j.expired || "", pakej: j.package || "" };
}

/* ================= Kelulusan automatik percubaan percuma (OTP WhatsApp) =================
   Aliran: daftar.html → /otp (hantar kod) → /otpv (sahkan kod, dapat tiket) → simpan permohonan → /trial (cipta klinik + admin, hantar pautan & PIN).
   Dihidupkan oleh pemilik di Konsol → Perniagaan (publicConfig/payment.autoTrial = "1").
   Worker menulis ke Firestore menggunakan AKAUN WORKER (pengguna Firebase Auth yang didaftarkan dalam owners/{uid}).
   Rahsia Cloudflare (Settings → Variables → Secret): WORKER_EMAIL, WORKER_PASS. Pilihan: TRIAL_DAILY (lalai 10), OTP_DAILY (lalai 100), APP_URL. */
const DEF_PLANS = [{ id: "p1", nama: "Pakej 1", maxMO: 10, harga: { 1: 33, 3: 89, 6: 165 } }, { id: "p2", nama: "Pakej 2", maxMO: 20, harga: { 1: 49, 3: 129, 6: 245 } }, { id: "p3", nama: "Pakej 3", maxMO: 30, harga: { 1: 65, 3: 175, 6: 325 } }];
const rnd = n => { const a = new Uint8Array(n); crypto.getRandomValues(a); return [...a].map(x => "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"[x % 62]).join(""); };
const sha = async s => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, "0")).join("");
const digits6 = () => { const a = new Uint32Array(1); crypto.getRandomValues(a); return String(a[0] % 1e6).padStart(6, "0"); };
const pinBad = p => /^(\d)\1{5}$/.test(p) || "01234567890".includes(p) || "09876543210".includes(p);
const newPin = () => { for (;;) { const p = digits6(); if (!pinBad(p)) return p; } };
const today = () => new Date().toISOString().slice(0, 10);
async function kvInc(env, k, ttl) { const n = Number(await env.CFG.get(k) || 0) + 1; await env.CFG.put(k, String(n), { expirationTtl: ttl }); return n; }
const enc = v => v === null || v === undefined ? { nullValue: null } : v instanceof Date ? { timestampValue: v.toISOString() } : typeof v === "boolean" ? { booleanValue: v }
  : typeof v === "number" ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v }) : typeof v === "string" ? { stringValue: v }
  : Array.isArray(v) ? { arrayValue: { values: v.map(enc) } } : { mapValue: { fields: encF(v) } };
const encF = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, enc(v)]));
const dec = v => v == null ? null : "mapValue" in v ? Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, dec(x)])) : "arrayValue" in v ? (v.arrayValue.values || []).map(dec) : val(v);
const DOCN = (env, p) => `projects/${env.PROJECT_ID}/databases/(default)/documents/${p}`;

async function publicCfg(env, id) { try { const r = await fetch(`${FS(env)}/publicConfig/${id}?key=${env.API_KEY}`); if (!r.ok) return {}; return Object.fromEntries(Object.entries((await r.json()).fields || {}).map(([k, v]) => [k, dec(v)])); } catch { return {}; } }
async function autoTrialOn(env) { return (await publicCfg(env, "payment")).autoTrial === "1"; }

/* Token akaun Worker (disimpan sementara dalam KV ~50 minit) */
async function workerToken(env) {
  const c = await env.CFG.get("wtok"); if (c) { try { const o = JSON.parse(c); if (o.exp > Date.now() + 120e3) return o.t; } catch {} }
  if (!env.WORKER_EMAIL || !env.WORKER_PASS) throw fail("Akaun Worker belum disediakan (WORKER_EMAIL / WORKER_PASS)", 503);
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${env.API_KEY}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: env.WORKER_EMAIL, password: env.WORKER_PASS, returnSecureToken: true }) });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw fail("Log masuk akaun Worker gagal: " + (j.error?.message || r.status), 503);
  await env.CFG.put("wtok", JSON.stringify({ t: j.idToken, exp: Date.now() + Number(j.expiresIn || 3600) * 1000 }), { expirationTtl: 3000 });
  return j.idToken;
}

/* 1. Hantar kod OTP ke WhatsApp pemohon */
async function otpSend(env, b) {
  if (!(await autoTrialOn(env))) throw fail("Kelulusan automatik tidak diaktifkan", 403);
  await turnstileOk(env, b.ts, b._ip);
  const tel = phoneWa(b.telefon); if (!/^60\d{8,11}$/.test(tel)) throw fail("No. telefon tidak sah");
  if (await env.CFG.get("trial:t:" + tel)) throw fail("Nombor ini sudah pernah menggunakan percubaan percuma.", 409);
  if (Number(await env.CFG.get("otph:" + tel) || 0) >= 3) throw fail("Terlalu banyak permintaan kod. Cuba lagi selepas 1 jam.", 429);
  if (Number(await env.CFG.get("otpc:" + today()) || 0) >= Number(env.OTP_DAILY || 100)) throw fail("Had harian dicapai. Cuba lagi esok.", 429);
  await kvInc(env, "otph:" + tel, 3600); await kvInc(env, "otpc:" + today(), 2 * 86400);
  const code = digits6();
  await env.CFG.put("otp:" + tel, JSON.stringify({ h: await sha(code + tel), n: 0 }), { expirationTtl: 600 });
  await fonnte(env, tel, `Kod pengesahan *MOnitor* anda: *${code}*\n\nSah selama 10 minit. Jangan kongsi kod ini dengan sesiapa.`);
  return { ok: true };
}

/* 2. Sahkan kod OTP → tiket sekali guna (30 minit) */
async function otpVerify(env, b) {
  const tel = phoneWa(b.telefon); if (!/^60\d{8,11}$/.test(tel)) throw fail("No. telefon tidak sah");
  const raw = await env.CFG.get("otp:" + tel); if (!raw) throw fail("Kod telah tamat. Sila minta kod baharu.", 410);
  const o = JSON.parse(raw);
  if (o.n >= 5) { await env.CFG.delete("otp:" + tel); throw fail("Terlalu banyak cubaan. Sila minta kod baharu.", 429); }
  if (!/^\d{6}$/.test(String(b.kod || "")) || (await sha(String(b.kod) + tel)) !== o.h) { o.n++; await env.CFG.put("otp:" + tel, JSON.stringify(o), { expirationTtl: 600 }); throw fail("Kod tidak betul."); }
  await env.CFG.delete("otp:" + tel);
  const ticket = rnd(32); await env.CFG.put("otpok:" + ticket, tel, { expirationTtl: 1800 });
  return { ok: true, ticket };
}

/* 3. Cipta klinik percubaan + akaun admin, kemudian hantar pautan & PIN melalui WhatsApp */
async function trial(env, b) {
  if (!(await autoTrialOn(env))) throw fail("Kelulusan automatik tidak diaktifkan", 403);
  const id = String(b.appId || ""); if (!/^[A-Za-z0-9]{20}$/.test(id)) throw fail("appId tidak sah");
  const ticket = String(b.ticket || ""); if (!/^[A-Za-z0-9]{32}$/.test(ticket)) throw fail("Tiket OTP tidak sah", 401);
  const tel = await env.CFG.get("otpok:" + ticket); if (!tel) throw fail("Pengesahan OTP tidak sah atau telah tamat", 401);
  const tok = await workerToken(env), H = { Authorization: "Bearer " + tok, "Content-Type": "application/json" };

  const ar = await fetch(`${FS(env)}/applications/${id}`, { headers: H }); if (!ar.ok) throw fail("Permohonan tidak dijumpai", 404);
  const f = (await ar.json()).fields || {}, g = k => val(f[k]);
  if (g("status") !== "baru" || g("jenis") !== "percubaan") throw fail("Permohonan bukan percubaan baharu", 409);
  if (phoneWa(g("telefon")) !== tel) throw fail("No. telefon tidak sepadan dengan nombor yang disahkan", 403);
  const t0 = Date.parse(g("createdAt") || ""); if (!t0 || Date.now() - t0 > 60 * 60e3) throw fail("Permohonan terlalu lama", 409);
  const emel = String(g("emel") || "").trim().toLowerCase();
  if (await env.CFG.get("trial:e:" + emel)) throw fail("Emel ini sudah pernah menggunakan percubaan percuma.", 409);
  if (Number(await env.CFG.get("trialc:" + today()) || 0) >= Number(env.TRIAL_DAILY || 10)) throw fail("Had harian percubaan automatik dicapai", 429);
  await env.CFG.delete("otpok:" + ticket); // sekali guna

  const pc = await publicCfg(env, "plans"), PL = Array.isArray(pc.pakej) && pc.pakej.length ? pc.pakej : DEF_PLANS, days = Number(pc.hariPercubaan || 5);
  const pk = PL.find(p => p.id === g("pakej")) || PL.find(p => Number(g("bilMO")) <= Number(p.maxMO)) || PL[PL.length - 1];

  // kod klinik unik
  let base = String(g("kod") || g("singkatan") || "klinik").toLowerCase().trim().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "").replace(/^-+/, "").slice(0, 40);
  if (!/^[a-z0-9][a-z0-9-]{1,39}$/.test(base)) base = "klinik-" + rnd(4).toLowerCase().replace(/[^a-z0-9]/g, "x");
  let cid = null;
  for (let i = 1; i < 20 && !cid; i++) { const k = i === 1 ? base : base.slice(0, 36) + "-" + i; const r = await fetch(`${FS(env)}/clinics/${k}`, { headers: H }); if (r.status === 404) cid = k; }
  if (!cid) throw fail("Kod klinik tidak tersedia", 409);

  // akaun admin (Firebase Auth)
  const pin = newPin(), nama = String(g("nama") || "").trim();
  const sr = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${env.API_KEY}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: emel, password: pin, returnSecureToken: true }) });
  const sj = await sr.json().catch(() => ({}));
  if (!sr.ok) throw fail(sj.error?.message === "EMAIL_EXISTS" ? "Emel ini sudah berdaftar — permohonan akan disemak secara manual." : "Akaun admin gagal dicipta: " + (sj.error?.message || sr.status), 409);
  const uid = sj.localId;

  const now = new Date(), tamat = new Date(now.getTime() + days * 864e5), no = g("noPesanan") || id.slice(0, 8).toUpperCase();
  const W = (p, fields, extra = {}) => ({ update: { name: DOCN(env, p), fields: encF(fields) }, ...extra });
  const writes = [
    W(`clinics/${cid}`, { nama: g("namaKlinik"), singkatan: g("singkatan"), negeri: g("negeri"), status: "percubaan", tamat, tangguhHari: 3, pakej: pk.id, maxMO: Number(pk.maxMO), updatedAt: now, createdAt: now }, { currentDocument: { exists: false } }),
    W(`billing/${cid}`, { pakej: pk.id, pelan: pk.nama, harga: Number(pk.harga?.[1] ?? pk.harga?.["1"] ?? 0), mula: now.toISOString().slice(0, 10), namaAdmin: nama, telefonAdmin: g("telefon"), catatan: `Permohonan ${no} · ${Number(g("bilMO")) || "?"} MO · percubaan · diluluskan automatik (OTP WhatsApp)${g("catatan") ? " · " + g("catatan") : ""}`.slice(0, 500) }),
    W(`clinics/${cid}/users/${uid}`, { nama, emel, role: "admin", aktif: true, pinSet: false, urutan: 0, sapaan: "Salam sejahtera", telefon: "", tarikhMula: now.toISOString().slice(0, 10), tarikhTamat: null, createdAt: now }),
    W(`clinics/${cid}/userPrivate/${uid}`, { telefon: "", alamat: "", bakiCuti: { CR: 25, CTR: 20, MC: 7, EL: 5, CB: 0 } }),
    W(`clinics/${cid}/loginDirectory/${uid}`, { nama, emel, role: "admin", urutan: 0, aktif: true }),
    W(`applications/${id}`, { status: "diluluskan", clinicId: cid, diprosesPada: now, diprosesOleh: "auto (OTP WhatsApp)" }, { updateMask: { fieldPaths: ["status", "clinicId", "diprosesPada", "diprosesOleh"] } }),
    W(`ownerLog/${rnd(20)}`, { uid: "worker", emel: "worker", tindakan: "Tambah klinik (percubaan automatik)", butiran: `${cid} — permohonan ${no}`, masa: now })
  ];
  const cr = await fetch(`https://firestore.googleapis.com/v1/projects/${env.PROJECT_ID}/databases/(default)/documents:commit`, { method: "POST", headers: H, body: JSON.stringify({ writes }) });
  if (!cr.ok) { const e = await cr.json().catch(() => ({}));
    try { await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:delete?key=${env.API_KEY}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idToken: sj.idToken }) }); } catch {}
    throw fail("Klinik gagal dicipta: " + (e.error?.message || cr.status), 500); }
  await env.CFG.put("trial:t:" + tel, cid, { expirationTtl: 365 * 86400 });
  await env.CFG.put("trial:e:" + emel, cid, { expirationTtl: 365 * 86400 });
  await kvInc(env, "trialc:" + today(), 2 * 86400);

  const link = (env.APP_URL || "https://eczanestudio.github.io/MOnitor/saas/app.html") + "?k=" + cid;
  const fmtD = d => d.toLocaleDateString("ms-MY", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kuala_Lumpur" });
  const msg = [`${salam(nama)},`, "", `Akaun *MOnitor* untuk *${g("namaKlinik")}* telah disediakan.`, "", `🔗 *Pautan sistem:*\n${link}`,
    `\n👤 *Log masuk admin*\nNama: ${nama}\nPIN sementara: *${pin}*\n_(Anda akan diminta menukar PIN semasa log masuk pertama. Jangan kongsi PIN ini.)_`,
    `\n🎁 Tempoh percubaan percuma hingga *${fmtD(tamat)}*.`, "", "Langkah seterusnya: log masuk → tukar PIN → ikut senarai semak *Setup Awal* dalam nota panduan.", `📘 *Nota panduan pengguna:*\n${env.GUIDE_URL || "https://eczanestudio.github.io/MOnitor/Panduan_Pengguna_Jadual_MO.html"}#setup`, "", "Terima kasih."].join("\n");
  let sent = false, why = ""; try { await fonnte(env, tel, msg); sent = true; } catch (e) { why = String(e.message || e); }
  // rekod timeline mesej (Konsol → Mesej WhatsApp)
  try { await fetch(`https://firestore.googleapis.com/v1/projects/${env.PROJECT_ID}/databases/(default)/documents:commit`, { method: "POST", headers: H, body: JSON.stringify({ writes: [
    W(`ownerLog/${rnd(20)}`, { uid: "worker", emel: "worker", tindakan: `Maklumat akaun dihantar (WhatsApp automatik${sent ? "" : " — gagal"})`, butiran: `${g("namaKlinik")} · ${tel.replace(/\d(?=\d{4})/g, "•")}`, jenis: "wa", clinicId: cid, namaKlinik: g("namaKlinik"), telefon: tel, label: "Maklumat akaun dihantar (percubaan automatik)", mesej: msg.replace(pin, "••••••"), cara: "fonnte", ok: sent, sebab: why.slice(0, 300), masa: new Date() }) ] }) }); } catch {}
  const owner = await env.CFG.get("ownerPhone");
  if (owner) { try { await fonnte(env, owner, [`🎁 *Percubaan diluluskan automatik*`, `Klinik: ${g("namaKlinik")} (${g("negeri")})`, `Kod: ${cid}`, `Admin: ${nama} · ${g("telefon")}`, `Pakej: ${pk.nama} · hingga ${fmtD(tamat)}`, sent ? "Pautan & PIN telah dihantar kepada admin." : "⚠️ Mesej kepada admin GAGAL — hantar manual dari Konsol."].join("\n")); } catch {} }
  return { ok: true, clinicId: cid, link, dihantar: sent, tamat: tamat.toISOString() };
}

/* ================= Peringatan automatik (Cloudflare Cron) =================
   Setiap pagi Worker menyemak tarikh tamat semua klinik dan menghantar peringatan WhatsApp (Fonnte) kepada admin klinik.
   Hidupkan: Cron Trigger "0 1 * * *" (9:00 pagi MYT) + suis di Konsol → Peringatan (KV remindOn; jika belum disimpan, REMIND = 1 digunakan). Uji tanpa menghantar: POST /remind {idToken, dry:true}.
   Jadual:  percubaan → 1 hari sebelum & hari tamat;  berbayar → 7 hari & 1 hari sebelum;  semua → hari pertama selepas tamat (tempoh tangguh). */
const MYT = 8 * 3600e3;
const dayMYT = t => Math.floor((t + MYT) / 864e5);
function remindKind(status, d) {
  if (status === "digantung") return null;
  if (status === "percubaan") return d === 1 ? "t1" : d === 0 ? "t0" : d === -1 ? "g1" : null;
  return d === 7 ? "p7" : d === 1 ? "p1" : d === -1 ? "g1" : null;
}
async function fsList(env, H, col) {
  const out = []; let pt = "";
  for (let i = 0; i < 20; i++) {
    const r = await fetch(`${FS(env)}/${col}?pageSize=300${pt ? "&pageToken=" + pt : ""}`, { headers: H });
    if (!r.ok) throw fail(`Baca ${col} gagal: ${r.status}`, 502);
    const j = await r.json(); for (const d of j.documents || []) out.push({ id: d.name.split("/").pop(), ...Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, dec(v)])) });
    if (!j.nextPageToken) break; pt = j.nextPageToken;
  }
  return out;
}
function remindMsg(kind, c, b, link) {
  const nm = b.namaAdmin || "Tuan/Puan", kl = c.nama || c.id;
  const tgl = new Date(Date.parse(c.tamat)).toLocaleDateString("ms-MY", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kuala_Lumpur" });
  const L = `\n\n🔗 *Halaman Langganan:*\n${link}`;
  if (kind === "t1") return `${salam(nm)} 👋\n\nTempoh percubaan *MOnitor* untuk *${kl}* akan tamat *esok (${tgl})*.\n\nUntuk terus menggunakan sistem tanpa gangguan, pilih pakej dan tempoh langganan di halaman Langganan.${L}`;
  if (kind === "t0") return `${salam(nm)} 👋\n\nTempoh percubaan *MOnitor* untuk *${kl}* tamat *hari ini (${tgl})*.\n\nSila pilih pakej langganan supaya jadual, cuti dan makluman MO boleh terus digunakan.${L}`;
  if (kind === "p7") return `${salam(nm)} 👋\n\nLangganan *MOnitor* untuk *${kl}* akan tamat dalam *7 hari (${tgl})*.\n\nAnda boleh memperbaharui langganan sekarang di halaman Langganan.${L}`;
  if (kind === "p1") return `${salam(nm)} 👋\n\nPeringatan: langganan *MOnitor* untuk *${kl}* akan tamat *esok (${tgl})*.\n\nJika sudah membayar, sila tekan *Saya telah bayar* di halaman Langganan.${L}`;
  return `${salam(nm)},\n\nLangganan *MOnitor* untuk *${kl}* telah tamat pada *${tgl}*. Sistem masih boleh digunakan sepenuhnya dalam *tempoh tangguh ${Number(c.tangguhHari ?? 3)} hari*, selepas itu ia bertukar ke mod baca sahaja.\n\nSila perbaharui langganan untuk mengelakkan gangguan.${L}`;
}
const KIND_LBL = { t1: "Percubaan tamat esok", t0: "Percubaan tamat hari ini", p7: "Langganan tamat 7 hari", p1: "Langganan tamat esok", g1: "Tempoh tangguh" };
async function remindCfg(env) {
  const on = await env.CFG.get("remindOn"), sum = await env.CFG.get("remindSum");
  return { on: on == null ? env.REMIND === "1" : on === "1", ringkasan: sum !== "0" };
}
/* Cron: rekod masa dan hasil larian terakhir supaya Konsol boleh menunjukkan sama ada Cron sudah ditetapkan */
async function cronRun(env) {
  const rec = { masa: new Date().toISOString() };
  try { const r = await runReminders(env); if (r.skip) rec.mati = true; else { rec.dihantar = r.senarai.filter(x => x.status === "dihantar").length; rec.gagal = r.senarai.filter(x => /^gagal/.test(x.status)).length; } }
  catch (e) { console.error("remind", e); rec.ralat = String(e.message || e).slice(0, 200); }
  try { await env.CFG.put("cronLast", JSON.stringify(rec)); } catch (e) { console.error("cronLast", e); }
}
async function runReminders(env, { dry = false, force = false } = {}) {
  const rc = await remindCfg(env);
  if (!dry && !force && !rc.on) return { ok: true, skip: "Peringatan automatik dimatikan" };
  const tok = await workerToken(env), H = { Authorization: "Bearer " + tok, "Content-Type": "application/json" };
  const [clinics, bills] = await Promise.all([fsList(env, H, "clinics"), fsList(env, H, "billing")]);
  const B = Object.fromEntries(bills.map(b => [b.id, b])), now = Date.now(), res = [];
  const appUrl = env.APP_URL || "https://eczanestudio.github.io/MOnitor/saas/app.html";
  for (const c of clinics) {
    if (!c.tamat) continue;
    const d = dayMYT(Date.parse(c.tamat)) - dayMYT(now), kind = remindKind(c.status, d); if (!kind) continue;
    const b = B[c.id] || {}, tel = phoneWa(b.telefonAdmin), key = `rem:${c.id}:${String(c.tamat).slice(0, 10)}:${kind}`;
    const row = { clinicId: c.id, nama: c.nama, jenis: KIND_LBL[kind], telefon: tel ? tel.replace(/\d(?=\d{4})/g, "•") : "", status: "" };
    if (!/^60\d{8,11}$/.test(tel)) { row.status = "tiada telefon admin"; if (!dry) { row.baru = !(await env.CFG.get("x" + key)); await env.CFG.put("x" + key, "1", { expirationTtl: 40 * 86400 }); } res.push(row); continue; }
    if (await env.CFG.get(key)) { row.status = "sudah dihantar"; res.push(row); continue; }
    if (dry) { row.status = "akan dihantar"; res.push(row); continue; }
    const link = `${appUrl}?k=${c.id}&go=langganan`;
    let ok = false, why = ""; try { await fonnte(env, tel, remindMsg(kind, c, b, link)); ok = true; } catch (e) { why = String(e.message || e); }
    row.status = ok ? "dihantar" : "gagal: " + why; res.push(row);
    if (ok) await env.CFG.put(key, new Date().toISOString(), { expirationTtl: 40 * 86400 });
    try { await fetch(`${FS(env)}:commit`, { method: "POST", headers: H, body: JSON.stringify({ writes: [{ update: { name: DOCN(env, `ownerLog/${rnd(20)}`), fields: encF({ uid: "worker", emel: "worker", tindakan: `Peringatan langganan (WhatsApp automatik${ok ? "" : " — gagal"})`, butiran: `${c.nama || c.id} · ${KIND_LBL[kind]}`, jenis: "wa", clinicId: c.id, namaKlinik: c.nama || c.id, telefon: tel, label: KIND_LBL[kind], cara: "auto", masa: new Date() }) } }] }) }); } catch {}
  }
  const sent = res.filter(r => r.status === "dihantar"), bad = res.filter(r => /^gagal/.test(r.status) || (r.status === "tiada telefon admin" && (dry || r.baru)));
  const owner = await env.CFG.get("ownerPhone");
  if (!dry && rc.ringkasan && owner && (sent.length || bad.length)) {
    try { await fonnte(env, owner, [`⏰ *Peringatan langganan automatik*`, sent.length ? `Dihantar (${sent.length}):\n` + sent.map(r => `• ${r.nama} — ${r.jenis}`).join("\n") : "", bad.length ? `⚠️ Tidak dihantar (${bad.length}):\n` + bad.map(r => `• ${r.nama} — ${r.status}`).join("\n") : ""].filter(Boolean).join("\n\n")); } catch {}
  }
  return { ok: true, dry, tarikh: new Date(now + MYT).toISOString().slice(0, 10), jumlahKlinik: clinics.length, senarai: res };
}
async function remindRoute(env, b) { await requireOwner(env, b.idToken); return runReminders(env, { dry: b.dry !== false, force: true }); }

/* ================= Cloudflare Turnstile (perlindungan bot untuk /otp) =================
   Aktif hanya jika rahsia TURNSTILE_SECRET ditetapkan. Halaman daftar perlu memuatkan saas/turnstile.js (data-sitekey). */
async function turnstileOk(env, token, ip) {
  if (!env.TURNSTILE_SECRET) return true;
  if (!token) throw fail("Sila lengkapkan pengesahan keselamatan (Saya bukan robot).", 403);
  const fd = new FormData(); fd.append("secret", env.TURNSTILE_SECRET); fd.append("response", String(token)); if (ip) fd.append("remoteip", ip);
  const j = await (await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: fd })).json().catch(() => ({}));
  if (!j.success) throw fail("Pengesahan keselamatan gagal. Muat semula halaman dan cuba lagi.", 403);
  return true;
}

/* ================================================================
   /mcck — MO maklum MC / Cuti Kecemasan (hari ini atau esok).
   Sistem terus: rekod cuti (lulus, perlu semakan Admin), tolak baki serta-merta,
   tukar petak MO kepada CUTI, pilih pengganti OPD bagi FEV/MCH/On-call.
   Mesej WhatsApp dihantar SENDIRI oleh MO dari aplikasi (bukan Fonnte).
   Ditulis dengan akaun Worker supaya MO tidak perlu kuasa menulis jadual.
   ================================================================ */
const OC_AWAY_DEF_W = ["KRS", "PKD", "LAW", "MTG", "CME", "PROG"];
/* Kod "tiada di klinik" untuk On-call: CUTI, OFF + jenis kerja bertanda luarKlinik (lalai seperti OC_AWAY_DEF_W) */
const ocAwayW = duties => { const have = new Set(duties.map(t => t.kod)); return ["CUTI", "OFF", ...duties.filter(t => !["CUTI", "OFF"].includes(t.kod) && (t.luarKlinik ?? OC_AWAY_DEF_W.includes(t.kod))).map(t => t.kod), ...OC_AWAY_DEF_W.filter(k => !have.has(k))]; };
const fp = (...seg) => seg.map(s => "`" + String(s).replace(/`/g, "\\`") + "`").join(".");
async function mcck(env, b) {
  const cid = String(b.cid || "");let jenis = String(b.jenis || "");const tarikh = String(b.tarikh || ""), sesi = String(b.sesi || ""), sebab = String(b.sebab || "").trim().slice(0, 300);
  if (!/^[A-Za-z0-9_-]{2,64}$/.test(cid)) throw fail("Klinik tidak sah");
  if (jenis === "CK") jenis = "EL";
  if (!["MC", "EL"].includes(jenis)) throw fail("Jenis mesti MC atau EL");
  if (!["penuh", "pagi", "petang"].includes(sesi)) throw fail("Sesi tidak sah");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tarikh)) throw fail("Tarikh tidak sah");
  if (!sebab) throw fail("Sila nyatakan sebab");

  // 1. Sahkan MO: Firestore sendiri menyemak token apabila MO membaca dokumen pengguna sendiri
  if (!b.idToken || typeof b.idToken !== "string") throw fail("Perlu log masuk", 401);
  let uid; try { uid = JSON.parse(atob(b.idToken.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).user_id; } catch { throw fail("Token tidak sah", 401); }
  if (!/^[A-Za-z0-9]{10,64}$/.test(uid || "")) throw fail("Token tidak sah", 401);
  const C = `clinics/${cid}`;
  const ur = await fetch(`${FS(env)}/${C}/users/${uid}`, { headers: { Authorization: "Bearer " + b.idToken } });
  if (!ur.ok) throw fail("Akses ditolak", 403);
  const me = dec({ mapValue: { fields: (await ur.json()).fields || {} } });
  if (!(me.role === "mo" || (me.role === "admin" && me.bertugas === true)) || me.aktif !== true) throw fail("Hanya MO aktif boleh menggunakan fungsi ini", 403);

  const tok = await workerToken(env), H = { Authorization: "Bearer " + tok, "Content-Type": "application/json" };
  const getDoc = async p => { const r = await fetch(`${FS(env)}/${p}`, { headers: H }); if (r.status === 404) return null; if (!r.ok) throw fail(`Baca ${p.split("/").slice(-2).join("/")} gagal: ${r.status}`, 502); const j = await r.json(); return { data: dec({ mapValue: { fields: j.fields || {} } }), updateTime: j.updateTime }; };

  // 2. Klinik boleh ditulis (aktif / percubaan, belum melepasi tamat + tangguh)
  const cl = await getDoc(C); if (!cl) throw fail("Klinik tidak dijumpai", 404);
  const tamatMs = Date.parse(cl.data.tamat || 0), tangguh = Number(cl.data.tangguhHari ?? 3);
  if (!["aktif", "percubaan"].includes(cl.data.status) || !(Date.now() < tamatMs + tangguh * 864e5)) throw fail("Langganan klinik tidak aktif — sila hubungi Admin", 403);

  // 3. Tarikh: hari ini atau esok (waktu Malaysia), hari bekerja
  const dk = t => new Date(t + MYT).toISOString().slice(0, 10), now = Date.now(), hariIni = dk(now), esok = dk(now + 864e5);
  if (tarikh !== hariIni && tarikh !== esok) throw fail("MC / cuti kecemasan hanya boleh dimaklumkan untuk hari ini atau esok. Untuk tarikh lain, hubungi Admin.");
  const [y, m, d] = tarikh.split("-").map(Number), wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const holidays = await fsList(env, H, `${C}/holidays`);
  const hm = wd === 0 || wd === 6 || holidays.some(h => h.tarikh === tarikh);

  // 4. Jadual bulan itu (mesti diterbitkan)
  const mk = tarikh.slice(0, 7), day = String(d), SP = `${C}/schedules/${mk}`;
  const sd = await getDoc(SP); if (!sd || sd.data.status !== "diterbitkan") throw fail("Jadual bulan itu belum diterbitkan — sila hubungi Admin");
  const days = sd.data.days || {}, dd = days[day] || {}, mine = dd[uid] || {};
  /* Hujung minggu / cuti umum: hanya untuk MO yang On-call 24 jam hari itu (sehari penuh, tiada sel jadual) */
  const ocHari = sd.data.oncall?.[day];
  if (hm) {
    if (!(ocHari?.hm && (ocHari.uids || []).includes(uid))) throw fail("Tarikh itu hujung minggu / cuti umum. MC atau EL hanya perlu dimaklumkan jika anda On-call 24 jam pada hari itu.");
    if (sesi !== "penuh") throw fail("On-call 24 jam: pilih Sehari penuh");
  }
  const SS = hm ? [] : sesi === "penuh" ? ["am", "pm"] : sesi === "pagi" ? ["am"] : ["pm"];
  if (!hm && SS.every(s => (mine[s]?.codes || []).includes("CUTI"))) throw fail("Anda sudah direkod bercuti pada sesi itu");

  // 5. Data MO, admin & minimum staf
  const users = (await fsList(env, H, `${C}/users`)).map(u => ({ ...u, uid: u.uid || u.id }));
  const mos = users.filter(u => (u.role === "mo" || (u.role === "admin" && u.bertugas === true)) && u.aktif !== false && u.uid !== uid);
  const admins = users.filter(u => u.role === "admin" && u.aktif !== false && u.uid !== uid).map(a => ({ nama: a.nama || "Admin", telefon: a.telefon || "", sapaan: a.sapaan || "" }));
  const duties = await fsList(env, H, `${C}/dutyTypes`).catch(() => []);
  const minOf = k => Number(duties.find(x => x.kod === k)?.minStaff || 0), ocOn = duties.find(x => x.kod === "OC")?.aktif !== false && !!duties.find(x => x.kod === "OC");

  // 6. Sel baharu MO pemohon
  const nm = me.nama || "MO", cells = {}, changes = [], amaran = [], tiadaCalon = [], ganti = {};
  const cuti = { codes: ["CUTI"], locked: true, lockSource: "leave", note: `${jenis} — dimaklum MO (automatik)` };
  const newMine = { ...mine }; for (const s of SS) newMine[s] = cuti; if (!hm) cells[uid] = newMine;
  const txt = c => (c?.codes || []).join("+") || "—";
  changes.push({ uid, nama: nm, jenis: "cuti", dari: hm ? "OC 24 jam" : `${txt(mine.am)} / ${txt(mine.pm)}`, ke: hm ? "CUTI" : `${txt(newMine.am)} / ${txt(newMine.pm)}`, sebab: `${jenis} (${sesi}) – ${sebab} [dimaklum MO, automatik]` });

  // 7. Pengganti FEV / MCH (kod lama KIA) daripada MO yang hanya bertugas OPD pada sesi itu
  const monthCnt = (u, code) => Object.values(days).reduce((n, x) => n + ["am", "pm"].filter(s => (x?.[u]?.[s]?.codes || []).includes(code)).length, 0);
  const cur = u => cells[u] || dd[u] || {};
  for (const s of SS) for (const code of (mine[s]?.codes || []).filter(c => c === "FEV" || c === "KIA")) {
    const need = minOf(code), have = Object.keys({ ...dd, ...cells }).filter(u => u !== uid && (cur(u)[s]?.codes || []).includes(code)).length;
    if (need && have >= need) continue;
    const o = s === "am" ? "pm" : "am";
    const cand = mos.filter(mo => { const a = cur(mo.uid)[s]; return a && !a.locked && (a.codes || []).length === 1 && a.codes[0] === "OPD"; })
      .sort((p, q) => { const pf = u => (cur(u)[o]?.codes || []).includes(code) ? 0 : 1; return pf(p.uid) - pf(q.uid) || monthCnt(p.uid, code) - monthCnt(q.uid, code) || (p.urutan || 999) - (q.urutan || 999); })[0];
    const lbl = code === "KIA" ? "MCH" : code;
    if (!cand) { tiadaCalon.push({ kod: lbl, sesi: s }); continue; }
    cells[cand.uid] = { ...cur(cand.uid), [s]: { codes: [code], locked: false, lockSource: "system", note: `Pengganti ${lbl} (${jenis} ${nm})` } };
    changes.push({ uid: cand.uid, nama: cand.nama || "", jenis: "pengganti", dari: "OPD", ke: lbl, sebab: `Ganti ${nm} (${jenis}) sesi ${s === "am" ? "pagi" : "petang"} [automatik]` });
    (ganti[cand.uid] ??= { uid: cand.uid, nama: cand.nama || "", telefon: cand.telefon || "", sapaan: cand.sapaan || "", tugas: [] }).tugas.push({ kod: lbl, sesi: s });
  }

  // 8. Pengganti On-call (waktu rehat) — jika MO pemohon On-call dan tidak hadir waktu rehat (penuh / pagi)
  const ocDay = sd.data.oncall?.[day], ocUids = ocDay?.uids || [];
  let newOc = null;
  if (!hm && ocOn && ocUids.includes(uid) && sesi !== "petang") {
    const fri = wd === 5, ocCnt = u => Object.values(sd.data.oncall || {}).filter(x => (x?.uids || []).includes(u)).length;
    const AW = ocAwayW(duties), away = u => ["am", "pm"].some(s => (cur(u)[s]?.codes || []).some(c => AW.includes(c)));
    const cand = mos.filter(mo => !ocUids.includes(mo.uid) && !away(mo.uid) && (!fri || mo.ocJumaat === true))
      .sort((p, q) => ocCnt(p.uid) - ocCnt(q.uid) || (ganti[p.uid] ? 1 : 0) - (ganti[q.uid] ? 1 : 0) || (p.urutan || 999) - (q.urutan || 999))[0];
    if (!cand) tiadaCalon.push({ kod: "OC", sesi: "rehat" });
    else {
      newOc = { uids: ocUids.map(u => u === uid ? cand.uid : u), locked: true };
      changes.push({ uid: cand.uid, nama: cand.nama || "", jenis: "oncall", dari: "OC: " + nm, ke: "OC", sebab: `Ganti On-call ${nm} (${jenis}) [automatik]` });
      (ganti[cand.uid] ??= { uid: cand.uid, nama: cand.nama || "", telefon: cand.telefon || "", sapaan: cand.sapaan || "", tugas: [] }).tugas.push({ kod: "OC", sesi: fri ? "12:15–2:45 ptg" : "1–2 ptg" });
    }
  }

  // 8b. Pengganti On-call 24 jam (Sabtu, Ahad, cuti umum): giliran adil, langkau MO bercuti, elak hari berturut-turut
  if (hm) {
    const ymd = n => `${mk}-${String(n).padStart(2, "0")}`;
    const slots = await fsList(env, H, `${C}/leaveSlots`).catch(() => []);
    const onLeave = u => slots.some(l => l.uid === u && l.status === "lulus" && l.mula <= tarikh && l.tamat >= tarikh);
    const hmCnt = u => Object.values(sd.data.oncall || {}).filter(x => x?.hm && (x.uids || []).includes(u)).length;
    const jiran = u => [Number(day) - 1, Number(day) + 1].some(n => { const o = sd.data.oncall?.[String(n)]; return o?.hm && (o.uids || []).includes(u); });
    const asas = mos.filter(mo => !ocUids.includes(mo.uid) && !onLeave(mo.uid) && (!mo.tarikhMula || mo.tarikhMula <= tarikh) && (!mo.tarikhTamat || mo.tarikhTamat >= tarikh));
    const susun = (p, q) => hmCnt(p.uid) - hmCnt(q.uid) || (p.urutan || 999) - (q.urutan || 999);
    const cand = asas.filter(mo => !jiran(mo.uid)).sort(susun)[0] || asas.sort(susun)[0];
    if (!cand) tiadaCalon.push({ kod: "OC", sesi: "24 jam" });
    else {
      newOc = { uids: ocUids.map(u => u === uid ? cand.uid : u), locked: true, hm: true };
      changes.push({ uid: cand.uid, nama: cand.nama || "", jenis: "oncall", dari: "OC 24 jam: " + nm, ke: "OC 24 jam", sebab: `Ganti On-call 24 jam ${nm} (${jenis}) [automatik]` });
      (ganti[cand.uid] ??= { uid: cand.uid, nama: cand.nama || "", telefon: cand.telefon || "", sapaan: cand.sapaan || "", tugas: [] }).tugas.push({ kod: "OC", sesi: "24 jam" });
      if (jiran(cand.uid)) amaran.push(`${cand.nama || "Pengganti"} juga On-call 24 jam pada hari bersebelahan`);
    }
  }

  // 9. Amaran OPD di bawah minimum selepas pengganti diambil
  for (const s of SS) { const mOPD = minOf("OPD"); if (!mOPD) continue; const n = Object.keys({ ...dd, ...cells }).filter(u => u !== uid && (cur(u)[s]?.codes || []).includes("OPD")).length; if (n < mOPD) amaran.push(`OPD sesi ${s === "am" ? "pagi" : "petang"} tinggal ${n} orang (minimum ${mOPD})`); }
  if (tiadaCalon.length) amaran.push("Tiada pengganti layak untuk: " + tiadaCalon.map(x => `${x.kod} (${x.sesi === "am" ? "pagi" : x.sesi === "pm" ? "petang" : x.sesi})`).join(", ") + " — Admin perlu atur sendiri");

  // 10. Baki cuti (tolak serta-merta)
  const n = hm ? 0 : sesi === "penuh" ? 1 : 0.5, pv = await getDoc(`${C}/userPrivate/${uid}`);
  const baki = { ...(pv?.data?.bakiCuti || {}) }; const lama = { EL: "CK" }[jenis]; const bakiBaru = Number(baki[jenis] ?? (lama ? baki[lama] : 0) ?? 0) - n;
  if (hm) amaran.push("Hujung minggu / cuti umum — baki cuti tidak ditolak");
  if (bakiBaru < 0) amaran.push(`Baki ${jenis} menjadi negatif (${bakiBaru})`);

  // 11. Tulis semua sekali (commit atomik; jadual & baki dikunci dengan updateTime)
  const nowD = new Date(), iso = nowD.toISOString(), lid = rnd(20), DOC = p => DOCN(env, `${C}/${p}`);
  const entries = changes.map(c => ({ ...c, tarikh, masa: iso, oleh: nm + " (automatik)", olehUid: uid }));
  const daysPatch = { [day]: Object.fromEntries(Object.entries(cells)) }, mask = Object.keys(cells).map(u => fp("days", day, u));
  const schFields = { ...(Object.keys(cells).length ? { days: daysPatch } : {}), updatedAt: nowD, updatedBy: uid };
  if (newOc) { schFields.oncall = { [day]: newOc }; mask.push(fp("oncall", day)); }
  mask.push("updatedAt", "updatedBy");
  const pengganti = Object.values(ganti);
  const writes = [
    { update: { name: DOC(`schedules/${mk}`), fields: encF(schFields) }, updateMask: { fieldPaths: mask }, currentDocument: { updateTime: sd.updateTime },
      updateTransforms: [{ fieldPath: "perubahan", appendMissingElements: { values: entries.map(enc) } }] },
    { update: { name: DOC(`leaves/${lid}`), fields: encF({ uid, namaMO: nm, jenis, mula: tarikh, tamat: tarikh, sesi, jumlahHari: n, hariDitolak: n, sebab, status: "lulus", sumber: "mo_auto", perluSemak: true, catatanAdmin: "Dimaklum oleh MO — direkod automatik, perlu semakan Admin", pengganti: pengganti.map(g => ({ uid: g.uid, nama: g.nama, tugas: g.tugas })), amaran, tugasAsal: { am: mine.am?.codes || [], pm: mine.pm?.codes || [] }, ...(hm ? { oc24: true } : {}), createdAt: nowD, decidedAt: nowD, decidedBy: "sistem" }) }, currentDocument: { exists: false } },
    { update: { name: DOC(`leaveSlots/${lid}`), fields: encF({ uid, mula: tarikh, tamat: tarikh, sesi, jenis, status: "lulus" }) } },
    pv ? { update: { name: DOC(`userPrivate/${uid}`), fields: encF({ bakiCuti: { [jenis]: bakiBaru } }) }, updateMask: { fieldPaths: [fp("bakiCuti", jenis)] }, currentDocument: { updateTime: pv.updateTime } }
       : { update: { name: DOC(`userPrivate/${uid}`), fields: encF({ bakiCuti: { [jenis]: bakiBaru } }) }, currentDocument: { exists: false } },
    { update: { name: DOC(`auditLog/${rnd(20)}`), fields: encF({ uid, nama: nm, tindakan: `${jenis} dimaklum MO (automatik)`, butiran: `${tarikh} (${sesi}) – ${sebab}${pengganti.length ? " · Pengganti: " + pengganti.map(g => g.nama + " " + g.tugas.map(t => t.kod).join("+")).join(", ") : ""}${amaran.length ? " · " + amaran.join("; ") : ""}`, masa: nowD }) } }
  ];
  const cr = await fetch(`https://firestore.googleapis.com/v1/projects/${env.PROJECT_ID}/databases/(default)/documents:commit`, { method: "POST", headers: H, body: JSON.stringify({ writes }) });
  if (!cr.ok) { const e = await cr.json().catch(() => ({})); const msg = e.error?.message || String(cr.status);
    if (/precondition|FAILED_PRECONDITION|updateTime/i.test(msg + (e.error?.status || ""))) throw fail("Jadual baru sahaja dikemas kini oleh orang lain. Sila cuba sekali lagi.", 409);
    throw fail("Gagal menyimpan: " + msg, 500); }

  return { ok: true, leaveId: lid, jenis, tarikh, sesi, n, bakiBaru, sebab, tugasAsal: { am: mine.am?.codes || [], pm: mine.pm?.codes || [] }, pengganti, admin: admins, amaran };
}
