"""Run after build.py. Requires Playwright and Chromium."""
import os, sys
from pathlib import Path
from playwright.sync_api import sync_playwright

url = Path(sys.argv[1] if len(sys.argv)>1 else 'OrbisLens-Mobile.html').resolve().as_uri()
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.getenv('CHROMIUM'))
    for width in (320,360,412):
        page = browser.new_page(viewport={'width':width,'height':800},is_mobile=True,has_touch=True)
        page.set_default_timeout(6000)
        errors = []
        page.on('pageerror',lambda e: errors.append(str(e)))
        page.route('https://**',lambda route:route.abort())
        page.goto(url)
        page.locator('summary').click()
        page.locator('#example').click()
        page.reload()
        assert 'Harsetti' in page.locator('#teams').inner_text()
        assert page.evaluate('document.documentElement.scrollWidth') == width
        page.locator('.slots button').first.click()
        page.locator('#search').fill('Belian')
        assert page.locator('#results button').count()==0
        page.locator('#search').fill('Rinak')
        page.locator('#results button').first.click()
        for index, name in enumerate(['guild','rta','gear','pve','summon','cards']):
            page.locator('#tools button').nth(index).click()
            frame = page.frame_locator('iframe').first
            frame.locator('main').wait_for()
            assert frame.locator('html').evaluate('e=>e.scrollWidth') == width, (width,name)
            if name=='guild':
                frame.locator('button[data-tab=members]').click()
                frame.get_by_text('Fill from private draft').click()
                assert frame.locator('#mydef-1 .h3').first.input_value()=='Rinak'
            if name=='rta':
                frame.locator('button[data-tab=heroes]').click()
                frame.locator('[data-owned]').first.check()
            if name=='summon':
                frame.locator('#sm-10').click()
            page.locator('#back').click()
        page.locator('.slots button').first.click()
        page.locator('#owned').check()
        assert page.locator('#results button').count()==1
        assert not errors,errors
        print(width,'OK')
        page.close()
    browser.close()
