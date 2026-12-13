#!/usr/bin/env python3
"""Auto-detect draft Mobile Legends dari layar -> server mpl-auto.

Cara pakai (dari folder mpl-auto):
    # 1) Ambil 1 frame layar untuk kalibrasi kotak slot di editor (tab Auto):
    python scripts/detect_draft.py --capture

    # 2) Jalankan terus-menerus (auto-detect tiap 1 detik):
    python scripts/detect_draft.py --watch

    # Analisis file gambar tertentu (offline / testing):
    python scripts/detect_draft.py --image screen.png --no-post

Butuh: Pillow, numpy, requests (atau urllib bawaan). Capture memakai
Pillow ImageGrab; dxcam / mss dipakai otomatis bila terinstall.
ML sebaiknya tampil borderless windowed agar bisa di-capture.
Mode penerapan diatur dari editor (tab Auto): shadow / semi / auto.
"""

import argparse
import base64
import io
import json
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

import numpy as np
from PIL import Image, ImageGrab

ROOT = Path(__file__).resolve().parent.parent
HEROES_FILE = ROOT / "data" / "heroes.json"
REGIONS_FILE = ROOT / "data" / "detect-regions.json"
ICONS_DIR = ROOT / "data" / "hero-icons"
LOCAL_CAPTURE = ROOT / "data" / "capture-last.png"
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) mpl-auto-detect"}


def slug(name: str) -> str:
    return "".join(c for c in name.lower() if c.isalnum())


def load_heroes():
    if not HEROES_FILE.exists():
        sys.exit(f"heroes.json tidak ditemukan di {HEROES_FILE}")
    data = json.loads(HEROES_FILE.read_text(encoding="utf-8"))
    heroes = [h for h in data if h.get("name") and h.get("portrait")]
    if not heroes:
        sys.exit("Tidak ada hero dengan portrait di heroes.json")
    return heroes


def ensure_icons(heroes):
    """Download (sekali) portrait hero ke data/hero-icons/, kembalikan {name: Image RGB}."""
    ICONS_DIR.mkdir(parents=True, exist_ok=True)
    icons = {}
    total = len(heroes)
    for i, h in enumerate(heroes):
        path = ICONS_DIR / f"{slug(h['name'])}.png"
        if not path.exists():
            try:
                req = urllib.request.Request(h["portrait"], headers=UA)
                with urllib.request.urlopen(req, timeout=15) as resp:
                    raw = resp.read()
                img = Image.open(io.BytesIO(raw)).convert("RGB")
                img.save(path, "PNG")
            except Exception as e:  # noqa: BLE001
                print(f"  ! gagal download {h['name']}: {e}")
                continue
            if (i + 1) % 30 == 0:
                print(f"  download icon hero {i + 1}/{total}…")
        try:
            icons[h["name"]] = Image.open(path).convert("RGB")
        except Exception:  # noqa: BLE001
            pass
    print(f"Icon hero siap: {len(icons)}/{total}")
    return icons


def default_regions():
    slots = []
    for i in range(5):
        slots.append({"id": f"blue-ban-{i+1}", "side": "blue", "action": "ban", "index": i,
                      "x": 0.03 + i * 0.082, "y": 0.09, "w": 0.07, "h": 0.075})
    for i in range(5):
        slots.append({"id": f"red-ban-{i+1}", "side": "red", "action": "ban", "index": i,
                      "x": 0.89 - 4 * 0.082 + i * 0.082, "y": 0.09, "w": 0.07, "h": 0.075})
    for i in range(5):
        slots.append({"id": f"blue-pick-{i+1}", "side": "blue", "action": "pick", "index": i,
                      "x": 0.035, "y": 0.24 + i * 0.145, "w": 0.075, "h": 0.115})
    for i in range(5):
        slots.append({"id": f"red-pick-{i+1}", "side": "red", "action": "pick", "index": i,
                      "x": 0.89, "y": 0.24 + i * 0.145, "w": 0.075, "h": 0.115})
    return {"threshold": 0.7, "slots": slots}


