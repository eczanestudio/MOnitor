// Jana saas/app.html (versi multi-tenant) daripada index.html. index.html TIDAK diubah.
// Guna: node saas/build_app.js
const fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, "..");
let s = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const rep = (a, b, n = 1) => { const c = s.split(a).length - 1; if (c !== n) throw new Error(`jumpa ${c} (jangka ${n}): ${a.slice(0, 80)}`); s = s.split(a).join(b); };

/* ---- 1. Jenama statik → diisi semasa runtime ---- */
rep('content="Sistem Pengurusan Jadual Kerja Pegawai Perubatan Klinik Kesihatan Gopeng"', 'content="Sistem Pengurusan Jadual Kerja Pegawai Perubatan"');
rep('<title>Sistem Pengurusan Jadual MO | Klinik Kesihatan Gopeng</title>', '<title>MOnitor — Sistem Pengurusan Jadual MO</title>');
rep('%22name%22%3A%22Jadual%20MO%20KK%20Gopeng%22', '%22name%22%3A%22MOnitor%22');
rep('<strong>KLINIK KESIHATAN GOPENG</strong>', '<strong data-cl="up">KLINIK</strong>');
rep('Sistem dalaman • Klinik Kesihatan Gopeng', 'Sistem dalaman • <span data-cl="nama">Klinik</span>');
rep('<strong>KK GOPENG</strong>', '<strong data-cl="sup">KLINIK</strong>');
rep('<div class="sidebar-bottom">Klinik Kesihatan Gopeng<br>', '<div class="sidebar-bottom"><span data-cl="nama">Klinik</span><br>');
rep('<span class="t-long">Klinik Kesihatan Gopeng</span><span class="t-short">KK Gopeng</span>', '<span class="t-long" data-cl="nama">Klinik</span><span class="t-short" data-cl="short">Klinik</span>');
/* ---- 1b. Nama rasmi sistem: MOnitor ---- */
rep('%22short_name%22%3A%22Jadual%20MO%22', '%22short_name%22%3A%22MOnitor%22');
rep('<span>Sistem Pengurusan Jadual MO</span>', '<span>MOnitor · Sistem Pengurusan Jadual MO</span>');
rep('<span>Pengurusan Jadual MO</span>', '<span>MOnitor · Jadual MO</span>');
rep('melalui sistem Jadual MO', 'melalui sistem MOnitor');
/* ---- 2. Jenama dalam JS ---- */
rep('<div class="eyebrow">KLINIK KESIHATAN GOPENG</div>', '<div class="eyebrow">${esc(CL.up)}</div>');
rep('KEMENTERIAN KESIHATAN MALAYSIA · KLINIK KESIHATAN GOPENG', 'KEMENTERIAN KESIHATAN MALAYSIA · ${esc(CL.up)}');
rep('sistem:"Jadual MO KK Gopeng"', 'sistem:"Jadual MO",klinik:CID');
rep('Sandaran-JadualMO-KKGopeng-', 'Sandaran-JadualMO-${CID}-');
rep('klinik:"KK Gopeng"', 'klinik:CL.short', 2);
rep('Makluman daripada Admin KK Gopeng:', 'Makluman daripada Admin ${CL.short}:');
if (/Gopeng/i.test(s.replace(/kk-gopeng---jadual-mo/g, ""))) throw new Error("Masih ada 'Gopeng' dalam fail");

/* ---- 3. Pautan & storan ikut klinik ---- */
rep('function appLink(){return location.origin&&location.origin!=="null"?location.origin+location.pathname:"(pautan sistem)"}',
    'function appLink(){return location.origin&&location.origin!=="null"?location.origin+location.pathname+"?k="+encodeURIComponent(CID||""):"(pautan sistem)"}');
rep('localStorage.getItem("kkg-lastUser"', 'localStorage.getItem("kkg-lastUser-"+CID');
rep('localStorage.setItem("kkg-lastUser"', 'localStorage.setItem("kkg-lastUser-"+CID');

