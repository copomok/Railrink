import {matchesStation} from './journey.js';
import {closestStations} from './station-picker.js';
import {trainRunQuery} from './rail-map.js';
import {operationSnapshot} from './operations.js';
import {clockAt,midnight,railServiceDate} from './railway-time.js';

const tabs=[['stations','⌕','역 검색'],['stations-nearby','⌾','가까운 역'],['station-info','▤','역 상세'],['station-timetable','◷','역 시간표']];
export const isStationRoute=route=>tabs.some(([id])=>id===route);
const minute=60000;
const empty=message=>'<p class="station-empty">'+message+'</p>';
const distanceLabel=km=>km<1?Math.round(km*1000)+'m':km.toFixed(km<10?1:0)+'km';

export function stationEntries(model,name,now){
 const serviceDate=railServiceDate(now);
 return model.trains.flatMap(train=>{
  const {timeline}=model.timetable(train);
  const first=timeline[0],last=timeline.at(-1);
  if(!first||!timeline.some(stop=>stop.departure!==null))return [];
  return timeline.flatMap(stop=>{
   if(stop.s!==name)return [];
   const base=midnight(serviceDate);
   const eventTime=value=>value===null?null:base+(value<240?value+1440:value)*minute;
   return [{
    train,stop,origin:first.s,destination:last.s,serviceDate,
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
 showDialog(esc(station.name)+'역',`<div class="station-board-switch"><button data-board-kind="departure">▶ 출발</button><button data-board-kind="arrival">▼ 도착</button></div><div id="station-board-display"></div><p class="station-board-note">시간표와 운행 시뮬레이션 기준</p>`);
 dialog.classList.add('station-led-dialog');
 const draw=()=>{
  const now=new Date(),arrival=kind==='arrival';
  const entries=boardEntries(stationEntries(model,station.name,now),kind,now,(row,type)=>{
   if(now.getTimezoneOffset()!==-540||!model.data.delayState)return 0;
   const query=trainRunQuery(model,row.train,row.serviceDate);
   if(!query)return 0;
   try {
    const stop=operationSnapshot(model,row.train,query,now).nodes.find(node=>node.s===row.stop.s&&(type==='arrival'?node.arrival===row.stop.arrival:node.departure===row.stop.departure));
    return (type==='arrival'?stop?.arrivalDelay:stop?.delay)||0;
   } catch {return 0;}
  });
  dialog.querySelectorAll('[data-board-kind]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.boardKind===kind)));
  dialog.querySelector('#station-board-display').innerHTML=`
   <header class="station-board-heading"><strong>${arrival?'▼ 도착 안내 · ARRIVALS':'▶ 출발 안내 · DEPARTURES'}</strong><time>${clockAt(now)}</time></header>
   <table class="station-board-table"><thead><tr><th scope="col">시각</th><th scope="col">${arrival?'출발역':'방면'} · 열차</th><th scope="col">홈</th><th scope="col">안내</th></tr></thead><tbody>
   ${entries.map(({row,time,delay,expected})=>{
    const remaining=Math.round((expected-Math.floor(+now/minute)*minute)/minute);
    const status=row.cancelled?'운행 중지':delay?`${delay}분 지연`:remaining<0?(arrival?'도착':'출발'):remaining<=5?(remaining===0?'곧 '+(arrival?'도착':'출발'):`${remaining}분 후`):'정시';
    return `<tr><td class="${delay||row.cancelled?'station-board-late':''}"><time>${clockAt(time)}</time></td><td><b>${esc(arrival?row.origin:row.destination)}${arrival?'발':'행'}</b> <small>${esc(row.train.grade)} ${esc(row.train.no)}</small></td><td>${esc(row.platform??'—')}</td><td class="${delay||row.cancelled?'station-board-alert':''}">${status}</td></tr>`;
   }).join('')||`<tr><td colspan="4">현재 ${arrival?'도착':'출발'} 예정 열차가 없습니다.</td></tr>`}
   </tbody></table>`;
 };
 dialog.querySelectorAll('[data-board-kind]').forEach(button=>button.onclick=()=>{kind=button.dataset.boardKind;draw();});
 draw();
 const timer=setInterval(draw,15000);
 dialog.addEventListener('close',()=>{clearInterval(timer);dialog.classList.remove('station-led-dialog');},{once:true});
}

export function mountStationPage({host,route,model,station,records,onStation,onMap,onBook,onTrain,showDialog,dialog,esc}){
 const current=host.ownerDocument;
 const find=id=>current.getElementById(id);
 host.innerHTML=`<section class="stations-page"><nav class="station-tabs" aria-label="역 메뉴">${tabs.map(([id,symbol,label])=>`<a href="#${id}" ${id===route?'aria-current="page"':''}><span aria-hidden="true">${symbol}</span>${label}</a>`).join('')}</nav><div id="station-content"></div></section>`;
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
 if(!station){content.innerHTML=empty('역 검색에서 역을 선택해 주세요.');return;}
 const now=new Date(),rows=stationEntries(model,station.name,now);
 const platforms=[...new Set(rows.map(row=>row.platform).filter(platform=>platform!==null))].sort((a,b)=>String(a).localeCompare(String(b),'ko',{numeric:true}));
 const grades=[...new Set(rows.map(row=>row.train.grade))];
 const full=route==='station-timetable';
 const metadata=model.data.stationDB?.[station.name]||model.data.stationDB?.[station.name+'역'];
 const title=esc(station.name)+(full?'역 시간표':'');
 content.innerHTML=`
  <div class="station-selection"><a href="#stations">${esc(station.name)} <span>역 변경 ›</span></a></div>
  <article class="station-profile">
   <header class="station-profile-head"><div><h2>${title}</h2>${metadata?.addr?`<p>${esc(metadata.addr)}</p>`:''}</div><small>${platforms.length?`${platforms.length}개 홈<br>`:''}${rows.length}편 정차</small></header>
   ${grades.length?`<div class="station-grade-list">${grades.map(grade=>`<span style="--station-grade:${esc(model.data.colors?.[grade]||'currentColor')}">${esc(grade)}</span>`).join('')}</div>`:''}
   <div class="station-profile-content">
    ${rows.length?`<button type="button" class="station-main-action" id="station-open-board">▤ 출발 안내 전광판 열기</button>
    <div class="station-platforms" role="group" aria-label="승강장 선택"><b>홈 선택</b><div>${['all',...platforms].map(platform=>`<button type="button" data-platform="${esc(platform)}">${platform==='all'?'전체':esc(platform)}</button>`).join('')}</div></div>
    <div class="station-schedule-head"><h3 id="station-schedule-title"></h3><div><label><input type="checkbox" id="station-upcoming" ${full?'':'checked'}> 이후 열차만</label><label><input type="checkbox" id="station-no-terminal"> 당역종착 제외</label></div></div>
    <div id="station-schedule-list"></div>
    ${full?'':'<a class="station-profile-link" href="#station-timetable">전체 시간표 보기 →</a>'}`:
    empty('이 역에 등록된 열차 시간표가 없습니다.')}
    <div class="station-profile-actions">${station.coordinate?'<button type="button" id="station-show-map">역 주변 지도 보기 ›</button>':''}
    ${rows.length?'<button type="button" id="station-book">이 역 출발 열차 조회 ›</button>':''}</div>
   </div>
  </article>`;
 if(find('station-show-map'))find('station-show-map').onclick=()=>onMap(station);
 if(find('station-book'))find('station-book').onclick=()=>onBook(station);
 if(!rows.length)return;
 find('station-open-board').onclick=()=>openBoard({model,station,showDialog,dialog,esc});
 let selected=full?'all':String(platforms[0]??'all');
 const controls=[...content.querySelectorAll('[data-platform]')],schedule=find('station-schedule-list');
 const draw=()=>{
  for(const button of controls)button.setAttribute('aria-pressed',String(button.dataset.platform===selected));
  find('station-schedule-title').textContent=selected==='all'?'시간표':selected+'번 홈 시간표';
  const cutoff=find('station-upcoming').checked?Math.floor(Date.now()/minute)*minute:-Infinity;
  const noTerminal=find('station-no-terminal').checked;
  const selectedRows=rows.map((row,index)=>({row,index,time:row.departureAt??row.arrivalAt}))
   .filter(({row,time})=>time!==null&&time>=cutoff&&(!noTerminal||row.departureAt!==null)&&(selected==='all'||String(row.platform)===selected))
   .sort((a,b)=>a.time-b.time);
  schedule.innerHTML=selectedRows.slice(0,full?Infinity:12).map(({row,index,time})=>`<button type="button" class="station-schedule-row" data-schedule-train="${index}"><time>${clockAt(time)}</time><span><b>${esc(row.train.grade)}</b><small>${esc(row.train.no)}</small></span><strong>${row.departureAt===null?'당역종착':esc(row.destination)+'행'}</strong><small>${row.cancelled?'운행 중지':row.departureAt===null?'도착':row.platform==null?'출발':esc(row.platform)+'번 홈'}</small></button>`).join('')||empty('조건에 맞는 열차가 없습니다.');
 };
 controls.forEach(button=>button.onclick=()=>{selected=button.dataset.platform;draw();});
 find('station-upcoming').onchange=find('station-no-terminal').onchange=draw;
 schedule.onclick=event=>{
  const button=event.target.closest('[data-schedule-train]');
  if(button)onTrain(rows[+button.dataset.scheduleTrain]);
 };
 draw();
}
