import {clockAt} from './railway-time.js';

const toggle=(name,checked,label,sub='')=>`<label class="setting-row setting-toggle"><span><b>${label}</b><small>${sub}</small></span><input type="checkbox" name="${name}" ${checked?'checked':''}><i aria-hidden="true"></i></label>`;
const save=label=>`<div class="settings-save"><button class="primary" type="submit">${label}</button></div>`;

export function railMapView({network,esc}){
 return `<section class="rail-live-page"><header class="rail-live-header"><button type="button" data-map-back aria-label="뒤로가기"><svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg></button><h2>열차 지도 보기</h2><button type="button" data-map-search-toggle aria-label="열차 검색"><svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5 5"/></svg></button><a href="#settings-map" aria-label="지도 표시 설정"><svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M19 5l-2 2M7 17l-2 2"/></svg></a></header><div class="rail-live-map-wrap"><div id="rail-map-canvas" class="rail-map-canvas rail-live-canvas" aria-busy="false"></div><div class="rail-live-modes" role="tablist" aria-label="열차 표시 모드"><button type="button" data-map-mode="all" aria-selected="true">전체 열차</button><button type="button" data-map-mode="selected" aria-selected="false">선택 열차</button></div><form id="rail-map-search" class="rail-live-search" hidden><label><span class="sr-only">역·열차·노선 검색</span><input name="query" list="rail-map-options" placeholder="열차번호 또는 역 검색" autocomplete="off"></label><button type="submit">검색</button><button type="button" data-search-close aria-label="검색 닫기">×</button><datalist id="rail-map-options">${network.stations.filter(station=>!station.mapOnly).map(station=>`<option value="${esc(station.name)}역"></option>`).join('')}</datalist></form><button type="button" class="rail-list-reopen" data-list-reopen hidden>열차 목록</button><section id="rail-train-sheet" class="rail-train-sheet" data-level="compact" aria-live="polite"></section></div></section>`;
}

export function trainMapSheetView({selection,markers=[],level='compact',route,esc}){
 if(!selection){
  const expanded=level==='middle';
  return `<div class="rail-list-header"><button type="button" data-sheet-level aria-expanded="${expanded}" aria-controls="rail-running-list">운행 중인 열차 ${markers.length.toLocaleString('ko-KR')}편 <span aria-hidden="true">${expanded?'⌄':'⌃'}</span></button><button type="button" data-sheet-close aria-label="열차 목록 숨기기">×</button></div><div id="rail-running-list" class="rail-sheet-nearby" ${expanded?'':'hidden'}>${markers.slice(0,3).map(marker=>`<button type="button" data-sheet-train="${esc(marker.key)}"><span><b>${esc(marker.train.grade)} ${esc(marker.train.no)}</b><small>${esc(marker.pathAvailable?marker.snapshot?.label||'시간표 기준 예상 위치':'운행 중 · 지도 경로 확인 불가')}</small></span><em>›</em></button>`).join('')}</div>`;
 }

 const {train,snapshot}=selection;
 const initialState=snapshot.trainPhase==='cancelled'?'사고 운휴':snapshot.trainPhase==='done'?'운행 종료':snapshot.trainPhase==='before'?'운행 전':'운행 중';
 const destination=snapshot.nodes.findLast(node=>node.stop)?.s||selection.query.to;
 return `<div class="trainCard" role="region" aria-label="선택한 열차" style="--rail:${esc(selection.color)};--progress:20%">
  <div class="trainControls">
   <button type="button" class="trainFollow" aria-pressed="false" data-locked="false" title="길게 누르거나 Shift와 함께 선택하면 고정">열차 따라가기</button>
   <button type="button" data-sheet-action="current" aria-label="열차 위치로 이동"><svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 1v6m0 10v6M1 12h6m10 0h6"/></svg></button>
  </div>
  <section class="trainBody">
   <div class="trainHeading">
    <button type="button" class="trainDetails" data-sheet-action="info" aria-label="${esc(train.grade)} ${esc(train.no)} 전체 정차역과 시간표">
     <span>${esc(train.grade)}</span><b>${esc(destination)} 방면</b><small>${esc(train.no)}호</small><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="m5 2 6 6-6 6"/></svg>
    </button>
    <button type="button" class="trainClose" aria-label="선택 열차 닫기" data-sheet-close><svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button>
   </div>
   <div class="trainProgress" aria-live="polite"><div><b>${initialState}</b></div></div><p class="sr-only">시간표 기준 예상 위치${route?.estimated?" · 일부 경로 추정":""}</p>
   <div class="trainWindow" hidden><div class="trainSegment">
    <div class="trainPin"><small>${esc(train.no)}호</small>
     <svg viewBox="0 0 54 24" width="49" height="22" aria-hidden="true">
      <path fill="var(--rail)" d="M8 2h25q6 0 10 5l9 10q2 5-5 5H7q-4 0-4-4V7q0-5 5-5Z"/>
      <path fill="#f5f8ff" d="M7 4h26q5 0 8 4l7 8H5V7q0-3 2-3Z"/>
      <path fill="#1c2b43" d="M31 6h4q3 0 6 4l3 4H31zM8 7h8v6H8zm11 0h8v6h-8z"/>
     </svg>
    </div>
    <div class="trainEnds"><span></span><span></span></div>
   </div></div>
  </section>
 </div>`;
}