/* ---- 4. Penyewa (tenant): semua laluan Firestore → clinics/{CID}/... ---- */
rep('let fb = {}, db = null, auth = null, secondaryApp = null;',
`let fb = {}, db = null, auth = null, secondaryApp = null;
/* ===== MULTI-KLINIK: kenal pasti klinik daripada pautan ?k=kod ===== */
let CID = null, CLINIC = null, CLOCK = null;
const CL = {get nama(){return CLINIC?.nama||"Klinik"},get short(){return CLINIC?.singkatan||CLINIC?.nama||"Klinik"},get up(){return this.nama.toUpperCase()},get sup(){return this.short.toUpperCase()}};
{const q=new URLSearchParams(location.search).get("k");const v=(q||localStorage.getItem("jmo-clinic")||"").trim().toLowerCase();if(/^[a-z0-9][a-z0-9-]{1,39}$/.test(v)){CID=v;localStorage.setItem("jmo-clinic",v);if(!q)history.replaceState(null,"",location.pathname+"?k="+v+location.hash)}}
const LOCK_MSG={tiada:"Pautan klinik tidak sah atau klinik belum didaftarkan. Sila semak pautan daripada pentadbir klinik.",digantung:"Akaun klinik ini telah digantung. Sila hubungi pembekal sistem.",tamat:"Langganan klinik telah tamat. Sistem dalam mod baca sahaja — data tidak boleh diubah. Sila hubungi pembekal sistem untuk memperbaharui."};
function tsDate(v){return v?.toDate?v.toDate():(v&&typeof v.seconds==="number"?new Date(v.seconds*1000):(v?new Date(v):null))}
function clinicLock(c){if(!c)return "tiada";if(c.status==="digantung")return "digantung";const t=tsDate(c.tamat);if(!t)return null;const g=Number(c.tangguhHari??3);if(Date.now()>t.getTime()+g*864e5)return "tamat";if(Date.now()>t.getTime())return "tangguh";return null}
function daysLeft(){const t=tsDate(CLINIC?.tamat);return t?Math.ceil((t.getTime()-Date.now())/864e5):null}`);

rep('auth = fb.getAuth(app); db = fb.getFirestore(app);',
`auth = fb.getAuth(app); db = fb.getFirestore(app);
  const _doc=fb.doc,_col=fb.collection;
  if(CID){try{const cs=await fb.getDoc(_doc(db,"clinics",CID));CLINIC=cs.exists()?cs.data():null}catch(e){console.warn("clinic",e);CLINIC=null}}
  CLOCK=clinicLock(CLINIC);
  fb.rootDoc=_doc;
  fb.doc=(b,...p)=>b===db?_doc(db,"clinics",CID||"_tiada",...p):_doc(b,...p);
  fb.collection=(b,...p)=>b===db?_col(db,"clinics",CID||"_tiada",...p):_col(b,...p);
  if(CLOCK==="tamat"||CLOCK==="digantung"||CLOCK==="tiada"){const no=()=>{throw new Error(LOCK_MSG[CLOCK])};
   for(const k of ["setDoc","updateDoc","addDoc","deleteDoc","runTransaction","createUserWithEmailAndPassword"]){const f=fb[k];fb[k]=(...a)=>{const p=String(a[0]?.path||a[0]?.col||"");const sg=p.split("/");if(CLOCK==="tamat"&&(((k==="addDoc"||k==="setDoc")&&sg.includes("paymentNotices"))||((k==="addDoc"||k==="updateDoc")&&sg.includes("requests"))))return f(...a);return Promise.reject(new Error(LOCK_MSG[CLOCK]))}}
   const wb=fb.writeBatch;fb.writeBatch=(...a)=>{const b=wb(...a);b.commit=()=>Promise.reject(new Error(LOCK_MSG[CLOCK]));return b}}`);

/* ---- 4b. Sesi tamat semasa tukar PIN: elak ralat "auth of null" ---- */
rep('try{await fb.updatePassword(state.user,a);await markPinSet();closeModal();',
    'try{const cu=auth&&auth.currentUser;if(!cu){closeModal();toast(SESI_TAMAT,"error");return}await fb.updatePassword(cu,a);await markPinSet();closeModal();');
rep('await fb.reauthenticateWithCredential(state.user,cred);await fb.updatePassword(state.user,pw.next.value);',
    'const cu=auth&&auth.currentUser;if(!cu){toast(SESI_TAMAT,"error");return}await fb.reauthenticateWithCredential(cu,cred);await fb.updatePassword(cu,pw.next.value);');
