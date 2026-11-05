#!/usr/bin/env python3
"""
Draws Warpcore's app icons into apps/web/public, and prints the colours index.html and the manifest
need before any CSS has loaded. The colours are Unicron's, so run this again if those tokens change.

A vertical core with rings around it, each ring passing behind the core and then in front of it.
Needs Pillow. Run: python scripts/build-icons.py
"""

import math
from pathlib import Path

from PIL import Image, ImageDraw

PUBLIC = Path(__file__).resolve().parent.parent / "apps" / "web" / "public"
GRID = 1024
SUPERSAMPLE = 4


def oklch(l: float, c: float, h: float) -> tuple[int, int, int]:
    a, b = c * math.cos(math.radians(h)), c * math.sin(math.radians(h))
    lm = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3
    m = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3
    s = (l - 0.0894841775 * a - 1.2914855480 * b) ** 3
    linear = (
        4.0767416621 * lm - 3.3077115913 * m + 0.2309699292 * s,
        -1.2684380046 * lm + 2.6097574011 * m - 0.3413193965 * s,
        -0.0041960863 * lm - 0.7034186147 * m + 1.7076147010 * s,
    )

    def encode(v: float) -> int:
        v = min(1.0, max(0.0, v))
        v = 12.92 * v if v <= 0.0031308 else 1.055 * v ** (1 / 2.4) - 0.055
        return round(v * 255)

    return encode(linear[0]), encode(linear[1]), encode(linear[2])


# --g-neutral-950, --g-neutral-100, --g-blue-500 and the two --sidebar values.
GROUND = oklch(0.145, 0.006, 260)
RING = oklch(0.92, 0.004, 260)
CORE = oklch(0.6, 0.19, 255)
CHROME_LIGHT = oklch(0.974, 0.003, 260)
CHROME_DARK = oklch(0.185, 0.008, 260)


def draw(size: int, scale: float = 1.0) -> Image.Image:
    """`scale` shrinks the artwork towards the middle. A maskable icon keeps it inside the safe zone."""
    canvas = size * SUPERSAMPLE
    unit = canvas / GRID * scale
    middle = canvas / 2
    image = Image.new("RGB", (canvas, canvas), GROUND)
    pen = ImageDraw.Draw(image)

    def ring(y: float, half: str) -> None:
        box = [middle - 300 * unit, middle + (y - 72) * unit, middle + 300 * unit, middle + (y + 72) * unit]
        pen.arc(box, *((180, 360) if half == "back" else (0, 180)), fill=RING, width=round(38 * unit))

    rings = (-180, 0, 180)
    for y in rings:
        ring(y, "back")
    pen.rounded_rectangle(
        [middle - 70 * unit, middle - 330 * unit, middle + 70 * unit, middle + 330 * unit],
        radius=70 * unit,
        fill=CORE,
    )
    for y in rings:
        ring(y, "front")
    return image.resize((size, size), Image.Resampling.LANCZOS)


def save(name: str, size: int, scale: float = 1.0) -> None:
    path = PUBLIC / name
    path.parent.mkdir(parents=True, exist_ok=True)
    draw(size, scale).save(path, optimize=True)
    print(f"wrote {path.relative_to(PUBLIC.parent.parent.parent)}")


def main() -> None:
    save("apple-touch-icon.png", 180)
    save("favicon.png", 48)
    save("icons/icon-192.png", 192)
    save("icons/icon-512.png", 512)
    save("icons/icon-maskable-512.png", 512, scale=0.72)
    hexed = lambda rgb: "#%02x%02x%02x" % rgb
    print(f"ground {hexed(GROUND)}  chrome light {hexed(CHROME_LIGHT)}  chrome dark {hexed(CHROME_DARK)}")


if __name__ == "__main__":
    main()