export function updateTrainMapCard(card,position,phase,esc){
 if(!card)return;
 const window=card.querySelector('.trainWindow'),status=card.querySelector('.trainProgress');
 const running=phase==='running'&&position;
 window.hidden=!running;
 if(!running){
  const label=phase==='cancelled'?'사고 운휴':phase==='done'?'운행 종료':phase==='before'?'운행 전':'운행 시각 확인 불가';
  if(card.dataset.status!==label){card.dataset.status=label;status.innerHTML=`<div><b>${label}</b></div>`;}
  return;
 }
 const {index,from,next,progress,eta,arrival,state,coord}=position;
 const delay=next.arrivalDelay||0;
 const platform=state==='정차 중'?from.platform:next.platform;
 const key=[index,state,eta,arrival,delay,Boolean(coord),coord?.estimated,platform].join('/');
 if(card.dataset.status!==key){
  card.dataset.status=key;
  status.innerHTML=`<strong>${esc(next.s)}까지 <em>${eta}분</em></strong><div><b>${state}</b> · ${clockAt(arrival)} 도착${delay>0?` · ${delay}분 지연`:''}${platform!=null?` · ${esc(platform)}번 승강장`:''}${coord?.estimated?' · 추정 선형':coord?'':' · 위치 데이터 없음'}</div>`;
 }
 const segment=window.firstElementChild,ends=segment.querySelector('.trainEnds');
 if(segment.dataset.index!==String(index)){
  if(segment.dataset.index!==undefined&&Number(segment.dataset.index)+1===index&&
     !matchMedia('(prefers-reduced-motion: reduce)').matches&&document.documentElement.dataset.reduceMotion!=='true'){
   segment.dataset.previous=ends.firstElementChild.textContent;
   segment.getAnimations().forEach(animation=>animation.cancel());
   segment.animate([{transform:'translateX(60%)'},{transform:'translateX(0)'}],{duration:1000,easing:'linear'});
  }else delete segment.dataset.previous;
  segment.dataset.index=index;
  ends.firstElementChild.textContent=from.s;
  ends.lastElementChild.textContent=next.s;
  ends.setAttribute('aria-label',from.s+' → '+next.s);
 }
 const percent=(20+60*progress).toFixed(2)+'%';
 if(card.style.getPropertyValue('--progress')!==percent)card.style.setProperty('--progress',percent);

}