rep('const LOCK_MSG={', 'const SESI_TAMAT="Sesi log masuk anda telah tamat (mungkin akaun lain log masuk dalam tab lain). Sila log masuk semula, kemudian tetapkan PIN di Profil.";const LOCK_MSG={');

/* ---- 4c. Fasa 3: halaman Langganan untuk admin klinik ---- */
rep('data-route="audit"><span class="ico"><i class=fi-audit></i></span>Rekod Aktiviti</button>', 'data-route="audit"><span class="ico"><i class=fi-audit></i></span>Rekod Aktiviti</button><button class="admin-only" data-route="langganan"><span class="ico"><i class=fi-check></i></span>Langganan</button>');
rep('const allowed=["dashboard","jadual","saya","cuti","swap","hr","tetapan","audit","profil","bantuan","makluman"];', 'const allowed=["dashboard","jadual","saya","cuti","swap","hr","tetapan","audit","profil","bantuan","makluman","langganan"];');
rep('if(!isAdmin()&&["hr","tetapan","audit","bantuan","makluman"].includes(r))', 'if(!isAdmin()&&["hr","tetapan","audit","bantuan","makluman","langganan"].includes(r))');
rep('audit:renderAudit,profil:renderProfile,', 'audit:renderAudit,langganan:renderLangganan,profil:renderProfile,');
rep('state.route==="audit")loadAudit();', 'state.route==="audit")loadAudit();if(state.route==="langganan"){loadLangganan();on("lgPaid",paidNoticeModal);on("lgRenew",renewModal)}');
{ const own = fs.readFileSync(path.join(__dirname, "owner.html"), "utf8"); const a = own.indexOf("/*DOC-START*/"), b = own.indexOf("/*DOC-END*/"); if (a < 0 || b < 0) throw new Error("DOCX tiada dalam owner.html");
  const lg = fs.readFileSync(path.join(__dirname, "app_langganan.js"), "utf8");
  rep('/* ===== Log masuk PIN: nama + PIN 6 digit; PIN = kata laluan Firebase Auth ===== */', own.slice(a, b + 11) + "\n" + lg + "\n/* ===== Log masuk PIN: nama + PIN 6 digit; PIN = kata laluan Firebase Auth ===== */"); }

/* ---- 4d. Fasa 5: had MO ikut pakej ---- */
rep('async function createMOAccount(form,data){if(!db||!auth)throw new Error("Firebase belum tersedia");', 'async function createMOAccount(form,data){if(!db||!auth)throw new Error("Firebase belum tersedia");if(data.aktif!==false)moLimitCheck(1);');
rep('const uid=cred.user.uid;try{const batch=fb.writeBatch(db);batch.set(fb.doc(db,"users",uid),{...data,emel:form.emel.value.trim(),role:"mo"', 'const uid=cred.user.uid;if(data.aktif!==false)__moNew.add(uid);try{const batch=fb.writeBatch(db);batch.set(fb.doc(db,"users",uid),{...data,emel:form.emel.value.trim(),role:"mo"');
rep('$("#runImport").onclick=async()=>{const todo=rows.filter(r=>!r.errors.length).slice(0,IMPORT_MAX);if(!todo.length)return;', '$("#runImport").onclick=async()=>{const todo=rows.filter(r=>!r.errors.length).slice(0,IMPORT_MAX);if(!todo.length)return;{const room=moRoom();if(todo.length>room){toast(room?`Had pakej: hanya ${room} lagi MO boleh ditambah (${moActive()}/${moMax()}). Kurangkan baris atau minta naik taraf di menu Langganan.`:`Had pakej dicapai (${moActive()}/${moMax()} MO). Minta naik taraf di menu Langganan untuk menambah MO.`,"error");return}}');

