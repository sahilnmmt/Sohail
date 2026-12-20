#!/usr/bin/env python3
"""Render the wedding-card intro animation and embed it in the invitation.

The animation plays full screen after the guest taps the wax seal, and the
card appears when it ends. Names, date and colours are read from the
invitation's embedded config, so re-run this script after editing them.

    python3 make_intro.py                       # invitation_source.html -> wedding_invitation.html
    python3 make_intro.py --html in.html --out out.html

Needs Pillow, numpy and ffmpeg (with libx264).
"""
import argparse
import base64
import datetime as dt
import json
import math
import random
import re
import subprocess
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = Path(__file__).resolve().parent
FONTS = HERE / "fonts"

W, H = 720, 1280          # portrait video, 9:16
S = 2                     # supersampling factor for smooth edges
FPS = 30
DURATION = 7.0
LIT_AT = 5.6              # when the light burst starts (the page bg follows it)

THEMES = {  # mirrors THEMES in the invitation's script
    "ivory-gold": "#FAF7F2",
    "sage-blush": "#F4F7F3",
    "royal-maroon": "#FDF6F3",
    "midnight-gold": "#F4F5F8",
}
INK = (31, 26, 23)
GOLD = (197, 160, 89)
GOLD_LIGHT = (233, 205, 140)
GOLD_DARK = (140, 103, 37)
BLUSH = (216, 167, 167)

CX, CY, R = W // 2, 650, 232   # the ornamental circle


def hex_rgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def ease_out(x):
    x = min(max(x, 0.0), 1.0)
    return 1 - (1 - x) ** 3


def ease_in_out(x):
    x = min(max(x, 0.0), 1.0)
    return x * x * (3 - 2 * x)


def prog(t, start, end):
    return min(max((t - start) / (end - start), 0.0), 1.0)


def font(name, size):
    return ImageFont.truetype(str(FONTS / name), size * S)


def serif(size, weight=500, italic=False):
    f = font("CormorantGaramond-Italic[wght].ttf" if italic else "CormorantGaramond[wght].ttf", size)
    try:
        f.set_variation_by_axes([weight])
    except Exception:
        pass
    return f


# ---------------------------------------------------------------- static art

def make_background():
    y, x = np.mgrid[0:H, 0:W].astype(np.float32)
    d = np.sqrt((x - CX) ** 2 + ((y - CY) * 0.85) ** 2) / (H * 0.62)
    d = np.clip(d, 0, 1)[..., None]
    centre = np.array([66, 52, 40], np.float32)
    edge = np.array(INK, np.float32)
    img = centre * (1 - d) ** 1.6 + edge * (1 - (1 - d) ** 1.6)
    return img


def gold_gradient(w, h):
    """Metallic gold fill (soft repeating highlight bands), at supersampled size."""
    y = np.arange(h, dtype=np.float32) / S
    k = (0.5 + 0.5 * np.cos(y * 2 * np.pi / 140.0)) ** 2   # 1 = highlight
    lo, hi = np.array(GOLD, np.float32), np.array((246, 224, 168), np.float32)
    col = lo[None, :] * (1 - k[:, None]) + hi[None, :] * k[:, None]
    return np.repeat(col[:, None, :], w, axis=1)


def text_sprite(text, fnt, tracking=0):
    """Return (mask L image, (w, h)) of text rendered at supersampled size."""
    if tracking:
        widths = [fnt.getlength(ch) for ch in text]
        tw = int(sum(widths) + tracking * S * (len(text) - 1)) + 4 * S
    else:
        tw = int(fnt.getlength(text)) + 40 * S
    asc, desc = fnt.getmetrics()
    th = asc + desc + 20 * S
    m = Image.new("L", (tw, th), 0)
    d = ImageDraw.Draw(m)
    if tracking:
        x = 2 * S
        for ch, wch in zip(text, widths):
            d.text((x, 10 * S), ch, font=fnt, fill=255)
            x += wch + tracking * S
    else:
        d.text((20 * S, 10 * S), text, font=fnt, fill=255)
    bbox = m.getbbox()
    return m.crop(bbox) if bbox else m


