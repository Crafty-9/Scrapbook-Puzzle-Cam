# MEMORIELLE.

Sebuah aplikasi bilik foto (*photobooth*) interaktif berbasis web yang bisa dikendalikan dengan gerakan tangan (*hand gestures*) maupun sentuhan layar. Pecahkan *sliding puzzle* untuk mendapatkan fotomu, lalu hias hasil jepretanmu dengan stiker bergaya *scrapbook* — semuanya langsung di *browser*, di komputer maupun di HP, tanpa perlu instalasi aplikasi tambahan!

## COBA LANGSUNG

Tidak perlu instalasi. Buka demo-nya langsung di browser, di komputer maupun di HP:

**[https://crafty-9.github.io/Scrapbook-Puzzle-Cam/](https://crafty-9.github.io/Scrapbook-Puzzle-Cam/)**

Izinkan akses kamera saat diminta, dan pastikan koneksi internet stabil karena model pelacak tangan perlu diunduh saat pertama kali dibuka.

---

## FITUR UTAMA

- **Hand-Gesture Capture:** Buat bingkai (*frame*) dengan kedua telunjukmu di depan kamera, lalu cubit (*pinch*) dengan kedua tangan untuk mengambil foto. Di HP, cukup tekan tombol shutter.
- **Sliding Puzzle Minigame:** Foto yang diambil dipecah menjadi kepingan (3x3 atau 4x4) dan diacak. Susun kembali dengan gerakan mencubit di depan kamera, atau **geser langsung dengan jari di layar**. Setelah selesai, buat kepalan tangan (*fist*) atau tekan **Simpan** di HP.
- **Mobile Friendly:** shutter di tengah, tombol **Last photo** dan **Flip**, **Flash** dan **Settings** di kamera, geser kepingan dengan sentuhan, tombol **Start Creating** yang menempel di bawah layar pengaturan, serta layar yang tetap menyala selama bermain.
- **Photobooth Layouts:** Pilih strip foto sebelum mulai (2, 3, atau 4 foto) dan ukuran puzzle (3x3 atau 4x4).
- **Aesthetic Filters:** 10 pilihan: *Original*, *Pastel Dream*, *Korean*, *Golden Hour*, *Faded Film*, *Vintage*, *Dreamy Glow*, *B&W*, *Noir Booth*, dan *Cool Blue*.
- **Layar Pengaturan Ringkas:** tiga bagian lipat (**Puzzle & strip**, **Filter**, **Timer**) dengan ringkasan pilihan di kepala tiap bagian. Hitung mundur 3, 5, atau 10 detik (awal: 3 detik).
- **Rasio Frame (khusus HP):** 3:4, 1:1, 4:3, 16:9, atau 9:16. Di komputer, ukuran frame mengikuti gestur tangan.
- **Foto dari Galeri:** lewat **Choose from Gallery**, langsung masukkan ke strip atau mainkan sebagai puzzle.
- **Tampilan:** halaman utama beranimasi (menghormati *reduced motion*), satu warna aksen hijau toska, dan kotak bersudut sedikit tumpul.
- **Scrapbook Editor:** Hias foto *strip*-mu seperti halaman scrapbook sungguhan lewat tiga tab: **Frame**, **Stickers**, dan **Caption**. Panelnya bergaya halaman buku catatan: tab berwarna (Frame merah muda, Stickers biru, Caption kuning) dengan warna aksen yang mengikuti tab, kertas bertekstur, dan tombol **Save Photo** yang selalu terlihat di bawah saat isi panel di-scroll. Seluruh teks panel berbahasa Inggris. Di HP panel berupa lembar di bawah layar yang bisa diciutkan, jadi fotomu tetap terlihat saat mengedit. Pratinjau foto tampil sebagai kertas yang diletakkan di atas meja dengan bayangan berlapis.
  - **Frame:** 10 warna pastel; **Paper** dengan 13 gaya (7 klasik dan 6 kertas scrapbook: kraft, lined, graph, news, airmail, doodle); **Photo Style** dengan 4 pilihan (Flat, Polaroid, Tilted, Rounded) yang menyusun ulang foto sebagai cetakan dengan tepi putih, bayangan, dan kemiringan; serta **Details** (Paper Grain, Washi Strips, Photo Tape, Photo Corners, Photo Outline, Stitching, Lace Edge). Warna pita dan hiasan mengikuti palet tiap kertas agar menyatu dengan bingkainya.
  - **Stickers:** lima paket (**Scrapbook**: polaroid, prangko, tiket, kamera, surat, pensil, label, washi, sticky note, film, daun, kancing; **Craft**: klip kertas, pushpin, jepitan, cap pos, selotip, brad, staples, felt heart; **Cute**: 12 stiker kawaii; **Emoji**; dan **Icons**). Semua stiker punya bayangan yang searah, bisa digeser, diperbesar, diputar, diwarnai (kecuali emoji), dan dihapus lewat tombol **Delete sticker** (di komputer juga dengan tombol Delete).
  - **Caption:** catatan dengan gaya teks saja, label, atau panel (semuanya bersudut lurus), warna teks putih atau hitam yang menyesuaikan bingkai, serta 5 pilihan font (Typewriter, Handwriting, Gaegu, Baloo, Dancing). Catatan panjang otomatis turun ke baris berikutnya, dan ada penghitung karakter (maksimal 140).
- **Printing Animation:** Rasakan sensasi menunggu foto dicetak dengan animasi mesin cetak virtual sebelum masuk ke mode edit!
- **Tetap di halaman yang sama saat refresh:** layar terakhir (halaman awal, pemilihan, kamera, atau editor), pilihan layout/ukuran puzzle/filter, foto yang sudah diambil, dan hasil editan (bingkai, hiasan, stiker, catatan) dipulihkan setelah halaman di-refresh. Data disimpan sementara di browser (sessionStorage) dan hilang saat tab ditutup. Puzzle yang sedang disusun belum dipulihkan, jadi foto yang sedang diambil perlu diulang.

---

## CARA MENJALANKAN DI KOMPUTER LOKAL

Aplikasi ini berjalan murni di *frontend* (browser). Karena alasan keamanan, browser hanya mengizinkan akses kamera lewat **HTTPS** atau **localhost**, sehingga aplikasi ini harus dijalankan melalui **Local Server**.

### 1. Klon Repositori Ini
```bash
git clone https://github.com/Crafty-9/Scrapbook-Puzzle-Cam
cd Scrapbook-Puzzle-Cam
```

### 2. Jalankan Local Server
Kamu bisa menggunakan ekstensi **Live Server** di VSCode, atau menggunakan Python (jika sudah terinstal):
```bash
python -m http.server 8000
```

> Jangan membuka `index.html` dengan klik ganda (`file://`), karena `app.js` tidak akan termuat.

### 3. Buka di Browser
Buka browser (disarankan **Google Chrome** atau **Microsoft Edge**) lalu akses URL:
```text
http://localhost:8000
```
*Catatan: Pastikan komputermu terhubung ke internet saat pertama kali dibuka karena aplikasi akan mengunduh model pelacak tangan (sekitar 10 MB) dari Google MediaPipe.*

---

## CARA MENJALANKAN DI HP

Kamera di HP hanya bisa dipakai lewat **HTTPS**, jadi alamat lokal biasa seperti `http://192.168.x.x:8000` **tidak akan bekerja**. Cara tercepat adalah membuka [demo langsung](https://crafty-9.github.io/Scrapbook-Puzzle-Cam/) dari HP, karena sudah memakai HTTPS. Kalau ingin menjalankan sendiri, pilih salah satu cara berikut:

- **Deploy ke hosting statis (paling mudah).** Unggah repositori ini ke **GitHub Pages**, **Netlify**, atau **Vercel**, lalu buka alamat HTTPS-nya dari HP. Untuk GitHub Pages: buka *Settings → Pages*, pilih branch `main`, lalu simpan.
- **Uji dari komputer.** Pakai terowongan HTTPS seperti `ngrok` atau Cloudflare Tunnel yang mengarah ke server lokal, atau di Chrome desktop buka `chrome://inspect` dan aktifkan *port forwarding* agar `localhost` bisa dibuka dari HP lewat kabel USB.

Disarankan memakai **Google Chrome**. Safari di iPhone belum diuji.

---

## CARA BERMAIN

> Setiap kali menekan **START CREATING**, popup singkat **Panduan Gestur Tangan** muncul sebelum kamera menyala. Panduan bermain lengkap untuk komputer dan HP ada di **Rules** atau ikon **?** di header layar pemilihan, serta ikon **?** di samping tombol fullscreen saat bermain.

### Di komputer (gestur tangan)

1. Buka aplikasi, pilih ukuran puzzle, **Layout**, **Filter**, dan timer, lalu klik "START CREATING".
2. Di depan kamera, buat bentuk **bingkai (frame)** dengan kedua jari telunjukmu, lalu **cubit (pinch)** dengan kedua tangan dan tahan sebentar.
3. Setelah hitung mundur, aplikasi mengambil gambar dan mengacaknya menjadi *puzzle*.
4. Gunakan gestur **mencubit (pinch)** dan geser tanganmu untuk memindahkan kepingan. Kamu juga bisa menyeretnya dengan mouse.
5. Setelah *puzzle* tersusun, buat **kepalan tangan (fist)** dan tahan untuk menyimpan. Kalau puzzle belum selesai, kepalan tangan akan mengulang pengambilan foto.
6. Ulangi sampai seluruh slot foto pada layout *photobooth* terpenuhi.
7. Tunggu animasi *printing* selesai, lalu hias fotomu di ruang edit lewat tab **Frame**, **Stickers**, dan **Caption**.
8. Simpan hasilnya dengan tombol **Save Photo** untuk mengunduh gambar.

### Di HP

1. Sandarkan HP (misalnya pada tripod atau tumpukan buku) dengan **kamera depan** menghadap ke arahmu.
2. Pilih ukuran puzzle, **Layout**, **Filter**, timer, dan rasio frame, lalu ketuk "START CREATING" dan izinkan akses kamera.
3. Tunggu sampai status **"siap"**, lalu ketuk tombol shutter. Foto diambil setelah hitung mundur sesuai timer yang dipilih.
4. **Geser kepingan dengan jari** di layar untuk menyusun puzzle. Gestur cubit di depan kamera tetap bisa dipakai.
5. Setelah puzzle tersusun, ketuk **Simpan**. Ketuk **Ulang** kalau ingin mengambil foto lagi. Foto terakhir bisa dilihat lewat **Last photo**.
6. Ulangi sampai strip foto penuh, lalu hias di ruang edit: pilih tab **Frame**, **Stickers**, atau **Caption** di panel bawah (tarik gagangnya untuk menciutkan), seret stiker dengan jari, dan hapus stiker lewat tombol **Delete sticker** di tab **Stickers**.
7. Simpan hasil akhir dengan tombol **Save Photo** atau ikon simpan di bar bawah.

---

## TIPS & PEMECAHAN MASALAH

- **Kamera tidak menyala:** pastikan aplikasi dibuka lewat HTTPS (atau `localhost` di komputer) dan izin kamera sudah diberikan di pengaturan browser.
- **Tombol shutter tidak muncul atau kamera tidak siap:** model tangan sedang dimuat atau gagal dimuat. Periksa koneksi, VPN, atau pemblokir iklan terhadap `cdn.jsdelivr.net`, lalu muat ulang.
- **Tampilan belum berubah setelah update:** tekan **Ctrl+Shift+R** atau hapus cache browser.
- **Deteksi tangan patah-patah di HP:** tutup aplikasi lain, gunakan pencahayaan yang cukup, dan pakai Chrome versi terbaru. Di HP tanpa dukungan WebGL, aplikasi otomatis beralih ke mode CPU yang lebih lambat.
- **Cubitan terlalu sensitif atau sulit terdeteksi:** sesuaikan nilai `PINCH_ON_RATIO` dan `PINCH_OFF_RATIO` di `app.js`.
- **Hasil tidak terunduh di iPhone:** Safari kadang membuka gambar di tab baru. Tekan lama gambar tersebut lalu pilih *Simpan ke Foto*.

---

## TEKNOLOGI YANG DIGUNAKAN

- **HTML5 & Vanilla JavaScript** (ES6 Modules)
- **CSS3 & Tailwind CSS** (untuk *layout* UI estetik dan responsif)
- **Google MediaPipe Hands** (deteksi kerangka tangan secara *real-time*, dengan fallback CPU)
- **HTML5 Canvas API** (manipulasi gambar, filter, dan fitur *drag-and-drop* kepingan serta stiker)
- **Pointer Events & Screen Wake Lock API** (kontrol sentuhan dan layar tetap menyala di HP)

---

*Created and Modified by altherion*