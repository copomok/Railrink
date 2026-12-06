import {matchesStation} from './journey.js';
import {closestStations} from './station-picker.js';
import {trainRunQuery} from './rail-map.js';
import {operationSnapshot} from './operations.js';
import {clockAt,midnight,minuteOf,railServiceDate,serviceTimeline} from './railway-time.js';

const glyphs={
 search:'<circle cx="11" cy="11" r="7"/><path d="m16 16 5 5"/>',
 near:'<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2"/><path d="M12 1v3m0 16v3M1 12h3m16 0h3"/>',
 detail:'<path d="M5 21h14M7 21V8l5-4 5 4v13M10 11h4m-4 4h4"/>',
 clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v6l4 2"/>',
 map:'<path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3V6Zm6-3v15m6-12v15"/>',
 train:'<rect x="5" y="3" width="14" height="16" rx="4"/><path d="M8 7h8v5H8zM8 16h.01M16 16h.01M8 19l-2 2m10-2 2 2"/>'
};
const glyph=name=>`<svg viewBox="0 0 24 24" aria-hidden="true">${glyphs[name]}</svg>`;
const tabs=[['stations','search','역 검색'],['stations-nearby','near','가까운 역'],['station-info','detail','역 상세'],['station-timetable','clock','역 시간표']];
const gradeOrder=['KTX','SRT','KTX-산천','KTX-이음','ITX-청춘','ITX-새마을','ITX-마음','무궁화호'];
const gradeColors={'KTX':'#3b82f6','KTX-산천':'#3b82f6','KTX-이음':'#3b82f6','SRT':'#a855f7','ITX-청춘':'#22c55e','ITX-새마을':'#ef4444','무궁화호':'#f97316'};
const gradeColor=(model,grade)=>gradeColors[grade]||model.data.colors?.[grade]||'#f97316';
const direction=train=>train.dir==='down'?'하행↓':train.dir==='up'?'상행↑':'';

export const isStationRoute=route=>tabs.some(([id])=>id===route);
const minute=60000;
const empty=message=>'<p class="station-empty">'+message+'</p>';
const distanceLabel=km=>km<1?Math.round(km*1000)+'m':km.toFixed(km<10?1:0)+'km';

export function stationEntries(model,name,now,includePass=false){
 const serviceDate=railServiceDate(now);
 return model.trains.flatMap(train=>{
  const timeline=includePass?serviceTimeline(train.stops):model.timetable(train).timeline;
  const first=timeline.find(stop=>stop.arrival!==null||stop.departure!==null);
  const last=timeline.findLast(stop=>stop.arrival!==null||stop.departure!==null);
  if(!first||!timeline.some(stop=>stop.departure!==null))return [];
  return timeline.flatMap(stop=>{
   if(stop.s!==name||(includePass&&!stop.arr&&!stop.dep))return [];
   const base=midnight(serviceDate);
   const eventTime=value=>value===null?null:base+(value<240?value+1440:value)*minute;
   return [{
    train,stop,origin:first.s,destination:last.s,serviceDate,
    pass:includePass&&stop!==first&&stop!==last&&(stop.arrival===null||stop.departure===null||Boolean(model.data.isPass?.(train,name))),
    terminus:stop===last,
    cancelled:Boolean(model.data.incident?.isCancelled(train,serviceDate,now)),
    platform:model.data.platform?.(train.no,name)??null,
    arrivalAt:stop===first?null:eventTime(stop.arrival),
    departureAt:stop===last?null:eventTime(stop.departure)
   }];
  });
 });
}

export function boardEntries(rows,kind,now,estimate=()=>0){
 const field=kind==='arrival'?'arrivalAt':'departureAt';
 const currentMinute=Math.floor(+now/minute)*minute;
 return rows.flatMap(row=>{
  const time=row[field];
  if(time===null)return [];
  const delay=row.cancelled?0:Math.max(0,estimate(row,kind));
  const expected=time+delay*minute;
  return expected>=currentMinute-2*minute?[{row,time,delay,expected}]:[];
 }).sort((a,b)=>a.expected-b.expected).slice(0,12);
}

