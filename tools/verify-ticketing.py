import subprocess,tempfile,os,datetime,json,time
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1];source=Path(os.environ.get('RAIL_SOURCE',str(root.parent/'NIMBYRAILTABLE')))
out=root/'artifacts'/'ticketing';out.mkdir(parents=True,exist_ok=True)
with tempfile.TemporaryDirectory(prefix='raillink-ticketing-') as directory:
 os.symlink(root/'dist',directory+'/Railrink');os.symlink(source,directory+'/NIMBYRAILTABLE')
 server=subprocess.Popen(['python','-m','http.server','4186','--bind','127.0.0.1','--directory',directory],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
 try:
  with sync_playwright() as p:
   browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox']);context=browser.new_context(viewport={'width':390,'height':844},timezone_id='Asia/Seoul',locale='ko-KR');page=context.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
   page.clock.install(time=datetime.datetime(2026,10,29,3,tzinfo=datetime.timezone.utc));load_started=time.perf_counter();page.goto('http://127.0.0.1:4186/Railrink/');page.wait_for_selector('#open-date');initial_load_elapsed=time.perf_counter()-load_started
   source_count=page.evaluate('window.RailSourceURLs.length');assert 20<=source_count<=31;assert initial_load_elapsed<3;print(f'LOAD {initial_load_elapsed:.3f}s, {source_count} shared files',flush=True)
   tabs=page.locator('.home-tabs').bounding_box();fields=page.locator('.home-fields').bounding_box();assert fields['y']-tabs['y']-tabs['height']>=15;assert page.locator('[data-route-mode]').count()==0
   page.screenshot(path=str(out/'01-home.png'),full_page=True)
   for field,station in [('from','서울'),('to','부산')]:
    page.locator('[data-station='+field+']').click();page.locator('#station-query').fill(station);page.locator('[data-st="'+station+'"]').click()
   assert page.locator('#search-form [name=includeAdjacent]').count()==0
   page.locator('#open-date').click()
   assert page.locator('#date-form [name=after]').input_value()=='12:00'
   page.get_by_role('button',name='내일',exact=True).click()
   assert page.locator('#date-form [name=after]').input_value()==''
   page.locator('#date-form [type=submit]').click()
   page.locator('#search-form [type=submit]').click()
   page.wait_for_selector('.train-card')
   first_departure=lambda: int(page.locator('.train-card').first.get_attribute('data-result-departure'))
   kst=datetime.timezone(datetime.timedelta(hours=9))
   assert datetime.datetime.fromtimestamp(first_departure()/1000,kst).hour<12
   page.locator('[data-query-open=conditions]').first.click()
   page.locator('#query-options-form [name=includeAdjacent]').check()
   page.locator('#query-options-form [type=submit]').click()
   adjacent=page.locator('.train-card').filter(has=page.locator('.adjacent-badge')).first
   assert adjacent.locator('.card-top .adjacent-badge').inner_text()=='인접역'
   assert adjacent.locator('.journey-line .adjacent-station').count()==1
   assert adjacent.locator('.journey-line .adjacent-station').evaluate('el=>getComputedStyle(el).color')=='rgb(9, 86, 193)'
   adjacent.scroll_into_view_if_needed()
   adjacent.locator('[data-action=book]').click()
   assert page.locator('.booking-option-context .adjacent-badge').inner_text()=='인접역'
   assert page.locator('.booking-option-context .adjacent-station').inner_text()==adjacent.locator('.journey-line .adjacent-station').inner_text()
   assert '실제 승하차' in page.locator('.booking-option-context').inner_text()
   assert '서울 → 부산' not in page.locator('.booking-option-context').inner_text()
   page.locator('#close-dialog').click()
   page.locator('[data-result-date="2026-10-29"]').click()
   assert datetime.datetime.fromtimestamp(first_departure()/1000,kst).hour>=12
   page.locator('[data-query-open=conditions]').first.click()
   page.locator('#query-options-form [name=date]').fill('2026-10-30')
   assert page.locator('#query-options-form [name=after]').input_value()==''
   page.locator('#query-options-form [type=submit]').click()
   assert datetime.datetime.fromtimestamp(first_departure()/1000,kst).hour<12
   page.locator('[data-nav=search]').click()
   page.locator('#open-date').click();page.get_by_role('button',name='내일',exact=True).click();page.locator('[name=after]').fill('10:00');page.locator('#date-form [type=submit]').click();search_started=time.perf_counter();page.locator('#search-form [type=submit]').click();page.wait_for_selector('[data-action=book]:enabled');combined_elapsed=time.perf_counter()-search_started;assert combined_elapsed<3;assert page.locator('[data-query-open=route]').count()==1
   assert page.locator('.direct-group').count()==1 and page.locator('.transfer-group').count()==1;assert page.locator('.direct-group').bounding_box()['y']<page.locator('.transfer-group').bounding_box()['y']
   page.wait_for_function("document.querySelector('.train-card')?.dataset.inventoryTone");assert page.locator('.train-card .inventory-status').first.inner_text() in ['여유','보통','혼잡','입석','매진','판매 전']
   page.evaluate("document.documentElement.dataset.theme='dark'");boxes=page.locator('.train-card').evaluate_all("els=>els.map(e=>{const r=e.getBoundingClientRect();return [r.top,r.bottom]})");assert all(boxes[i][1]<=boxes[i+1][0] for i in range(len(boxes)-1));page.evaluate("document.documentElement.dataset.theme='light'")
   page.screenshot(path=str(out/'02-results.png'),full_page=True)
   page.locator('[data-query-open=conditions]').first.click();page.locator('[name=after]').fill('10:10');page.locator('[data-query-tab=family]').click();assert page.locator('[name=family]').count()==5;page.locator('[data-query-tab=conditions]').click();assert page.locator('[name=after]').input_value()=='10:10';page.screenshot(path=str(out/'09-query-conditions.png'));page.locator('#close-dialog').click();assert page.url.endswith('#results');assert '10:00' in page.locator('.result-context').inner_text()
   def query_choice(tab,field,value):
    page.locator('[data-query-open='+tab+']').first.click();choice=page.locator('[name='+field+'][value='+value+']');box=choice.locator('..').bounding_box();control=choice.bounding_box();assert control['x']>box['x']+box['width']/2 and box['height']<=64;choice.check();page.locator('#query-options-form [type=submit]').click()
   query_choice('family','family','itx');page.wait_for_selector('.train-card');assert all('ITX-새마을' in x or 'ITX-마음' in x for x in page.locator('.train-card .grade-name').all_inner_texts())
   query_choice('family','family','mugunghwa');page.wait_for_selector('.train-card');assert all('KTX' not in x and 'ITX' not in x for x in page.locator('.train-card .grade-name').all_inner_texts())
   query_choice('family','family','all');page.wait_for_selector('[data-action=book]:enabled');page.locator('[data-action=book]:enabled').first.click();page.locator('#booking-facilities').click();page.wait_for_selector('.facility-list');assert '차내 시설' in page.locator('#dialog-title').inner_text();assert page.locator('.stops,.brd-summary,.boarding').count()==0;page.locator('#close-dialog').click()
   page.locator('[data-action=book]:enabled').first.click();page.locator('#booking-operations').click();page.wait_for_selector('.brd-summary');assert page.locator('.facility-list').count()==0;page.locator('#close-dialog').click()
   page.locator('[data-action=book]:enabled').first.click();assert page.locator('[data-booking-class=standing]').count()==1;assert page.locator('#choose-standing').count()==0;assert page.locator('[data-booking-class=mixed]').count()==0
   page.locator('[data-booking-class=standing]').click();assert page.locator('[data-booking-class=standing][aria-pressed=true]').count()==1;assert '조건 보기' not in page.locator('dialog').inner_text();page.locator('[data-booking-class=general]').click();page.locator('#choose-seats').click();page.wait_for_selector('.seat-direction-key');assert '순방향' in page.locator('.seat-direction-key').inner_text() and '역방향' in page.locator('.seat-direction-key').inner_text();assert page.locator('#seat-preference option[value=forward]').count()==1 and page.locator('#seat-preference option[value=reverse]').count()==1;page.locator('.seat-close').click();page.wait_for_selector('[data-action=book]:enabled');page.locator('[data-action=book]:enabled').first.click();page.locator('#quick-book').click()
   def confirm():
    page.wait_for_selector('#passenger-form');assert page.locator('#passenger-form input').count()==0;page.locator('#passenger-form [type=submit]').click();assert '승차권 발매 조건' in page.locator('#confirm-form').inner_text();page.locator('#confirm-form [type=checkbox]').check();page.locator('#confirm-form [type=submit]').click()
   confirm();page.wait_for_url('**/#complete');assert page.evaluate("JSON.parse(localStorage.getItem('raillink.v1')).tickets.every(t=>!('names' in t)&&t.paymentMode==='virtual')")
   page.locator('[data-nav=tickets]').click();page.wait_for_selector('.ticket-group');assert page.locator('.ticket-date-cap').first.evaluate("el=>getComputedStyle(el).backgroundColor!=='rgb(105, 113, 125)'");page.screenshot(path=str(out/'03-ticket-list.png'));page.locator('.ticket-open').first.click();page.wait_for_selector('.mobile-ticket');assert page.locator('.ticket-qr').is_visible();assert page.locator('.ticket-seat-direction').count()==1;assert page.locator('.ticket-seat-direction').inner_text() in ['순방향','역방향'];assert page.locator('.mobile-ticket').evaluate("el=>el.classList.contains('ticket-untraveled')&&getComputedStyle(el.querySelector('header')).backgroundColor!== 'rgb(105, 113, 125)'");assert '시제품' not in page.locator('body').inner_text();assert '가상' not in page.locator('body').inner_text();page.screenshot(path=str(out/'04-ticket.png'));page.locator('#ticket-receipt').click();page.wait_for_selector('#dialog-title');page.get_by_role('heading',name='영수증',exact=True).wait_for();assert page.locator('.summary').is_visible();page.locator('#close-dialog').click()
   # A second booking in the same time range must fail without saving anything.
   page.locator('[data-nav=search]').click();page.locator('#search-form [type=submit]').click();page.wait_for_selector('[data-action=book]:enabled');page.locator('[data-action=book]:enabled').first.click();page.locator('#quick-book').click();confirm();page.wait_for_selector('#message:not([hidden])');assert '겹칩니다' in page.locator('#message').inner_text();assert page.evaluate("JSON.parse(localStorage.getItem('raillink.v1')).tickets.length")==1
   page.evaluate("location.hash='tickets'");page.wait_for_selector('.ticket-group');page.locator('[data-action=cancel]').first.click();page.locator('#confirm-cancel').click();page.locator('[data-ticket-filter=history]').click();assert '환불 완료' in page.locator('#ticket-list').inner_text()
   page.evaluate("document.documentElement.dataset.theme='dark'");page.screenshot(path=str(out/'05-ticket-history-dark.png'));page.locator('.ticket-open').first.click();assert page.locator('.mobile-ticket').evaluate("el=>el.classList.contains('ticket-used')&&getComputedStyle(el.querySelector('header')).backgroundColor==='rgb(105, 113, 125)'");assert page.locator('.ticket-paper .ticket-route b').first.evaluate("el=>getComputedStyle(el).color==='rgb(23, 32, 42)'");page.screenshot(path=str(out/'06-ticket-dark.png'));page.locator('#close-dialog').click();page.evaluate("document.documentElement.dataset.theme='light'")
   # Transfer mode is visible and renders routes in place of direct results.
   page.locator('[data-nav=search]').click();page.locator('#search-form [type=submit]').click();query_choice('route','route','direct');page.wait_for_selector('.train-card');assert page.locator('.result-route-group').count()==0;assert page.locator('.train-card [data-action=train-map]').count()==0;assert page.get_by_text('지도에서 운행 경로 보기',exact=False).count()==0
   transfer_started=time.perf_counter();query_choice('route','route','transfer');page.wait_for_selector('.transfer-card');transfer_elapsed=time.perf_counter()-transfer_started;assert transfer_elapsed<3;assert page.locator('.train-card').count()==0;assert page.locator('.result-route-group').count()==0
   duration_started=time.perf_counter();page.locator('#sort').select_option('duration');duration_elapsed=time.perf_counter()-duration_started;fare_started=time.perf_counter();page.locator('#sort').select_option('fare');fare_elapsed=time.perf_counter()-fare_started;assert duration_elapsed<3 and fare_elapsed<3
   page.locator('[data-query-open=conditions]').first.click();page.locator('[name=minWait]').fill('10');page.locator('[name=maxWait]').fill('60');page.locator('#query-options-form [type=submit]').click();page.wait_for_selector('.transfer-card');page.screenshot(path=str(out/'07-transfer-results.png'),full_page=True)
   page.locator('[data-action=transfer-route]').first.click();page.wait_for_selector('.route-detail-summary');assert page.locator('.route-leg').count()==2;page.screenshot(path=str(out/'08-transfer-detail.png'),full_page=True);page.locator('[data-action=transfer-detail]').first.click();page.wait_for_selector('.facility-list');page.locator('#close-dialog').click();page.locator('[data-action=book-transfer]').click();page.locator('#quick-book').click();confirm();page.wait_for_url('**/#complete');assert page.evaluate("JSON.parse(localStorage.getItem('raillink.v1')).tickets.filter(t=>t.status==='active').length")==2
   # Grade card -> service card -> the existing booking results, separated by direction.
   page.locator('[data-nav=travel]').click();page.wait_for_selector('[data-action=tour-grade][data-value=남도해양]');assert page.locator('[data-action=tour-grade]').count()>=2;assert page.locator('details.tour-grade').count()==0
   page.locator('[data-action=tour-grade][data-value=남도해양]').click();page.wait_for_url('**/#tour-routes');page.wait_for_selector('[data-action=tour-system]');assert page.locator('[data-action=tour-system]').count()==2;page.locator('#tour-date').fill('2026-10-30');page.screenshot(path=str(out/'10-tourism-systems.png'))
   page.locator('[data-action=tour-system]').filter(has_text='고현').click();page.wait_for_url('**/#results');page.wait_for_selector('.train-card');assert page.locator('[data-nav=search][aria-current]').count()==1;assert page.locator('.train-card').count()==7;assert all('남도해양' in name for name in page.locator('.train-card .grade-name').all_inner_texts());assert '목포 → 고현' in page.locator('.result-context').inner_text();page.screenshot(path=str(out/'11-tourism-results.png'),full_page=True)
   page.locator('[data-tour-direction=up]').click();assert page.locator('.train-card').count()==7;assert '고현 → 목포' in page.locator('.result-context').inner_text();assert all(int(no)%2==0 for no in page.locator('.train-card .train-no').all_inner_texts())
   page.locator('[data-action=tour-back]').click();page.wait_for_selector('[data-action=tour-system]');page.locator('[data-nav=home]').click();page.locator('[data-home-tab=tour]').click();page.wait_for_selector('[data-action=tour-grade][data-value=국악와인]');page.locator('[data-action=tour-grade][data-value=국악와인]').click();page.wait_for_url('**/#tour-routes');page.wait_for_selector('[data-action=tour-system]');assert page.locator('[data-action=tour-system]').count()>=1
   # PWA assets, install UI, update notification, standalone layout and offline tickets.
   manifest=page.evaluate("async()=>await(await fetch('./manifest.webmanifest')).json()");assert manifest['display']=='standalone';assert any(i['purpose']=='maskable' for i in manifest['icons'])
   for i in manifest['icons']:assert page.request.get('http://127.0.0.1:4186/Railrink/'+i['src'].removeprefix('./')).status==200
   page.locator('[data-nav=my]').click();page.locator('#install-app').click();page.wait_for_selector('dialog[open]');assert '설치' in page.locator('dialog').inner_text();page.locator('#close-dialog').click();page.locator('a[href="#settings"]').click();page.locator('a[href="#settings-appearance"]').click();page.locator('[name=theme]').select_option('dark');page.locator('#settings-appearance-form [type=submit]').click();page.locator('[data-nav=tickets]').click();page.locator('.ticket-open').first.click()
   for width in [320,390,768,1280]:
    page.set_viewport_size({'width':width,'height':844});assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),width
   page.evaluate("""async()=>{const r=await navigator.serviceWorker.ready;const channel=new MessageChannel();const done=new Promise(resolve=>channel.port1.onmessage=resolve);r.active.postMessage({type:'cache-sources',urls:[...document.querySelectorAll('script[src],link[rel=stylesheet]')].map(e=>e.src||e.href).concat(RailSourceURLs,location.origin+'/NIMBYRAILTABLE/index.html')},[channel.port2]);await done;}""")
   context.set_offline(True);page.reload();page.wait_for_selector('.ticket-group');page.locator('.ticket-open').first.click();page.wait_for_selector('.ticket-qr');page.locator('#close-dialog').click();page.locator('[data-nav=search]').click()
   for field,station in [('from','서울'),('to','부산')]:
    page.locator('[data-station='+field+']').click();page.locator('#station-query').fill(station);page.locator('[data-st="'+station+'"]').click()
   page.locator('#search-form [type=submit]').click();page.get_by_role('heading',name='오프라인에서는 새 열차를 조회할 수 없습니다').wait_for()
   assert not errors,errors
   print(f'PASS: initial data load {initial_load_elapsed:.3f}s, combined {combined_elapsed:.3f}s, transfer-only {transfer_elapsed:.3f}s, duration sort {duration_elapsed:.3f}s, fare sort {fare_elapsed:.3f}s; separator-only combined groups, no group card for individual modes and zero browser errors.')
   browser.close()
 finally:server.terminate();server.wait()
