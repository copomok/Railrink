const kstClock=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const clock=time=>kstClock.format(new Date(time));

export function incidentNotice(model,now=new Date()){
 const plan=model.data.incident,incident=plan?.incident;
 if(!incident)return null;
 const phase=plan.phase(now);
 if(phase==='normal')return null;
 const blocked=phase==='restricted',section=incident.between.join('–');
 const cancelled=[...incident.directlyCancelled,...incident.indirectlyCancelled];
 return {incident,phase,blocked,section,cancelled,starts:clock(incident.occurredAt),reopens:clock(incident.reopenedAt)};
}

export function incidentBanner(notice,esc){
 if(!notice)return '';
 const {incident,blocked,section,reopens,cancelled}=notice;
 return `<section class="rail-incident-banner" data-incident-phase="${esc(notice.phase)}" aria-label="사고 시뮬레이션 공지"><div><small>사고 시뮬레이션 · ${esc(incident.line)}</small><strong>${esc(section)} 구간 운행 ${blocked?'중단':'재개'}</strong><p>${blocked?`${reopens} 재개 예정 · 운휴 ${cancelled.length}편`:`${reopens}부터 구간 재개 · 사고 당일 운휴 ${cancelled.length}편`}</p></div><button type="button" data-action="incident-notice">운행 조정 보기</button></section>`;
}

export function incidentDetails(model,notice,esc){
 const {incident,section,starts,reopens,cancelled}=notice;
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
 if(!notice?.blocked)return null;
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