def load_regions(server):
    """Utamakan server (nilai kalibrasi editor), fallback file lokal, lalu default."""
    try:
        with urllib.request.urlopen(server + "/api/detect/regions", timeout=4) as resp:
            regions = json.loads(resp.read().decode("utf-8"))
        REGIONS_FILE.parent.mkdir(parents=True, exist_ok=True)
        REGIONS_FILE.write_text(json.dumps(regions, indent=2), encoding="utf-8")
        return regions
    except Exception:
        pass
    if REGIONS_FILE.exists():
        try:
            return json.loads(REGIONS_FILE.read_text(encoding="utf-8"))
        except Exception:
            pass
    return default_regions()


def capture_screen():
    # dxcam (tercepat, DXGI) bila ada
    try:
        import dxcam  # type: ignore

        cam = dxcam.create()
        frame = cam.grab()
        if frame is not None:
            return Image.fromarray(frame[:, :, ::-1])  # BGR -> RGB
    except Exception:
        pass
    # mss
    try:
        import mss  # type: ignore

        with mss.mss() as sct:
            shot = sct.grab(sct.monitors[1])
            return Image.frombytes("RGB", shot.size, shot.rgb)
    except Exception:
        pass
    # Pillow ImageGrab (bawaan Windows)
    return ImageGrab.grab()


def post_json(server, path, obj):
    req = urllib.request.Request(
        server + path,
        data=json.dumps(obj).encode("utf-8"),
        headers={"Content-Type": "application/json", **UA},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=6) as resp:
        return json.loads(resp.read().decode("utf-8"))


def post_frame(server, img):
    buf = io.BytesIO()
    img.save(buf, "PNG")
    data = "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")
    return post_json(server, "/api/detect/frame", {"data": data})


class Matcher:
    """Template matching NCC (zero-mean normalized cross-correlation) berbasis numpy."""

    def __init__(self, icons):
        self.icons = icons
        self.names = list(icons.keys())
        self.cache = {}  # (w,h) -> matrix (n_heroes x npix) unit-norm zero-mean

    def _matrix(self, size):
        if size in self.cache:
            return self.cache[size]
        rows = []
        for name in self.names:
            t = self.icons[name].convert("L").resize(size)
            v = np.asarray(t, dtype=np.float32).ravel()
            v = v - v.mean()
            n = np.linalg.norm(v)
            rows.append(v / n if n > 0 else v)
        mat = np.stack(rows) if rows else np.zeros((0, size[0] * size[1]), dtype=np.float32)
        self.cache[size] = mat
        return mat

    def best(self, crop_gray):
        w, h = crop_gray.size
        if w < 8 or h < 8:
            return None, 0.0
        mat = self._matrix((w, h))
        if mat.shape[0] == 0:
            return None, 0.0
        v = np.asarray(crop_gray, dtype=np.float32).ravel()
        v = v - v.mean()
        n = np.linalg.norm(v)
        if n == 0:
            return None, 0.0
        scores = mat @ (v / n)
        idx = int(np.argmax(scores))
        return self.names[idx], float(scores[idx])


def detect_slots(img, matcher, regions):
    W, H = img.size
    gray = img.convert("L")
    threshold = float(regions.get("threshold", 0.7))
    out = []
    for s in regions.get("slots", []):
        x0 = max(0, int(s["x"] * W)); y0 = max(0, int(s["y"] * H))
        x1 = min(W, int((s["x"] + s["w"]) * W)); y1 = min(H, int((s["y"] + s["h"]) * H))
        base = {"side": s["side"], "action": s["action"], "index": s["index"]}
        if x1 - x0 < 8 or y1 - y0 < 8:
            out.append({**base, "hero": None, "score": 0.0})
            continue
        crop = gray.crop((x0, y0, x1, y1))
        name, score = matcher.best(crop)
        out.append({**base, "hero": name if score >= threshold else None, "score": round(score, 3)})
    return out


