# mpl-auto

Engine data + overlay OBS yang **fully editable** untuk turnamen Mobile Legends.

- **Overlay config-driven** — semua elemen (posisi, ukuran, font, warna, isi, kapan tampil) didefinisikan di `data/layout.json`.
- **Editor drag & drop** di browser — geser, resize, atur style, binding data, visibility per fase.
- **State engine** — draft pick & ban (20 step), kill, timer, MVP, BRB, sponsor.
- **SSE realtime** — overlay & editor update tanpa refresh.
- **Tanpa dependency** — cukup Node.js 20+.

## Jalan cepat

```sh
cd mpl-auto
npm start
```

- Editor: <http://127.0.0.1:7000/editor.html>
- Overlay: <http://127.0.0.1:7000/overlay.html>

## Setup OBS

1. **Browser Source** → URL `http://127.0.0.1:7000/overlay.html`, Width `1920`, Height `1080`.
   - Jangan centang "Local File".
   - Uncheck "Shutdown source when not visible" dan "Refresh browser when scene becomes active".
2. **Docks → Custom Browser Docks…** → URL `http://127.0.0.1:7000/editor.html` (opsional, untuk edit sambil siaran).
3. Canvas OBS `1920x1080`.

## Fase

| Fase | Keterangan |
| --- | --- |
| `BRB` | Be right back |
| `DRAFT` | Draft pick & ban |
| `LIVE` | Pertandingan |
| `MVP` | Kartu MVP |

Atur dari tombol fase di editor.

## API (bisa dipakai UI-mu sendiri)

Base: `http://127.0.0.1:7000`

| Method & path | Fungsi |
| --- | --- |
| `GET /api/state` | Snapshot state saat ini |
| `PATCH /api/state` | Merge patch ke state (override manual) |
| `GET /events` | SSE stream: event `state` dan `layout` |
| `POST /api/phase` | `{"phase":"DRAFT"}` |
| `POST /api/draft/confirm` | `{"hero":"Fanny"}` — isi slot aktif & maju |
| `POST /api/draft/undo` | Mundur satu langkah |
| `POST /api/draft/reset` | Kosongkan draft |
| `POST /api/draft/set-slot` | `{"side":"blue","action":"pick","index":0,"hero":"Fanny"}` — isi/ganti satu slot spesifik |
| `POST /api/draft/clear-slot` | Kosongkan satu slot spesifik |
| `GET /api/detect/status` | Mode deteksi + hasil deteksi terakhir |
| `PUT /api/detect/settings` | `{"mode":"shadow"\|"semi"\|"auto"}` |
| `GET/PUT /api/detect/regions` | Kotak kalibrasi 20 slot draft |
| `POST /api/detect/result` | Hasil deteksi dari script Python |
| `POST /api/detect/apply` | Terapkan hasil deteksi terakhir (mode semi) |
| `POST /api/timer` | `{"action":"start"\|"pause"\|"reset"}` |
| `GET /api/layout` | Layout overlay |
| `PUT /api/layout` | Simpan layout |
| `GET /api/heroes` | Database hero (133 hero MLBB) |

Contoh pakai dari UI lain (JS):

```js
const es = new EventSource('http://127.0.0.1:7000/events');
es.addEventListener('state', (e) => {
  const state = JSON.parse(e.data);
  console.log(state.draft.turn, state.match.timer);
});
```

## Struktur

```
mpl-auto/
├── server/index.mjs        # HTTP + SSE + API
├── engine/draft.mjs        # state machine draft 20 step
├── public/
│   ├── overlay.html/.js    # renderer overlay
│   ├── editor.html/.js     # editor drag & drop
│   └── shared/elements.js  # renderer elemen (dipakai bersama)
├── data/
│   ├── layout.json         # konfigurasi overlay
│   ├── state.json          # state berjalan
│   └── heroes.json         # hero DB
└── assets/                 # logo tim, sponsor, video BRB, dll
```

## Tipe elemen

`text`, `box`, `frame`, `image`, `video`, `heroImage`, `teamPanel`, `draftBoard`, `killScore`, `timer`, `brbLabel`, `mvpCard`, `sponsorStrip`.

### Frame

Elemen `frame` adalah bingkai dekoratif (tidak menghalangi klik):

| Style | Fungsi |
| --- | --- |
| `frameStyle: "border"` | Border penuh (`borderWidth`, `borderColor`, `borderStyle`, `radius`) |
| `frameStyle: "corners"` | Hanya sudut, dengan `cornerLength` |
| `frameStyle: "double"` | Border ganda (luar + dalam) |
| `text` | Label di tengah bawah frame |

Tambah dari library **Frame** di editor, atur di bagian **Frame** pada Inspector.

### Chroma key (hapus green/blue/red screen)

Untuk elemen `image`, `video`, dan `heroImage`:

| Style | Fungsi |
| --- | --- |
| `chroma: true` | Aktifkan keying real-time via canvas |
| `chromaColor` | Warna kunci, preset `#00ff00` / `#0000ff` / `#ff0000` atau custom |
| `chromaTolerance` | Seberapa agresif warna dihapus (0–220) |
| `chromaSoftness` | Kehalusan tepi (1–160) |
| `chromaSpill` | Redam pantulan warna kunci di tepi (0–100%) |

Gunakan aset dari origin yang sama (`/assets/…`) untuk hasil terbaik. Video cross-origin yang gagal diproses otomatis fallback ke video asli. Contoh uji: `assets/greenscreen-test.png`.

### Hero cards (draft board &amp; MVP)

