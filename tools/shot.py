import sys, asyncio
from playwright.async_api import async_playwright
async def main(path, out, w, h, actions):
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width':w,'height':h})
        errs=[]
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.on('console', lambda m: errs.append('console:'+m.text) if m.type=='error' else None)
        await pg.route('**/*', lambda r: r.abort() if r.request.url.startswith('http') and 'fonts' in r.request.url else r.continue_())
        await pg.goto('file://'+path)
        await pg.wait_for_timeout(3000)
        for a in actions:
            kind,arg=a.split('=',1)
            if kind=='click': await pg.click(arg)
            elif kind=='wait': await pg.wait_for_timeout(int(arg))
            elif kind=='type': sel,txt=arg.split('|'); await pg.fill(sel,txt)
            elif kind=='scroll': await pg.evaluate(f"document.querySelector('{arg}').scrollIntoView()")
            elif kind=='eval': await pg.evaluate(arg)
        full = '--full' in sys.argv
        await pg.screenshot(path=out, full_page=full)
        print('errors:', errs)
        await b.close()
args=[a for a in sys.argv[1:] if a!='--full']
asyncio.run(main(args[0], args[1], int(args[2]), int(args[3]), args[4:]))
