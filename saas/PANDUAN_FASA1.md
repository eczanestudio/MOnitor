# Fasa 1 — Sistem Multi-Klinik & Konsol Pemilik

## Fail
| Fail | Kegunaan |
|---|---|
| `saas/app.html` | Sistem klinik versi multi-klinik. Setiap klinik guna pautan sendiri: `app.html?k=kodklinik` |
| `saas/owner.html` | **Konsol Pemilik** — untuk anda sahaja (klinik, langganan, bayaran, migrasi) |
| `saas/firestore.rules` | Rules baharu (multi-klinik + kunci langganan + data lama root dikekalkan) |
| `saas/build_app.js` | Jana semula `app.html` daripada `index.html` selepas `index.html` dikemas kini: `node saas/build_app.js` |

`index.html` (KK Gopeng sedia ada) **tidak diubah** dan terus berfungsi.

## Struktur data
```
clinics/{kod}                 nama, singkatan, negeri, status, tamat, tangguhHari   (awam: dibaca sebelum log masuk)
clinics/{kod}/users, userPrivate, loginDirectory, dutyTypes, holidays, settings,
             schedules, leaves, leaveSlots, swaps, announcements, waOutbox,
             scheduleBackups, auditLog                                              (data klinik)
billing/{kod}                 pelan, harga, hubungan, catatan                       (pemilik sahaja)
payments/{id}                 rekod bayaran                                         (pemilik sahaja)
owners/{uid}                  senarai pemilik sistem                                (dicipta manual)
ownerLog/{id}                 log tindakan konsol                                   (pemilik sahaja)
```

## Kunci langganan (dikuatkuasa oleh Rules, bukan sekadar paparan)
| Status | Kesan pada sistem klinik |
|---|---|
| Aktif / Percubaan | Penuh |
| Tempoh tangguh (selepas `tamat`, dalam `tangguhHari`) | Penuh + sepanduk merah kepada admin |
| Tamat (selepas tempoh tangguh) | **Baca sahaja** — semua penulisan ditolak |
| Digantung | Tidak boleh log masuk / membaca data |
| 14 hari sebelum tamat | Sepanduk kuning peringatan kepada admin |

## Langkah persediaan (sekali sahaja)

1. **Rules** — Firebase Console → Firestore → Rules → tampal isi `saas/firestore.rules` → *Publish*.
   Rules ini mengekalkan peraturan lama untuk data root, jadi `index.html` KK Gopeng terus berfungsi.
   > ⚠️ Belum diuji dengan Firebase Emulator (Java tiada di PC ini). Selepas tampal, guna **Rules Playground** di Console untuk menyemak beberapa kes, dan cuba log masuk `index.html` sekali untuk pastikan sistem lama masih berfungsi.

2. **Akaun pemilik**
   - Authentication → Users → *Add user*: emel & kata laluan **kuat** anda (bukan PIN). Salin *User UID*.
   - Firestore → *Start collection* `owners` → Document ID = UID itu → medan `nama` (string).

3. **Hos** — commit & push folder `saas/` ke GitHub. Pautan:
   - Konsol: `https://eczanestudio.github.io/MOnitor/saas/owner.html`
   - Klinik: `https://eczanestudio.github.io/MOnitor/saas/app.html?k=kodklinik`
   (domain `eczanestudio.github.io` sudah dibenarkan dalam Authentication.)

4. **Klinik baharu** — Konsol → *+ Tambah klinik* → isi maklumat, tarikh tamat, harga, admin pertama → sistem mencipta akaun admin + PIN awal (dipaparkan sekali) dan memberi pautan klinik.

5. **Pindahkan KK Gopeng (pilihan, bila bersedia)**
   1. Konsol → *+ Tambah klinik* → kod `kk-gopeng`, tandakan **“Jangan cipta admin”**.
   2. Konsol → *Migrasi Data* → pilih `kk-gopeng` → jalankan **Kira sahaja** dahulu, kemudian nyahtanda dan *Mula migrasi*.
   3. Uji `app.html?k=kk-gopeng` — pengguna log masuk dengan **PIN yang sama**.
   4. Beritahu MO pautan baharu. Data root lama tidak dipadam; selepas semua guna pautan baharu, `index.html` boleh dialihkan ke `app.html?k=kk-gopeng`, dan bahagian 3 Rules dibuang.

## Rutin bulanan pemilik
- Dashboard → senarai *Perlu tindakan* → butang **💬 Peringatan WA** (buka WhatsApp dengan mesej siap).
- Bila klinik bayar → **Lanjut / bayaran** → pilih bulan, jumlah, rujukan → tarikh tamat dilanjut automatik.
- Bayaran → tapis tahun/bulan → **⬇ CSV** untuk akaun.

## Belum termasuk (Fasa 2 & 3)
- Statistik automatik Firestore / Cloudinary / Fonnte (perlu Cloud Functions supaya kunci API selamat).
- Peringatan expiry automatik melalui Fonnte; gerbang pembayaran (ToyyibPay/Billplz/Stripe) dan invois PDF.