Draft board menampilkan **kartu bergambar**: portrait hero + nama (+ role opsional). Ban otomatis grayscale dengan coret merah, slot aktif berkedip emas.

| Style | Fungsi |
| --- | --- |
| `cardFit` | `"frame"` = kartu mengikuti ukuran frame draft board (default, live saat frame di-resize); `"fixed"` = pakai `cardW`/`cardH` |
| `cardScale` | Skala kartu dari frame (0.2–1, default 1) |
| `cardW` / `cardH` | Ukuran kartu mode fixed (70–260 / 90–340 px) |
| `cardGap` | Jarak antar kartu |
| `nameSize` | Ukuran nama hero |
| `showPortrait` | Tampilkan gambar hero |
| `showRole` | Tampilkan role (Assassin, Tank, …) |

Portrait diambil otomatis dari database hero (`GET /api/heroes`, 133 hero). Atur semuanya di bagian **Hero Cards** pada Inspector. `heroImage` adalah portrait tunggal yang bisa di-resize bebas (mis. untuk spotlight MVP).

### Draft pick manual (tab Draft)

Tiga cara manual yang saling terhubung:

1. **Klik kartu di canvas** — klik kartu hero pada Draft Board membuka mode ganti slot itu, lalu klik hero pengganti di panel Draft (atau *Kosongkan* untuk menghapus slot).
2. **Tab 🎯 Draft** — grid 133 hero (ada pencarian); klik hero = mengisi giliran aktif sekarang. Hero yang sudah terpakai otomatis terkunci (badge `BAN/PICK`). Nama dinormalisasi ke nama hero resmi di server.
3. **Chips Slot Draft** di panel yang sama — klik slot untuk mengganti, ✕ untuk mengosongkan. Undo &amp; Reset juga tersedia.

### Auto-detect AI (template matching)

Script `scripts/detect_draft.py` menangkap layar ML desktop, mencocokkan portrait tiap slot draft dengan database hero (133 icon, diunduh sekali ke `data/hero-icons/`), lalu mengirim hasilnya ke server. Butuh Python + Pillow + numpy.

```sh
# 1) Ambil 1 frame layar untuk kalibrasi (ML tampil di layar, borderless windowed):
python scripts/detect_draft.py --capture

# 2) Kalibrasi di editor: tab 🤖 Auto -> tombol "Kalibrasi Kotak Slot",
#    geser/resize kotak sampai pas menutupi icon hero di layar draft asli.

# 3) Jalankan terus:
python scripts/detect_draft.py --watch
```

Mode penerapan diatur di tab Auto editor: **Shadow** (deteksi cuma dicatat), **Semi-auto** (hasil tampil, klik *Terapkan Hasil Deteksi*), **AUTO** (langsung masuk draft). Posisi kotak slot disimpan di `data/detect-regions.json` dan bisa diatur dari dialog kalibrasi.

### Editor profesional (ala Canva)

Tata letak seperti Canva: **rail ikon kiri** (Templates, Elements, Uploads, Images, Text, Shapes, Stickers, Cutout, Layers), **toolbar konteks di atas canvas** (font, size, bold/italic, align, color, stroke, background, shadow, W/H, Position, Cutout), dan Inspector lengkap di kanan.

- Topbar: Preview overlay, Undo/Redo (`Ctrl+Z` / `Ctrl+Y`), fase siaran, zoom, Save (`Ctrl+S`)
- **Semua layer terlihat di editor** — elemen di luar fase saat ini tampil sebagai *ghost* biru (transparan) tapi tetap bisa diklik, digeser, dan di-resize (mis. Timer &amp; score saat fase BRB)
- Canvas: drag untuk pindah, 4 handle sudut untuk resize + label ukuran, W/H langsung di toolbar, grid &amp; snap 10px, **drag &amp; drop file ke canvas untuk upload**
- Inspector berkelompok per jenis elemen: Layout, Content &amp; Data, Style, Frame, Team Panel, Kill Score, MVP Card, Chroma Key, Hero Cards, Visibility
- Shortcut: `Del` hapus, `Ctrl+D` duplikat, panah = geser 1px (Shift = 10px)

### Upload foto/video

| Method &amp; path | Fungsi |
| --- | --- |
| `GET /api/uploads` | Daftar file di `assets/uploads/` |
| `POST /api/uploads` | `{"name":"foto.png","data":"data:image/png;base64,…"}` (maks 25MB) |
| `DELETE /api/uploads/:name` | Hapus satu file |

Dari tab **Uploads**: Insert (tambah ke canvas), **✂️ GS** (insert + chroma hijau aktif), Set (pakai untuk elemen media terpilih), hapus. Foto hero juga bisa ditambah dari tab **Images** (galeri portrait 133 hero, ada pencarian).

Field penting per layer:

| Field | Fungsi |
| --- | --- |
| `rect` | `{x,y,w,h}` di canvas 1920×1080 |
| `style` | fontSize, fontFamily, fontWeight, color, background, radius, align, opacity, letterSpacing, padding, border, shadow |
| `bind` | Path data, mis. `teams.blue.tag`, `match.timer` |
| `template` | Teks campuran, mis. `{event.round} • {event.bo}` |
| `visibility` | `[]` = semua fase, atau `["DRAFT","LIVE"]` |
| `z` | Urutan tumpuk |

## Roadmap

- [ ] Auto-scraping layar ML desktop (capture → vision → state) dengan guardrail semi-auto.
- [x] Portrait hero di draft board.
- [x] Preset layout per turnamen (tab Templates).
- [ ] Preset layout turnamen yang bisa disimpan/dimuat ulang dari server.
