# Web Penilaian 5S — PT. Handal Indonesia Motor Purwakarta

Aplikasi Manajemen Audit dan Penilaian 5S (Seiri, Seiton, Seiso, Seiketsu, Shitsuke) yang dikembangkan oleh **GA-EHS Purwakarta** dengan arsitektur:
- **Frontend:** Vercel Static CDN (`public/`) — cepat, responsif PC/Tablet/HP, mendukung *Add to Home Screen* (PWA), *skeleton loader* non-blocking, *stale-while-revalidate caching*, *request deduplication*, dan *background prefetching*.
- **API Proxy:** Vercel Node.js Function (`api/gas.js`) di region **Singapore (`sin1`)** yang menghubungkan frontend langsung ke Google Apps Script tanpa hambatan redirect berulang pada browser HP.
- **Backend & Database:** Google Apps Script (`Code.gs`, `Setup.gs`), Google Spreadsheet (16 sheet), dan Authorized Google Drive (6 folder privat).

## Struktur Proyek

- `public/index.html` — Halaman utama frontend Vercel.
- `public/css/style.css` — Gaya antarmuka responsif (Desktop, Tablet, Mobile `100dvh` + safe-area).
- `public/js/app.js` — Logika aplikasi, cache sesi, prefetch otomatis, dan koneksi `/api/gas`.
- `public/favicon.svg` & `public/manifest.webmanifest` — Ikon dan manifest PWA.
- `api/gas.js` — Proxy serverless Vercel (Node.js Fluid Compute) menuju Google Apps Script Web App.
- `vercel.json` — Konfigurasi deployment Vercel (output `public/`, region `sin1`, cache header, SPA rewrite).
- Backend Google Apps Script tetap berjalan di Google Apps Script (`Code.gs` & `Setup.gs`) dan terhubung melalui endpoint `/api/gas`.

## Cara Deploy ke Vercel

1. Masuk ke [Vercel Dashboard](https://vercel.com/new) dan pilih **Import Git Repository** (`fikrryandi/Penilaian5S`).
2. Pengaturan project akan otomatis terdeteksi dari `vercel.json`:
   - **Framework Preset:** Other
   - **Output Directory:** `public`
3. *(Opsional)* Tambahkan Environment Variable di Vercel jika suatu saat URL Apps Script berubah:
   - Key: `GAS_WEB_APP_URL`
   - Value: URL Web App Apps Script Anda yang berakhiran `/exec` (akses **Anyone**).
   - Secara default, `api/gas.js` sudah menggunakan URL Apps Script aktif saat ini sehingga langsung berjalan begitu di-deploy.
4. Klik **Deploy**.

## Cara Update Backend Apps Script (Jika Ada Perubahan `Code.gs`)

1. Buka editor Google Apps Script yang terhubung dengan Spreadsheet Penilaian 5S.
2. Perbarui isi `Code.gs` (dan `Setup.gs` bila perlu).
3. Pilih **Deploy → Kelola deployment → Edit → Versi baru → Deploy**.
