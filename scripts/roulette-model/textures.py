"""Author the finish maps and floating-point light sources reproducibly."""
from math import cos, pi, sin
from pathlib import Path
from struct import pack
from zlib import compress, crc32

import numpy as np


def png(path, values):
    height, width, channels = values.shape
    def chunk(kind, data):
        return pack(">I", len(data)) + kind + data + pack(">I", crc32(kind + data))
    payload = b"".join(b"\0" + row.tobytes() for row in values)
    header = pack(">2I5B", width, height, 8, 2 if channels == 3 else 0, 0, 0, 0)
    path.write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) +
                     chunk(b"IDAT", compress(payload, 8)) + chunk(b"IEND", b""))


def noise(rng, x, y, size):
    values = rng.random((size, size))
    u, v = x * size, y * size
    a, b = np.floor(u).astype(int), np.floor(v).astype(int)
    s, t = u - a, v - b
    s, t = s * s * (3 - 2 * s), t * t * (3 - 2 * t)
    lower = values[b % size, a % size] * (1-s) + values[b % size, (a+1) % size] * s
    upper = values[(b+1) % size, a % size] * (1-s) + values[(b+1) % size, (a+1) % size] * s
    return lower * (1-t) + upper * t


def wood_maps(folder):
    rng = np.random.default_rng(104729)
    y, x = np.mgrid[0:1024, 0:1024] / 1024
    low = noise(rng, x, y, 6)
    x_warp = x + .105 * noise(rng, x, y, 13)
    y_warp = y + .115 * noise(rng, x, y, 11)
    burl = noise(rng, x_warp, y_warp, 16)
    curl = noise(rng, x_warp, y_warp, 32)
    fine = noise(rng, x_warp, y_warp, 85)
    pores = noise(rng, x * .55, y * 2.2, 121)
    grain = np.sin(2*pi*(3.2*x + 4.3*y + 2.1*low + 1.3*burl + .45*curl))
    figure = np.sin(2*pi*(7.5*burl + 3.8*low + .85*curl + 3*x + 2*y))
    tone = (.40*burl + .21*low + .17*curl + .095*(grain+1)/2 +
            .065*(figure+1)/2 + .06*fine)
    tone = np.clip((tone - .20) * 1.53, 0, 1) ** 1.34
    color = np.array([22, 9, 6]) + tone[..., None] * np.array([123, 48, 23])
    png(folder / "walnut-color.png", color.astype(np.uint8))
    height = .52 * tone + .29 * pores + .19 * (figure + 1) / 2
    dy, dx = np.gradient(height)
    normal = np.stack((-dx * 1.05, dy * 1.05, np.ones_like(height)), axis=-1)
    normal /= np.linalg.norm(normal, axis=-1, keepdims=True)
    png(folder / "walnut-normal.png", ((normal + 1) * 127.5).astype(np.uint8))
    roughness = (.235 + .12 * (1-tone) + .034 * pores) * 255
    png(folder / "walnut-roughness.png", roughness.astype(np.uint8)[..., None])


def hdr_environment(path: Path):
    """Generate a Radiance RGBE panorama of a warm product-photo studio."""
    width, height = 512, 256
    v, u = np.mgrid[0:height, 0:width]
    theta, phi = pi * (v+.5) / height, 2*pi * (u+.5) / width - pi
    directions = np.stack((np.sin(theta)*np.cos(phi), np.sin(theta)*np.sin(phi),
                           np.cos(theta)), axis=-1)
    rgb = np.broadcast_to(np.array([.105, .085, .069]), (height, width, 3)).copy()
    emitters = [
        (-58, 49, .46, .24, (7.5, 5.7, 3.9)),
        (135, 36, .46, .22, (4.9, 5.2, 6.0)),
        (50, 68, .29, .13, (6.0, 4.6, 2.9)),
        (-141, 16, .27, .11, (5.0, 3.1, 1.6)),
    ]
    for azimuth, elevation, wide, high, power in emitters:
        a, e = azimuth*pi/180, elevation*pi/180
        center = np.array([cos(e)*cos(a), cos(e)*sin(a), sin(e)])
        tangent = np.array([-sin(a), cos(a), 0])
        up = np.cross(center, tangent)
        forward = directions @ center
        x = (directions @ tangent) / np.maximum(forward, .01)
        y = (directions @ up) / np.maximum(forward, .01)
        panel = np.exp(-((x/wide)**8 + (y/high)**8)) * (forward > 0)
        rgb += panel[..., None] * np.array(power)
    mantissa, exponent = np.frexp(np.max(rgb, axis=-1))
    scale = mantissa * 256 / np.max(rgb, axis=-1)
    rgbe = np.empty((height, width, 4), dtype=np.uint8)
    rgbe[..., :3] = (rgb * scale[..., None]).astype(np.uint8)
    rgbe[..., 3] = (exponent + 128).astype(np.uint8)
    with path.open("wb") as file:
        file.write(f"#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y {height} +X {width}\n".encode())
        for row in rgbe:
            file.write(bytes((2, 2, width >> 8, width & 255)))
            for channel in row.T:
                for start in range(0, width, 128):
                    block = channel[start:start+128]
                    file.write(bytes((len(block),)) + block.tobytes())