export function stationDetailView({station,lines,trains,departures,searchable=true,esc}){
 const coord=station.coordinate;
 const unavailable=searchable?'':' disabled aria-disabled="true"';
 return `<section class="station-detail-page"><article class="station-hero"><header><span>철도역 상세</span><em>${station.sourceId?'원본 ID 연결됨':'좌표 연결됨'}</em></header><h2>${esc(station.name)}역</h2><p>NIMBIRAIL 가상 철도망 · 역 위치 연결</p><div class="station-hero-line"><i></i><span>${esc(lines.slice(0,3).join(' · ')||(searchable?'운행 노선 확인 중':'원본 지도 역'))}</span><b>${station.sourceId?`ID ${esc(station.sourceId)}`:'좌표 기반 역'}</b></div></article><section class="station-info-card"><h3>역 정보</h3><div><span><small>운행 노선</small><b>${searchable?`${lines.length.toLocaleString('ko-KR')}개 노선`:'시간표 미연결'}</b></span><span><small>연결 정보</small><b>${coord?`${coord.lat.toFixed(4)}, ${coord.lon.toFixed(4)}`:'좌표 없음'}</b></span></div><p>${searchable?'정확한 출입구·승강장 안내는 별도 역사 데이터가 확인된 역에서만 제공합니다.':'이 역은 최신 원본 지도에서 확인됐지만 현재 승차권 시간표 데이터에는 연결되지 않았습니다.'}</p></section><h3 class="station-action-title">이 역에서 이용하기</h3><section class="station-actions"><button data-station-action="search"${unavailable}><i>▤</i><span><b>이 역 출발 열차 조회</b><small>${searchable?'기존 예매 검색으로 연결':'승차권 시간표 연결 필요'}</small></span><em>›</em></button><button data-station-action="timetable"${unavailable}><i>◷</i><span><b>역 시간표</b><small>${searchable?'열차 출발·도착 시각 확인':'승차권 시간표 연결 필요'}</small></span><em>›</em></button><button data-station-action="map"><i>⌾</i><span><b>지도에서 위치 보기</b><small>OpenStreetMap 위 좌표 표시</small></span><em>›</em></button></section><section class="station-next"><header><h3>이 역의 운행 정보</h3><span>등록 열차 ${trains.length.toLocaleString('ko-KR')}편</span></header>${departures.slice(0,4).map(row=>`<button data-station-train="${esc(row.train.no)}"><time>${esc(row.departure||row.arrival||'—')}</time><span><b>${esc(row.train.grade)} ${esc(row.train.no)}</b><small>${esc(row.origin)} → ${esc(row.destination)}</small></span><em>${row.cancelled?'사고 운휴':row.departure?'출발':'도착'}</em></button>`).join('')||'<p>표시할 시간표가 없습니다.</p>'}</section></section>`;
}

export function stationTimetableView({station,rows,esc}){
 return `<section class="station-timetable-page"><div class="settings-intro"><h2>${esc(station.name)}역 시간표</h2><p>NIMBY Rail에 등록된 전체 운행 시간표입니다.</p></div><div class="station-timetable-summary"><b>${rows.length.toLocaleString('ko-KR')}편</b><span>출발·도착 시각은 가상 철도 시간표 기준</span></div><div class="station-timetable-list">${rows.map((row,index)=>`<button data-timetable-train="${index}"><time>${esc(row.departure||row.arrival||'—')}</time><span><b>${esc(row.train.grade)} ${esc(row.train.no)}</b><small>${esc(row.origin)} → ${esc(row.destination)} · ${esc(row.line)}</small></span><em>${row.cancelled?'사고 운휴':row.departure?'출발':'도착'} ›</em></button>`).join('')||'<div class="settings-empty">등록된 시간표가 없습니다.</div>'}</div></section>`;
}