/* ---- 5. Paparan jenama, sepanduk langganan, sembunyi Panduan Firebase ---- */
s = s.replace('</style>', () => `[data-route="bantuan"]{display:none!important}
#subBanner{position:sticky;top:0;z-index:60;padding:9px 16px;font-size:13.5px;font-weight:600;text-align:center}
#subBanner.warn{background:#FEF3C7;color:#92400E;border-bottom:1px solid #FCD34D}
#subBanner.err{background:#FEE2E2;color:#991B1B;border-bottom:1px solid #FCA5A5}
</style>`);
// sisip selepas pendengar onAuthStateChanged
rep('/* ===== Log masuk PIN: nama + PIN 6 digit; PIN = kata laluan Firebase Auth ===== */',
`/* ===== MULTI-KLINIK: jenama & status langganan ===== */
function applyBrand(){$$("[data-cl]").forEach(e=>e.textContent=CL[e.dataset.cl]);document.title="MOnitor | "+CL.nama}
function subBanner(){let b=$("#subBanner");const app=!$("#appView").classList.contains("hidden");let msg="",cls="";
 if(CLOCK==="tamat"){msg="🔒 "+LOCK_MSG.tamat;cls="err"}
 else if(app&&isAdmin()){const d=daysLeft();if(CLOCK==="tangguh"){const g=Number(CLINIC.tangguhHari??3)+d;msg=\`⚠️ Langganan klinik telah tamat. Sistem akan bertukar ke mod baca sahaja dalam \${Math.max(0,g)} hari. Sila hubungi pembekal sistem.\`;cls="err"}else if(d!==null&&d<=14){msg=\`⏰ Langganan klinik akan tamat dalam \${d} hari (\${tsDate(CLINIC.tamat).toLocaleDateString("ms-MY",{day:"numeric",month:"long",year:"numeric"})}). Sila hubungi pembekal sistem untuk memperbaharui.\`;cls="warn"}}
 if(!msg){b&&b.remove();return}if(!b){b=document.createElement("div");b.id="subBanner";document.body.prepend(b)}b.className=cls;b.textContent=msg}
applyBrand();
if(FIREBASE_READY&&(CLOCK==="tiada"||CLOCK==="digantung")){const m=!CID?"Pautan tidak lengkap — gunakan pautan klinik anda (contoh …/app.html?k=kodklinik).":LOCK_MSG[CLOCK];setTimeout(()=>{showLoginMessage(m,true);$$("#loginView button, #loginView input, #loginView select").forEach(e=>e.disabled=true)},0);if(auth&&auth.currentUser)fb.signOut(auth)}
setInterval(subBanner,1500);subBanner();
/* ===== Log masuk PIN: nama + PIN 6 digit; PIN = kata laluan Firebase Auth ===== */`);


