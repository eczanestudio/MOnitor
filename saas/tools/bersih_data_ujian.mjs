#!/usr/bin/env node
// MOnitor — padam data klinik ujian dari Firestore (log masuk sebagai akaun PEMILIK).
//
// Cara guna (PowerShell, dari folder saas/tools):
//   $env:BERSIH_EMAIL="emel-pemilik"; $env:BERSIH_PASS="kata-laluan"
//   node bersih_data_ujian.mjs                    # pratonton: senarai klinik ujian (nama/kod mengandungi ujian/test/simulasi/demo)
//   node bersih_data_ujian.mjs kk-titi-ujian      # pratonton klinik tertentu
//   node bersih_data_ujian.mjs kk-titi-ujian --padam   # PADAM KEKAL
//
// Apa yang dipadam: clinics/{kod} + semua subkoleksi yang dibenarkan oleh Firestore Rules, billing/{kod},
// applications yang berkaitan (clinicId sama). Yang TIDAK boleh dipadam oleh skrip (dilindungi rules) akan
// disenaraikan — padam melalui Firebase Console jika perlu. Akaun Firebase Auth admin/MO juga perlu dipadam
// di Firebase Console → Authentication (emel disenaraikan di hujung).
// Tidak memerlukan pakej tambahan (Node 18+).

const PROJECT = "kk-gopeng---jadual-mo", API_KEY = "AIzaSyAGMdjz2BJjZb7R3j9JAXv1KZkZtqC7_Lw";
const ROOT = `projects/${PROJECT}/databases/(default)/documents`, BASE = `https://firestore.googleapis.com/v1/${ROOT}`;
const args = process.argv.slice(2), PADAM = args.includes("--padam"), ids = args.filter(a => !a.startsWith("--"));
const POLA = /ujian|test|simulasi|demo/i;

const email = process.env.BERSIH_EMAIL, pass = process.env.BERSIH_PASS;
if (!email || !pass) { console.error("Tetapkan BERSIH_EMAIL dan BERSIH_PASS (akaun pemilik) dahulu."); process.exit(1); }
const login = await (await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${API_KEY}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password: pass, returnSecureToken: true }) })).json();
if (!login.idToken) { console.error("Log masuk gagal:", login.error?.message); process.exit(1); }
const H = { Authorization: "Bearer " + login.idToken, "Content-Type": "application/json" };

const val = v => !v ? null : v.stringValue ?? v.timestampValue ?? (v.integerValue != null ? Number(v.integerValue) : v.booleanValue ?? null);
async function list(path) { const out = []; let pt = ""; do { const r = await fetch(`${BASE}/${path}?pageSize=300&mask.fieldPaths=nama&mask.fieldPaths=emel&mask.fieldPaths=status${pt ? "&pageToken=" + pt : ""}`, { headers: H }); if (!r.ok) throw new Error(`list ${path}: ${r.status}`); const j = await r.json(); out.push(...(j.documents || [])); pt = j.nextPageToken; } while (pt); return out; }
async function subcols(docPath) { const r = await fetch(`${BASE}/${docPath}:listCollectionIds`, { method: "POST", headers: H, body: JSON.stringify({ pageSize: 100 }) }); if (!r.ok) return []; return (await r.json()).collectionIds || []; }
async function del(name) { const r = await fetch(`https://firestore.googleapis.com/v1/${name}`, { method: "DELETE", headers: H }); return r.ok ? "ok" : r.status === 403 ? "dilindungi" : "ralat " + r.status; }
async function query(col, field, value) { const r = await fetch(`${BASE}:runQuery`, { method: "POST", headers: H, body: JSON.stringify({ structuredQuery: { from: [{ collectionId: col }], where: { fieldFilter: { field: { fieldPath: field }, op: "EQUAL", value: { stringValue: value } } } } }) }); if (!r.ok) return []; return (await r.json()).filter(x => x.document).map(x => x.document); }

// 1. pilih klinik
const all = await list("clinics");
const targets = ids.length ? all.filter(d => ids.includes(d.name.split("/").pop())) : all.filter(d => POLA.test(d.name.split("/").pop()) || POLA.test(val(d.fields?.nama) || ""));
if (ids.length && targets.length !== ids.length) console.warn("Amaran: tidak dijumpai →", ids.filter(i => !targets.some(d => d.name.endsWith("/" + i))).join(", "));
if (!targets.length) { console.log("Tiada klinik ujian dijumpai."); process.exit(0); }

console.log(`\n${PADAM ? "MEMADAM" : "PRATONTON (tiada apa dipadam)"} — ${targets.length} klinik:\n`);
const emails = new Set(), blocked = [];
for (const c of targets) {
  const cid = c.name.split("/").pop(); console.log(`■ ${cid} — ${val(c.fields?.nama)} [${val(c.fields?.status)}]`);
  // subkoleksi
  for (const sc of await subcols(`clinics/${cid}`)) {
    const docs = await list(`clinics/${cid}/${sc}`);
    if (sc === "users") docs.forEach(d => { const e = val(d.fields?.emel); if (e) emails.add(e); });
    let ok = 0, no = 0;
    if (PADAM) for (const d of docs) { const r = await del(d.name); r === "ok" ? ok++ : no++; }
    console.log(`   ${sc.padEnd(16)} ${docs.length} dokumen${PADAM ? ` → dipadam ${ok}${no ? `, tidak dapat ${no}` : ""}` : ""}`);
    if (no) blocked.push(`clinics/${cid}/${sc} (${no})`);
  }
  const apps = await query("applications", "clinicId", cid);
  console.log(`   applications     ${apps.length} permohonan berkaitan`);
  if (PADAM) {
    for (const a of apps) { const r = await del(a.name); if (r !== "ok") blocked.push(a.name.split("/documents/")[1] + " — " + r); }
    for (const p of [`billing/${cid}`, `clinics/${cid}`]) { const r = await del(`${ROOT}/${p}`); console.log(`   ${p.padEnd(32)} ${r}`); if (r !== "ok" && r !== "ralat 404") blocked.push(p + " — " + r); }
  }
}
if (blocked.length) console.log("\nTidak dapat dipadam oleh skrip (padam di Firebase Console jika perlu):\n  " + blocked.join("\n  "));
if (emails.size) console.log("\nAkaun Firebase Auth untuk dipadam di Console → Authentication:\n  " + [...emails].join("\n  "));
console.log("\nKunci KV percubaan (Cloudflare → KV → monitor-cfg): cari awalan 'trial:' dan padam yang berkaitan jika mahu guna semula nombor/emel.");
if (!PADAM) console.log("\nTambah --padam untuk memadam secara kekal.");