function openBoard({model,station,showDialog,dialog,esc}){
 let kind='departure';
 showDialog(`🚉 ${esc(station.name)}역`,`<div class="si-board-tabs"><button class="si-board-tab" data-board-kind="departure">▶ 출발</button><button class="si-board-tab" data-board-kind="arrival">▼ 도착</button></div><div id="station-board-display"></div>`);
 dialog.classList.add('si-board-popup');
 const header=dialog.querySelector('.dialog-head');
 header.className='si-board-popup-head';
 const close=dialog.querySelector('#close-dialog');
 close.className='si-board-close';
 close.textContent='✕';
 const dismiss=event=>{if(event.target===dialog)dialog.close();};
 dialog.addEventListener('click',dismiss);
 const draw=()=>{
  const now=new Date(),arrival=kind==='arrival';
  const rows=stationEntries(model,station.name,now);
  const entries=boardEntries(rows,kind,now,(row,type)=>{
   if(now.getTimezoneOffset()!==-540||!model.data.delayState)return 0;
   const query=trainRunQuery(model,row.train,row.serviceDate);
   if(!query)return 0;
   try {
    const stop=operationSnapshot(model,row.train,query,now).nodes.find(node=>node.s===row.stop.s&&(type==='arrival'?node.arrival===row.stop.arrival:node.departure===row.stop.departure));
    return (type==='arrival'?stop?.arrivalDelay:stop?.delay)||0;
   } catch {return 0;}
  });
  dialog.querySelectorAll('[data-board-kind]').forEach(button=>{
   const active=button.dataset.boardKind===kind;
   button.classList.toggle('on',active);
   button.setAttribute('aria-pressed',String(active));
  });
  const label=arrival?'도착':'출발';
  const headings=`<div class="stn-board-cols" role="row"><span role="columnheader">시각</span><span role="columnheader">${arrival?'출발지':'방면'} · 열차</span><span role="columnheader">홈</span><span role="columnheader">안내</span></div>`;
  const timeNow=Math.floor(+now/minute)*minute;
  function displayRow({row,time,delay,expected},tomorrow=false){
   const remaining=(expected-timeNow)/minute;
   const status=tomorrow?'내일':row.cancelled?'운행 중지':delay?`${delay}분 지연`:remaining<=0?label:remaining<=5?`${remaining}분 후`:'정시';
   const statusClass=tomorrow?'sched':row.cancelled||delay?'delay':remaining<=0?'board':remaining<=5?'soon':'sched';
   const destination=arrival?(row.departureAt===null?'당역종착':esc(row.origin)+' 발'):esc(row.destination)+'행';
   const forecast=model.data.forecast?.(row.train.line,row.train.grade);
   const timeLabel=delay?`<i>${clockAt(time)}</i><i>${clockAt(expected)}</i>`:clockAt(time);
   return `<div class="stn-board-row" role="row" data-cancelled="${row.cancelled&&!tomorrow}"><span role="cell" class="sb-time${delay?' delayed':''}">${timeLabel}</span><span role="cell" class="sb-info"><span class="sb-dest">${destination}</span>
    <span class="sb-train">${esc(row.train.grade)} ${esc(row.train.no)}${forecast?` <span class="sb-risk" style="background:${esc(forecast.color)}" title="지연 위험 ${esc(forecast.label)}"></span>`:''}</span></span>
    <span role="cell" class="sb-plat${row.platform==null?' none':''}">${esc(row.platform??'–')}</span><span role="cell" class="sb-status sb-st-${statusClass}">${status}</span></div>`;
  }
  let body=headings+entries.map(entry=>displayRow(entry)).join('');
  if(!entries.length){
   const tomorrow=new Date(midnight(railServiceDate(now))+28*60*minute);
   const next=boardEntries(stationEntries(model,station.name,tomorrow),kind,tomorrow);
   body=next.length?`<div class="stn-board-ended"><div class="sbe-flip sbe-a"><div class="sbe-moon">🌙</div><div class="sbe-msg">금일 ${label} 운행 종료</div><div class="sbe-sub">내일 첫 ${label} <b>${clockAt(next[0].time)}</b></div></div><div class="sbe-flip sbe-b"><div class="sbe-next-head">🚆 내일 운행 예정</div>${headings}${next.map(entry=>displayRow(entry,true)).join('')}</div></div>`:
    headings+`<div class="stn-board-empty">현재 ${label} 예정 열차 없음</div>`;
  }
  dialog.querySelector('#station-board-display').innerHTML=`<div class="stn-board"><header class="stn-board-head"><strong class="stn-board-title">${arrival?'▼ 도착 안내 · ARRIVALS':'▶ 출발 안내 · DEPARTURES'}</strong><time class="stn-board-clock">${clockAt(now)}</time></header><div role="table" aria-label="${label} 열차">${body}</div></div>`;
 };
 dialog.querySelectorAll('[data-board-kind]').forEach(button=>button.onclick=()=>{kind=button.dataset.boardKind;draw();});
 draw();
 const timer=setInterval(draw,15000);
 dialog.addEventListener('close',()=>{clearInterval(timer);dialog.classList.remove('si-board-popup');dialog.removeEventListener('click',dismiss);},{once:true});
}