/* ---- 9. Halaman log masuk klinik: reka bentuk MOnitor (index.html tidak diubah) ---- */
rep('<div class="login-hero"><div class="eyebrow login-eyebrow">PENGURUSAN OPERASI • PENJADUALAN TUGAS</div>', '<div class="login-hero"><div class="lg-pill"><i class=fi-calendar></i> MOnitor</div><div class="eyebrow login-eyebrow">PENGURUSAN OPERASI • PENJADUALAN TUGAS</div>');
rep('bagi memastikan kelancaran operasi harian klinik.</p></div>', 'bagi memastikan kelancaran operasi harian klinik.</p><ul class="lg-feat"><li><i class=fi-calendar></i><span><b>Jadual automatik</b>Giliran, cuti &amp; minimum staf</span></li><li><i class=fi-swap></i><span><b>Cuti &amp; tukar sesi</b>Mohon &amp; lulus dalam talian</span></li><li><i class=fi-whatsapp></i><span><b>Makluman WhatsApp</b>Terus kepada setiap MO</span></li></ul></div>');
rep('<section class="login-panel"><div class="login-box"><div class="eyebrow">SELAMAT DATANG</div>', '<section class="login-panel"><div class="login-box"><div class="lg-mbrand"><i class=fi-calendar></i><div><b>MOnitor</b><span data-cl="nama">Klinik</span></div></div><div class="lg-badge"><i class=fi-lock></i></div><div class="eyebrow">SELAMAT DATANG</div>');
rep('<label for="loginUser">Nama</label><select id="loginUser" required>', '<label for="loginUser">Nama</label><div class="lg-in"><i class=fi-user></i><select id="loginUser" required>');
rep('<option value="">Memuatkan senarai…</option></select></div>', '<option value="">Memuatkan senarai…</option></select></div></div>');
rep('<label for="loginPin">PIN</label><input id="loginPin"', '<label for="loginPin">PIN 6 digit</label><div class="lg-in"><i class=fi-lock></i><input id="loginPin"');
rep('required placeholder="••••••"></div><button class="btn primary" style="width:100%;justify-content:center;padding:12px" type="submit">Log Masuk <i class=fi-login></i></button></form>', 'required placeholder="••••••"></div></div><button class="btn primary lg-btn" type="submit">Log Masuk <i class=fi-login></i></button></form>');
rep('<button class="btn primary" style="width:100%;justify-content:center;padding:12px" type="submit">Log Masuk dengan Emel <i class=fi-login></i></button>', '<button class="btn primary lg-btn" type="submit">Log Masuk dengan Emel <i class=fi-login></i></button>');
rep('Sila hubungi pentadbir sistem klinik.</div></div></section>', 'Sila hubungi pentadbir sistem klinik.</div><div class="lg-secure"><i class=fi-shield></i> Sambungan selamat · data klinik anda dilindungi</div></div></section>');
s = s.replace('</head>', '<style id="mo-login">' +
 '.login-art .login-hero h1{font-size:clamp(34px,4.2vw,54px);line-height:1.05}' +
 '.lg-pill{display:inline-flex;align-items:center;gap:8px;padding:7px 14px;border-radius:999px;background:rgba(255,255,255,.14);box-shadow:inset 0 0 0 1px rgba(255,255,255,.22);color:#fff;font-weight:800;font-size:13px;letter-spacing:.04em;margin-bottom:22px}' +
 '.lg-feat{list-style:none;margin:30px 0 0;padding:0;display:grid;gap:12px;max-width:440px}' +
 '.lg-feat li{display:flex;gap:14px;align-items:center;padding:12px 14px;border-radius:14px;background:rgba(255,255,255,.08);box-shadow:inset 0 0 0 1px rgba(255,255,255,.12);backdrop-filter:blur(4px)}' +
 '.lg-feat i{width:38px;height:38px;border-radius:11px;display:grid;place-items:center;background:rgba(255,255,255,.16);color:#fff;font-size:17px;flex:none}' +
 '.lg-feat span{font-size:13px;color:#d3eff0;line-height:1.35}.lg-feat b{display:block;color:#fff;font-size:14.5px}' +
 '.login-panel{background:radial-gradient(700px 420px at 100% 0,#e3f3f4 0,transparent 60%),radial-gradient(600px 400px at 0 100%,#eef3f8 0,transparent 55%),var(--surface2)}' +
 '.login-box{background:var(--surface);border:1px solid var(--border);border-radius:22px;padding:34px 32px 26px;box-shadow:0 22px 60px rgba(18,48,68,.12),0 2px 6px rgba(18,48,68,.04);width:min(420px,100%)}' +
 '.lg-badge{width:48px;height:48px;border-radius:14px;display:grid;place-items:center;background:linear-gradient(145deg,#e4f4f5,#d2eced);color:var(--primary);font-size:21px;margin-bottom:16px}' +
 '.login-box h2{font-size:28px;margin:4px 0 6px}' +
 '.lg-in{position:relative}.lg-in>i{position:absolute;left:14px;top:50%;transform:translateY(-50%);color:#8ea2ab;font-size:16px;pointer-events:none;z-index:1}' +
 '.lg-in select,.lg-in input{padding-left:42px!important;height:48px;border-radius:12px;background:var(--surface2)}.lg-in select:focus,.lg-in input:focus{background:var(--surface)}' +
 '.lg-in .pin-input{letter-spacing:.5em;font-size:20px;font-weight:700;text-align:left}' +
 '.lg-btn{width:100%;justify-content:center;padding:13px;height:50px;border-radius:12px;font-size:15.5px;margin-top:6px;box-shadow:0 10px 22px rgba(8,127,140,.25)}' +
 '.lg-secure{display:flex;align-items:center;justify-content:center;gap:7px;font-size:11.5px;color:var(--muted);margin-top:12px}.lg-secure i{color:var(--success)}' +
 '.lg-mbrand{display:none}' +
 '@media(max-width:900px){.login-panel{padding:22px 16px;align-items:start}.login-box{padding:26px 22px 22px;margin-top:4vh}' +
 '.lg-mbrand{display:flex;align-items:center;gap:12px;margin:-26px -22px 22px;padding:18px 22px;border-radius:22px 22px 0 0;background:linear-gradient(145deg,#063d4d,#087f8c 65%,#1aa2a0);color:#fff}' +
 '.lg-mbrand>i{width:40px;height:40px;border-radius:12px;display:grid;place-items:center;background:rgba(255,255,255,.16);font-size:19px}.lg-mbrand b{display:block;font-size:18px}.lg-mbrand span{font-size:12px;color:#c9eced}}' +
 'body.dark .login-box,[data-theme=dark] .login-box{background:var(--surface)}' +
 '</style>\n</head>');

