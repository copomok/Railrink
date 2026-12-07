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
            early_times = page.locator('[data-schedule-train] time').all_text_contents()
            assert any(value.split(':')[0] in {'5', '6', '7', '8', '9'} for value in early_times)
            assert all(not value.startswith('0') or value.startswith('0:') for value in early_times)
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
            detail_search = page.locator('.station-inline-search [name=station]')
            detail_search.fill('ㄷㅈ')
            page.locator('[data-inline-station="대전"]').click()
            assert page.url.endswith('#station-info')
            assert page.locator('.station-profile h2').inner_text() == '대전'
            detail_search.fill('서대전역')
            detail_search.press('Enter')
            assert page.locator('.station-profile h2').inner_text() == '서대전'
            page.locator('.station-tabs [href="#station-timetable"]').click()
            page.locator('.station-tt-summary-title').get_by_text('서대전', exact=True).wait_for()
            assert page.locator('.station-profile').count() == 0
            assert page.locator('[data-tt-train]').count() > 12
            page.clock.set_fixed_time(datetime.datetime(2026, 12, 5, 1, 30, tzinfo=datetime.timezone.utc))
            def choose_timetable_station(name):
                assert page.locator('#station-tt-picker').is_visible()
                search = page.locator('#station-tt-picker [name=station]')
                search.fill(name)
                search.press('Enter')
                page.locator('.station-tt-summary-title').get_by_text(name, exact=True).wait_for()

            choose_timetable_station('회인')
            cancelled = page.locator('tr[data-cancelled=true]').filter(has_text='1245')
            assert cancelled.locator('.station-tt-status').inner_text() == '운행 중지'
            assert cancelled.evaluate("(el) => getComputedStyle(el).backgroundColor") != 'rgba(0, 0, 0, 0)'
            page.clock.set_fixed_time(datetime.datetime(2026, 12, 5, 9, 35, tzinfo=datetime.timezone.utc))
            choose_timetable_station('대전')
            shortened = page.locator('tr[data-service-status=shortened]').filter(
                has=page.get_by_role('button', name='KTX 120 운행 정보', exact=True))
            shortened_status = shortened.locator('.station-tt-status')
            assert shortened_status.is_visible() and shortened_status.inner_text() == '구간 단축'
            assert shortened.evaluate('(el) => getComputedStyle(el).backgroundColor') != 'rgba(0, 0, 0, 0)'
            page.clock.set_fixed_time(datetime.datetime(2026, 12, 6, 2, 34, tzinfo=datetime.timezone.utc))
            choose_timetable_station('서대전')
            page.locator('#station-tt-toggle').click()
            page.locator('[name=dir]').select_option('down')
            page.locator('[name=after]').fill('12:00')
            page.locator('.station-tt-submit').click()
            assert page.locator('tbody tr').count() > 0
            assert page.locator('[data-next-direction=up]').count() == 1
            assert page.locator('[data-next-direction=down]').count() == 1
            up = page.locator('[data-next-direction=up]').bounding_box()
            down = page.locator('[data-next-direction=down]').bounding_box()
            assert up['y'] == down['y'] and up['x'] < down['x']
            assert page.get_by_role('heading', name='다음 열차', exact=True).count() == 1
            page.locator('button[data-next-index]').first.click()
            page.locator('#dialog').wait_for()
            page.keyboard.press('Escape')
            choose_timetable_station('완도')
            assert '첫차 05:59' in page.locator('.station-tt-first-last').inner_text()
            headers = page.locator('.station-tt-table th').all_text_contents()
            assert headers == ['열차번호', '열차종류', '목적지', '도착', '출발', '운행정보']
            assert page.locator('[data-tt-quick]').all_text_contents()[:3] == ['전체', '하행', '상행']
            for direction, included, excluded in [('down', '907', '908'), ('up', '908', '907')]:
                chip = page.locator(f'[data-tt-quick={direction}]')
                chip.click()
                assert chip.get_attribute('aria-pressed') == 'true'
                assert page.locator('.station-tt-search [name=dir]').input_value() == direction
                numbers = page.locator('[data-tt-train]').all_text_contents()
                assert included in numbers and excluded not in numbers
            assert page.locator('[data-tt-quick=ktx]').is_visible()
            assert page.locator('[data-tt-quick=mugunghwa]').is_visible()
            page.locator('[data-tt-quick=all]').click()
            assert page.locator('tr[data-service-status=normal] .station-tt-status').first.inner_text() == '정상'
            page.locator('#station-tt-toggle').click()
            page.locator('.station-tt-now').click()
            assert page.locator('tbody tr').count() > 0
            assert all(max(row[3], row[4]) >= '11:34' for row in page.locator('tbody tr').evaluate_all(
                "rows=>rows.map(row=>Array.from(row.cells,cell=>cell.innerText.replace('–','')))"
            ))

            page.locator('[data-tt-quick=all]').click()
            page.locator('#station-tt-favorite').click()
            page.locator('#station-tt-favorite[aria-pressed=true]').wait_for()
            for width in (320, 390, 480, 1280):
                page.set_viewport_size({'width': width, 'height': 844})
                assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'), width
            page.set_viewport_size({'width': 390, 'height': 844})
            page.evaluate("document.documentElement.dataset.theme='light'")
            page.evaluate("window.scrollTo(0, 0)")
            page.screenshot(path=artifacts / '03-timetable.png')
            page.evaluate("document.documentElement.dataset.theme='dark'")
            page.evaluate('window.RailData.setSimulation(true)')
            choose_timetable_station('서울')
            assert page.locator('tr[data-service-status=delayed] .station-tt-status').first.inner_text() == '지연'
            page.evaluate('window.RailData.setSimulation(false)')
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
            assert extra.evaluate("el => el.nextElementSibling.matches('.station-extra-toggle')")
            assert toggle.evaluate("el => el.parentElement.nextElementSibling.matches('.station-profile-link')")
            toggle.click()
            assert not extra.is_visible() and toggle.get_attribute('aria-expanded') == 'false'
            page.locator('.station-tabs [href="#stations-nearby"]').click()
            page.locator('#station-locate').click()
            assert page.locator('[data-directory-station]').first.inner_text().startswith('서대전')
            page.locator('[data-directory-station]').first.click()
            page.locator('#station-show-map').click()
            page.wait_for_selector('[data-map-station="서대전"]')
            page.evaluate('''() => {
                document.querySelector('[data-map-station="서대전"]')
                    .dispatchEvent(new KeyboardEvent('keydown', {key:'Enter', bubbles:true}));
            }''')
            page.wait_for_url('**/#station-info')
            page.wait_for_selector('#station-open-board')
            page.locator('#station-book').click()
            assert '서대전' in page.locator('[data-station=from]').inner_text()
            page.locator('[data-nav=my]').click()
            page.locator('a[href="#settings"]').click()
            page.locator('a[href="#settings-station-timetable"]').click()
            defaults = page.locator('#settings-station-timetable-form')
            defaults.locator('[name=kind]').select_option('departure')
            defaults.locator('[name=dir]').select_option('down')
            defaults.locator('[name=grade]').select_option('ktx')
            defaults.locator('[name=timeMode]').select_option('fixed')
            defaults.locator('[name=fixedTime]').fill('12:00')
            defaults.locator('[type=submit]').click()
            page.wait_for_url('**/#settings')
            page.reload()
            page.locator('[data-nav=stations]').click()
            page.locator('#station-lookup').fill('서대전')
            page.locator('[data-directory-station="서대전"]').click()
            page.locator('.station-tabs [href="#station-timetable"]').click()
            assert page.locator('[data-tt-quick=down]').get_attribute('aria-pressed') == 'true'
            assert page.locator('.station-tt-search [name=kind]').input_value() == 'departure'
            assert page.locator('[data-tt-quick=ktx]').get_attribute('aria-pressed') == 'true'
            assert page.locator('.station-tt-search [name=dir]').input_value() == 'down'
            assert page.locator('.station-tt-search [name=after]').input_value() == '12:00'
            assert page.locator('.station-tt-departure').count() > 0
            assert all(time >= '12:00' for time in page.locator('.station-tt-departure').all_text_contents())
            page.locator('[data-tt-quick=all]').click()
            assert page.locator('.station-tt-search [name=dir]').input_value() == 'all'
            assert page.locator('.station-tt-search [name=after]').input_value() == ''
            assert not errors, errors
            print('PASS station search, nearby lookup, platform timetable, 320–1280px board and booking link')
            browser.close()
    finally:
        server.terminate()
        server.wait()