export function trainMapView({train,query,snapshot,esc,color}){
 const stops=snapshot.nodes.filter(node=>node.stop),origin=stops[0],terminal=stops.at(-1),next=snapshot.next,current=snapshot.current,status=snapshot.trainPhase==='cancelled'?'사고 운휴':snapshot.trainPhase==='running'?'운행 중 추정':snapshot.trainPhase==='before'?'운행 전':'운행 종료';
 const eta=next?Math.max(0,Math.ceil(((next.arrTime??next.depTime)-snapshot.now)/60000)):0;
 return `<section class="train-map-page"><article class="train-map-summary" style="--train:${esc(color)}"><header><span>열차 선택</span><h2>${esc(train.grade)} ${esc(train.no)}</h2><em>${status}</em></header><div><span><b>${esc(origin?.s||query.from)}</b><small>${esc(origin?.dep||origin?.arr||'—')}</small></span><i></i><span><b>${esc(terminal?.s||query.to)}</b><small>${esc(terminal?.arr||terminal?.dep||'—')}</small></span></div></article><div class="train-map-estimate"><b>시간표 기반 위치 추정</b><span>실시간 GPS 위치가 아닙니다</span></div><div id="train-map-canvas" class="rail-map-canvas train-focus-map"></div><section class="train-progress-card"><header><div><span>시간표 기반 추정</span><h3>열차 진행 정보</h3></div><em>예상 · 시각 데이터</em></header><div class="train-progress-grid"><span><small>현재 상태</small><b>${esc(current?`${current.s} 정차 중`:snapshot.label)}</b></span><span><small>다음 정차역</small><b>${esc(next?.s||'—')}</b></span><span><small>예상 도착</small><b>${next?`${eta}분 후`:'—'}</b></span></div><button data-train-action="schedule">전체 시간표 보기</button></section></section>`;
}

export function mapSettingsView({settings,grades,esc}){
 const s=settings.map;
 return `<form id="settings-map-form" class="settings-form"><div class="settings-intro settings-map-intro"><div><h2>지도 표시 설정</h2><p>복잡한 철도망은 필요한 정보만 선택해 보세요.</p></div><button type="button" id="reset-map-settings">초기화</button></div><section class="settings-section"><h3>지도 표시</h3><div class="settings-group">${toggle('tracks',s.tracks,'가상 선로 표시','원본 대표 선형·실제 분기와 진입선 합류')}${toggle('stationNames',s.stationNames,'역 이름 표시','확대 수준과 운행량에 따라 역명 표시')}${toggle('allTrains',s.allTrains,'운행 중 열차 표시','시간표상 현재 운행 중인 열차만 추정 표시')}${toggle('selectedTrain',s.selectedTrain,'선택 열차 강조','지도에서 선택한 열차 경로 강조')}${toggle('background',s.background,'OpenStreetMap 배경','온라인일 때 OSM 지도 타일과 지명 표시')}</div></section><section class="settings-section"><h3>열차 필터</h3><div class="settings-group map-grade-settings"><div class="setting-copy"><b>열차 등급</b><p>운행 중 열차를 표시할 등급을 선택합니다. 선택하지 않으면 전체 등급을 표시합니다.</p><div class="map-grade-chips">${grades.map(grade=>`<label><input type="checkbox" name="grades" value="${esc(grade)}" ${s.grades.includes(grade)?'checked':''}><span>${esc(grade)}</span></label>`).join('')}</div></div></div></section><div class="settings-note"><b>데이터 표시 원칙</b><small>원본 선로는 보존하며 열차 위치 지도에서는 큰 역도 대표 선형으로 간단히 표시하고, 생략한 평행선의 진입부만 부드럽게 합류시킵니다. 상세 승강장 배치는 역 지도에서 확인합니다. 선택한 일반열차·KTX 경로는 전철 노선과 분리된 일반철도 노선 그래프만 사용하며, 위치는 시간표 기준 추정값입니다. 미확인 접속부는 화면에서 부드러운 실선으로 이어지며, 해당 구간에는 열차 위치를 표시하지 않습니다.</small></div>${save('지도 표시 설정 저장')}</form>`;
}

function gradeColor(value){let hash=0;for(const char of value)hash=(hash*31+char.codePointAt(0))|0;return `hsl(${Math.abs(hash)%360} 62% 46%)`;}
