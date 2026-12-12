#!/usr/bin/env python3
"""Crisp PWA icons: dark tile, accent ring, a single brainwave."""

import math
import struct
import zlib
from pathlib import Path

ACCENT = (224, 161, 90, 255)
INK = (244, 240, 230, 255)
BG = (9, 11, 16, 255)
TILE = (20, 24, 32, 255)


def chunk(tag: bytes, data: bytes) -> bytes:
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)


def write_png(path: Path, width: int, height: int, pixels: bytes) -> None:
    raw = bytearray()
    stride = width * 4
    for y in range(height):
        raw.append(0)
        raw.extend(pixels[y * stride : (y + 1) * stride])
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress(bytes(raw), 9)) + chunk(b"IEND", b"")
    path.write_bytes(png)


def mix(a, b, t):
    t = max(0.0, min(1.0, t))
    return tuple(int(a[i] * (1 - t) + b[i] * t) for i in range(4))


def render(size: int, inset: float) -> bytes:
    pixels = bytearray(size * size * 4)
    cx = cy = (size - 1) / 2
    radius = size * (0.34 * inset)
    thickness = max(1.6, size * 0.012)
    wave_amp = size * 0.075 * inset
    stroke = max(1.8, size * 0.016)

    def paint(x, y, color, cover):
        if cover <= 0:
            return
        i = (y * size + x) * 4
        current = tuple(pixels[i : i + 4])
        mixed = mix(current, color, cover)
        pixels[i : i + 4] = bytes(mixed)

    for y in range(size):
        for x in range(size):
            i = (y * size + x) * 4
            pixels[i : i + 4] = bytes(BG)
            nx = (x + 0.5) / size
            ny = (y + 0.5) / size
            # Soft center glow.
            glow = math.exp(-((nx - 0.5) ** 2 + (ny - 0.42) ** 2) / 0.08) * 0.55
            paint(x, y, (36, 32, 28, 255), glow)

            dx = x - cx
            dy = y - cy
            dist = math.hypot(dx, dy)
            ring = max(0.0, 1.2 - abs(dist - radius) / thickness)
            paint(x, y, ACCENT, ring)

            # One-and-a-half cycles across the middle of the ring.
            span = radius * 1.35
            if abs(dx) <= span:
                t = (dx / span + 1) / 2
                wave_y = cy + math.sin(t * math.pi * 3) * wave_amp
                dist_wave = abs(y - wave_y)
                cover = max(0.0, 1.15 - dist_wave / stroke)
                # Fade the ends of the stroke.
                edge = min(1.0, (span - abs(dx)) / (size * 0.04))
                paint(x, y, INK, cover * edge)

            crest_t = 1 / 6
            crest_x = cx + (crest_t * 2 - 1) * span
            crest_y = cy + wave_amp
            blob = math.hypot(x - crest_x, y - crest_y)
            paint(x, y, ACCENT, max(0.0, 1.3 - blob / (size * 0.028)))
    return bytes(pixels)


def main() -> None:
    out = Path(__file__).resolve().parents[1] / "public" / "icons"
    out.mkdir(parents=True, exist_ok=True)
    jobs = {
        "icon-192.png": (192, 1.0),
        "icon-512.png": (512, 1.0),
        "icon-maskable-512.png": (512, 0.72),
        "apple-touch-icon.png": (180, 0.92),
    }
    for name, (size, inset) in jobs.items():
        write_png(out / name, size, size, render(size, inset))
        print(name, size)


if __name__ == "__main__":
    main()