// Same address lookup as the NIMBY Rail station card. Only station coordinates are used.
const stationAddresses=new Map();
function fillStationAddress(element,coordinate){
 const {lat,lon}=coordinate;
 const key=`${lat},${lon}`;
 const params=new URLSearchParams({format:'json',lat,lon,'accept-language':'ko',zoom:'16',addressdetails:'1'});
 if(!stationAddresses.has(key)){
  const address=fetch('https://nominatim.openstreetmap.org/reverse?'+params,{headers:{Accept:'application/json'}})
   .then(response=>response.ok?response.json():null)
   .then(result=>{
    const a=result?.address;
    if(!a)return '';
    const parts=[a.state||a.province,a.city||a.county||a.town||a.village,a.borough||a.city_district,a.suburb||a.neighbourhood||a.quarter,a.road];
    return [...new Set(parts.filter(Boolean))].slice(0,4).join(' ');
   }).catch(()=> '');
  stationAddresses.set(key,address);
 }
 stationAddresses.get(key).then(address=>{
  if(element.isConnected&&address)element.textContent='📍 '+address;
 });
}

export function mountStationPage({host,route,model,station,records,onStation,onMap,onBook,onTrain,showDialog,dialog,esc}){
 const current=host.ownerDocument;
 const find=id=>current.getElementById(id);
 host.innerHTML=`<section class="stations-page"><nav class="station-tabs" aria-label="역 메뉴">${tabs.map(([id,symbol,label])=>`<a href="#${id}" ${id===route?'aria-current="page"':''}>${glyph(symbol)}${label}</a>`).join('')}</nav><div id="station-content"></div></section>`;
 const content=find('station-content');
 const list=(items)=>items.map(({name,distance})=>`<button type="button" class="station-directory-row" data-directory-station="${esc(name)}"><strong>${esc(name)}</strong><span>${distance==null?'':distanceLabel(distance)} <span aria-hidden="true">›</span></span></button>`).join('');
 const bindDirectory=container=>container.onclick=event=>{
  const button=event.target.closest('[data-directory-station]');
  if(button)onStation(button.dataset.directoryStation);
 };
 if(route==='stations'){
  content.innerHTML='<h2>역 검색</h2><label class="station-lookup"><span class="station-visually-hidden">역 이름 또는 초성</span><input type="search" id="station-lookup" placeholder="역 이름 또는 초성으로 검색"></label><p id="station-directory-count" role="status"></p><div id="station-directory"></div>';
  const input=find('station-lookup'),directory=find('station-directory');
  input.oninput=()=>{
   const term=input.value.trim().replace(/역$/, '')||input.value.trim();
   const matches=term?records.filter(record=>matchesStation(record.name,term)):records;
   directory.innerHTML=list(matches)||empty('일치하는 역이 없습니다.');
   find('station-directory-count').textContent=`${matches.length}개 역`;
  };
  bindDirectory(directory);
  input.oninput();
  return;
 }
 if(route==='stations-nearby'){
  content.innerHTML='<h2>가까운 역</h2><button type="button" id="station-locate" class="station-main-action">⌾ 내 위치로 가까운 역 찾기</button><p id="station-location-status" role="status"></p><div id="station-directory"></div>';
  const button=find('station-locate'),status=find('station-location-status'),directory=find('station-directory');
  bindDirectory(directory);
  button.onclick=()=>{
   if(!navigator.geolocation){status.textContent='이 브라우저에서는 위치를 확인할 수 없습니다.';return;}
   button.disabled=true;directory.innerHTML='';status.textContent='현재 위치를 확인하고 있습니다.';
   navigator.geolocation.getCurrentPosition(({coords})=>{
    const nearby=closestStations(records,coords,12);
    directory.innerHTML=list(nearby)||empty('좌표가 등록된 역이 없습니다.');
    status.textContent=nearby.length?'현재 위치부터 직선거리가 가까운 순서입니다.':'';
    button.disabled=false;
   },()=>{status.textContent='위치를 확인할 수 없습니다. 브라우저의 위치 권한을 확인해 주세요.';button.disabled=false;},{timeout:7000,maximumAge:60000});
  };
  return;
 }
 if(route==='station-timetable'){mountTimetable({content,model,station,records,onTrain,esc});return;}
 if(!station){content.innerHTML=empty('역 검색에서 역을 선택해 주세요.');return;}
 const now=new Date(),rows=stationEntries(model,station.name,now);
 const platforms=[...new Set(rows.map(row=>row.platform).filter(platform=>platform!==null))].sort((a,b)=>String(a).localeCompare(String(b),'ko',{numeric:true}));
 const grades=[...new Set(rows.map(row=>row.train.grade))];
 const rank=grade=>gradeOrder.includes(grade)?gradeOrder.indexOf(grade):gradeOrder.length;
 grades.sort((a,b)=>rank(a)-rank(b));
 const metadata=model.data.stationDB?.[station.name]||model.data.stationDB?.[station.name+'역'];
 const title=esc(station.name);
 content.innerHTML=`
  <div class="station-selection"><a href="#stations" aria-label="${esc(station.name)} · 역 변경">${esc(station.name)}</a></div>
  <article class="station-profile">
   <header class="station-profile-head">
    <div class="station-profile-title"><h2>${title}</h2><small>${platforms.length?`${platforms.length}개 홈<br>`:''}${rows.length}편 경유</small></div>
    ${station.coordinate?`<p id="station-address">📍 ${esc(metadata?.addr||station.coordinate.lon.toFixed(4)+'°E, '+station.coordinate.lat.toFixed(4)+'°N')}</p>`:''}
    ${grades.length?`<div class="station-grade-list">${grades.map(grade=>`<span style="--station-grade:${esc(gradeColor(model,grade))}">${esc(grade)}</span>`).join('')}</div>`:''}
   </header>
   ${rows.length?`<div class="station-board-action"><button type="button" class="si-board-btn" id="station-open-board">🚉 출발 안내 전광판 열기</button></div>
   ${platforms.length?`<div class="station-platforms" role="group" aria-label="승강장 선택"><b>🚉 홈 선택</b><div class="station-platform-scroll"><div>${platforms.map(platform=>`<button type="button" data-platform="${esc(platform)}">${esc(platform)}</button>`).join('')}</div></div></div>`:''}
   <div class="station-profile-content">
    <div class="station-schedule-head"><h3 id="station-schedule-title"></h3><button type="button" id="station-upcoming" aria-pressed="true">이후 열차만</button><button type="button" id="station-no-terminal" aria-pressed="false">당역종착 제외</button></div>
    <div id="station-platform-direction"></div>
    <div id="station-schedule-list"></div>
    <a class="station-profile-link" href="#station-timetable">전체 시간표 보기 →</a>
   </div>`:`<div class="station-profile-content">${empty('이 역에 등록된 열차 시간표가 없습니다.')}</div>`}
   <div class="si-network-map-action">${station.coordinate?`<button type="button" id="station-show-map">${glyph('map')}<span><strong>역 주변 지도 보기</strong><small>${esc(station.name)}역 주변의 실제 지도를 확인합니다</small></span><i aria-hidden="true">›</i></button>`:''}
   ${rows.length?`<button type="button" id="station-book">${glyph('train')}<span><strong>이 역 출발 열차 조회</strong><small>${esc(station.name)}역을 출발역으로 선택합니다</small></span><i aria-hidden="true">›</i></button>`:''}</div>
  </article>`;
 if(!metadata?.addr&&find('station-address'))fillStationAddress(find('station-address'),station.coordinate);
 if(find('station-show-map'))find('station-show-map').onclick=()=>onMap(station);
 if(find('station-book'))find('station-book').onclick=()=>onBook(station);
 if(!rows.length)return;
 find('station-open-board').onclick=()=>openBoard({model,station,showDialog,dialog,esc});
 let selected=String(platforms[0]??'all');
 const controls=[...content.querySelectorAll('[data-platform]')],schedule=find('station-schedule-list');
 const routeGuide=find('station-platform-direction');
 const draw=()=>{
  for(const button of controls)button.setAttribute('aria-pressed',String(button.dataset.platform===selected));
  const platformRows=rows.filter(row=>selected==='all'||String(row.platform)===selected);
  const directions=new Set(platformRows.map(row=>direction(row.train)).filter(Boolean));
  const dir=directions.size===1?[...directions][0]:'';
  find('station-schedule-title').textContent='🚆 '+(selected==='all'?'역 시간표':`${selected}번 홈${dir?' ('+dir+')':''} 시간표`);
  const upcoming=find('station-upcoming').getAttribute('aria-pressed')==='true';
  const cutoff=upcoming?Math.floor(Date.now()/minute)*minute:-Infinity;
  const noTerminal=find('station-no-terminal').getAttribute('aria-pressed')==='true';
  const selectedRows=platformRows.map(row=>({row,index:rows.indexOf(row),time:row.departureAt??row.arrivalAt}))
   .filter(({row,time})=>time!==null&&time>=cutoff&&(!noTerminal||row.departureAt!==null))
   .sort((a,b)=>a.time-b.time);
  const destinations=[...new Set(selectedRows.filter(({row})=>row.departureAt!==null).map(({row})=>row.destination))].slice(0,3);
  const neighbors={previous:new Set(),next:new Set()};
  for(const row of platformRows){
   const timeline=model.timetable(row.train).timeline;
   const stops=timeline.filter(stop=>stop.arrival!==null||stop.departure!==null);
   const index=stops.indexOf(row.stop);
   if(index<0)continue;
   if(stops[index-1])neighbors.previous.add(stops[index-1].s);
   if(stops[index+1])neighbors.next.add(stops[index+1].s);
  }
  const nearest=names=>station.coordinate?closestStations(records.filter(record=>names.has(record.name)),station.coordinate,1)[0]?.name:[...names][0];
  const previous=nearest(neighbors.previous),next=nearest(neighbors.next);
  routeGuide.innerHTML=selected==='all'?'':`
   ${destinations.length?`<p class="station-direction-label">📍 ${destinations.map(esc).join(' • ')} 방면</p>`:''}
   ${previous||next?`<div class="station-adjacent-nav">${previous?`<button type="button" data-adjacent-station="${esc(previous)}">← ${esc(previous)}</button>`:''}${next?`<button type="button" data-adjacent-station="${esc(next)}">${esc(next)} →</button>`:''}</div>`:''}`;
  const rowView=({row,index,time})=>`<button type="button" class="station-schedule-row" data-schedule-train="${index}" data-cancelled="${row.cancelled}"><time>${clockAt(time)}</time><span><b style="--station-grade:${esc(gradeColor(model,row.train.grade))}">${esc(row.train.grade)}</b><small>${esc(row.train.no)}</small></span><strong class="${row.departureAt===null?'station-terminal':''}">${row.departureAt===null?'당역종착':esc(row.destination)+'행'}</strong><small class="${row.train.dir==='up'?'station-upbound':'station-downbound'}">${row.cancelled?'운행 중지':direction(row.train)}</small></button>`;
  schedule.innerHTML=selectedRows.slice(0,20).map(rowView).join('')||empty(upcoming&&platformRows.length?'현재 이후 운행 열차 없음':'운행 열차 없음');
  if(selectedRows.length>20){
   schedule.insertAdjacentHTML('beforeend',`<button type="button" class="station-extra-toggle" aria-expanded="false" aria-controls="station-extra-rows">+${selectedRows.length-20}편 더 보기 ▼</button><div id="station-extra-rows" hidden>${selectedRows.slice(20).map(rowView).join('')}</div>`);
   const extra=find('station-extra-rows'),toggle=schedule.querySelector('.station-extra-toggle');
   toggle.onclick=()=>{
    extra.hidden=!extra.hidden;
    toggle.setAttribute('aria-expanded',String(!extra.hidden));
    toggle.textContent=extra.hidden?`+${selectedRows.length-20}편 더 보기 ▼`:'접기 ▲';
   };
  }
 };
 controls.forEach(button=>button.onclick=()=>{selected=button.dataset.platform;draw();});
 for(const id of ['station-upcoming','station-no-terminal']){
  const button=find(id);
  button.onclick=()=>{button.setAttribute('aria-pressed',String(button.getAttribute('aria-pressed')!=='true'));draw();};
 }
 routeGuide.onclick=event=>{
  const button=event.target.closest('[data-adjacent-station]');
  if(button)onStation(button.dataset.adjacentStation);
 };
 schedule.onclick=event=>{
  const button=event.target.closest('[data-schedule-train]');
  if(button)onTrain(rows[+button.dataset.scheduleTrain]);
 };
 draw();
}

