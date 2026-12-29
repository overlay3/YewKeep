"""Builds everything that carries the Yewkeep brand from the sources in this folder.

Run from the repo root:  python3 brand/build.py
Writes the tokens and fonts into the site and the app, repaints the yew tree illustration on the sky ground,
and makes the icons, the share image, the email banner and the print fonts for tools/forms.
Needs Pillow, numpy, fonttools with brotli, and Google Chrome (through Playwright) for the icons and share image.
"""
import asyncio
import os
import re
import shutil

import numpy as np
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from PIL import Image
from playwright.async_api import async_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SITE = f'{ROOT}/site/public/assets'
APP = f'{ROOT}/app/public'
tokens = open(f'{HERE}/tokens.css').read()
T = dict(re.findall(r'--([\w-]+):(#[0-9A-Fa-f]{6})', tokens))
rgb = lambda h: np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], float)

# Tokens and fonts, copied as they are.
for d in (f'{SITE}/brand', f'{APP}/brand'):
    os.makedirs(f'{d}/fonts', exist_ok=True)
    shutil.copy(f'{HERE}/tokens.css', f'{d}/tokens.css')
    for f in ('besley.woff2', 'atkinson-next.woff2'):
        shutil.copy(f'{HERE}/fonts/{f}', f'{d}/fonts/{f}')

# Print fonts: fixed weights for the PDF forms.
for src, out, wght in (('besley', 'Besley-SemiBold', 600), ('atkinson-next', 'Atkinson-Regular', 400), ('atkinson-next', 'Atkinson-SemiBold', 600), ('atkinson-next', 'Atkinson-Bold', 700)):
    f = TTFont(f'{HERE}/fonts/{src}.woff2')
    f.flavor = None
    f = instantiateVariableFont(f, {'wght': wght})
    for rec in f['name'].names:  # each cut needs its own name, or a PDF embeds only the first one
        if rec.nameID in (1, 3, 4, 6, 16):
            rec.string = out
    f.save(f'{HERE}/fonts/{out}.ttf')

# The illustration was drawn on cream paper. Divide the paper out, then paint what's left on the sky.
im = np.asarray(Image.open(f'{HERE}/art/yew-original.webp').convert('RGB')).astype(float)
paper = im[:, :380].mean(axis=(0, 1))
r = im / paper
k = np.clip((r.min(axis=2, keepdims=True) - 0.90) / 0.07, 0, 1)
r = r * (1 - k) + k
art = lambda ground: Image.fromarray(np.clip(r * rgb(ground), 0, 255).astype('uint8'))
sky = art(T['sky'])
sky.save(f'{SITE}/brand/yew-1900.webp', quality=84, method=6)
for w in (1280, 800):
    sky.resize((w, round(w * sky.height / sky.width)), Image.LANCZOS).save(f'{SITE}/brand/yew-{w}.webp', quality=82, method=6)
shutil.copy(f'{SITE}/brand/yew-1280.webp', f'{APP}/brand/yew-1280.webp')
sky.crop((sky.width - 1487, 0, sky.width, 531)).resize((1120, 400), Image.LANCZOS).save(f'{SITE}/email/banner.jpg', quality=86)

# The light marks for yew grounds: the drawn shapes in white, with the berry left as it is.
for f in ('wordmark-light', 'sprig-light'):
    light = re.sub('#F[0-9A-F]E[0-9A-F]D[0-9A-F]', '#FFFFFF', open(f'{HERE}/art/{f}.svg').read(), flags=re.I)
    assert '#FFFFFF' in light, f
    for d in (f'{SITE}/brand', f'{APP}/brand'):
        open(f'{d}/{f}.svg', 'w').write(light)
light_mark = open(f'{SITE}/brand/wordmark-light.svg').read()

# Icons: the sprig on a sky tile.
fav = re.sub(r'(<rect[^>]*fill=")#[0-9A-Fa-f]{6}', r'\g<1>' + T['sky'], open(f'{SITE}/brand/favicon.svg').read())
for d in (f'{SITE}/brand', f'{APP}/brand'):
    open(f'{d}/favicon.svg', 'w').write(fav)

og = f'''<style>{tokens.replace("fonts/", "file://" + HERE + "/fonts/")}
body{{margin:0;width:1200px;height:630px;background:{T["sky"]};position:relative;overflow:hidden;color:{T["yew"]}}}
.t{{position:absolute;right:-150px;top:0;height:630px}}.w{{position:absolute;left:64px;top:56px;width:250px}}
h1{{position:absolute;left:64px;top:206px;margin:0;font:500 62px/1.04 var(--serif);letter-spacing:-.02em;width:420px}}
</style><img class="t" src="file://{SITE}/brand/yew-1900.webp"><img class="w" src="file://{SITE}/brand/wordmark.svg"><h1>Every grave, accounted<br>for.</h1>'''


async def shots():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--allow-file-access-from-files'])
        for size in (32, 180, 512):
            pg = await b.new_page(viewport={'width': size, 'height': size})
            await pg.set_content(f'<style>body{{margin:0;background:transparent}}svg{{display:block;width:{size}px;height:{size}px}}</style>{fav}')
            await pg.screenshot(path=f'{SITE}/brand/icon-{size}.png', omit_background=True)
            shutil.copy(f'{SITE}/brand/icon-{size}.png', f'{APP}/brand/icon-{size}.png')
        pg = await b.new_page(viewport={'width': 320, 'height': 77})
        await pg.set_content(f'<style>body{{margin:0;background:{T["yew"]}}}svg{{display:block;width:320px;height:77px}}</style>{light_mark}')
        await pg.screenshot(path=f'{SITE}/email/wordmark-light.png')
        pg = await b.new_page(viewport={'width': 1200, 'height': 630})
        open('/tmp/yk-og.html', 'w').write(og)
        await pg.goto('file:///tmp/yk-og.html')
        await pg.evaluate('document.fonts.ready')
        await pg.wait_for_timeout(400)
        await pg.screenshot(path=f'{SITE}/brand/og.jpg', type='jpeg', quality=88)
        await b.close()

asyncio.run(shots())
print('Brand files written to', SITE, 'and', APP)