def make_petal():
    p = Image.new("RGBA", (26 * S, 40 * S), (0, 0, 0, 0))
    d = ImageDraw.Draw(p)
    d.ellipse((0, 0, 26 * S - 1, 40 * S - 1), fill=BLUSH + (235,))
    d.ellipse((6 * S, 4 * S, 18 * S, 26 * S), fill=(236, 198, 196, 170))
    return p


# ---------------------------------------------------------------- the frames

class Intro:
    def __init__(self, cfg):
        self.cfg = cfg
        self.ivory = hex_rgb(THEMES.get(cfg.get("theme"), "#FAF7F2"))
        self.bg = make_background()
        rnd = random.Random(20270320)

        self.sparkles = [dict(
            x=rnd.uniform(0, W), y=rnd.uniform(0, H), r=rnd.uniform(0.8, 2.8),
            v=rnd.uniform(8, 30), ph=rnd.uniform(0, 6.28), f=rnd.uniform(1.5, 4),
            star=rnd.random() < 0.18) for _ in range(110)]
        self.petals = [dict(
            x=rnd.uniform(-40, W + 40), y0=rnd.uniform(-1400, -40), v=rnd.uniform(110, 190),
            sway=rnd.uniform(20, 55), sf=rnd.uniform(0.6, 1.4), ph=rnd.uniform(0, 6.28),
            rot=rnd.uniform(0, 360), rv=rnd.uniform(-90, 90), sc=rnd.uniform(0.45, 0.95))
            for _ in range(22)]
        self.petal = make_petal()

        p1, p2 = cfg.get("partner1", "Bride"), cfg.get("partner2", "Groom")
        name_size = 96 if max(len(p1), len(p2)) <= 9 else max(60, int(96 * 9 / max(len(p1), len(p2))))
        script = font("GreatVibes-Regular.ttf", name_size)
        self.texts = {
            "intro": text_sprite("With joy in our hearts", serif(34, 500, italic=True)),
            "p1": text_sprite(p1, script),
            "amp": text_sprite("&", font("GreatVibes-Regular.ttf", 66)),
            "p2": text_sprite(p2, script),
            "married": text_sprite("ARE GETTING MARRIED", serif(26, 600), tracking=7),
            "date": text_sprite(self.date_line(), serif(34, 600)),
        }
        self.gold_fill = gold_gradient(W * S, H * S)

    def date_line(self):
        try:
            d = dt.datetime.fromisoformat(self.cfg["datetime"])
            return f"{d.day:02d}  ·  {d.month:02d}  ·  {d.year}"
        except Exception:
            return ""

    # gold layer: everything drawn as a coverage mask, filled with metallic gold
    def gold_mask(self, t):
        m = Image.new("L", (W * S, H * S), 0)
        d = ImageDraw.Draw(m)

        # ornamental double circle drawing itself
        p = ease_in_out(prog(t, 0.5, 2.1))
        if p > 0:
            for rr, wdt in ((R, 3), (R - 13, 1.5)):
                box = [(CX - rr) * S, (CY - rr) * S, (CX + rr) * S, (CY + rr) * S]
                d.arc(box, -90, -90 + 360 * p, fill=255, width=int(wdt * S))
            # dots along the inner ring follow the stroke
            n = 48
            for i in range(int(n * p)):
                a = math.radians(-90 + 360 * i / n)
                x, y = CX + (R - 26) * math.cos(a), CY + (R - 26) * math.sin(a)
                rr = 1.6 * S
                d.ellipse([x * S - rr, y * S - rr, x * S + rr, y * S + rr], fill=200)
            # pen tip glint
            if p < 1:
                a = math.radians(-90 + 360 * p)
                x, y = CX + R * math.cos(a), CY + R * math.sin(a)
                rr = 5 * S
                d.ellipse([x * S - rr, y * S - rr, x * S + rr, y * S + rr], fill=255)

        # diamonds at the four points once the ring closes
        q = ease_out(prog(t, 2.0, 2.5))
        if q > 0:
            for ang in (0, 90, 180, 270):
                a = math.radians(ang - 90)
                x, y = CX + R * math.cos(a), CY + R * math.sin(a)
                s = 11 * q
                d.polygon([((x) * S, (y - s) * S), ((x + s * 0.7) * S, y * S),
                           (x * S, (y + s) * S), ((x - s * 0.7) * S, y * S)], fill=255)

        # interlocked rings above the names
        q = ease_out(prog(t, 1.4, 2.3))
        if q > 0:
            rr = 26 * (0.6 + 0.4 * q)
            for dx in (-16, 16):
                x, y = CX + dx * q, CY - 135
                d.ellipse([(x - rr) * S, (y - rr) * S, (x + rr) * S, (y + rr) * S],
                          outline=int(255 * q), width=int(4 * S))
            # small diamond on the right ring
            x, y = CX + 16 * q, CY - 135 - rr
            s = 7 * q
            d.polygon([(x * S, (y - s * 1.4) * S), ((x + s) * S, y * S), (x * S, (y + s * 0.6) * S),
                       ((x - s) * S, y * S)], fill=int(255 * q))

        # names and lines of text
        def put(key, cy, start, dur=0.9, rise=22):
            k = ease_out(prog(t, start, start + dur))
            if k <= 0:
                return
            spr = self.texts[key]
            a = spr.point(lambda v: int(v * k))
            x = int(CX * S - spr.width / 2)
            y = int((cy + rise * (1 - k)) * S - spr.height / 2)
            m.paste(a, (x, y), a)

        put("intro", CY - R - 85, 0.9, 1.0)
        put("p1", CY - 52, 2.2)
        put("amp", CY + 18, 2.6)
        put("p2", CY + 92, 2.9)
        put("married", CY + R + 80, 3.6)
        put("date", CY + R + 135, 3.95)

        # divider lines growing out from the centre
        k = ease_in_out(prog(t, 3.8, 4.6))
        if k > 0:
            y = (CY + R + 106) * S
            half = 120 * k
            d.line([((CX - half) * S, y), ((CX - 12) * S, y)], fill=210, width=int(1.2 * S))
            d.line([((CX + 12) * S, y), ((CX + half) * S, y)], fill=210, width=int(1.2 * S))
            s = 5
            d.polygon([(CX * S, y - s * S), ((CX + s) * S, y), (CX * S, y + s * S), ((CX - s) * S, y)],
                      fill=int(255 * k))
        return m

    def frame(self, t):
        img = self.bg.copy()
        # center glow breathes in
        img = img * (0.85 + 0.15 * ease_out(prog(t, 0, 2.5)))

        frame = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8), "RGB").convert("RGBA")

        # sparkles
        sp = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        ds = ImageDraw.Draw(sp)
        fade = ease_out(prog(t, 0, 0.8))
        for s in self.sparkles:
            y = (s["y"] - s["v"] * t) % H
            tw = 0.5 + 0.5 * math.sin(s["ph"] + t * s["f"])
            a = int(220 * tw * fade)
            r = s["r"]
            ds.ellipse([s["x"] - r, y - r, s["x"] + r, y + r], fill=GOLD_LIGHT + (a,))
            if s["star"] and tw > 0.6:
                L = r * 4 * tw
                ds.line([s["x"] - L, y, s["x"] + L, y], fill=(255, 240, 200, a // 2))
                ds.line([s["x"], y - L, s["x"], y + L], fill=(255, 240, 200, a // 2))
        glow = sp.filter(ImageFilter.GaussianBlur(3))
        frame = Image.alpha_composite(frame, glow)
        frame = Image.alpha_composite(frame, sp)

        # gold artwork with a soft glow and a shimmer band sweeping across
        mask_big = self.gold_mask(t)
        fill = self.gold_fill.copy()
        sh = prog(t, 4.4, 5.4)
        if 0 < sh < 1:
            yy, xx = np.ogrid[0:H * S, 0:W * S]
            band = (xx + yy * 0.5) / (W * S + H * S * 0.5)
            boost = np.exp(-((band - (sh * 1.4 - 0.2)) ** 2) / 0.002)[..., None]
            fill = fill + (255 - fill) * 0.75 * boost
        gold_big = Image.fromarray(np.clip(fill, 0, 255).astype(np.uint8), "RGB").convert("RGBA")
        gold_big.putalpha(mask_big)
        gold = gold_big.resize((W, H), Image.LANCZOS)
        halo = gold.filter(ImageFilter.GaussianBlur(9))
        halo.putalpha(halo.getchannel("A").point(lambda v: int(v * 0.55)))
        frame = Image.alpha_composite(frame, halo)
        frame = Image.alpha_composite(frame, gold)

        # falling petals
        for p in self.petals:
            y = p["y0"] + p["v"] * t
            if y < -60 or y > H + 60:
                continue
            x = p["x"] + p["sway"] * math.sin(p["ph"] + t * p["sf"] * 2)
            spr = self.petal.resize((int(26 * p["sc"]), int(40 * p["sc"])), Image.LANCZOS)
            spr = spr.rotate(p["rot"] + p["rv"] * t, resample=Image.BICUBIC, expand=True)
            frame.alpha_composite(spr, (int(x - spr.width / 2), int(y - spr.height / 2)))

        # light burst into the card's ivory
        b = prog(t, LIT_AT, DURATION - 0.15)
        if b > 0:
            yy, xx = np.ogrid[0:H, 0:W]
            dist = np.sqrt((xx - CX) ** 2 + (yy - CY) ** 2)
            radius = ease_in_out(b) * 1500
            a = np.clip((radius - dist) / 260 + 0.0, 0, 1) * ease_out(b * 1.6)
            a = np.maximum(a, ease_in_out(prog(t, DURATION - 0.6, DURATION - 0.15)))
            arr = np.asarray(frame.convert("RGB"), np.float32)
            iv = np.array(self.ivory, np.float32)
            arr = arr * (1 - a[..., None]) + iv * a[..., None]
            return arr.astype(np.uint8)
        return np.asarray(frame.convert("RGB"))


def render_video(cfg, out_path):
    intro = Intro(cfg)
    n = int(DURATION * FPS)
    cmd = ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24",
           "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-", "-an", "-c:v", "libx264",
           "-preset", "slow", "-crf", "22", "-pix_fmt", "yuv420p", "-profile:v", "main",
           "-movflags", "+faststart", str(out_path)]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    for i in range(n):
        proc.stdin.write(intro.frame(i / FPS).tobytes())
        if i % 30 == 0:
            print(f"  frame {i}/{n}", flush=True)
    proc.stdin.close()
    if proc.wait() != 0:
        raise SystemExit("ffmpeg failed")
    return intro


# ---------------------------------------------------------------- embedding

CSS = """
    /* INTRO-ANIMATION */
    #intro-overlay {
      position: fixed; inset: 0; z-index: 60;
      background: rgb(%(ink)s);
      display: flex; align-items: center; justify-content: center;
      opacity: 0; pointer-events: none;
      transition: opacity 0.7s ease, background-color 0.9s ease;
    }
    #intro-overlay.show { opacity: 1; pointer-events: auto; }
    #intro-overlay.lit { background: rgb(%(ivory)s); }
    #intro-video { width: 100%%; height: 100%%; object-fit: contain; }
    @media (max-aspect-ratio: 3/4) { #intro-video { object-fit: cover; } }
    #intro-skip {
      position: absolute; right: 18px; bottom: 22px;
      padding: 6px 16px; border-radius: 9999px;
      border: 1px solid rgba(197, 160, 89, 0.6); background: rgba(31, 26, 23, 0.45);
      color: #F3E4C0; font: 500 12px 'Inter', sans-serif; letter-spacing: 0.08em; cursor: pointer;
    }
    #intro-overlay.lit #intro-skip { opacity: 0; }
"""

OVERLAY = """<!-- INTRO-ANIMATION:START -->
  <div id="intro-overlay" aria-hidden="true">
    <video id="intro-video" muted playsinline preload="auto" data-lit-at="%(lit)s" src="data:video/mp4;base64,%(b64)s"></video>
    <button id="intro-skip" type="button">Skip ›</button>
  </div>
  <!-- INTRO-ANIMATION:END -->"""

OLD_REVEAL = """        setTimeout(() => {
          envelopeScreen.classList.add('hidden');
          invitationSite.classList.remove('hidden');
          window.scrollTo({ top: 0, behavior: 'instant' });
          document.querySelectorAll('.fade-up').forEach((el, i) => {
            setTimeout(() => el.classList.add('visible'), 100 + i * 120);
          });
        }, 1250);
      }"""

NEW_REVEAL = """        const showCard = () => {
          envelopeScreen.classList.add('hidden');
          invitationSite.classList.remove('hidden');
          window.scrollTo({ top: 0, behavior: 'instant' });
          document.querySelectorAll('.fade-up').forEach((el, i) => {
            setTimeout(() => el.classList.add('visible'), 100 + i * 120);
          });
        };
        // INTRO-ANIMATION: once the seal opens, play the intro, then show the card
        setTimeout(() => playIntro(showCard), 1250);
      }

      function playIntro(done) {
        const overlay = document.getElementById('intro-overlay');
        const video = document.getElementById('intro-video');
        if (!overlay || !video) { done(); return; }
        const litAt = parseFloat(video.dataset.litAt) || 0;
        let finished = false;
        let safety = null;
        const finish = () => {
          if (finished) return;
          finished = true;
          clearTimeout(safety);
          video.onended = video.ontimeupdate = null;
          done();
          overlay.classList.add('lit');
          overlay.classList.remove('show');
          setTimeout(() => { video.pause(); overlay.classList.remove('lit'); }, 800);
        };
        overlay.classList.remove('lit');
        overlay.classList.add('show');
        video.currentTime = 0;
        video.onended = finish;
        video.ontimeupdate = () => { if (litAt && video.currentTime >= litAt) overlay.classList.add('lit'); };
        document.getElementById('intro-skip').onclick = finish;
        safety = setTimeout(finish, ((video.duration || 8) + 3) * 1000);
        const p = video.play();
        if (p && p.catch) p.catch(finish);
      }"""


def embed(html, mp4_path, ivory):
    b64 = base64.b64encode(Path(mp4_path).read_bytes()).decode()
    # remove an earlier embed so the script can be re-run on its own output
    html = re.sub(r"<!-- INTRO-ANIMATION:START -->.*?<!-- INTRO-ANIMATION:END -->", "", html, flags=re.S)
    html = re.sub(r"\n    /\* INTRO-ANIMATION \*/.*?#intro-overlay\.lit #intro-skip \{ opacity: 0; \}\n", "\n",
                  html, flags=re.S)

    css = CSS % {"ink": ",".join(map(str, INK)), "ivory": ",".join(map(str, ivory))}
    html = html.replace("  </style>", css + "  </style>", 1)

    overlay = OVERLAY % {"lit": LIT_AT, "b64": b64}
    html = html.replace('  <div id="invitation-site"', overlay + '\n\n  <div id="invitation-site"', 1)

    if "function playIntro(" not in html:
        if OLD_REVEAL not in html:
            raise SystemExit("Could not find revealSite() in the invitation to hook the intro into.")
        html = html.replace(OLD_REVEAL, NEW_REVEAL, 1)
    return html


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--html", default=HERE / "invitation_source.html", type=Path)
    ap.add_argument("--out", default=HERE / "wedding_invitation.html", type=Path)
    ap.add_argument("--video", default=HERE / "intro.mp4", type=Path)
    ap.add_argument("--preview", type=float, nargs="*", help="only save PNG stills at these seconds")
    args = ap.parse_args()

    html = args.html.read_text(encoding="utf-8")
    m = re.search(r'<script id="embedded-wedding-config" type="application/json">(.*?)</script>', html, re.S)
    cfg = json.loads(m.group(1)) if m else {}

    if args.preview is not None:
        intro = Intro(cfg)
        for s in args.preview or [1, 2.5, 4, 5, 6.2]:
            out = HERE / f"preview_{s:.1f}s.png"
            Image.fromarray(intro.frame(s)).save(out)
            print("saved", out)
        return

    print(f"Rendering {DURATION:.0f}s intro for {cfg.get('partner1')} & {cfg.get('partner2')} ...")
    intro = render_video(cfg, args.video)
    print(f"Video: {args.video} ({args.video.stat().st_size / 1e6:.2f} MB)")
    args.out.write_text(embed(html, args.video, intro.ivory), encoding="utf-8")
    print(f"Invitation with intro: {args.out}")


if __name__ == "__main__":
    main()
