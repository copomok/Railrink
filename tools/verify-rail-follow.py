"""Check the live train card, camera lock and segment transition in Chromium."""
import datetime
import os
from pathlib import Path
import subprocess
import tempfile
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
source = Path(os.environ.get('RAIL_SOURCE', str(root.parent / 'NIMBYRAILTABLE')))
out = root / 'artifacts' / 'rail-map'
out.mkdir(parents=True, exist_ok=True)

with tempfile.TemporaryDirectory(prefix='rail-follow-') as directory:
    Path(directory, 'Railrink').symlink_to(root / 'dist')
    Path(directory, 'NIMBYRAILTABLE').symlink_to(source)
    server = subprocess.Popen(
        ['python3', '-m', 'http.server', '4197', '--bind', '127.0.0.1', '--directory', directory],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    try:
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(executable_path='/usr/bin/chromium', args=['--no-sandbox'])
            context = browser.new_context(viewport={'width': 412, 'height': 880},
                                          is_mobile=True, has_touch=True, timezone_id='Asia/Seoul')
            context.route('https://tile.openstreetmap.org/**', lambda route: route.abort())
            page = context.new_page()
            errors = []
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.clock.install(time=datetime.datetime.fromisoformat('2026-11-01T19:28:00+09:00'))
            page.goto('http://127.0.0.1:4197/Railrink/#rail-map', wait_until='domcontentloaded')
            page.get_by_role('button', name='열차 검색').wait_for(timeout=60000)
            page.get_by_role('button', name='열차 검색').click()
            page.locator('#rail-map-search input').fill('1495')
            page.locator('#rail-map-search [type=submit]').click()
            back = page.get_by_role('button', name='뒤로가기')
            hit = back.bounding_box()
            glyph = back.locator('svg').bounding_box()
            assert abs((hit['x'] + hit['width']/2) - (glyph['x'] + glyph['width']/2)) <= 1
            assert abs((hit['y'] + hit['height']/2) - (glyph['y'] + glyph['height']/2)) <= 1
            card = page.locator('.trainCard')
            follow = card.locator('.trainFollow')
            card.locator('.trainProgress strong').wait_for(timeout=15000)
            page.wait_for_selector('.trainFollow:enabled', timeout=15000)
            assert card.locator('.trainPin small').inner_text().rstrip('호') in card.locator('.trainDetails').get_attribute('aria-label')
            assert '방면' in card.locator('.trainDetails').inner_text()
            follow.click()
            assert follow.get_attribute('aria-pressed') == 'true'
            centering = """() => {
                const map = document.querySelector('#rail-map-canvas').getBoundingClientRect();
                const marker = document.querySelector('.rail-train-marker.selected');
                if(!marker) return false;
                const center = new DOMPoint(0,0).matrixTransform(marker.getScreenCTM());
                const top = document.querySelector('.trainCard').getBoundingClientRect().top;
                return Math.abs(center.x-map.left-map.width/2)<1 && Math.abs(center.y-(top+map.top)/2)<1;
            }"""
            page.wait_for_function(centering)
            assert page.locator('.rail-train-marker').count() == 1
            previous_center = page.locator('#rail-map-canvas').get_attribute('data-center')
            page.clock.run_for(1000)
            assert page.locator('#rail-map-canvas').get_attribute('data-center') != previous_center
            assert page.locator('.rail-map-static').get_attribute('transform') is None
            page.mouse.move(70, 320)
            page.mouse.down()
            page.mouse.move(130, 365, steps=4)
            page.mouse.up()
            assert follow.get_attribute('aria-pressed') == 'false'

            button = follow.bounding_box()
            page.mouse.move(button['x']+20, button['y']+20)
            page.mouse.down()
            page.clock.fast_forward(560)
            page.mouse.up()
            assert follow.get_attribute('data-locked') == 'true'
            page.wait_for_function(centering)
            page.mouse.move(90, 320)
            page.mouse.down()
            page.mouse.move(150, 370, steps=4)
            page.mouse.up()
            assert follow.get_attribute('data-locked') == 'true'
            session = context.new_cdp_session(page)
            for event, points in [('touchStart', [(140,330), (250,330)]),
                                  ('touchMove', [(96,330), (294,330)]), ('touchEnd', [])]:
                session.send('Input.dispatchTouchEvent', {'type': event, 'touchPoints': [
                    {'id': index, 'x': x, 'y': y} for index, (x,y) in enumerate(points)
                ]})
            page.wait_for_function("Number(document.querySelector('#rail-map-canvas').dataset.zoom)>6.5")
            assert follow.get_attribute('data-locked') == 'true'
            page.wait_for_function(centering)
            page.locator('[data-map-zoom=in]').evaluate(
                'button => { for (let step=0;step<20;step++) button.click(); }')
            page.wait_for_function("document.querySelector('#rail-map-canvas').dataset.zoom==='19.000'")
            page.wait_for_function(centering)
            assert page.locator('.rail-source-track').count() == 1
            assert '문의까지' in card.locator('.trainProgress').inner_text()
            assert page.locator('.rail-train-marker.selected').evaluate(
                "marker => getComputedStyle(marker).outlineStyle === 'none'")
            page.screenshot(path=out / 'follow-max-zoom-412.png')
            page.locator('[data-map-zoom=out]').evaluate(
                'button => { for (let step=0;step<11;step++) button.click(); }')
            page.wait_for_function("document.querySelector('#rail-map-canvas').dataset.zoom==='8.000'")
            page.wait_for_function(centering)
            assert follow.get_attribute('data-locked') == 'true'
            follow.click()
            assert follow.get_attribute('aria-pressed') == 'false'
            card.locator('.trainDetails').click()
            page.locator('dialog[open]').wait_for()
            page.keyboard.press('Escape')
            page.locator('dialog[open]').wait_for(state='detached')
            # The selected station layer must redraw even when its route
            # is clipped entirely out of the viewport.
            for target in [(350, 300), (350, 300), (350, 300)]:
                page.mouse.move(100, 450)
                page.mouse.down()
                page.mouse.move(*target, steps=3)
                page.mouse.up()
            assert not errors, errors

            assert card.is_visible()

            for width in (320, 360, 384, 412):
                page.set_viewport_size({'width': width, 'height': 880})
                assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'), width
                rect = card.locator('.trainBody').bounding_box()
                assert rect['x'] >= 0 and rect['x'] + rect['width'] <= width
                assert rect['height'] < 185, rect
                page.screenshot(path=out / f'follow-light-{width}.png')
            page.evaluate("document.documentElement.dataset.theme='dark'")
            page.screenshot(path=out / 'follow-dark-412.png')

            animation = page.evaluate("""async () => {
                const {trainMapSheetView, updateTrainMapCard}=await import('./js/rail-map-view.js');
                const host=document.createElement('section');
                host.className='rail-train-sheet';
                host.dataset.kind='selection';
                const A={s:'천안아산'}, B={s:'대전'}, C={s:'김천구미',stop:true};
                const selection={color:'#176cf4',train:{grade:'KTX',no:908},snapshot:{nodes:[C]},query:{to:C.s}};
                host.innerHTML=trainMapSheetView({selection,esc:String});
                document.body.append(host);
                try {
                    const card=host.firstElementChild;
                    const segment=host.querySelector('.trainSegment');
                    const window=host.querySelector('.trainWindow');
                    const leg={progress:1,eta:0,arrival:Date.now(),coord:{},state:'운행 중'};
                    updateTrainMapCard(card,{...leg,index:0,from:A,next:B},'running',String);
                    updateTrainMapCard(card,{...leg,progress:0,index:1,from:B,next:C},'running',String);
                    const [a]=segment.getAnimations();
                    a.pause();
                    const timing=a.effect.getTiming();
                    const offsets=[0,250,500,750,1000].map(ms=>{
                        a.currentTime=ms;
                        return new DOMMatrix(getComputedStyle(segment).transform).m41/segment.offsetWidth;
                    });
                    return {offsets,duration:timing.duration,easing:timing.easing,
                            labels:[...host.querySelectorAll('.trainEnds span')].map(x=>x.textContent),
                            previous:segment.dataset.previous,
                            extension:parseFloat(getComputedStyle(host.querySelector('.trainEnds'),'::after').width),
                            width:window.offsetWidth};
                } finally {host.remove();}
            }""")
            assert animation['duration'] == 1000 and animation['easing'] == 'linear', animation
            assert all(abs(offset-expected)<.001 for offset,expected in zip(
                animation['offsets'], [.60,.45,.30,.15,0])), animation
            assert animation['labels'] == ['대전','김천구미'] and animation['previous'] == '천안아산'
            assert animation['extension'] >= animation['width'], animation
            follow.click(modifiers=['Shift'])
            assert follow.get_attribute('data-locked') == 'true'
            page.clock.set_system_time(datetime.datetime.fromisoformat('2026-11-02T01:00:00+09:00'))
            page.clock.fast_forward(1000)
            page.get_by_text('운행 종료', exact=True).wait_for()
            assert follow.get_attribute('data-locked') == 'false'
            assert not errors, errors
            print('RailLink mobile follow, camera lock, pinch, detail and four widths verified.')
            print(f"Linear transition measured: {animation['offsets']}")
    finally:
        server.terminate()
        server.wait()
