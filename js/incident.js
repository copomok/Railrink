import {dateAt} from './railway-time.js';

const kstClock=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const clock=time=>kstClock.format(new Date(time));

export function incidentNotice(model,now=new Date()){
 const plan=model?.data.incident;
 const incident=[plan?.rainShadow,plan?.incident].find(item=>item&&+now>=Date.parse(item.occurredAt)&&+now<Date.parse(item.reopenedAt));
 if(!incident)return null;
 const rain=incident===plan.rainShadow,section=incident.between.join('–');
 const dates=rain?[dateAt(Date.parse(incident.occurredAt)),dateAt(Date.parse(incident.reopenedAt))]:[incident.date];
 const cancelled=rain?[]:[...incident.directlyCancelled,...incident.indirectlyCancelled];
 const treatments=rain?Object.values(plan.rainPlan?.dates||{}).flatMap(row=>Object.values(row.treatments||{})):[];
 return {incident,phase:'restricted',rain,dates,section,cancelled,starts:clock(incident.occurredAt),reopens:clock(incident.reopenedAt),
  shortened:treatments.filter(treatment=>treatment.startsWith('shortened_')).length,
  stopped:treatments.filter(treatment=>!treatment.startsWith('shortened_')).length};
}

export function nextIncidentBoundary(model,now=new Date()){
 const plan=model?.data.incident;
 const times=[plan?.incident,plan?.rainShadow].flatMap(item=>item?[Date.parse(item.occurredAt),Date.parse(item.reopenedAt)]:[]);
 return Math.min(...times.filter(time=>time>+now));
}

export function incidentBanner(notice,esc){
 if(!notice)return '';
 const {incident,section,dates,reopens,cancelled,rain,shortened,stopped}=notice;
 const summary=rain?`${esc(dates.at(-1))} ${reopens} 재개 예정 · 구간 단축 ${shortened}편 · 운휴·대기 ${stopped}편`
  :`${reopens} 재개 예정 · 운휴 ${cancelled.length}편`;
 return `<section class="rail-incident-banner" data-incident-phase="restricted" aria-label="사고 시뮬레이션 공지"><div><small>사고 시뮬레이션 · ${esc(incident.line)}</small><strong>${esc(section)} 구간 운행 중단</strong><p>${summary}</p></div><button type="button" data-action="incident-notice">운행 조정 보기</button></section>`;
}

export function incidentDetails(model,notice,esc){
 const {incident,section,starts,reopens,cancelled}=notice;
 if(notice.rain){
  const [start,end]=notice.dates;
  return `<section class="rail-incident-details"><p>님비레일 사고 시뮬레이션입니다.</p><h3>${esc(incident.line)} ${esc(section)}</h3><p>${esc(incident.type)} · ${esc(start)} ${starts}부터 ${esc(end)} ${reopens}까지 양방향 운행 중단 · 한국 시간</p><p>구간 단축 ${notice.shortened}편 · 운휴·대기 ${notice.stopped}편</p><a href="/NIMBYRAILTABLE/assets/notices/20261205-06-rain-adjustments.csv" download>전체 운행 조정 내역 CSV</a></section>`;
 }
 const endpoint=(stop,time)=>stop?`${esc(stop.s)} ${esc(stop[time]||stop.arr||stop.dep||'—')}`:'—';
 const affected=new Set(cancelled.map(String));
 const indirect=new Set(incident.indirectlyCancelled.map(String));
 const rows=model.trains.filter(train=>affected.has(String(train.no))).map(train=>{
  const reason=indirect.has(String(train.no))?'차량 운용 연결':'사고 구간 차단';
  return `<li><b>${esc(train.grade)} ${esc(train.no)}호 · 전 구간 운휴</b><span>${endpoint(train.stops[0],'dep')} → ${endpoint(train.stops.at(-1),'arr')}</span><small>${reason}</small></li>`;
 }).join('');
 const attachment=incident.id==='2026-12-05-boeun-heoin-suhan'
  ?'<p><a href="/NIMBYRAILTABLE/assets/notices/20261205-boeun-incident-adjustments.csv" download>전체 운행 조정 내역 CSV</a></p>':'';
 return `<section class="rail-incident-details"><p>님비레일 사고 시뮬레이션입니다.</p><h3>${esc(incident.line)} ${esc(section)}</h3><p>${esc(incident.date)} ${starts}부터 ${reopens}까지 양방향 운행 중단 · 한국 시간</p><h3>운휴 열차 ${cancelled.length}편</h3><ul>${rows}</ul><p>재개 후 정상 운행은 ${esc(incident.unaffectedAfterRecovery.join('·'))}호입니다. 당일 운휴 열차는 재개 이후에도 운휴 처리됩니다.</p>${attachment}<p>저장된 승차권은 <a href="#tickets" data-action="incident-tickets">내 승차권</a>에서 확인할 수 있습니다.</p></section>`;
}

export function incidentClosure(model,now=new Date()){
 const notice=incidentNotice(model,now);
 if(!notice)return null;
 const {incident,section}=notice;
 const [from,to]=incident.between;
 for(const route of model.data.mainlineMap?.routes||[]){
  if(route.line!==incident.line)continue;
  const index=route.stations.findIndex((station,i)=>{
   const next=route.stations[i+1]?.name;
   return station.name===from&&next===to||station.name===to&&next===from;
  });
  const geometry=route.segments?.[index];
  if(geometry?.length>1){
   const endpoints=route.stations.slice(index,index+2).map(({lat,lon})=>({lat,lon}));
   return {endpoints,label:`사고 시뮬레이션: ${section} 운행 중단`};
  }
 }
 return null;
}
