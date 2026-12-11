"""Draws the app icon (a black-and-white tile with a letter C) and writes every size the web, desktop, iOS and Android builds need.
Needs only Python 3 and macOS `sips`.  Run: python3 scripts/icons.py"""
import math, struct, subprocess, zlib

S = 1024
BLACK, WHITE, PAPER, DARK = (17, 17, 17), (255, 255, 255), (247, 246, 243), (28, 27, 25)

def rr(x, y, x0, y0, x1, y1, r):
    if not (x0 <= x < x1 and y0 <= y < y1): return False
    cx = x0 + r if x < x0 + r else (x1 - r if x >= x1 - r else x)
    cy = y0 + r if y < y0 + r else (y1 - r if y >= y1 - r else y)
    return (x - cx) ** 2 + (y - cy) ** 2 <= r * r

def art(x, y):
    """A white tile with a thick black edge and a hard shadow, and a letter C on it. Black and white only."""
    if rr(x, y, 176, 176, 788, 788, 84):
        d, ang = math.hypot(x - 482, y - 482), math.degrees(math.atan2(y - 482, x - 482))
        return BLACK if 118 <= d <= 196 and abs(ang) > 40 else WHITE
    if rr(x, y, 140, 140, 824, 824, 118): return BLACK   # edge of the tile
    if rr(x, y, 200, 200, 884, 884, 118): return BLACK   # shadow
    return None

def draw(path, backdrop=None, corner=0, scale=1.0):
    """backdrop: colour behind the drawing (None = see-through); corner: corner radius of the backdrop; scale: size of the drawing."""
    rows = []
    for py in range(S):
        row = bytearray([0])
        y = (py - S / 2) / scale + S / 2
        for px in range(S):
            c = art((px - S / 2) / scale + S / 2, y)
            if c is None and backdrop and rr(px, py, 0, 0, S, S, corner or 1): c = backdrop
            row += bytes((*c, 255)) if c else bytes(4)
        rows.append(bytes(row))
    def chunk(t, d): return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    png = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', S, S, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(b''.join(rows), 9)) + chunk(b'IEND', b'')
    open(path, 'wb').write(png)

def size(src, px, out): subprocess.run(['sips', '-z', str(px), str(px), src, '--out', out], check=True, capture_output=True)

T = 'desktop/build/'
draw(T + 'icon.png', backdrop=PAPER, corner=230, scale=0.92)   # desktop, web
draw(T + 'square.png', backdrop=PAPER, scale=0.92)             # iOS: no see-through pixels allowed
draw(T + 'fore.png', scale=0.56)                               # Android adaptive icon: drawing only, inside the safe zone
draw(T + 'round.png', backdrop=PAPER, corner=512, scale=0.74)  # Android round icon
draw(T + 'splash.png', backdrop=DARK, scale=0.24)
for px, out in [(512, 'public/icon-512.png'), (192, 'public/icon-192.png'), (180, 'public/apple-touch-icon.png')]: size(T + 'icon.png', px, out)
size(T + 'square.png', 1024, 'ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png')
for n in ['', '-1', '-2']: size(T + 'splash.png', 2732, f'ios/App/App/Assets.xcassets/Splash.imageset/splash-2732x2732{n}.png')
for d, a, f in [('mdpi', 48, 108), ('hdpi', 72, 162), ('xhdpi', 96, 216), ('xxhdpi', 144, 324), ('xxxhdpi', 192, 432)]:
    r = f'android/app/src/main/res/mipmap-{d}/'
    size(T + 'icon.png', a, r + 'ic_launcher.png'); size(T + 'round.png', a, r + 'ic_launcher_round.png'); size(T + 'fore.png', f, r + 'ic_launcher_foreground.png')
# The iPhone icon may not carry an alpha channel at all: pass it through JPEG once to drop it.
I = 'ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png'
subprocess.run(['sips', '-s', 'format', 'jpeg', '-s', 'formatOptions', '100', I, '--out', '/tmp/craftnotion-icon.jpg'], check=True, capture_output=True)
subprocess.run(['sips', '-s', 'format', 'png', '/tmp/craftnotion-icon.jpg', '--out', I], check=True, capture_output=True)
