# Fasa 11 — Persediaan pelancaran

Fail baharu dalam fasa ini (tiada fail HTML sedia ada diubah):

| Fail | Fungsi |
|---|---|
| `saas/index.html` | Laman utama (pemasaran): ciri-ciri, cara bermula, harga (dibaca terus dari `publicConfig/plans`), soalan lazim |
| `saas/terma.html`, `saas/privasi.html`, `saas/legal.css` | **Draf** Terma Perkhidmatan & Dasar Privasi (ruangan kuning perlu dilengkapkan, semakan peguam disyorkan) |
| `saas/turnstile.js` | Kotak "Saya bukan robot" (Cloudflare Turnstile) untuk permintaan OTP di halaman daftar |
| `saas/tools/bersih_data_ujian.mjs` | Skrip padam klinik ujian dari Firestore |
| `saas/worker/monitor-notify.js` | (dikemas kini) peringatan automatik + sokongan Turnstile |

---

## 1. Peringatan automatik (Cloudflare Cron)

Worker menyemak tarikh tamat semua klinik setiap pagi dan menghantar WhatsApp (Fonnte) kepada admin klinik:

| Status klinik | Bila |
|---|---|
| Percubaan | 1 hari sebelum tamat, hari tamat |
| Berbayar | 7 hari dan 1 hari sebelum tamat |
| Semua | Hari pertama selepas tamat (tempoh tangguh) |

Nombor admin diambil daripada `billing/{kod}.telefonAdmin`. Setiap peringatan dihantar sekali sahaja (KV `rem:`), direkodkan dalam Konsol → **Mesej WhatsApp**, dan pemilik menerima satu ringkasan.

**Langkah:**
1. Cloudflare → Workers → `monitor-notify` → **Edit code** → tampal kandungan baharu `saas/worker/monitor-notify.js` → **Deploy**.
2. Konsol → **Peringatan** → tandakan **Peringatan langganan** dan **Ringkasan peringatan**, kemudian **Simpan**.
3. **Settings → Triggers → Cron Triggers → Add** → `0 1 * * *` (01:00 UTC = 9:00 pagi waktu Malaysia).
4. (Pilihan) Uji serta-merta: dalam editor kod Worker, tab **Schedule** → **Trigger scheduled event**. Ini menghantar peringatan sebenar bagi klinik yang layak hari ini; lihat hasil di tab **Logs** dan Konsol → Mesej WhatsApp.
   Pratonton tanpa menghantar tersedia melalui laluan `POST /remind {idToken, dry:true}` (pemilik sahaja), untuk butang Konsol pada masa hadapan.

Matikan: buang tanda di Konsol → **Peringatan**, kemudian **Simpan**. Suis ini mengatasi pembolehubah lama `REMIND`.

---

## 2. Cloudflare Turnstile (perlindungan bot OTP)

1. Cloudflare → **Turnstile** → **Add widget** → nama `MOnitor daftar`, hostname `eczanestudio.github.io` (dan domain sendiri jika ada), mod **Managed**.
2. Salin **Site key** (awam) dan **Secret key** (rahsia).
3. Worker → **Settings → Variables and Secrets** → tambah **Secret** `TURNSTILE_SECRET` = secret key.
4. Tambah **satu baris** dalam `saas/daftar.html` sebelum `</body>`:
   ```html
   <script src="turnstile.js" data-sitekey="SITE_KEY_ANDA" defer></script>
   ```

> Penting: lakukan langkah 3 dan 4 serentak. Jika `TURNSTILE_SECRET` ditetapkan tetapi baris di daftar.html belum ditambah, permintaan OTP akan ditolak.

---

## 3. Domain sendiri

GitHub Pages menyokong domain sendiri secara percuma (dengan HTTPS automatik).

**Nota susunan fail:** `index.html` di akar repo ialah sistem asal KK Gopeng, jadi laman utama MOnitor berada di `/saas/`. Pilihan:
- **A (paling mudah):** domain → repo ini; laman utama di `https://domain-anda/saas/`. Tambah pautan atau ubah hala dari akar kemudian.
- **B (paling kemas):** repo baharu khusus untuk MOnitor dengan `saas/` sebagai akar. Memerlukan kemas kini pautan (APP_URL, GUIDE_URL, ALLOWED_ORIGINS).

**Langkah (pilihan A):**
1. Beli domain (cth. `.my` melalui pendaftar MYNIC, atau `.com`). Contoh nama: `monitor-mo.my`.
2. Di DNS domain, tambah rekod:
   - Domain akar: 4 rekod `A` → `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`
   - atau subdomain `www`: rekod `CNAME` → `eczanestudio.github.io`
3. GitHub → repo `MOnitor` → **Settings → Pages → Custom domain** → masukkan domain → Save → tunggu semakan DNS → tandakan **Enforce HTTPS**.
4. Kemas kini selepas domain aktif:
   - Worker `ALLOWED_ORIGINS` → tambah `https://domain-anda`
   - Worker `APP_URL` → `https://domain-anda/saas/app.html`, `GUIDE_URL` → `https://domain-anda/Panduan_Pengguna_Jadual_MO.html`
   - Firebase Console → Authentication → Settings → **Authorized domains** → tambah domain
   - Turnstile → tambah hostname baharu

> Pautan lama `eczanestudio.github.io/MOnitor/...` akan diubah hala secara automatik oleh GitHub ke domain baharu.

---

## 4. Membersihkan data ujian

Jalankan sendiri (skrip memerlukan log masuk pemilik; jangan simpan kata laluan dalam fail):

```powershell
node saas/tools/bersih_data_ujian.mjs --senarai                          # semua klinik
node saas/tools/bersih_data_ujian.mjs kk-titi-ujian kk-titi-ujian2           # pratonton
node saas/tools/bersih_data_ujian.mjs kk-titi-ujian kk-titi-ujian2 --padam   # padam kekal
```

Skrip memadam `clinics/{kod}` beserta subkoleksi yang dibenarkan rules, `billing/{kod}` dan permohonan berkaitan. Yang dilindungi rules (cth. `auditLog`, `waOutbox`, `scheduleBackups`, rekod `payments`/`ownerLog`) disenaraikan untuk dipadam di Firebase Console jika perlu. Akaun Firebase Auth juga disenaraikan.

---

## 5. Sebelum laman utama diterbitkan

- Lengkapkan ruangan kuning dalam `terma.html` dan `privasi.html` (SSM, alamat, emel, polisi bayaran balik, rantau Firestore).
- Tambah pautan ke `terma.html` dan `privasi.html` dalam borang daftar (memerlukan perubahan kecil pada `daftar.html`).
- Gantikan gambar telefon di laman utama jika mahu menyembunyikan nama KK Gopeng.
