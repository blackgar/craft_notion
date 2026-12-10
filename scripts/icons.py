"""Draws the app icon (three blocks on green) and writes every size the web, desktop, iOS and Android builds need.
Needs only Python 3 and macOS `sips`.  Run: python3 scripts/icons.py"""
import struct, subprocess, zlib

S = 1024
GREEN, WHITE, SOFT, DARK = (47, 111, 94), (255, 255, 255), (190, 226, 214), (28, 27, 25)

def rr(x, y, x0, y0, x1, y1, r):
    if not (x0 <= x < x1 and y0 <= y < y1): return False
    cx = x0 + r if x < x0 + r else (x1 - r if x >= x1 - r else x)
    cy = y0 + r if y < y0 + r else (y1 - r if y >= y1 - r else y)
    return (x - cx) ** 2 + (y - cy) ** 2 <= r * r

def draw(path, plate=GREEN, corner=0, scale=1.0, backdrop=None):
    """plate: colour of the square behind the blocks (None = see-through); corner: its corner radius;
    scale: size of the whole drawing; backdrop: colour outside the plate (None = see-through)."""
    shapes = []
    for i, w in enumerate([560, 430, 500]):
        y = 300 + i * 170
        shapes += [(230, y, 310, y + 80, 22, SOFT), (360, y + 8, 230 + w, y + 72, 32, WHITE)]
    rows = []
    for py in range(S):
        row = bytearray([0])
        y = (py - S / 2) / scale + S / 2
        for px in range(S):
            x = (px - S / 2) / scale + S / 2
            c = None
            if plate and rr(x, y, 0, 0, S, S, corner or 1): c = plate
            for x0, y0, x1, y1, r, col in shapes:
                if y0 <= y < y1 and rr(x, y, x0, y0, x1, y1, r): c = col; break
            c = c or backdrop
            row += bytes((*c, 255)) if c else bytes(4)
        rows.append(bytes(row))
    def chunk(t, d): return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    png = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', S, S, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(b''.join(rows), 9)) + chunk(b'IEND', b'')
    open(path, 'wb').write(png)

def size(src, px, out): subprocess.run(['sips', '-z', str(px), str(px), src, '--out', out], check=True, capture_output=True)

T = 'desktop/build/'
draw(T + 'icon.png', corner=230)                       # desktop, web
draw(T + 'square.png')                                 # iOS: no see-through pixels allowed
draw(T + 'fore.png', plate=None, scale=0.62)           # Android adaptive icon: blocks only, inside the safe zone
draw(T + 'round.png', corner=512)                      # Android round icon
draw(T + 'splash.png', corner=230, scale=0.22, backdrop=DARK)
for px, out in [(512, 'public/icon-512.png'), (192, 'public/icon-192.png'), (180, 'public/apple-touch-icon.png')]: size(T + 'icon.png', px, out)
size(T + 'square.png', 1024, 'ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png')
for n in ['', '-1', '-2']: size(T + 'splash.png', 2732, f'ios/App/App/Assets.xcassets/Splash.imageset/splash-2732x2732{n}.png')
for d, a, f in [('mdpi', 48, 108), ('hdpi', 72, 162), ('xhdpi', 96, 216), ('xxhdpi', 144, 324), ('xxxhdpi', 192, 432)]:
    r = f'android/app/src/main/res/mipmap-{d}/'
    size(T + 'icon.png', a, r + 'ic_launcher.png'); size(T + 'round.png', a, r + 'ic_launcher_round.png'); size(T + 'fore.png', f, r + 'ic_launcher_foreground.png')
# The iPhone icon may not carry an alpha channel at all: pass it through JPEG once to drop it.
I = 'ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png'
subprocess.run(['sips', '-s', 'format', 'jpeg', '-s', 'formatOptions', '100', I, '--out', '/tmp/blocknotes-icon.jpg'], check=True, capture_output=True)
subprocess.run(['sips', '-s', 'format', 'png', '/tmp/blocknotes-icon.jpg', '--out', I], check=True, capture_output=True)
