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
//   POST /config  {idToken, token?, ownerPhone?} — simpan / semak tetapan (pemilik sahaja)
//   POST /send    {idToken, target, message}     — hantar mesej dari Konsol (pemilik sahaja)
//   POST /renew   {idToken, cid, col, id}         — notis pembaharuan / bayaran kepada pemilik (admin klinik)
//   POST /nstatus {idToken, ids[]}                — status notis penerimaan bagi permohonan (pemilik sahaja)
//   POST /resend  {idToken, appId}                — hantar semula notis penerimaan kepada pemohon (pemilik sahaja)
//   POST /device  {idToken}                       — status peranti WhatsApp & kuota Fonnte (pemilik sahaja)

const FS = env => `https://firestore.googleapis.com/v1/projects/${env.PROJECT_ID}/databases/(default)/documents`;

export default {
  async fetch(req, env) {
    const origin = req.headers.get("Origin") || "";
    const allowed = (env.ALLOWED_ORIGINS || "").split(",").map(s => s.trim()).filter(Boolean);
    const path = new URL(req.url).pathname;
    // Had origin hanya untuk /notify (awam). /config & /send sudah dilindungi log masuk pemilik,
    // jadi Konsol boleh dibuka dari mana-mana alamat (GitHub Pages, fail tempatan, dll.).
    const okOrigin = path !== "/notify" || !allowed.length || allowed.includes(origin);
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
      return json({ ok: false, error: "laluan" }, 404);
    } catch (e) { return json({ ok: false, error: String(e.message || e) }, e.status || 500); }
  }
};

const fail = (m, s = 400) => Object.assign(new Error(m), { status: s });
const phoneWa = t => { let d = String(t || "").replace(/\D/g, ""); if (d.startsWith("0")) d = "6" + d; return d; };
const val = v => v == null ? null : "stringValue" in v ? v.stringValue : "integerValue" in v ? Number(v.integerValue) : "doubleValue" in v ? v.doubleValue : "booleanValue" in v ? v.booleanValue : "timestampValue" in v ? v.timestampValue : null;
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
  const t = await env.CFG.get("fonnteToken"), p = await env.CFG.get("ownerPhone");
  return { ok: true, adaToken: !!t, token: t ? "••••" + t.slice(-4) : "", ownerPhone: p || "" };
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
  const msgApp = [`Salam ${g("nama")},`, "", `Terima kasih. Tempahan *MOnitor* anda telah diterima.`, "",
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