/* ---- 10. Skrin pembuka (splash) 3 saat ---- */
if (s.split("\n<body>\n").length !== 2) throw new Error("splash body");
s = s.replace("\n<body>\n", "\n<body>\n" + "<div id=\"moSplash\" aria-hidden=\"true\"><style>#moSplash{position:fixed;inset:0;z-index:99999;display:grid;place-items:center;background:linear-gradient(140deg,#063d4d 0%,#087f8c 60%,#1aa2a0 100%);color:#fff;font-family:\"Segoe UI\",system-ui,-apple-system,Roboto,sans-serif;transition:opacity .5s,visibility .5s}#moSplash.out{opacity:0;visibility:hidden}#moSplash .sp{text-align:center;padding:24px}#moSplash svg{width:84px;height:84px;padding:16px;border-radius:24px;background:rgba(255,255,255,.14);box-shadow:inset 0 0 0 1px rgba(255,255,255,.25),0 18px 40px rgba(0,0,0,.18);animation:moPop .8s cubic-bezier(.2,1.4,.4,1) both}#moSplash h1{margin:18px 0 4px;font-size:38px;letter-spacing:.01em;animation:moUp .7s .25s both}#moSplash p{margin:0;color:#bfeef0;font-size:13px;font-weight:600;letter-spacing:.12em;text-transform:uppercase;animation:moUp .7s .4s both}#moSplash .sb{margin:8px 0 0;font-size:14px;color:#e6f6f7;animation:moUp .7s .55s both}#moSplash .bar{width:200px;height:4px;margin:28px auto 0;border-radius:9px;background:rgba(255,255,255,.18);overflow:hidden}#moSplash .bar i{display:block;height:100%;width:0;border-radius:9px;background:#9ff0e0;animation:moBar 3s linear forwards}@keyframes moPop{from{transform:scale(.6);opacity:0}}@keyframes moUp{from{transform:translateY(12px);opacity:0}}@keyframes moBar{to{width:100%}}</style><div class=\"sp\"><svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M8 2v4M16 2v4\"/><rect x=\"3\" y=\"4\" width=\"18\" height=\"18\" rx=\"3\"/><path d=\"M3 10h18\"/><path d=\"m9 16 2 2 4-4\"/></svg><h1>MOnitor</h1><p>Sistem pengurusan MO Klinik Kesihatan Malaysia</p><div class=\"sb\">Jadual Bertugas Klinik</div><div class=\"bar\"><i></i></div></div><script>setTimeout(function(){var e=document.getElementById(\"moSplash\");if(!e)return;e.classList.add(\"out\");setTimeout(function(){e.remove()},600)},3000)</script></div>" + "\n");