def print_results(results):
    found = [r for r in results if r["hero"]]
    if not found:
        print("  Tidak ada hero terdeteksi (kalibrasi kotak slot di tab Auto editor).")
        return
    for r in found:
        print(f"  {r['side']:4} {r['action']}{r['index']+1}: {r['hero']} ({r['score']:.0%})")


def main():
    ap = argparse.ArgumentParser(description="Auto-detect draft MLBB dari layar ke mpl-auto server")
    ap.add_argument("--server", default="http://127.0.0.1:7000", help="Base URL server mpl-auto")
    ap.add_argument("--capture", action="store_true", help="Ambil 1 frame layar, kirim ke editor untuk kalibrasi")
    ap.add_argument("--watch", action="store_true", help="Auto-detect terus-menerus")
    ap.add_argument("--image", metavar="PATH", help="Analisis file gambar (offline/testing)")
    ap.add_argument("--interval", type=float, default=1.0, help="Interval detik mode watch (default 1.0)")
    ap.add_argument("--no-post", action="store_true", help="Jangan kirim hasil ke server (cuma tampilkan)")
    args = ap.parse_args()

    if not (args.capture or args.watch or args.image):
        ap.print_help()
        return 2

    heroes = load_heroes()
    icons = ensure_icons(heroes)
    if not icons:
        sys.exit("Tidak ada icon hero yang berhasil dimuat/didownload.")
    matcher = Matcher(icons)
    regions = load_regions(args.server)
    print(f"Region slot: {len(regions.get('slots', []))} slot, threshold {regions.get('threshold', 0.7)}")

    if args.image:
        img = Image.open(args.image).convert("RGB")
        results = detect_slots(img, matcher, regions)
        print(f"Hasil deteksi {args.image} ({img.size[0]}x{img.size[1]}):")
        print_results(results)
        if not args.no_post:
            try:
                r = post_json(args.server, "/api/detect/result", {"source": "image", "slots": results})
                print("Terkirim ke server:", r)
            except Exception as e:  # noqa: BLE001
                print(f"Gagal kirim ke server ({e}) — server jalan? (npm start)")
        return 0

    if args.capture:
        img = capture_screen()
        LOCAL_CAPTURE.parent.mkdir(parents=True, exist_ok=True)
        img.save(LOCAL_CAPTURE, "PNG")
        print(f"Frame tersimpan: {LOCAL_CAPTURE} ({img.size[0]}x{img.size[1]})")
        if not args.no_post:
            try:
                print("Frame terkirim ke editor (tab Auto). Kalibrasi kotak slot di sana, lalu jalankan --watch.")
                post_frame(args.server, img)
            except Exception as e:  # noqa: BLE001
                print(f"Gagal kirim frame ke server ({e}) — server jalan? (npm start)")
        return 0

    # --watch
    print(f"Watch mode: capture tiap {args.interval}s. Ctrl+C untuk berhenti.")
    print("Mode penerapan (shadow/semi/auto) diatur di editor tab Auto.")
    last_sig = None
    frame_posted = False
    tick = 0
    try:
        while True:
            tick += 1
            img = capture_screen()
            if not frame_posted and not args.no_post:
                try:
                    post_frame(args.server, img)
                    frame_posted = True
                    print("Frame pertama terkirim untuk kalibrasi (tab Auto di editor).")
                except Exception:
                    frame_posted = True
            results = detect_slots(img, matcher, regions)
            sig = tuple((r["hero"] or "") for r in results)
            if sig != last_sig or tick % 10 == 0:
                print(f"[{time.strftime('%H:%M:%S')}] deteksi:")
                print_results(results)
                if not args.no_post:
                    try:
                        r = post_json(args.server, "/api/detect/result", {"source": "watch", "slots": results})
                        if sig != last_sig:
                            print("  -> server:", r)
                    except Exception as e:  # noqa: BLE001
                        print(f"  ! gagal kirim ({e})")
                last_sig = sig
            time.sleep(max(0.1, args.interval))
    except KeyboardInterrupt:
        print("\nBerhenti.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
