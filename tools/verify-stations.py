import datetime
import os
from pathlib import Path
import subprocess
import tempfile

from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
source = Path(os.environ.get('RAIL_SOURCE', str(root.parent / 'NIMBYRAILTABLE')))
artifacts = root / 'artifacts' / 'stations'
artifacts.mkdir(parents=True, exist_ok=True)
port = 4199
with tempfile.TemporaryDirectory(prefix='rail-stations-') as directory:
    os.symlink(root / 'dist', directory + '/Railrink')
    os.symlink(source, directory + '/NIMBYRAILTABLE')
    server = subprocess.Popen(
        ['python3', '-m', 'http.server', str(port), '--bind', '127.0.0.1', '--directory', directory],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
    )
    try:
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(executable_path='/usr/bin/chromium', args=['--no-sandbox'])
            page = browser.new_page(
                viewport={'width': 390, 'height': 844}, timezone_id='Asia/Seoul',
                color_scheme='dark', locale='ko-KR', permissions=['geolocation'],
                geolocation={'latitude': 36.321914, 'longitude': 127.404013}
            )
            errors = []
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.clock.install(time=datetime.datetime(2026, 12, 6, 2, 34, tzinfo=datetime.timezone.utc))
            page.add_init_script("localStorage.setItem('raillink.settings.v1', JSON.stringify({appearance:{theme:'dark'}}))")
            page.route('https://nominatim.openstreetmap.org/reverse?*', lambda route: route.fulfill(json={
                'address': {'state': '대전광역시', 'city_district': '중구', 'suburb': '오류동', 'road': '오류로'}
            }))
            page.goto(f'http://127.0.0.1:{port}/Railrink/#home')
            page.wait_for_selector('#search-form')
            assert page.locator('html').get_attribute('data-theme') == 'dark'
            page.locator('[data-nav=stations]').click()
            page.locator('#station-lookup').fill('ㅅㄷㅈ')
            page.locator('[data-directory-station="서대전"]').click()
            page.wait_for_selector('#station-open-board')
            page.get_by_text('📍 대전광역시 중구 오류동 오류로', exact=True).wait_for()
            assert page.locator('[data-platform]:not([data-platform=all])').count() > 1
            page.locator('#station-upcoming').click()
            assert page.locator('[data-schedule-train]').count() > 0
            for width in (320, 390, 480, 1280):
                page.set_viewport_size({'width': width, 'height': 844})
                assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'), width
            page.set_viewport_size({'width': 390, 'height': 844})
            page.screenshot(path=artifacts / '01-detail.png')
            page.locator('#station-open-board').click()
            assert 'DEPARTURES' in page.locator('.stn-board-head').inner_text()
            assert page.locator('.stn-board-row .sb-plat').count() > 0
            for width in (320, 390, 480, 1280):
                page.set_viewport_size({'width': width, 'height': 844})
                assert page.locator('#dialog').evaluate('(el) => el.scrollWidth <= el.clientWidth'), width
            page.set_viewport_size({'width': 390, 'height': 844})
            page.screenshot(path=artifacts / '02-departures.png')
            page.locator('[data-board-kind=arrival]').click()
            assert 'ARRIVALS' in page.locator('.stn-board-head').inner_text()
            page.keyboard.press('Escape')
            page.locator('.station-tabs [href="#station-timetable"]').click()
            page.get_by_role('heading', name='🏢 서대전 시간표', exact=True).wait_for()
            assert page.locator('.station-profile').count() == 0
            assert page.locator('[data-tt-train]').count() > 12
            page.clock.set_fixed_time(datetime.datetime(2026, 12, 5, 1, 30, tzinfo=datetime.timezone.utc))
            page.locator('[name=station]').fill('회인')
            page.locator('.station-tt-submit').click()
            cancelled = page.locator('tr[data-cancelled=true]').filter(has_text='1245')
            assert cancelled.locator('.station-tt-status').inner_text() == '운행 중지'
            assert cancelled.evaluate("(el) => getComputedStyle(el).backgroundColor") != 'rgba(0, 0, 0, 0)'
            page.clock.set_fixed_time(datetime.datetime(2026, 12, 6, 2, 34, tzinfo=datetime.timezone.utc))
            page.locator('[name=station]').fill('서대전')
            page.locator('#station-tt-toggle').click()
            page.locator('[name=dir]').select_option('down')
            page.locator('[name=after]').fill('12:00')
            page.locator('.station-tt-submit').click()
            assert page.locator('tbody tr').count() > 0
            page.locator('#station-tt-next').click()
            assert page.locator('.station-tt-highlight').count() == 1
            for width in (320, 390, 480, 1280):
                page.set_viewport_size({'width': width, 'height': 844})
                assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'), width
            page.set_viewport_size({'width': 390, 'height': 844})
            page.screenshot(path=artifacts / '03-timetable.png')
            page.locator('.station-tabs [href="#stations"]').click()
            page.locator('#station-lookup').fill('서울')
            page.locator('[data-directory-station="서울"]').click()
            page.locator('#station-upcoming').click()
            for platform in page.locator('[data-platform]').all():
                platform.click()
                if page.locator('.station-extra-toggle').count():
                    break
            extra = page.locator('#station-extra-rows')
            toggle = page.locator('.station-extra-toggle')
            assert extra.count() == 1 and not extra.is_visible()
            toggle.click()
            assert extra.is_visible() and toggle.get_attribute('aria-expanded') == 'true'
            toggle.click()
            assert not extra.is_visible() and toggle.get_attribute('aria-expanded') == 'false'
            page.locator('.station-tabs [href="#stations-nearby"]').click()
            page.locator('#station-locate').click()
            assert page.locator('[data-directory-station]').first.inner_text().startswith('서대전')
            page.locator('[data-directory-station]').first.click()
            page.locator('#station-show-map').click()
            page.wait_for_selector('[data-map-station="서대전"]')
            page.locator('[data-map-station="서대전"]').evaluate('el => el.dispatchEvent(new MouseEvent("click", {bubbles:true}))')
            page.wait_for_selector('#station-open-board')
            page.locator('#station-book').click()
            assert '서대전' in page.locator('[data-station=from]').inner_text()
            assert not errors, errors
            print('PASS station search, nearby lookup, platform timetable, 320–1280px board and booking link')
            browser.close()
    finally:
        server.terminate()
        server.wait()