/* ---- 11. Halaman utama selepas log masuk: kemas (tema Asal sahaja) ---- */
s = s.replace("</head>", "<style id=\"mo-main\">:root:not([data-ui=modern]) .sidebar{background:linear-gradient(180deg,#0f2b3a 0%,#123a4a 55%,#0d4f5a 100%)}:root:not([data-ui=modern]) .sidebar nav button,:root:not([data-ui=modern]) .sidebar>button,:root:not([data-ui=modern]) .sidebar button[data-route]{position:relative;border-radius:12px;transition:background .15s,transform .15s}:root:not([data-ui=modern]) .sidebar button[data-route]:hover{transform:translateX(3px)}:root:not([data-ui=modern]) .sidebar button[data-route].active{background:linear-gradient(90deg,rgba(26,162,160,.35),rgba(26,162,160,.12));box-shadow:inset 0 0 0 1px rgba(159,240,224,.18)}:root:not([data-ui=modern]) .sidebar button[data-route].active:before{content:\"\";position:absolute;left:-15px;top:9px;bottom:9px;width:4px;border-radius:0 4px 4px 0;background:#5fe0cf}:root:not([data-ui=modern]) .sidebar button[data-route].active .ico{color:#9ff0e0}:root:not([data-ui=modern]) .topbar{position:sticky;top:0;z-index:20;backdrop-filter:saturate(1.4) blur(10px);-webkit-backdrop-filter:saturate(1.4) blur(10px)}:root:not([data-ui=modern]):not([data-theme=dark]) .topbar{background:rgba(255,255,255,.82)}:root:not([data-ui=modern]):not([data-theme=dark]) .main{background:radial-gradient(900px 420px at 100% 0,#e3f3f4 0,transparent 60%),var(--surface2)}:root:not([data-ui=modern]) .page-head h1{letter-spacing:-.01em}:root:not([data-ui=modern]) .page-head .eyebrow{display:inline-flex;align-items:center;gap:6px}:root:not([data-ui=modern]) .page-head .eyebrow:before{content:\"\";width:18px;height:3px;border-radius:3px;background:linear-gradient(90deg,#087f8c,#1aa2a0)}:root:not([data-ui=modern]) .card{border-radius:18px;box-shadow:0 10px 30px rgba(18,48,68,.06),0 1px 3px rgba(18,48,68,.04);transition:box-shadow .2s,transform .2s}:root:not([data-ui=modern]) .card:hover{box-shadow:0 16px 40px rgba(18,48,68,.09),0 1px 3px rgba(18,48,68,.05)}:root:not([data-ui=modern]) .section-head h2{position:relative;padding-left:14px}:root:not([data-ui=modern]) .section-head h2:before{content:\"\";position:absolute;left:0;top:15%;bottom:15%;width:4px;border-radius:4px;background:linear-gradient(180deg,#087f8c,#1aa2a0)}:root:not([data-ui=modern]) .card.stat{position:relative;overflow:hidden;--ac:#087f8c;--ac2:#1aa2a0}:root:not([data-ui=modern]) .stats .card.stat:nth-child(2){--ac:#d97706;--ac2:#f59e0b}:root:not([data-ui=modern]) .stats .card.stat:nth-child(3){--ac:#2563eb;--ac2:#60a5fa}:root:not([data-ui=modern]) .stats .card.stat:nth-child(4){--ac:#7c3aed;--ac2:#a78bfa}:root:not([data-ui=modern]) .card.stat:before{content:\"\";position:absolute;left:0;right:0;top:0;height:4px;background:linear-gradient(90deg,var(--ac),var(--ac2))}:root:not([data-ui=modern]) .card.stat:after{content:\"\";position:absolute;right:-40px;bottom:-40px;width:130px;height:130px;border-radius:50%;background:var(--ac2);opacity:.07;pointer-events:none}:root:not([data-ui=modern]) .card.stat:hover{transform:translateY(-3px)}:root:not([data-ui=modern]) .card.stat .stat-icon{background:linear-gradient(145deg,var(--ac),var(--ac2));color:#fff;border-radius:14px;box-shadow:0 8px 18px color-mix(in srgb,var(--ac) 30%,transparent)}:root:not([data-ui=modern]) .card.stat .value{font-size:34px;letter-spacing:-.02em;color:var(--ac)}:root:not([data-ui=modern]) .table-wrap{border-radius:14px}:root:not([data-ui=modern]):not([data-theme=dark]) .table-wrap thead th{background:#f1f8f9}:root:not([data-ui=modern]) .table-wrap tbody tr{transition:background .12s}:root:not([data-ui=modern]):not([data-theme=dark]) .table-wrap tbody tr:hover{background:#f6fbfb}:root:not([data-ui=modern]) .empty .big{width:64px;height:64px;margin:0 auto 10px;border-radius:20px;display:grid;place-items:center;background:linear-gradient(145deg,#e4f4f5,#d2eced);color:var(--primary)}:root:not([data-ui=modern]) .btn{border-radius:11px;transition:transform .15s,box-shadow .15s,background .15s}:root:not([data-ui=modern]) .btn.primary{background:linear-gradient(135deg,#087f8c,#0b9aa0);box-shadow:0 8px 18px rgba(8,127,140,.25)}:root:not([data-ui=modern]) .btn:hover{transform:translateY(-1px)}:root:not([data-ui=modern]) .user-pill .avatar{background:linear-gradient(145deg,#087f8c,#1aa2a0);color:#fff}:root:not([data-ui=modern]) .icon-btn{border-radius:12px}</style>\n" + "</head>");