// The dedicated timetable follows NIMBY Rail's searchByStation table and filters.
function mountTimetable({content,model,station,records,onTrain,esc}){
 const filters=[
  ['dir','방향',[['all','전체'],['down','하행'],['up','상행']]],
  ['pass','통과 열차',[['all','포함'],['stop','정차만']]],
  ['grade','등급',[['all','전체'],...['KTX','SRT','ITX-새마을','ITX-청춘','무궁화호','남도해양','국악와인'].map(value=>[value,value])]],
  ['line','노선',[['all','전체'],...['경부선','경부고속선','호남선','전라선','경전선','중앙선','동해선','강릉선','중부내륙선'].map(value=>[value,value])]],
  ['terminal','당역 종착',[['all','포함'],['exclude','제외']]],
  ['night','심야 열차',[['all','전체'],['only','심야만'],['highlight','하이라이트']]]
 ];
 content.innerHTML=`<form class="station-tt-search">
  <div class="station-tt-fields"><label>역 이름<input name="station" type="search" list="station-tt-options" placeholder="역명 입력 (예: 대전)" value="${esc(station?.name||'')}" required></label>
   <datalist id="station-tt-options">${records.map(({name})=>`<option value="${esc(name)}"></option>`).join('')}</datalist>
   <button class="station-tt-submit" type="submit">조회</button><button type="button" id="station-tt-favorite" hidden>즐겨찾기</button><button type="button" id="station-tt-toggle" aria-expanded="false" aria-controls="station-tt-filters">필터 ▾</button>
   <button type="button" id="station-tt-next" hidden>⏩ 다음 열차</button>
  </div>
  <div class="station-tt-filters" id="station-tt-filters" hidden>
   ${filters.map(([key,label,choices])=>`<label>${label}<select name="${key}">${choices.map(([value,title])=>`<option value="${value}">${title}</option>`).join('')}</select></label>`).join('')}
   <label>시간 이후<input name="after" placeholder="예: 9:00" inputmode="numeric" pattern="[0-9]{1,2}:[0-5][0-9]"></label>
  </div>
 <p id="station-tt-feedback" role="status" hidden></p></form><section id="station-tt-results" aria-label="역 시간표 결과"></section>`;
 const form=content.querySelector('form'),filterPanel=form.querySelector('#station-tt-filters');
 const filterToggle=form.querySelector('#station-tt-toggle'),nextButton=form.querySelector('#station-tt-next');
 const results=content.querySelector('#station-tt-results');
 const favorite=form.querySelector('#station-tt-favorite'),feedback=form.querySelector('#station-tt-feedback');
 const names=new Set(records.map(record=>record.name));
 filterToggle.onclick=()=>{
  filterPanel.hidden=!filterPanel.hidden;
  filterToggle.setAttribute('aria-expanded',String(!filterPanel.hidden));
  filterToggle.textContent=filterPanel.hidden?'필터 ▾':'필터 ▴';
 };
 function search(){
  const query=Object.fromEntries(new FormData(form));
  const typed=query.station.trim();
  const name=names.has(typed)?typed:typed.replace(/역$/,'');
  const after=minuteOf(query.after),now=new Date();
  nextButton.hidden=favorite.hidden=feedback.hidden=true;
  if(!names.has(name)){results.innerHTML=empty('일치하는 역이 없습니다. 역 이름을 확인해 주세요.');return;}
  const updateFavorite=()=>{
   const saved=(model.read().favoriteStations||[]).includes(name);
   favorite.hidden=!model.stations.includes(name);
   favorite.setAttribute('aria-pressed',String(saved));
   favorite.textContent=saved?'★ 즐겨찾기':'즐겨찾기';
  };
  updateFavorite();
  favorite.onclick=async()=>{
   favorite.disabled=true;
   try {
    const state=model.read(),saved=state.favoriteStations||[];
    state.favoriteStations=saved.includes(name)?saved.filter(item=>item!==name):[...saved,name];
    await model.save(state);
    updateFavorite();
   } catch {
    feedback.hidden=false;
    feedback.textContent='즐겨찾기를 저장하지 못했습니다.';
   } finally {favorite.disabled=false;}
  };
  const rows=stationEntries(model,name,now,true).flatMap(row=>{
   const {train,departureAt,arrivalAt,pass,terminus}=row;
   const time=departureAt??arrivalAt;
   const minutes=time===null?null:minuteOf(clockAt(time));
   const night=minutes!==null&&(minutes>=1320||minutes<240);
   if(query.dir!=='all'&&train.dir!==query.dir||
    query.pass==='stop'&&pass||
    !model.data.gradeMatch(train.grade,query.grade)||
    query.line!=='all'&&!String(train.line).includes(query.line)||
    query.terminal==='exclude'&&terminus||
    query.night==='only'&&!night||
    after!==null&&minutes!==null&&minutes<after)return [];
   return [{row,time,minutes,night}];
  }).sort((a,b)=>(a.minutes??9999)-(b.minutes??9999));
  const heading=`<header class="station-tt-heading"><h2>🏢 ${esc(name)} 시간표${after!==null?' · '+esc(query.after)+' 이후':''}</h2><span>${rows.length}편</span></header>`;
  const timeCell=(value,type)=>value===null?'<span class="station-tt-no-time">-</span>':`<time class="station-tt-${type}">${clockAt(value)}</time>`;
  results.innerHTML=heading+(rows.length?`<div class="station-tt-table"><table aria-label="${esc(name)} 시간표">
   <thead><tr>${['열차','등급','노선','방향','행선지','도착','출발'].map(label=>`<th scope="col">${label}</th>`).join('')}</tr></thead>
   <tbody>${rows.map(({row,night},index)=>`<tr data-cancelled="${row.cancelled}" data-pass="${row.pass}" data-night="${night&&query.night==='highlight'}">
    <td><button type="button" data-tt-train="${index}" style="--station-grade:${esc(gradeColor(model,row.train.grade))}" aria-label="${esc(row.train.grade)} ${esc(row.train.no)} 운행 정보">${esc(row.train.no)}</button></td>
    <td><span class="station-tt-grade" style="--station-grade:${esc(gradeColor(model,row.train.grade))}">${esc(model.data.grades[row.train.grade]||row.train.grade)}</span></td>
    <td><span class="station-tt-line">${esc(row.train.line)}</span></td><td>${direction(row.train)}</td>
    <td>${esc(row.destination)}${row.cancelled?' <strong class="station-tt-status">운행 중지</strong>':''}</td>
    <td aria-label="도착">${timeCell(row.arrivalAt,'arrival')}</td><td aria-label="출발">${timeCell(row.departureAt,'departure')}</td>
   </tr>`).join('')}</tbody></table></div><p class="station-tt-hint">※ 열차번호 클릭 시 전체 운행 정보 · 흐린 행 = 통과</p>`:empty('조건에 맞는 열차가 없습니다.'));
  let next=-1;
  rows.forEach(({row,time},index)=>{
   if(!row.cancelled&&!row.pass&&time!==null&&time>=+now&&(next<0||time<rows[next].time))next=index;
  });
  nextButton.hidden=next<0;
  nextButton.onclick=()=>{
   const target=results.querySelector(`[data-tt-train="${next}"]`);
   target?.closest('tr').classList.add('station-tt-highlight');
   target?.focus();
   target?.scrollIntoView({block:'center'});
  };
  results.onclick=event=>{
   const button=event.target.closest('[data-tt-train]');
   if(button)onTrain(rows[+button.dataset.ttTrain].row);
  };
 }
 form.onsubmit=event=>{event.preventDefault();search();};
 if(station)search();
}
