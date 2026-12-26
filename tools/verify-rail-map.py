import subprocess,tempfile,os,datetime
from pathlib import Path
from playwright.sync_api import sync_playwright

root=Path(__file__).resolve().parents[1]
source=Path(os.environ.get('RAIL_SOURCE',str(root.parent/'NIMBYRAILTABLE')))
out=root/'artifacts'/'rail-map';out.mkdir(parents=True,exist_ok=True)
with tempfile.TemporaryDirectory(prefix='rail-map-') as directory:
 os.symlink(root/'dist',directory+'/Railrink');os.symlink(source,directory+'/NIMBYRAILTABLE')
 server=subprocess.Popen(['python3','-m','http.server','4196','--bind','127.0.0.1','--directory',directory],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
 try:
  with sync_playwright() as p:
   browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
   context=browser.new_context(viewport={'width':480,'height':1040},device_scale_factor=3,timezone_id='Asia/Seoul',locale='ko-KR',is_mobile=True,has_touch=True)
   page=context.new_page();errors=[];page.on('pageerror',lambda error:errors.append(str(error)))
   page.clock.install(time=datetime.datetime(2026,11,1,6,17,tzinfo=datetime.timezone.utc))
   page.goto('http://127.0.0.1:4196/Railrink/#home',wait_until='domcontentloaded',timeout=60000)
   page.wait_for_selector('a[href="#rail-map"]',timeout=60000);page.locator('a[href="#rail-map"]').click()
   page.wait_for_selector('#rail-map-canvas .rail-source-track',timeout=60000)
   assert page.locator('#rail-map-canvas .rail-source-track').count()==1
   assert page.locator('.rail-live-source').count()==0
   canvas_locator=page.locator('#rail-map-canvas')
   canvas=canvas_locator.bounding_box();assert canvas['width']>=480 and canvas['height']>=950
   assert not page.locator('.navigation').is_visible();assert page.locator('.rail-live-header').is_visible()
   sheet=page.locator('#rail-train-sheet')
   assert page.locator('#rail-running-list').is_hidden()
   page.locator('[data-sheet-level]').click();assert page.locator('#rail-running-list').is_visible()
   page.locator('[data-sheet-level]').click();assert page.locator('#rail-running-list').is_hidden()
   page.locator('[data-sheet-close]').click();assert sheet.is_hidden()
   page.locator('[data-list-reopen]').click();assert sheet.is_visible()
   page.locator('[data-sheet-close]').click()
   session=context.new_cdp_session(page)
   def touches(kind,positions):
    session.send('Input.dispatchTouchEvent',{'type':kind,'touchPoints':[{'id':i,'x':x,'y':y} for i,(x,y) in enumerate(positions)]})
   touches('touchStart',[(180,380),(300,380)])
   touches('touchMove',[(150,380),(330,380)])
   touches('touchEnd',[])
   page.wait_for_function("Number(document.querySelector('#rail-map-canvas').dataset.zoom)>6.4")
   assert 6.4<float(canvas_locator.get_attribute('data-zoom'))<6.8
   touches('touchStart',[(150,380),(330,380)])
   touches('touchMove',[(180,380),(300,380)])
   touches('touchEnd',[])
   page.wait_for_function("Number(document.querySelector('#rail-map-canvas').dataset.zoom)<6.1")
   assert page.locator('[data-list-reopen]').is_visible()
   page.locator('[data-map-search-toggle]').click();page.locator('#rail-map-search input').fill('2038');page.locator('#rail-map-search button[type="submit"]').click()
   page.wait_for_selector('#rail-map-canvas .rail-selected-path',timeout=60000);page.wait_for_selector('.trainDetails')
   assert '2038' in page.locator('.trainDetails').get_attribute('aria-label');assert page.url.endswith('#rail-map')
   point_count=page.locator('#rail-map-canvas .rail-selected-path').first.get_attribute('d').count('L')+1;assert point_count>10
   assert '시간표 기준 예상 위치' in page.locator('#rail-train-sheet').text_content();assert '선로 연결 확인 불가' not in page.locator('#rail-train-sheet').text_content()
   page.locator('[data-sheet-close]').click();assert page.locator('.trainCard').count()==0
   page.locator('#rail-map-canvas').evaluate("element=>element.dataset.instance='kept'")
   page.locator('[data-map-mode="all"]').click();assert page.locator('#rail-map-canvas').get_attribute('data-instance')=='kept'
   page.locator('[data-map-home]').click()
   page.wait_for_function("document.querySelector('#rail-map-canvas').dataset.zoom==='6.000'")
   page.wait_for_selector('.rail-marker-heading')
   marker=page.locator('#rail-map-canvas .rail-train-marker:has(.rail-marker-heading)').first
   assert marker.count()
   assert marker.locator('.rail-marker-heading').get_attribute('transform').startswith('rotate(')
   zoom=canvas_locator.get_attribute('data-zoom')
   center=canvas_locator.get_attribute('data-center')
   key=marker.get_attribute('data-map-train')
   marker.evaluate("element=>element.dispatchEvent(new MouseEvent('click',{bubbles:true}))")
   page.wait_for_function("key=>[...document.querySelectorAll('.rail-train-marker.selected')].some(marker=>marker.dataset.mapTrain===key)",arg=key)
   assert canvas_locator.get_attribute('data-zoom')==zoom
   assert canvas_locator.get_attribute('data-center')==center
   for train_number in ['2038','8039','1142','1198','701','1062','8022','1241']:
    page.locator('[data-map-search-toggle]').click();page.locator('#rail-map-search input').fill(train_number);page.locator('#rail-map-search button[type="submit"]').click();page.wait_for_function("number=>document.querySelector('.trainDetails')?.getAttribute('aria-label').includes(number)",arg=train_number);assert page.locator('#rail-map-canvas .rail-selected-path').count()>0;assert '선로 연결 확인 불가' not in page.locator('#rail-train-sheet').text_content()
   for number in ['1234','5354','1082','1396','1845','630','1311','1312','4401','4402']:
    page.locator('[data-map-search-toggle]').click()
    page.locator('#rail-map-search input').fill(number)
    page.locator('#rail-map-search button[type="submit"]').click()
    page.wait_for_function("number=>document.querySelector('.trainDetails')?.getAttribute('aria-label').includes(number)",arg=number)
    assert '시간표 기준 예상 위치' in page.locator('#rail-train-sheet').text_content()
    assert '선로 연결 확인 불가' not in page.locator('#rail-train-sheet').text_content()
   def map_search(text):
    page.locator('[data-map-search-toggle]').click()
    page.locator('#rail-map-search input').fill(text)
    page.locator('#rail-map-search [type=submit]').click()
   page.reload()
   page.wait_for_selector('.rail-source-track',timeout=60000)
   def station_centers():
    return page.locator('[data-map-station]').evaluate_all("""nodes=>Object.fromEntries(nodes
     .filter(node=>['목포','남악','일로'].includes(node.dataset.mapStation)).map(node=>{
      const circle=node.querySelector('circle');
      return [node.dataset.mapStation,[circle.getAttribute('cx'),circle.getAttribute('cy')]];
     }))""")
   map_search('남악')
   page.wait_for_function("document.querySelector('#rail-map-canvas').dataset.zoom==='10.000'")
   center=canvas_locator.get_attribute('data-center')
   centers=station_centers()
   assert set(centers)=={'목포','남악','일로'},centers
   map_search('1921')
   page.wait_for_function("document.querySelector('.trainDetails')?.getAttribute('aria-label').includes('1921')")
   map_search('남악')
   page.wait_for_function("document.querySelector('#rail-map-canvas').dataset.zoom==='10.000'")
   page.wait_for_function("center=>document.querySelector('#rail-map-canvas').dataset.center===center",arg=center)
   assert set(station_centers())==set(centers)
   for name in centers:
    assert page.locator(f'[data-map-station="{name}"]').count()==1
    assert page.locator(f'[data-map-station="{name}"].rail-route-stop').count()==1
   page.screenshot(path=str(out/'04-mokpo-stops.png'))
   for number,station,artifact in [('481','서대전','05-sejong-approach.png'),('1166','순천','06-suncheon-approach.png')]:
    map_search(number)
    page.wait_for_function("number=>document.querySelector('.trainDetails')?.getAttribute('aria-label').includes(number)",arg=number)
    map_search(station)
    page.locator(f'[data-map-station="{station}"]').wait_for()
    assert page.locator('.rail-selected-path').get_attribute('d') == page.locator('.rail-selected-outline').get_attribute('d')
    page.screenshot(path=str(out/artifact))
   page.clock.set_system_time(datetime.datetime(2026,11,3,10,22,tzinfo=datetime.timezone.utc))
   map_search('1166')
   map_search('순천')
   page.locator('.rail-train-marker.selected').wait_for()
   assert '구례까지' in page.locator('.trainProgress').inner_text()
   before=page.locator('.rail-train-marker.selected').get_attribute('transform')
   page.clock.fast_forward(30000)
   page.wait_for_function("before=>document.querySelector('.rail-train-marker.selected')?.getAttribute('transform')!==before",arg=before)
   assert page.locator('.rail-train-marker.selected').count()==1
   assert page.locator('[data-sheet-action=current]').is_enabled()
   page.screenshot(path=str(out/'07-jeolla-continuous-motion.png'))
   while page.locator('#rail-train-sheet').get_attribute('data-level')!='compact':page.locator('[data-sheet-level]').click()
   page.screenshot(path=str(out/'01-fullscreen-train-map.png'),full_page=False)
   page.locator('.rail-live-header a[href="#settings-map"]').click();page.wait_for_selector('#settings-map-form');page.locator('[name="background"]').uncheck(force=True);page.locator('#settings-map-form [type="submit"]').click()
   page.wait_for_selector('#rail-map-canvas .rail-source-track',timeout=60000);assert page.locator('.rail-map-tiles').is_hidden();assert page.evaluate("JSON.parse(localStorage.getItem('raillink.settings.v1')).map.background")==False
   page.screenshot(path=str(out/'02-fullscreen-map-offline.png'),full_page=False)
   for width in [320,390,480,600,720]:
    page.set_viewport_size({'width':width,'height':1040});assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),width
   desktop=browser.new_context(viewport={'width':1440,'height':900},timezone_id='Asia/Seoul',locale='ko-KR')
   pc=desktop.new_page();pc.on('pageerror',lambda error:errors.append(str(error)))
   pc.goto('http://127.0.0.1:4196/Railrink/#rail-map',wait_until='domcontentloaded',timeout=60000)
   pc.wait_for_selector('.rail-source-track',timeout=60000)
   pc_canvas=pc.locator('#rail-map-canvas')
   pc_panel=pc.locator('#rail-train-sheet').bounding_box()
   assert pc_panel['x']>1000 and pc_panel['width']<360 and pc_panel['y']<120
   pc.mouse.move(690,430);pc.mouse.wheel(0,-120)
   pc.wait_for_function("document.querySelector('#rail-map-canvas').dataset.zoom==='6.500'")
   assert pc_canvas.bounding_box()['width']==1440
   pc.screenshot(path=str(out/'03-desktop-train-map.png'),full_page=False)
   page.close();desktop.close()
   incident=context.new_page();incident.on('pageerror',lambda error:errors.append(str(error)))
   incident.clock.install(time=datetime.datetime(2026,12,5,1,29,55,tzinfo=datetime.timezone.utc))
   incident.goto('http://127.0.0.1:4196/Railrink/#rail-map')
   incident.wait_for_selector('.rail-source-track')
   assert incident.locator('.rail-incident-banner').count()==0
   incident.clock.fast_forward(35000)
   closure=incident.locator('line.rail-incident-closure')
   closure.wait_for()
   assert closure.count()==1
   assert closure.evaluate('line=>getComputedStyle(line).strokeDasharray')=='none'
   assert incident.locator('.rail-incident-banner').count()==0
   assert closure.evaluate("line=>line.nextElementSibling?.classList.contains('rail-station')")
   incident.locator('[data-map-search-toggle]').click()
   incident.locator('#rail-map-search input').fill('1245')
   incident.locator('#rail-map-search [type=submit]').click()
   incident.get_by_text('사고 운휴',exact=True).wait_for()
   assert incident.locator('.rail-train-marker.selected').count()==0
   incident.clock.set_system_time(datetime.datetime(2026,12,5,9,30,tzinfo=datetime.timezone.utc))
   incident.clock.fast_forward(35000)
   incident.locator('line.rail-incident-closure[aria-label*=회인]').wait_for(state='detached')
   assert incident.locator('.rail-incident-banner').count()==0
   incident.get_by_text('사고 운휴',exact=True).wait_for()
   incident.close()
   booking=context.new_page();booking.on('pageerror',lambda error:errors.append(str(error)))
   booking.clock.install(time=datetime.datetime(2026,12,5,1,31,tzinfo=datetime.timezone.utc))
   booking.goto('http://127.0.0.1:4196/Railrink/')
   booking.wait_for_selector('#open-date')
   for field,station in [('from','문의'),('to','상주')]:
    booking.locator('[data-station='+field+']').click()
    booking.locator('#station-query').fill(station)
    booking.locator('[data-st="'+station+'"]').click()
   booking.locator('#search-form [type=submit]').click()
   cancelled=booking.locator('.train-card').filter(has=booking.get_by_role('button',name='ITX-마음 1245 운행 중지'))
   assert cancelled.is_visible()
   assert '사고로 운행 중지' in cancelled.inner_text()
   assert cancelled.locator('[data-action=book]').is_disabled()
   assert booking.locator('.rail-incident-banner').is_visible()
   departure=int(cancelled.get_attribute('data-result-departure'))
   booking.clock.set_system_time(datetime.datetime.fromtimestamp(departure/1000,tz=datetime.timezone.utc))
   booking.clock.fast_forward(61000)
   cancelled.wait_for(state='detached')
   assert booking.url.endswith('#results')
   booking.clock.set_system_time(datetime.datetime(2026,12,5,1,31,tzinfo=datetime.timezone.utc))
   booking.locator('[data-query-open=conditions]').first.click()
   booking.get_by_label('예매 불가능 열차 제외').check()
   booking.locator('#query-options-form [type=submit]').click()
   assert cancelled.count()==0
   booking.locator('[data-query-open=conditions]').first.click()
   assert booking.get_by_label('예매 불가능 열차 제외').is_checked()
   booking.get_by_label('예매 불가능 열차 제외').uncheck()
   booking.locator('#query-options-form [type=submit]').click()
   assert cancelled.is_visible()
   booking.close()
   notices=context.new_page();notices.on('pageerror',lambda error:errors.append(str(error)))
   notices.clock.install(time=datetime.datetime(2026,12,5,9,19,50,tzinfo=datetime.timezone.utc))
   notices.goto('http://127.0.0.1:4196/Railrink/#home',wait_until='domcontentloaded',timeout=60000)
   banner=notices.locator('.rail-incident-banner')
   banner.wait_for(timeout=60000)
   assert '회인–수한' in banner.inner_text()
   notices.clock.run_for(10000)
   assert '회덕–대전' in banner.inner_text()
   notices.get_by_role('button',name='운행 조정 보기').click()
   assert '2026-12-06 11:00' in notices.locator('.rail-incident-details').inner_text()
   notices.clock.set_system_time(datetime.datetime(2026,12,6,2,tzinfo=datetime.timezone.utc))
   notices.clock.fast_forward(15000)
   banner.wait_for(state='detached')
   assert notices.locator('.rail-incident-details').is_hidden()
   assert not errors,errors
   print('PASS: representative trains, restored shared paths including Haengsin–Jugyo, no synthetic links, persistent full-screen map/settings, touch pinch, cursor zoom, marker selection without reframing, dismissible list and desktop layout, zero browser errors.')
   browser.close()
 finally:
  server.terminate();server.wait()
