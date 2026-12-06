# Fasa 4 — Pendaftaran Klinik Baharu (Firebase Spark)

Klinik baharu boleh memohon sendiri melalui halaman awam. Anda menyemak dan meluluskan dalam Konsol Pemilik, kemudian klinik dan admin pertamanya dicipta dengan borang yang sudah siap diisi.

## Persediaan (sekali)
1. Firebase Console → Firestore → **Rules** → tampal semula `saas/firestore.rules` → *Publish*.
   Ini menambah koleksi `applications`. Sesiapa boleh **mencipta** satu permohonan yang sah, tetapi hanya pemilik boleh membaca, mengubah atau memadamnya.
2. Push ke GitHub. Pautan pendaftaran anda:
   `https://eczanestudio.github.io/MOnitor/saas/daftar.html`

## Aliran
| Langkah | Siapa | Di mana |
|---|---|---|
| 1. Isi borang: klinik, negeri, kod pautan (disemak sama ada sudah digunakan), anggaran bilangan MO, pemohon, emel, telefon, percubaan atau langganan | Bakal pelanggan | `daftar.html` |
| 2. Pemohon mendapat **no. rujukan** (8 aksara) | Automatik | — |
| 3. Lencana merah pada **📥 Permohonan** dan kotak di Dashboard | Anda | Konsol Pemilik |
| 4. **Lihat** → hubungi melalui 💬 WhatsApp / ✉ Emel → **Tanda dihubungi** (pilihan) | Anda | Konsol → Permohonan |
| 5. **Luluskan** → borang "Tambah klinik" diisi automatik (kod, nama, negeri, status *Percubaan*, tarikh tamat, hubungan, admin pertama) → semak / isi harga → **Cipta klinik** | Anda | Konsol → Permohonan |
| 6. Pautan klinik dan **PIN awal** (dipaparkan sekali sahaja) → hantar kepada pemohon **secara peribadi** | Anda | — |
| 7. Status permohonan bertukar kepada *Diluluskan*, dengan kod klinik yang dicipta | Automatik | — |

- Tarikh tamat lalai: **14 hari** untuk *Percubaan* dan **7 hari** untuk *Terus melanggan* (masa untuk anda mengeluarkan invois pertama). Anda boleh mengubahnya dalam borang sebelum menekan **Cipta klinik**.
- Jika kod yang dicadangkan sudah digunakan, sistem mencadangkan kod lain secara automatik (cth. `kk-abc-2`).
- **Tolak** (dengan sebab, untuk rekod dalaman) atau **Padam** (kekal) untuk permohonan palsu atau berulang.

## Perlindungan spam (Spark, tanpa pelayan)
- Rules hanya menerima medan yang dibenarkan, panjang teks dihadkan, format emel disemak, `status` mesti `baru` dan `createdAt` mesti masa pelayan.
- Halaman ini juga ada medan perangkap bot yang tersembunyi dan had satu permohonan seminit bagi setiap pelayar.
- Tiada CAPTCHA. Jika spam menjadi masalah, padam permohonan tersebut. Firebase App Check juga boleh ditambah kemudian.

## Nota
- Halaman `daftar.html` tidak memerlukan log masuk. Ia hanya boleh menulis ke `applications` dan membaca `clinics/{kod}` (untuk menyemak kod).
- Emel pemohon menjadi akaun log masuk admin. Jika emel itu sudah wujud dalam Authentication, gunakan emel lain dalam borang.
