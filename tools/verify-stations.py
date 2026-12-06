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
            page.get_by_role('heading', name='서대전역 시간표', exact=True).wait_for()
            assert page.locator('[data-schedule-train]').count() > 12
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