/* ---- 12. Halaman Langganan: kemas ---- */
s = s.replace("</head>", "<style id=\"mo-lg\">.lg-st{display:flex;gap:14px;align-items:center;position:relative;overflow:hidden}.lg-st:before{content:\"\";position:absolute;left:0;top:0;bottom:0;width:4px;background:linear-gradient(180deg,#087f8c,#1aa2a0)}.lg-st.lg-warning:before,.lg-st.lg-warn:before{background:linear-gradient(180deg,#d97706,#f59e0b)}.lg-st.lg-danger:before{background:linear-gradient(180deg,#dc2626,#f87171)}.lg-ic{width:46px;height:46px;flex:none;border-radius:14px;display:grid;place-items:center;font-size:20px;color:#fff;background:linear-gradient(145deg,#087f8c,#1aa2a0);box-shadow:0 8px 18px rgba(8,127,140,.25)}.lg-warn .lg-ic,.lg-warning .lg-ic{background:linear-gradient(145deg,#d97706,#f59e0b);box-shadow:0 8px 18px rgba(217,119,6,.25)}.lg-danger .lg-ic{background:linear-gradient(145deg,#dc2626,#f87171)}.lg-big{font-size:22px;font-weight:800;margin-top:4px;letter-spacing:-.01em}.lg-hint{color:#b45309;margin-top:2px}.lg-h{margin:0 0 12px;position:relative;padding-left:14px;font-size:16px}.lg-h:before{content:\"\";position:absolute;left:0;top:12%;bottom:12%;width:4px;border-radius:4px;background:linear-gradient(180deg,#087f8c,#1aa2a0)}.lg-cur{display:flex;flex-wrap:wrap;gap:16px 22px;align-items:center;padding:16px 18px;border-radius:16px;background:linear-gradient(135deg,rgba(8,127,140,.08),rgba(26,162,160,.04));border:1px solid rgba(8,127,140,.15);margin-bottom:16px}.lg-cur-ic{width:44px;height:44px;border-radius:50%;display:grid;place-items:center;background:#fff;color:var(--primary,#0b7f8a);font-size:18px;box-shadow:0 6px 14px rgba(8,127,140,.18)}.lg-cur-nm{font-size:20px;font-weight:800}.lg-use{flex:1;min-width:220px}.lg-bar{height:10px;background:rgba(8,127,140,.12);border-radius:99px;overflow:hidden;margin-top:6px}.lg-bar i{display:block;height:100%;border-radius:99px;transition:width .4s}.lg-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:14px}.lg-pc{position:relative;border:1.5px solid var(--border,#dfe7eb);border-radius:16px;padding:18px 16px;background:var(--surface,#fff);transition:transform .15s,box-shadow .15s,border-color .15s}.lg-pc:hover{transform:translateY(-3px);box-shadow:0 12px 26px rgba(18,48,68,.08);border-color:rgba(8,127,140,.4)}.lg-pc.on{border-color:var(--primary,#0b7f8a);box-shadow:0 0 0 3px rgba(8,127,140,.15);background:linear-gradient(160deg,rgba(8,127,140,.06),transparent 70%),var(--surface,#fff)}.lg-tag{position:absolute;top:-10px;right:14px;background:linear-gradient(90deg,#087f8c,#1aa2a0);color:#fff;font-size:10.5px;font-weight:800;letter-spacing:.06em;padding:3px 10px;border-radius:99px;text-transform:uppercase}.lg-pn{font-weight:800;font-size:16px}.lg-pm{color:var(--primary,#0b7f8a);font-weight:700;font-size:13px;margin:2px 0 10px}.lg-pp{display:flex;align-items:baseline;gap:6px;padding-bottom:10px;margin-bottom:6px;border-bottom:1px dashed var(--border,#dfe7eb)}.lg-pp b{font-size:24px;letter-spacing:-.02em}.lg-pp span{color:var(--muted);font-size:13px}.lg-row{display:flex;justify-content:space-between;font-size:13.5px;padding:4px 0}.lg-row span{color:var(--muted)}.lg-per{margin-top:10px;font-size:12px;color:var(--muted)}.lg-per b{color:inherit}.lg-qr img{padding:10px;background:#fff;border-radius:14px!important;box-shadow:0 8px 22px rgba(18,48,68,.10)}</style>\n" + "</head>");
fs.writeFileSync(path.join(__dirname, "app.html"), s);
console.log("saas/app.html dijana:", (s.length / 1024).toFixed(0) + " KB");
