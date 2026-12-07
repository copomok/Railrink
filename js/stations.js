import {stationTimetableChoices,stationTimetablePreferences} from './station-timetable-filters.js';
import {matchesFamily,trainFamilies,trainFamily} from './train-families.js';
import {matchesStation} from './journey.js';
import {closestStations} from './station-picker.js';
import {trainRunQuery} from './rail-map.js';
import {operationSnapshot} from './operations.js';
import {clockAt,displayClock,midnight,minuteOf,railServiceDate,serviceTimeline} from './railway-time.js';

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
const stationTrainClock=value=>displayClock(clockAt(value));
const empty=message=>'<p class="station-empty">'+message+'</p>';
const distanceLabel=km=>km<1?Math.round(km*1000)+'m':km.toFixed(km<10?1:0)+'km';

export function stationEntries(model,name,now,includePass=false){
 const serviceDate=railServiceDate(now);
 return model.trains.flatMap(train=>{
  const incident=model.data.incident;
  const timeline=includePass?serviceTimeline(incident?.effectiveStops?.(train,serviceDate,now)||train.stops):model.timetable(train).timeline;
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
    cancelled:Boolean(incident?.isCancelled(train,serviceDate,now)),
    shortened:incident?.disposition?.(train,serviceDate,now)?.startsWith('rain_shortened_')||false,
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

function stationDelays(model,row,now){
 if(row.cancelled||now.getTimezoneOffset()!==-540||!model.data.delayState)return null;
 const query=trainRunQuery(model,row.train,row.serviceDate);
 if(!query)return null;
 try {
  return operationSnapshot(model,row.train,query,now).nodes.find(node=>node.s===row.stop.s&&node.arrival===row.stop.arrival&&node.departure===row.stop.departure)||null;
 } catch {return null;}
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
  const entries=boardEntries(rows,kind,now,(row,type)=>{const stop=stationDelays(model,row,now);return (type==='arrival'?stop?.arrivalDelay:stop?.delay)||0;});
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
   const timeLabel=delay?`<i>${stationTrainClock(time)}</i><i>${stationTrainClock(expected)}</i>`:stationTrainClock(time);
   return `<div class="stn-board-row" role="row" data-cancelled="${row.cancelled&&!tomorrow}"><span role="cell" class="sb-time${delay?' delayed':''}">${timeLabel}</span><span role="cell" class="sb-info"><span class="sb-dest">${destination}</span>
    <span class="sb-train">${esc(row.train.grade)} ${esc(row.train.no)}${forecast?` <span class="sb-risk" style="background:${esc(forecast.color)}" title="지연 위험 ${esc(forecast.label)}"></span>`:''}</span></span>
    <span role="cell" class="sb-plat${row.platform==null?' none':''}">${esc(row.platform??'–')}</span><span role="cell" class="sb-status sb-st-${statusClass}">${status}</span></div>`;
  }
  let body=headings+entries.map(entry=>displayRow(entry)).join('');
  if(!entries.length){
   const tomorrow=new Date(midnight(railServiceDate(now))+28*60*minute);
   const next=boardEntries(stationEntries(model,station.name,tomorrow),kind,tomorrow);
   body=next.length?`<div class="stn-board-ended"><div class="sbe-flip sbe-a"><div class="sbe-moon">🌙</div><div class="sbe-msg">금일 ${label} 운행 종료</div><div class="sbe-sub">내일 첫 ${label} <b>${stationTrainClock(next[0].time)}</b></div></div><div class="sbe-flip sbe-b"><div class="sbe-next-head">🚆 내일 운행 예정</div>${headings}${next.map(entry=>displayRow(entry,true)).join('')}</div></div>`:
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

function stationSearchView(station,esc){
 return `<form class="station-inline-search"><label class="station-lookup"><span class="station-visually-hidden">역 이름 또는 초성으로 검색</span>
 <input type="search" name="station" placeholder="역 이름 또는 초성으로 검색" value="${esc(station?.name||'')}" autocomplete="off" aria-controls="station-inline-results" aria-expanded="false"></label>
 <div id="station-inline-results" hidden></div></form>`;
}

function bindStationSearch(form,records,onChoose,esc){
 const input=form.elements.station,results=form.querySelector('#station-inline-results');
 let matches=[];
 const setOpen=open=>{results.hidden=!open;input.setAttribute('aria-expanded',String(open));};
 const draw=()=>{
  const typed=input.value.trim(),term=typed.replace(/역$/,'')||typed;
  matches=(term?records.filter(({name})=>matchesStation(name,term)):records).slice(0,12);
  results.innerHTML=matches.map(({name})=>`<button type="button" class="station-directory-row" data-inline-station="${esc(name)}">${esc(name)} <span aria-hidden="true">›</span></button>`).join('')||empty('일치하는 역이 없습니다.');
  setOpen(true);
 };
 input.oninput=draw;
 input.onfocus=()=>{input.select();draw();};
 input.onclick=()=>{if(results.hidden)draw();};
 form.onsubmit=event=>{
  event.preventDefault();
  const typed=input.value.trim();
  const station=records.find(({name})=>name===typed||name+'역'===typed)||(matches.length===1?matches[0]:null);
  if(station)onChoose(station.name);
  else draw();
 };
 form.onkeydown=event=>{
  if(event.key==='Escape'&&!results.hidden){event.preventDefault();setOpen(false);input.focus();setOpen(false);}
  if(event.key==='ArrowDown'&&event.target===input&&!results.hidden){event.preventDefault();results.querySelector('button')?.focus();}
 };
 form.onfocusout=event=>{if(!form.contains(event.relatedTarget))setOpen(false);};
 results.onclick=event=>{
  const choice=event.target.closest('[data-inline-station]');
  if(choice)onChoose(choice.dataset.inlineStation);
 };
 return input;
}

export function mountStationPage({host,route,model,station,records,timetableDefaults,onStation,onTimetableStation,onMap,onBook,onTrain,showDialog,dialog,esc}){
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
 if(route==='station-timetable'){mountTimetable({content,model,station,records,defaults:timetableDefaults,onStation:onTimetableStation,onTrain,esc});return;}
 if(!station){content.innerHTML=stationSearchView(null,esc)+empty('역을 검색해 주세요.');bindStationSearch(content.querySelector('form'),records,onStation,esc);return;}
 const now=new Date(),rows=stationEntries(model,station.name,now);
 const platforms=[...new Set(rows.map(row=>row.platform).filter(platform=>platform!==null))].sort((a,b)=>String(a).localeCompare(String(b),'ko',{numeric:true}));
 const grades=[...new Set(rows.map(row=>row.train.grade))];
 const rank=grade=>gradeOrder.includes(grade)?gradeOrder.indexOf(grade):gradeOrder.length;
 grades.sort((a,b)=>rank(a)-rank(b));
 const metadata=model.data.stationDB?.[station.name]||model.data.stationDB?.[station.name+'역'];
 const title=esc(station.name);
 content.innerHTML=`
  ${stationSearchView(station,esc)}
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
 bindStationSearch(content.querySelector('.station-inline-search'),records,onStation,esc);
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
  const rowView=({row,index,time})=>`<button type="button" class="station-schedule-row" data-schedule-train="${index}" data-cancelled="${row.cancelled}"><time>${stationTrainClock(time)}</time><span><b style="--station-grade:${esc(gradeColor(model,row.train.grade))}">${esc(row.train.grade)}</b><small>${esc(row.train.no)}</small></span><strong class="${row.departureAt===null?'station-terminal':''}">${row.departureAt===null?'당역종착':esc(row.destination)+'행'}</strong><small class="${row.train.dir==='up'?'station-upbound':'station-downbound'}">${row.cancelled?'운행 중지':direction(row.train)}</small></button>`;
  schedule.innerHTML=selectedRows.slice(0,20).map(rowView).join('')||empty(upcoming&&platformRows.length?'현재 이후 운행 열차 없음':'운행 열차 없음');
  if(selectedRows.length>20){
   schedule.insertAdjacentHTML('beforeend',`<div id="station-extra-rows" hidden>${selectedRows.slice(20).map(rowView).join('')}</div><button type="button" class="station-extra-toggle" aria-expanded="false" aria-controls="station-extra-rows">+${selectedRows.length-20}편 더 보기 ▼</button>`);
   const extra=find('station-extra-rows'),toggle=schedule.querySelector('.station-extra-toggle');
   toggle.onclick=()=>{
    extra.hidden=!extra.hidden;
    toggle.setAttribute('aria-expanded',String(!extra.hidden));
    toggle.textContent=extra.hidden?`+${selectedRows.length-20}편 더 보기 ▼`:'접기 ▲';
    if(!extra.hidden&&current.activeElement===toggle)extra.querySelector('button').focus({preventScroll:true});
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

function mountTimetable({content,model,station,records,defaults,onStation,onTrain,esc}){
 const filters=stationTimetableChoices.filter(([key])=>key!=='timeMode');
 const initial=stationTimetablePreferences(defaults);
 const clock=value=>value===null||value===undefined?'–':clockAt(value);
 const now=new Date();
 const events=station?stationEntries(model,station.name,now,true).map(row=>{
  const stop=stationDelays(model,row,now);
  const arrivalDelay=row.arrivalAt===null?0:Math.max(0,stop?.arrivalDelay||0);
  const departureDelay=row.departureAt===null?0:Math.max(0,stop?.delay||0);
  const time=row.departureAt??row.arrivalAt;
  const expected=time===null?null:time+(row.departureAt===null?arrivalDelay:departureDelay)*minute;
  return {row,time,expected,delay:Math.max(arrivalDelay,departureDelay)};
 }):[];
 const scheduled=events.filter(({row,time})=>!row.pass&&!row.cancelled&&time!==null).sort((a,b)=>a.time-b.time);
 const currentMinute=Math.floor(+now/minute)*minute;
 const nextByTime=scheduled.filter(event=>event.expected>=currentMinute).sort((a,b)=>a.expected-b.expected);
 const directions=['up','down'];
 const hasNextInBoth=directions.every(dir=>nextByTime.some(({row})=>row.train.dir===dir));
 const nextServiceDay=new Date(midnight(railServiceDate(now))+28*60*minute);
 const tomorrow=station&&!hasNextInBoth?stationEntries(model,station.name,nextServiceDay,true)
  .filter(row=>!row.pass&&!row.cancelled&&(row.departureAt!==null||row.arrivalAt!==null))
  .map(row=>({row,expected:row.departureAt??row.arrivalAt,nextDay:true}))
  .sort((a,b)=>a.expected-b.expected):[];
 const nextTrains=directions.map(dir=>nextByTime.find(({row})=>row.train.dir===dir)||tomorrow.find(({row})=>row.train.dir===dir));
 const availableFamilies=new Set(events.filter(({row})=>!row.pass).map(({row})=>trainFamily(row.train.grade)));
 const quickGrades=trainFamilies.filter(([family])=>availableFamilies.has(family));
 const iconStar='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2 3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z"/></svg>';
 const filterIcon='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5h18M3 12h18M3 19h18"/><circle cx="8" cy="5" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="10" cy="19" r="2"/></svg>';
 const badge=(train,value)=>`<span class="station-tt-grade" style="--station-grade:${esc(gradeColor(model,train.grade))}">${esc(value)}</span>`;
 const gradeLabel=train=>model.data.grades[train.grade]||train.grade;
 content.innerHTML=`
  <div id="station-tt-picker">${stationSearchView(station,esc)}</div>
  ${station?`<section class="station-tt-summary">
   <button type="button" id="station-tt-change" class="station-tt-change" aria-controls="station-tt-picker" aria-label="${esc(station.name)} · 역 변경">
    <span class="station-tt-station-icon">${glyph('train')}</span><span><span class="station-tt-summary-title"><strong>${esc(station.name)}</strong><small>오늘 기준 ${events.filter(({row})=>!row.pass).length}편</small></span>
    <span class="station-tt-first-last">첫차 ${clock(scheduled[0]?.time)} <i>·</i> 막차 ${clock(scheduled.at(-1)?.time)}</span></span>
   </button><button type="button" id="station-tt-favorite" ${model.stations.includes(station.name)?'':'hidden'}>${iconStar}<span>즐겨찾기</span></button>
  </section>
  <p id="station-tt-feedback" role="status" hidden></p>
  <section class="station-tt-next-group" aria-labelledby="station-tt-next-title">
   <h2 id="station-tt-next-title"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4l8 8-8 8zM12 4l8 8-8 8z"/></svg>다음 열차</h2>
   <div class="station-tt-next-columns">${directions.map((dir,index)=>{
    const next=nextTrains[index],label=dir==='up'?'상행':'하행';
    const directionLabel=`<span class="station-tt-next-direction">${label}</span>`;
    if(!next)return `<div class="station-tt-next" data-next-direction="${dir}">${directionLabel}<small>예정 열차 없음</small></div>`;
    const kind=next.row.departureAt===null?'도착':'출발';
    return `<button type="button" class="station-tt-next" data-next-direction="${dir}" data-next-index="${index}">${directionLabel}
     <span class="station-tt-next-details"><span class="station-tt-next-badges">${badge(next.row.train,next.row.train.no)} ${badge(next.row.train,gradeLabel(next.row.train))}</span>
     <strong>${esc(next.row.destination)}행</strong>
     <span class="station-tt-next-time"><time>${clock(next.expected)}</time><small>${kind}</small>${next.nextDay?'<small class="station-tt-next-day">다음 운행일</small>':''}</span></span></button>`;
   }).join('')}</div>
  </section>
  <form class="station-tt-search">
   <div class="station-tt-toolbar"><div class="station-tt-chips" role="group" aria-label="빠른 필터">${[['all','전체'],['down','하행'],['up','상행'],...quickGrades].map(([value,label])=>`<button type="button" data-tt-quick="${value}">${label}</button>`).join('')}</div>
    <button type="button" id="station-tt-toggle" aria-expanded="false" aria-controls="station-tt-filters">${filterIcon} 정렬·필터</button>
   </div>
   <div class="station-tt-filters" id="station-tt-filters" hidden>
    ${filters.map(([key,label,choices])=>`<label>${label}<select name="${key}">${choices.map(([value,title])=>`<option value="${value}">${title}</option>`).join('')}</select></label>`).join('')}
    <label>시간 이후<input name="after" placeholder="예: 9:00" inputmode="numeric" pattern="[0-9]{1,2}:[0-5][0-9]"></label>
    <button type="button" class="station-tt-now">현재 시각 이후</button><button type="submit" class="station-tt-submit">적용</button>
   </div>
  </form><section id="station-tt-results" aria-label="역 시간표 결과"></section>`:''}`;
 const picker=content.querySelector('#station-tt-picker');
 const input=bindStationSearch(picker.querySelector('form'),records,onStation,esc);
 if(!station)return;
 content.querySelector('#station-tt-change').onclick=()=>input.focus();
 const form=content.querySelector('.station-tt-search'),filterPanel=form.querySelector('#station-tt-filters');
 const filterToggle=form.querySelector('#station-tt-toggle');
 const results=content.querySelector('#station-tt-results');
 const favorite=content.querySelector('#station-tt-favorite'),feedback=content.querySelector('#station-tt-feedback');
 const name=station.name;
 const updateFavorite=()=>favorite.setAttribute('aria-pressed',String((model.read().favoriteStations||[]).includes(name)));
 updateFavorite();
 favorite.onclick=async()=>{
  favorite.disabled=true;
  try {
   const state=model.read(),saved=state.favoriteStations||[];
   state.favoriteStations=saved.includes(name)?saved.filter(item=>item!==name):[...saved,name];
   await model.save(state);
   updateFavorite();
  } catch {
   feedback.hidden=false;feedback.textContent='즐겨찾기를 저장하지 못했습니다.';
  } finally {favorite.disabled=false;}
 };
 for(const button of content.querySelectorAll('[data-next-index]'))button.onclick=()=>onTrain(nextTrains[+button.dataset.nextIndex].row);
 const chips=[...form.querySelectorAll('[data-tt-quick]')];
 let afterNow=initial.timeMode==='current';
 for(const [key] of filters)form.elements[key].value=initial[key];
 form.elements.after.value=afterNow?clockAt(now):initial.timeMode==='fixed'?initial.fixedTime:'';
 const toggleFilters=open=>{
  filterPanel.hidden=!open;
  filterToggle.setAttribute('aria-expanded',String(open));
 };
 filterToggle.onclick=()=>toggleFilters(filterPanel.hidden);
 chips.forEach(button=>button.onclick=()=>{
  const value=button.dataset.ttQuick;
  if(value==='down'||value==='up')form.elements.dir.value=form.elements.dir.value===value?'all':value;
  else if(value==='all'){afterNow=false;form.reset();}
  else form.elements.grade.value=form.elements.grade.value===value?'all':value;
  draw();
 });
 function draw(){
  const query=Object.fromEntries(new FormData(form)),kind=query.kind,after=minuteOf(query.after);
  const threshold=afterNow?Math.floor(Date.now()/minute)*minute:null;
  chips.forEach(button=>{
   const value=button.dataset.ttQuick;
   const allDefaults=kind==='all'&&query.grade==='all'&&query.dir==='all'&&query.pass==='all'&&query.line==='all'&&query.terminal==='all'&&query.night==='all'&&after===null&&query.sort==='asc';
   button.setAttribute('aria-pressed',String(value==='all'?allDefaults:query.dir===value||query.grade===value));
  });
  const rows=events.flatMap(event=>{
   const {row}=event,{train,departureAt,arrivalAt,pass,terminus}=row;
   const time=kind==='arrival'?arrivalAt:kind==='departure'?departureAt:event.time;
   const minutes=time===null?null:minuteOf(clockAt(time));
   const night=minutes!==null&&(minutes>=1320||minutes<240);
   if(kind!=='all'&&(time===null||pass)||
    query.dir!=='all'&&train.dir!==query.dir||
    query.pass==='stop'&&pass||
    !matchesFamily(train.grade,query.grade)||
    query.line!=='all'&&!String(train.line).includes(query.line)||
    query.terminal==='exclude'&&terminus||
    query.night==='only'&&!night||
    (afterNow?(time===null||time<threshold):after!==null&&minutes!==null&&minutes<after))return [];
   return [{row,order:afterNow?time:minutes,night,delay:event.delay}];
  }).sort((a,b)=>a.order===null?Number(b.order!==null):b.order===null?-1:(a.order-b.order)*(query.sort==='desc'?-1:1));
  const timeCell=(time,type)=>time===null?'<span class="station-tt-no-time">–</span>':`<time class="station-tt-${type}">${clock(time)}</time>`;
  results.innerHTML=rows.length?`<div class="station-tt-table"><table aria-label="${esc(name)} 시간표">
   <thead><tr>${['열차번호','열차종류','목적지','도착','출발','운행정보'].map(label=>`<th scope="col">${label}</th>`).join('')}</tr></thead>
   <tbody>${rows.map(({row,night,delay},index)=>{
    const [state,status]=row.cancelled?['cancelled','운행 중지']:row.shortened?['shortened','구간 단축']:delay?['delayed','지연']:['normal','정상'];
    return `<tr data-cancelled="${row.cancelled}" data-pass="${row.pass}" data-service-status="${state}" data-night="${night&&query.night==='highlight'}">
     <td><button type="button" data-tt-train="${index}" style="--station-grade:${esc(gradeColor(model,row.train.grade))}" aria-label="${esc(row.train.grade)} ${esc(row.train.no)} 운행 정보">${esc(row.train.no)}</button></td>
     <td>${badge(row.train,gradeLabel(row.train))}</td><td class="station-tt-destination">${esc(row.destination)}</td>
     <td>${timeCell(row.arrivalAt,'arrival')}</td><td>${timeCell(row.departureAt,'departure')}</td>
     <td><strong class="station-tt-status"${delay&&state==='delayed'?` title="${delay}분 지연"`:''}>${status}</strong></td></tr>`;
   }).join('')}</tbody></table></div>`:empty('조건에 맞는 열차가 없습니다.');
  results.onclick=event=>{
   const button=event.target.closest('[data-tt-train]');
   if(button)onTrain(rows[+button.dataset.ttTrain].row);
  };
 }
 form.elements.after.oninput=()=>{afterNow=false;};
 form.querySelector('.station-tt-now').onclick=()=>{afterNow=true;form.elements.after.value=clockAt(Date.now());toggleFilters(false);draw();};
 form.onsubmit=event=>{event.preventDefault();toggleFilters(false);draw();};
 draw();
}
