import {incidentClosure,incidentDetails,incidentNotice,nextIncidentBoundary} from '../js/incident.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import {runtimeSource,sharedFiles,sourceRoot,tokenSource,ticketExcludedFiles} from '../tools/source.mjs';
import {createModel,kstDate,addDays,STORE_KEY} from '../js/model.js';
import {mercatorPoint,buildRailNetwork,passengerDisplayGeometry,passengerDisplayAudit,passengerTrainRoute,snapshotTrackCoordinate,stationTimetable,trainDisplayRoute,trainRunQuery,trainTrackRoute} from '../js/rail-map.js';
import {selectedRoutePath} from '../js/rail-junctions.js';
import {buildStationLayouts} from '../js/station-layouts.js';
import {prepareTrainMotion,trainMotionAt} from '../js/rail-map-motion.js';
import {operationSnapshot} from '../js/operations.js';
const memory=new Map();
const storage={getItem:k=>memory.get(k)||null,setItem:(k,v)=>memory.set(k,v)};
const context={console,localStorage:storage,setTimeout:()=>0,clearTimeout(){},setInterval:()=>0,clearInterval(){}};
context.window=context;
vm.createContext(context);
vm.runInContext(runtimeSource(),context);
const model=createModel(context.RailData,storage);
context.loadTickets=()=>model.read().tickets.map(t=>({...t,travelDate:t.serviceDate||t.travelDate}));
const q={from:'서울',to:'부산',date:addDays(kstDate(),1),pax:1,cls:'general',grade:'all',sort:'departure',after:''};
const reset=()=>{memory.clear();context.RailData.invalidate();};
const candidate=(query=q)=>model.search(query).find(r=>!r.departed&&model.availability(r.train,query).available>=+query.pax);
function draftFor(r,query=q) {return {key:r.key,q:{...query},seats:model.seats(r.train,query).flatMap(c=>c.seats).filter(s=>!s.blocked).slice(0,+query.pax).map(s=>s.id),names:Array(+query.pax).fill('테스트'),discount:'none'};}
test('예매 화면은 운휴 열차를 조회하되 다른 여정과 예매에서는 제외한다',()=>{
  const at=new Date('2026-12-05T10:31:00+09:00');
  const incidentModel=createModel(context.RailData,storage,()=>at);
  const cancelled=incidentModel.trains.find(train=>String(train.no)==='1245');
  const unaffected=incidentModel.trains.find(train=>String(train.no)==='1250');
  const cancelledQuery={...q,from:'문의',to:'상주',date:'2026-12-05'};
  const unaffectedQuery={...q,from:'상주',to:'문의',date:'2026-12-05'};
  assert.equal(incidentModel.incidentBlocked(cancelled,cancelledQuery),true);
  assert.equal(incidentModel.incidentBlocked(unaffected,unaffectedQuery),false);
  assert.ok(incidentModel.search(cancelledQuery).every(row=>String(row.train.no)!=='1245'));
  const listing=incidentModel.search(cancelledQuery,{includeCancelled:true}).find(row=>String(row.train.no)==='1245');
  assert.equal(listing?.cancelled,true);
  const atDeparture=createModel(context.RailData,storage,()=>new Date(listing.departure));
  assert.ok(atDeparture.search(cancelledQuery,{includeCancelled:true}).every(row=>String(row.train.no)!=='1245'));
  assert.equal(atDeparture.search({...cancelledQuery,hideDeparted:false},{includeCancelled:true}).find(row=>String(row.train.no)==='1245')?.cancelled,true);

  assert.equal(incidentModel.availability(cancelled,cancelledQuery).available,0);
  assert.throws(()=>incidentModel.bookMany([{key:incidentModel.key(cancelled),q:cancelledQuery,seats:[],discount:'none'}]),/운휴하는 열차/);
  assert.throws(()=>incidentModel.watch(incidentModel.key(cancelled),cancelledQuery),/운휴하는 열차/);
});
test('shared incident notice, exact closure and station schedule follow the Korean service clock',()=>{
 const at=time=>new Date(`2026-12-05T${time}:00+09:00`);
 assert.equal(incidentNotice(model,at('10:29')),null);
 const notice=incidentNotice(model,at('10:30'));
 assert.equal(notice.phase,'restricted');
 assert.equal(notice.reopens,'18:30');
 assert.equal(notice.cancelled.length,10);
 const sourceRoute=model.data.mainlineMap.routes.find(route=>route.id==='boeun:0');
 const i=sourceRoute.stations.findIndex(station=>station.name==='회인');
 assert.deepEqual(Array.from(incidentClosure(model,at('10:30')).endpoints),Array.from(sourceRoute.stations.slice(i,i+2),({lat,lon})=>({lat,lon})));
 assert.equal(nextIncidentBoundary(model,at('18:29')), +at('18:30'));
 assert.equal(incidentNotice(model,at('18:19')).section,'회인–수한');
 for(const time of ['18:20','18:30'])assert.equal(incidentNotice(model,at(time)).section,'회덕–대전');
 assert.match(incidentDetails(model,incidentNotice(model,at('18:30')),String),/2026-12-06 11:00/);
 assert.equal(incidentNotice(model,new Date('2026-12-06T11:00:00+09:00')),null);
 assert.equal(incidentClosure(model,new Date('2026-12-06T11:00:00+09:00')),null);
 const row=(time,no)=>stationTimetable(model,'회인',time).find(item=>String(item.train.no)===no);
 assert.equal(row(at('10:29'),'1245').cancelled,false);
 for(const phaseTime of ['10:30','18:30']){
  assert.equal(row(at(phaseTime),'1245').cancelled,true);
  assert.equal(row(at(phaseTime),'1252').cancelled,true);
  assert.equal(row(at(phaseTime),'1250').cancelled,false);
 }
 assert.equal(row(new Date('2026-12-06T03:59:00+09:00'),'1245').cancelled,true);
 assert.equal(row(new Date('2026-12-06T04:00:00+09:00'),'1245').cancelled,false);
 assert.match(incidentDetails(model,notice,String),/1252호 · 전 구간 운휴[\s\S]*차량 운용 연결/);
});
test('adjacent search uses source station order, preserves the other endpoint and avoids duplicate train numbers',()=>{
 const query={...q,from:'서울',to:'강릉'};
 const nearby=Array.from(model.data.nearbyTrainStations('서울'),station=>station.n);
 assert.deepEqual(nearby,['한강로','남금호','마포','청량리']);
 const direct=model.search(query),expanded=model.search(query,{includeAdjacent:true});
 const adjacent=expanded.filter(row=>row.adjacent);
 assert.ok(adjacent.length>0);
 assert.ok(direct.every(row=>expanded.some(other=>other.key===row.key&&!other.adjacent)));
 assert.equal(new Set(expanded.map(row=>String(row.train.no))).size,expanded.length);
 for(const row of adjacent){
  assert.equal(row.q.to,query.to);
  assert.ok(nearby.includes(row.q.from));
  assert.ok(!row.train.stops.some(stop=>stop.s===query.from&&!model.data.isPass(row.train,query.from)));
  assert.equal(row.fare,model.quoteFare(row.train,row.q.from,row.q.to,row.q.cls));
 }
 const reverse=model.search({...query,from:'강릉',to:'서울'},{includeAdjacent:true}).find(row=>row.adjacent);
 assert.equal(reverse.q.from,'강릉');
 assert.equal(reverse.adjacent,'서울');
 assert.ok(nearby.includes(reverse.q.to));
});
test('both apps consume the original files and one shared railway domain',()=>{
  assert.ok(context.RailData.trains.length>1800);
  assert.deepEqual(model.stationRecords.find(station=>station.name==='서울').coordinate,context.RailData.coordinate('서울'));
  assert.ok(sharedFiles().includes('js/shared/nimbi_rail_domain.js'));
  assert.ok(sharedFiles().includes('data/nimbi_global_schedule_revision.js'));
  assert.ok(ticketExcludedFiles.every(file=>!sharedFiles().includes(file)));
  assert.ok(sharedFiles().length<=31+Number(sharedFiles().includes('data/nimbi_current_metro_geometry.js'))+Number(sharedFiles().includes('data/nimbi_metro_draft_geometry.js')));
  assert.ok(sharedFiles().includes('data/nimbi_incident_plan.js'));
  assert.ok(context.RailData.incident);
  assert.ok(sharedFiles().includes('data/nimbi_mainline_map.js'));
  assert.ok(sharedFiles().includes('data/nimbi_latest_map.js'));
  assert.ok(fs.statSync(path.join(sourceRoot,'data/nimbi_mainline_map.js')).size<330*1024);
  assert.ok(sharedFiles().reduce((bytes,file)=>bytes+fs.statSync(path.join(sourceRoot,file)).size,0)<6*1024*1024);
  const network=buildRailNetwork(model);assert.equal(network.source.kind,'nimby-map-lines-exact-topology');assert.equal(network.source.mainlineOnly,false);assert.equal(network.source.routeSelectionMainlineOnly,true);assert.equal(network.source.routeCount,56);assert.equal(network.source.rawTrackCount,12980);assert.equal(network.source.exactTrackGeometry,true);assert.equal(network.source.syntheticEdgeCount,0);assert.equal(network.source.verifiedTopologyLinkCount,8);assert.equal(network.source.verifiedBypassCount,2);assert.equal(network.source.passThroughVariantCount,1);assert.equal(network.source.verifiedSegments,181);assert.equal(network.source.routeConfirmedSegments,28);assert.equal(network.source.representativeSegments,266);assert.equal(network.geometry.length,12980);assert.equal(network.topologyGeometry.length,8);assert.equal(network.renderGeometry.length,12998+(network.metroGeometry?.length||0)+(network.draftMetroGeometry?.length||0));
  assert.ok(context.RailData.mainlineMap.routes.every(route=>!/(도시철도|광주1호선|서울[1-9]호선)/.test(route.line)));
  for(const number of ['2038','8039','1142','1198']){const train=model.trains.find(item=>String(item.no)===number),route=trainTrackRoute(model,train);const gaps={'2038':1,'1198':2}[number]||0;assert.equal(route.paths.length,gaps+1,number);assert.equal(route.missingSegments,gaps,number);assert.ok(route.fallbackSegments>0,number);assert.equal(route.verified,false,number);}
  const daejeonAnchor=no=>trainTrackRoute(model,model.trains.find(item=>String(item.no)===no)).waypoints.find(point=>point.name==='대전').trackAnchor;
  const highSpeedAnchor=daejeonAnchor('81'),conventionalAnchor=daejeonAnchor('1396');
  assert.ok(Math.abs(highSpeedAnchor.lon-127.4341)<.00001);
  assert.deepEqual(conventionalAnchor,{lon:127.43335,lat:36.333897});
  assert.equal(daejeonAnchor('1198'),null,'Daejeon approaches on separate tracks have no common stop coordinate');
  for(const no of ['481','482']){
   const train=model.trains.find(item=>String(item.no)===no),route=trainTrackRoute(model,train);
   const sejong=route.paths.flat().filter(point=>point.name==='세종');
   assert.equal(sejong.length,1,no);
   assert.deepEqual(sejong[0].coord,{lon:127.26234,lat:36.508542},no);
   assert.ok(!sejong[0].unconfirmedEdge,no);
  }
  const busanExpress=model.trains.find(train=>['KTX','KTX-산천','SRT'].some(grade=>String(train.grade).startsWith(grade))&&train.stops.some((stop,index)=>stop.s==='청도'&&train.stops[index+1]?.s==='부산'));assert.ok(busanExpress,'청도-부산 고속열차가 필요합니다.');const busanRoute=trainTrackRoute(model,busanExpress),points=busanRoute.paths[0],cheongdo=points.findIndex(point=>point.name==='청도'),busan=points.findIndex((point,index)=>index>cheongdo&&point.name==='부산'),highSpeed=points.slice(cheongdo,busan+1).map(point=>point.coord);assert.ok(highSpeed.some(point=>Math.abs(point.lon-129.006082)<1e-6&&Math.abs(point.lat-35.395952)<1e-6));assert.ok(!highSpeed.some(point=>point.lon<128.85&&point.lat>35.47&&point.lat<35.53),'청도-부산 고속열차가 밀양 정차축을 사용합니다.');
  const routePoints=no=>trainTrackRoute(model,model.trains.find(train=>String(train.no)===no)).paths.flat().map(point=>point.coord),has=(points,lon,lat)=>points.some(point=>Math.abs(point.lon-lon)<1e-6&&Math.abs(point.lat-lat)<1e-6);
  const gangneung=routePoints('1234');assert.ok(has(gangneung,128.885778,37.739533));assert.ok(!has(gangneung,128.894021,37.758135));
  const yeongdong=routePoints('1503');assert.ok(has(yeongdong,127.793238,36.171838));assert.ok(!has(yeongdong,127.780379,36.174695));
  const daegu=routePoints('1117');assert.ok(has(daegu,128.963829,35.806281));assert.ok(!has(daegu,128.979131,35.834494));
  const pyeongchang=routePoints('698');assert.ok(has(pyeongchang,128.462296,37.464555));assert.ok(!has(pyeongchang,128.460107,37.495142));
  const seoulCity=routePoints('501'),hangangOrigin=routePoints('221');assert.ok(has(seoulCity,126.917462,37.501305));assert.ok(!has(seoulCity,126.87936,37.498845));assert.ok(has(hangangOrigin,126.87936,37.498845));assert.ok(!has(hangangOrigin,126.917462,37.501305));
  const mapoSeoul=routePoints('701');assert.ok(has(mapoSeoul,126.9714,37.557301));assert.ok(has(mapoSeoul,126.971424,37.540727));assert.ok(has(mapoSeoul,126.979654,37.535017));assert.ok(!has(mapoSeoul,126.973871,37.556136));assert.ok(!has(mapoSeoul,126.980917,37.554249));
  const jungang=routePoints('1062');assert.ok(has(jungang,128.693651,36.130482));assert.ok(!has(jungang,128.721492,36.170502));assert.ok(!has(jungang,128.696073,36.115641));
  const northbound=routePoints('8022');assert.ok(has(northbound,126.896959,37.376851));assert.ok(!has(northbound,126.891416,37.376859));assert.ok(!has(northbound,126.90716,37.371245));assert.ok(!has(northbound,126.904294,37.574218));
  const boeun=routePoints('1241');for(const [lon,lat] of [[127.734514,36.480797],[127.748419,36.479987],[127.760575,36.480469],[127.781009,36.471328]])assert.ok(has(boeun,lon,lat),`1241 보은-장안 복구 좌표 ${lon},${lat}`);
  const wine=routePoints('1396');
  for(const [lon,lat] of [[127.457234,36.314117],[127.446575,36.319394],[127.479309,36.332331]])assert.ok(has(wine,lon,lat),'1396 판암 남측 본선');
  assert.ok(!has(wine,127.475932,36.329923),'1396 북측 직결선');
  const snapshot=(from,to)=>({trainPhase:'running',now:500,nodes:[
   {s:from,coord:context.RailData.coordinate(from),depTime:0},
   {s:to,coord:context.RailData.coordinate(to),arrTime:1000}
  ]});
  const trainByNumber=no=>model.trains.find(train=>String(train.no)===no);
  const displayPoints=network.renderGeometry.flat().map(([lon,lat])=>({lon,lat}));
  const originalPoints=network.geometry.flat().map(([lon,lat])=>({lon,lat}));
  for(const [number,routePoint,recoveredPoint] of [
   ['4416',[126.814447,37.626409],[126.814447,37.626409]],
   ['813',[126.604599,35.111666],[126.587504,35.111626]]
  ]){
   assert.ok(has(routePoints(number),...routePoint),number);
   assert.ok(has(displayPoints,...recoveredPoint),number);
   assert.ok(!has(originalPoints,...recoveredPoint),number);
  }
  const mokpoTrain=trainByNumber('1277'),mokpoRoute=trainTrackRoute(model,mokpoTrain);
  assert.ok(has(routePoints('1277'),126.394246,34.803397));
  assert.deepEqual(mokpoRoute.incompleteStations,['목포']);
  assert.equal(mokpoRoute.verified,false);
  assert.equal(snapshotTrackCoordinate(model,mokpoTrain,snapshot('목포','남악')),null);
  const sejongRoute=trainTrackRoute(model,trainByNumber('481'));
  assert.ok(has(routePoints('481'),127.392842,36.469222));
  assert.ok(has(routePoints('481'),127.410478,36.348547));
  assert.ok(!has(routePoints('481'),127.312966,36.394473));
  assert.ok(!has(routePoints('481'),127.462049,36.330288));
  assert.ok(sejongRoute.paths.some(path=>path.at(-1).coord.lon===127.424365));
  assert.ok(sejongRoute.paths.some(path=>path[0].coord.lon===127.424627));
  assert.equal(snapshotTrackCoordinate(model,trainByNumber('481'),snapshot('세종','서대전')),null);
  for(const number of ['1166','1165']){
   const points=routePoints(number);
   assert.ok(has(points,127.493708,34.951402),number);
   assert.ok(!has(points,127.49119,34.945138),number);
  }
  const winePosition=snapshotTrackCoordinate(model,trainByNumber('1396'),snapshot('판암','대전'));
  assert.ok(winePosition.lat<36.323&&winePosition.lon>127.438&&winePosition.lon<127.45);
  assert.ok(snapshotTrackCoordinate(model,trainByNumber('1311'),snapshot('대전','옥천')).lat>36.326);
  assert.ok(snapshotTrackCoordinate(model,trainByNumber('630'),snapshot('서대전','내수')).lon<127.42);
  assert.ok(snapshotTrackCoordinate(model,trainByNumber('5354'),snapshot('북개천','구장')).lon<126.01);
  const panamTrainCounts=[0,0];
  for(const train of model.trains){
   if(!train.line.split('·').includes('경부선'))continue;
   const points=trainTrackRoute(model,train).paths.flat().map(point=>point.coord);
   for(const [index,[a,b,lon,lat]] of [['대전','판암',127.446575,36.319394],['판암','세천',127.479309,36.332331]].entries()){
    if(!train.stops.some((stop,i)=>stop.s===a&&train.stops[i+1]?.s===b||stop.s===b&&train.stops[i+1]?.s===a))continue;
    panamTrainCounts[index]++;
    assert.ok(has(points,lon,lat),`${train.no} ${a}–${b} 공용 본선`);
   }
  }
  assert.ok(panamTrainCounts.every(count=>count>0));
  for(const [no,from,to] of [['4401','주교','행신'],['4402','행신','주교']]){
   const position=snapshotTrackCoordinate(model,trainByNumber(no),snapshot(from,to));
   assert.ok(position.lon<126.825,no);
  }
  const restoredCorridors=[
   ['교외선','주교','행신',[126.814447,37.626409],[126.829952,37.630313]],
   ['중앙선','화본','신녕',[128.722036,36.092082],[128.727302,36.094804]],
   ['영동선','황지','태백황지',[128.964091,37.185785]],
   ['남부내륙선','하빈','성주',[128.362277,35.973709],[128.389552,35.90396]],
   ['충북선','서대전','내수',[127.37472,36.590043],[127.495685,36.613817]],
   ['만포선','순천비행장','북개천',[125.799931,39.625558],[126.032099,39.451882]],
   ['세종세천선','대전','옥천',[127.484468,36.334754],[127.470502,36.317142]]
  ];
  const coverage=new Map(restoredCorridors.map(([line])=>[line,new Set()]));
  const distance=(a,b)=>Math.hypot((a.lon-b.lon)*88,(a.lat-b.lat)*111);
  for(const train of model.trains){
   const route=trainTrackRoute(model,train);
   const uses=(line,a,b)=>train.line.split('·').includes(line)&&train.stops.some((stop,i)=>
    (stop.s===a&&train.stops[i+1]?.s===b)||(stop.s===b&&train.stops[i+1]?.s===a));
   const corridor=context.RailData.mainlineMap.routes.find(route=>route.id==='gyeongbu:0');
   const d=corridor.stations.findIndex(station=>station.name==='대전');
   const boundaries=[['회덕',corridor.segments[d-1][0]],['대전',corridor.segments[d-1].at(-1)]];
   const verifiedBoundary=boundaries.some(([station,[lon,lat]])=>route.paths.some((piece,i)=>{
    if(i===0)return false;
    const before=route.paths[i-1].at(-1),after=piece[0];
    return before.name===station&&after.name===station&&[before,after].some(point=>point.coord.lon===lon&&point.coord.lat===lat);
   }));
   const distinctTrackApproach=route.paths.some((piece,i)=>{
    const before=route.paths[i-1]?.at(-1),after=piece[0];
    return before?.name&&before.name===after.name&&!before.unconfirmedEdge&&!piece[1]?.unconfirmedEdge&&
      distance(before.coord,after.coord)>0;
   });
   const adjusted=uses('경부고속선','세종','서대전')||uses('전라선','북순천','순천')||uses('경전선','보성','조성')||verifiedBoundary||distinctTrackApproach;
   if(adjusted){
    assert.ok(route.paths.length>1&&route.missingSegments>0,train.no);
   }else {
    assert.equal(route.paths.length,1,train.no);
    assert.equal(route.missingSegments,0,train.no);
   }
   for(const path of route.paths){
   for(const [line,from,to,required,excluded] of restoredCorridors){
    if(!train.line.split('·').includes(line))continue;
    const a=path.findIndex(point=>point.name===from),b=path.findIndex(point=>point.name===to);
    if(a<0||b<0||path.slice(Math.min(a,b)+1,Math.max(a,b)).some(point=>point.name))continue;
    const leg=path.slice(Math.min(a,b),Math.max(a,b)+1).map(point=>point.coord);
    assert.ok(has(leg,...required),train.no+' '+line);
    if(excluded)assert.ok(!has(leg,...excluded),train.no+' '+line);
    coverage.get(line).add(a<b);
   }
   for(let index=1;index<path.length-1;index++){
    if(!path[index].name)continue;
    const incoming=distance(path[index-1].coord,path[index].coord),outgoing=distance(path[index].coord,path[index+1].coord),gap=distance(path[index-1].coord,path[index+1].coord);
    assert.ok(incoming>.8||outgoing>.8||gap>.3||incoming+outgoing<gap*2+.05,`${train.no} ${path[index].name} 역 진입 왕복`);
   }
  }
  }
  for(const [line,directions] of coverage)assert.equal(directions.size,2,line);
  const html=fs.readFileSync(path.join(sourceRoot,'index.html'),'utf8');
  assert.match(html,/src="js\/shared\/nimbi_rail_domain.js/);
  const original=fs.readFileSync(path.join(sourceRoot,'js/nimbi_rail.js'),'utf8');
  assert.doesNotMatch(original,/function getCarComposition\(/);
  assert.match(tokenSource(),/--c-ktx:#3b82f6/);
  assert.equal(context.RailData.cars('itx-sm')[2].totalSeats,46);
  assert.ok(context.RailData.cars('itx-sm')[2].facilities.start.some(f=>f.label==='AED'));
});
test('search rejects invalid dates, same stations and unsupported classes',()=>{
  for(const change of [{from:'없는 역'},{to:'서울'},{date:'2026-02-31'},{date:addDays(kstDate(),31)},{pax:0},{pax:7},{cls:'unknown'}]) assert.throws(()=>model.search({...q,...change}));
  assert.equal(kstDate(new Date('2026-10-29T16:00:00Z')),'2026-10-30');
});
test('search respects direction, timed service stops, grade and sort',()=>{
  const results=model.search(q);assert.ok(results.length>0);
  for(const r of results) {assert.ok(r.seg.fi<r.seg.ti);assert.equal(r.seg.stops[r.seg.fi].s,q.from);assert.equal(r.seg.stops[r.seg.ti].s,q.to);}
  const fares=Array.from(model.search({...q,sort:'fare'}),r=>r.fare);assert.deepEqual(fares,[...fares].sort((a,b)=>a-b));
  const late=Array.from(model.search({...q,sort:'departure-desc'}),r=>r.departure);assert.deepEqual(late,[...late].sort((a,b)=>b-a));
  const arrivals=Array.from(model.search({...q,sort:'arrival'}),r=>r.arrival);assert.deepEqual(arrivals,[...arrivals].sort((a,b)=>a-b));
  assert.ok(model.search({...q,grade:'SRT'}).every(r=>r.train.grade==='SRT'));
  assert.equal(model.segment({stops:[{s:'A',dep:'08:00'},{s:'B',arr:'08:20',dep:null},{s:'C',arr:'09:00'}]},'A','B'),null);
});
test('search applies an inclusive recommended departure window',()=>{
 const rows=model.search({...q,after:'10:00',before:'12:00'});assert.ok(rows.length>0);assert.ok(rows.every(row=>{const [hour,minute]=row.seg.dep.split(':').map(Number),value=hour*60+minute;return value>=600&&value<=720;}));
 assert.throws(()=>model.search({...q,before:'25:00'}),/종료 시각/);
});
test('seat layout preserves missing seats and real numbering',()=>{
  const cars=context.RailData.cars('itx-sm');assert.equal(cars[0].missingSeats.length,2);
  assert.equal(context.RailData.seatId(context.RailData.cars('mgh')[0],1,'1'),'1호차 3번');
  const r=candidate();const seats=model.seats(r.train,q).flatMap(c=>c.seats);assert.equal(new Set(seats.map(s=>s.id)).size,seats.length);
});
test('booking persists separately, rejects duplicate seats and cancels without money',()=>{
  reset();const r=candidate(),draft=draftFor(r),ticket=model.book(draft);
  assert.equal(model.read().tickets.length,1);assert.equal(ticket.paymentMode,'virtual');assert.equal('names' in ticket,false);assert.equal(memory.has('nimbi_tickets'),false);
  assert.throws(()=>model.book(draft),/좌석 상태/);
  model.cancel(ticket.id);assert.equal(model.read().tickets[0].status,'cancelled');
  assert.equal(model.read().tickets[0].refund,ticket.totalFare);
  assert.throws(()=>model.cancel(ticket.id),/이미/);
});
test('change is atomic and keeps the original if replacement validation fails',()=>{
  reset();const a=candidate(),ticket=model.book(draftFor(a));
  const b=model.search(q).find(r=>r.key!==a.key&&model.availability(r.train,q).available>0);
  const replacement=draftFor(b);assert.throws(()=>model.book({...replacement,seats:['invalid']},ticket.id));
  assert.equal(model.read().tickets[0].status,'active');
  const next=model.book(replacement,ticket.id);assert.equal(model.read().tickets[0].status,'changed');assert.equal(next.replaces,ticket.id);
});
test('anonymous booking, discounts, read-only storage and corrupted storage fail honestly',()=>{
  reset();const r=candidate(),draft=draftFor(r);
  assert.throws(()=>model.book({...draft,discount:'fake'}),/할인/);
  const ticket=model.book({...draft,discount:'child'});assert.equal(ticket.totalFare,context.RailData.discount(r.fare,'child'));
  const broken=createModel(context.RailData,{getItem:()=>null,setItem(){throw Error('Quota exceeded');}});
  assert.throws(()=>broken.save(broken.read()),/예약을 저장하지 못했습니다/);
  memory.set(STORE_KEY,'broken');assert.throws(()=>model.read(),/읽을 수/);assert.equal(memory.get(STORE_KEY),'broken');reset();
});
test('wait records do not create tickets or imaginary queue positions',()=>{
  reset();const r=candidate();model.watch(r.key,q);model.watch(r.key,q);
  assert.equal(model.read().watches.length,1);assert.equal(model.read().tickets.length,0);assert.equal(model.read().watches[0].queuePosition,undefined);
});
test('same-day search excludes departures at or before the Korean current instant',()=>{
 reset();const r=model.search(q)[0],fixed=new Date(`${q.date}T${r.seg.dep.padStart(5,'0')}:00+09:00`),atDeparture=createModel(context.RailData,storage,()=>fixed);
 const rows=atDeparture.search(q);assert.ok(rows.length>0);assert.ok(rows.every(x=>atDeparture.departure(x.seg,q.date)>fixed));assert.ok(!rows.some(x=>x.key===r.key));
 const withDeparted=atDeparture.search({...q,hideDeparted:false});assert.ok(withDeparted.some(x=>x.key===r.key&&x.departed));
 const tomorrow={...q,date:addDays(q.date,1)};assert.ok(atDeparture.search(tomorrow).some(x=>x.key===r.key));
 const justBefore=createModel(context.RailData,storage,()=>new Date(+fixed-1000));assert.ok(justBefore.search(q).some(x=>x.key===r.key));
});
test('multi-leg booking writes once, validates all legs first and cancels as a group',()=>{
 reset();const a=candidate(),backQ={...q,from:q.to,to:q.from,date:addDays(q.date,1)},b=candidate(backQ),first=draftFor(a),second=draftFor(b,backQ);
 assert.throws(()=>model.bookMany([first,{...second,seats:['invalid']}],{type:'roundtrip'}),/좌석/);assert.equal(model.read().tickets.length,0);
 const group=model.bookMany([first,second],{type:'roundtrip'});assert.equal(group.length,2);assert.equal(group[0].groupId,group[1].groupId);assert.equal(group[0].groupType,'roundtrip');assert.ok(group[0].fromStationId.startsWith('nimby:'));assert.equal(group[0].fromStationId,model.stationRecords.find(s=>s.name===q.from).id);assert.ok(group[0].arrival);
 model.cancel(group[1].id);assert.ok(model.read().tickets.every(t=>t.status==='cancelled'));
 model.removeHistory(group[0].id);assert.equal(model.read().tickets.length,0);
});
test('overlapping legs and readonly storage never leave a partial journey',()=>{
 reset();const a=candidate(),first=draftFor(a);
 assert.throws(()=>model.bookMany([first,{...first}]),/겹칩니다/);assert.equal(model.read().tickets.length,0);
 const broken=createModel(context.RailData,{getItem:()=>null,setItem(){throw Error('Quota');}});assert.throws(()=>broken.bookMany([first]),/예약을 저장하지 못했습니다/);assert.equal(model.read().tickets.length,0);
});
test('per-passenger discounts, automatic seats and pass records use canonical rules',()=>{
 reset();const pairQ={...q,pax:2},a=candidate(pairQ),assignment=model.autoAssign(a.train,pairQ,'window');assert.equal(assignment.seats.length,2);assert.equal(new Set(assignment.seats).size,2);
 const draft={...draftFor(a,pairQ),seats:assignment.seats,discounts:['none','child']};const [ticket]=model.bookMany([draft],{type:'pass',pass:{name:'주간 일정'}});
 assert.equal(ticket.totalFare,a.fare+context.RailData.discount(a.fare,'child'));assert.equal(model.read().passes[0].id,ticket.passId);assert.equal(ticket.groupId,undefined);
 assert.throws(()=>model.removeHistory(ticket.id),/예정된/);
});

test('1495 and 1496 follow the underlying Gyeongbu track at Munui in both directions',()=>{
 const source=context.RailData.latestMap.tracks[146].map(([lon,lat])=>mercatorPoint({lon,lat},19));
 for(const [number,date] of [['1495','2026-11-01'],['1496','2026-11-01']]){
  const train=model.trains.find(train=>String(train.no)===number),route=trainTrackRoute(model,train);
  const stops=model.data.stops(train),query={from:stops[0].s,to:stops.at(-1).s,date};
  const snapshot=operationSnapshot(model,train,query,new Date(date+'T11:00:00Z'));
  const motion=prepareTrainMotion(route,snapshot);
  const from=motion.stops.find(stop=>stop.s===(number==='1495'?'상당':'문의'));
  const to=motion.stops.find(stop=>stop.s===(number==='1495'?'문의':'상당'));
  for(let count=1;count<20;count++){
   const current=trainMotionAt(motion,from.depTime+(to.arrTime-from.depTime)*count/20);
   assert.ok(current.coord,number+' 위치 미표시');
   const point=mercatorPoint(current.coord,19);
   assert.ok(source.slice(1).some((b,index)=>{
    const a=source[index],dx=b.x-a.x,dy=b.y-a.y,d=Math.hypot(dx,dy);
    return d>0&&Math.abs((point.x-a.x)*dy-(point.y-a.y)*dx)<d*.001&&
     (point.x-a.x)*dx+(point.y-a.y)*dy>=0&&(point.x-b.x)*dx+(point.y-b.y)*dy<=0;
   }),number+' 원본 본선 이탈');
  }
 }
});

test('known junction gaps get display connectors without joining motion paths',()=>{
 const train=model.trains.find(item=>String(item.no)==='481');
 const route=trainTrackRoute(model,train);
 const east=route.junctions.find(gap=>gap.name==='세종–서대전 접속부');
 assert.ok(east);
 assert.equal(east.verified,false);
 const stationArrival=route.paths.find(path=>path.at(-1).name==='서대전');
 const arrival=stationArrival.at(-1).coord,previous=stationArrival.at(-2).coord;
 const departure=route.paths.find(path=>path[0].name==='서대전')[0].coord;
 assert.deepEqual([arrival,departure].map(({lon,lat})=>[lon,lat]),
  Array.from(context.RailData.latestMap.tracks[4243],point=>Array.from(point)).reverse());
 assert.ok((arrival.lat-previous.lat)*(departure.lat-arrival.lat)<0,
  'the source connector heads back toward the arrival approach');
 assert.equal(route.junctions.some(gap=>gap.name==='서대전'),false);
 assert.ok(route.paths.some(path=>path.at(-1).coord.lon===east.anchors[1].lon));
 assert.ok(route.paths.some(path=>path[0].coord.lon===east.anchors[2].lon));
});

test('2533 and 2534 follow the monotone Boseong–Joseong mainline and position on both sides',()=>{
 for(const number of ['2533','2534']){
  const train=model.trains.find(train=>String(train.no)===number);
  const route=trainTrackRoute(model,train);
  const fork=route.junctions.find(gap=>gap.allowPositionOnEitherSide);
  assert.ok(fork,number);
  assert.equal(fork.verified,false);
  const stops=model.data.stops(train);
  const query={from:stops[0].s,to:stops.at(-1).s,date:'2026-11-01'};
  const motion=prepareTrainMotion(route,operationSnapshot(model,train,query,new Date('2026-11-01T08:00:00Z')));
  const index=motion.stops.findIndex(stop=>stop.s===(number==='2533'?'보성':'조성'));
  const leg=motion.legs[index];
  assert.ok(leg,number);
  const direction=number==='2533'?1:-1;
  assert.ok(leg.points.every((point,i)=>!i||(point.lon-leg.points[i-1].lon)*direction>=0),number);
  const from=motion.stops[index],to=motion.stops[index+1];
  for(const rate of [.25,.85]){
   assert.ok(trainMotionAt(motion,from.depTime+(to.arrTime-from.depTime)*rate).coord,number);
  }
 }
});

test('1137 has one eastbound rail path from Sadeung to its Gohyeon stop',()=>{
 const train=model.trains.find(train=>String(train.no)==='1137');
 const route=trainTrackRoute(model,train);
 const path=route.paths.find(path=>path.some(point=>point.name==='사등')&&path.some(point=>point.name==='고현'));
 assert.ok(path);
 const leg=path.slice(path.findIndex(point=>point.name==='사등'),path.findIndex(point=>point.name==='고현')+1);
 assert.ok(leg.some(point=>point.coord.lon===128.624426));
 assert.ok(leg.slice(1).every((point,index)=>!point.unconfirmedEdge&&point.coord.lon>leg[index].coord.lon));
 assert.ok(leg.at(-1).coord.lon<128.628132);
});

test('every scheduled train has continuous display motion, including the Jeolla line',()=>{
 const date='2026-11-03',now=new Date(date+'T12:00:00+09:00');
 let trains=0,jeolla=0,estimatedJeolla=0;
 for(const train of model.trains){
  const query=trainRunQuery(model,train,date);
  assert.ok(query,train.no);
  const snapshot=operationSnapshot(model,train,query,now);
  if(snapshot.trainPhase==='cancelled')continue;
  const route=trainDisplayRoute(model,train),motion=prepareTrainMotion(route,snapshot);
  assert.equal(route.paths.length,1,train.no);
  const svg=selectedRoutePath(route.paths,route.junctions,coord=>mercatorPoint(coord,12));
  assert.equal(svg.match(/M/g)?.length,1,train.no);
  const onJeolla=train.line.split('·').includes('전라선');
  trains++;
  if(onJeolla)jeolla++;
  for(const [index,leg] of motion.legs.entries()){
   const from=motion.stops[index],to=motion.stops[index+1];
   const label=train.no+' '+from.s+'–'+to.s;
   assert.ok(leg,label);
   if(onJeolla&&leg.unconfirmed.some(Boolean))estimatedJeolla++;
   const departure=from.depTime??from.arrTime,arrival=to.arrTime??to.depTime;
   for(const time of [departure,Math.round((departure+arrival)/2),arrival-1]){
    const position=trainMotionAt(motion,time)?.coord;
    assert.ok(Number.isFinite(position?.lon)&&Number.isFinite(position?.lat),label);
   }
  }
 }
 assert.ok(trains>1800&&jeolla>100&&estimatedJeolla>0);
});

test('Suncheon–Byeollyang trains and the base map share the corrected west approach',()=>{
 const network=buildRailNetwork(model);
 const chords=[
  ['127.48622,34.935203','127.500299,34.947348'],
  ['127.486269,34.935183','127.503903,34.945655']
 ];
 const hasChord=(paths,[a,b])=>paths.some(path=>path.some((point,i)=>
  point.join()===a&&path[i+1]?.join()===b||point.join()===b&&path[i+1]?.join()===a));
 for(const chord of chords){
  assert.ok(hasChord(network.geometry,chord));
  assert.ok(!hasChord(network.renderGeometry,chord));
 }
 const directions=new Set();
 for(const train of model.trains){
  const i=train.stops.findIndex((stop,index)=>['순천','별량'].includes(stop.s)&&
   ['순천','별량'].includes(train.stops[index+1]?.s)&&stop.s!==train.stops[index+1].s);
  if(i<0)continue;
  directions.add(train.stops[i].s);
  const route=trainDisplayRoute(model,train);
  assert.equal(route.paths.length,1,train.no);
  const path=route.paths[0],from=path.findIndex(point=>point.name===train.stops[i].s);
  const to=path.findIndex((point,j)=>j>from&&point.name===train.stops[i+1].s);
  assert.ok(from>=0&&to>from,train.no);
  assert.ok(path.slice(from,to+1).some(({coord,unconfirmedEdge})=>
   coord.lon>127.494&&coord.lon<127.497&&coord.lat>34.948&&unconfirmedEdge),train.no);
 }
 assert.equal(directions.size,2);
});

test('Gyeongjeon through trains cross Suncheon station once on the direct approaches',()=>{
 const directions=new Set();
 for(const train of model.trains){
  const i=train.stops.findIndex(({s},index)=>
   s==='순천'&&[train.stops[index-1]?.s,train.stops[index+1]?.s].sort().join('|')==='남광양|별량');
  if(i<0)continue;
  const eastbound=train.stops[i-1].s==='별량',direction=eastbound?1:-1;
  directions.add(direction);
  const route=trainDisplayRoute(model,train);
  assert.equal(route.paths.length,1,train.no);
  const path=route.paths[0],station=path.findIndex(point=>point.name==='순천');
  assert.ok(station>=0,train.no);
  const local=path.filter(({coord})=>coord.lon>=127.485&&coord.lon<=127.516&&coord.lat<34.96);
  assert.ok(local.length>12,train.no);
  assert.ok(local.some(({coord})=>coord.lon>127.504&&coord.lat<34.946),train.no);
  assert.ok(local.every(({coord},index)=>index===0||
   direction*(coord.lon-local[index-1].coord.lon)>=0),train.no);
 }
 assert.equal(directions.size,2);
});

test('Jeolla trains use both Gui bends and pass through Unam without doubling back',()=>{
 const directions=new Set();
 for(const train of model.trains){
  const i=train.stops.findIndex(({s},index)=>s==='운암'&&
   [train.stops[index-1]?.s,train.stops[index+1]?.s].sort().join('|')==='임실|전주');
  if(i<0)continue;
  const southbound=train.stops[i-1].s==='전주';
  directions.add(southbound);
  const path=trainDisplayRoute(model,train).paths[0];
  const expected=southbound?[[127.120863,35.708806],[127.119593,35.697395]]:
   [[127.120919,35.708809],[127.119646,35.697406]];
  for(const [lon,lat] of expected)assert.ok(path.some(({coord})=>coord.lon===lon&&coord.lat===lat),train.no);
  const unam=path.findIndex(point=>point.name==='운암'),direction=southbound?-1:1;
  assert.ok(unam>0&&unam<path.length-1,train.no);
  assert.ok(direction*(path[unam].coord.lat-path[unam-1].coord.lat)>0,train.no);
  assert.ok(direction*(path[unam+1].coord.lat-path[unam].coord.lat)>0,train.no);
 }
 assert.equal(directions.size,2);
});

test('Seoul high-speed services follow the bypass and keep their assigned platforms',()=>{
 const modelTrains=['1','2','501','502'].map(no=>model.trains.find(train=>String(train.no)===no));
 for(const train of modelTrains){
  const route=trainDisplayRoute(model,train),path=route.paths[0];
  const a=path.findIndex(p=>p.name==='서울'),b=path.findIndex(p=>p.name==='병목안');
  assert.ok(a>=0&&b>=0,train.no);
  const city=path.slice(Math.min(a,b),Math.max(a,b)+1);
  assert.ok(city.some(({coord})=>coord.lon===126.964471||coord.lon===126.964514),train.no);
  assert.ok(!city.some(({coord,name})=>name==='한강로'||coord.lon===126.964628&&coord.lat===37.529971),train.no);
  const date='2026-11-03',query=trainRunQuery(model,train,date);
  const snapshot=operationSnapshot(model,train,query,new Date(date+'T12:00:00+09:00'));
  assert.equal(snapshot.nodes.find(node=>node.s==='서울').platform,model.data.platform(train.no,'서울'));
 }
});

test('Suwon through trains use distinct track anchors for the recorded platform pair',()=>{
 const anchors=['1001','1002'].map((no,index)=>{
  const train=model.trains.find(item=>String(item.no)===no);
  assert.equal(model.data.platform(train.no,'수원'),index+2);
  const path=trainDisplayRoute(model,train).paths[0];
  const at=path.findIndex(point=>point.name==='수원');
  assert.ok(at>0&&path[at].fixedAnchor);
  assert.ok(!path[at].unconfirmedEdge&&!path[at+1].unconfirmedEdge);
  return path[at].coord;
 });
 assert.ok(anchors[0].lon<anchors[1].lon);
});

test('Cheonan high-speed and conventional trains approach on their own lanes without reversing',()=>{
 for(const [no,pivot] of [
  ['575',[127.152777,36.825402]],['576',[127.152833,36.825399]],
  ['601',[127.149599,36.825749]],['602',[127.149655,36.825751]],
  ['1001',[127.149599,36.825749]],['1002',[127.149655,36.825751]],
  ['1301',[127.149599,36.825749]],['1302',[127.149655,36.825751]]
 ]){
  const train=model.trains.find(t=>String(t.no)===no),route=trainDisplayRoute(model,train);
  assert.equal(route.paths.length,1,no);
  const local=route.paths[0].filter(({coord})=>coord.lat>=36.799&&coord.lat<=36.843&&coord.lon>127.14&&coord.lon<127.16);
  assert.ok(local.some(({coord})=>coord.lon===pivot[0]&&coord.lat===pivot[1]),no);
  assert.equal(local.filter(point=>point.name==='천안').length,1,no);
  const direction=Number(no)%2?-1:1;
  assert.ok(local.every(({coord},i)=>!i||direction*(coord.lat-local[i-1].coord.lat)>=0),no);
 }
});

test('Jiksan uses separate connector and conventional tracks in both directions',()=>{
 for(const [no,source,metro] of [
  ['111',[127.147235,36.867537],[127.130651,36.902491]],
  ['112',[127.14729,36.867545],[127.130604,36.902467]],
  ['601',[127.147235,36.867537],[127.130651,36.902491]],
  ['602',[127.14729,36.867545],[127.130604,36.902467]],
  ['1001',[127.130741,36.898127],[127.130604,36.902467]],
  ['1002',[127.130794,36.898143],[127.130604,36.902467]],
 ]){
  const train=model.trains.find(t=>String(t.no)===no);
  const {paths}=trainDisplayRoute(model,train);
  assert.equal(paths.length,1,no);
  const local=paths[0].map(({coord})=>coord).filter(({lon,lat})=>lon>127.12&&lon<127.16&&lat>36.84&&lat<36.916);
  const has=([x,y])=>local.some(({lon,lat})=>lon===x&&lat===y);
  assert.ok(has(source),no);
  assert.ok(!has(metro),no);
  const sign=Number(no)%2?-1:1;
  assert.ok(local.every(({lat},i)=>!i||sign*(lat-local[i-1].lat)>=0),no);
 }
});

test('identified Gumi and Busan approach loops are replaced by source track',()=>{
 const route=no=>trainDisplayRoute(model,model.trains.find(t=>String(t.no)===no)).paths[0];
 const gumi=route('3'),i=gumi.findIndex(point=>point.name==='구미');
 assert.ok(gumi[i].fixedAnchor);
 const local=gumi.slice(i-5,i+5);
 assert.ok(local.every((point,j)=>!j||point.coord.lon>=local[j-1].coord.lon));
 const busan=route('1');
 assert.equal(busan.at(-1).name,'부산');
 assert.ok(busan.at(-1).fixedAnchor);
 assert.ok(busan.at(-1).coord.lat<busan.at(-2).coord.lat);
 assert.ok(!busan.at(-1).unconfirmedEdge);
});

test('photographed hubs use the selected sections of the original save',()=>{
 const {geometry,stationByName}=buildRailNetwork(model);
 const expected=new Map([['포항',[8]],['강릉',[6]],['오산',[9,2]],['서청주',[4,2]]]);
 const stations=[...expected.keys()].map(name=>stationByName.get(name));
 const layouts=buildStationLayouts(stations,geometry);
 const key=(a,b)=>[a.join(','),b.join(',')].sort().join('|');
 const segments=new Set(geometry.flatMap(path=>path.slice(1).map((point,i)=>key(path[i],point))));
 for(const [name,counts] of expected){
  const {corridors}=layouts.get(name);
  assert.deepEqual(corridors.map(corridor=>corridor.lanes.length),counts,name);
  for(const corridor of corridors)for(const lane of corridor.lanes){
   assert.ok(segments.has(key(...lane.source)),name);
  }
 }
 assert.equal(layouts.get('오산').corridors[0].lanes.filter(lane=>lane.role==='through').length,2);
 for(const [name,no] of [['포항','231'],['강릉','751'],['서청주','111']]){
  const route=trainDisplayRoute(model,model.trains.find(train=>String(train.no)===no));
  const stop=route.paths.flat().find(point=>point.name===name&&point.stop);
  assert.ok(stop?.fixedAnchor,no);
  assert.equal(stop.unconfirmedEdge,false,no);
 }
});

test('Jakcheon–Gangjin background track follows the 1926 display route',()=>{
 const network=buildRailNetwork(model);
 const train=model.trains.find(item=>String(item.no)==='1926');
 const path=trainDisplayRoute(model,train).paths.find(points=>points.some(point=>point.name==='작천'));
 const a=path.findIndex(point=>point.name==='작천'),b=path.findIndex(point=>point.name==='강진');
 assert.ok(a>b&&b>=0);
 const expected=path.slice(b,a+1).reverse().map(({coord})=>[coord.lon,coord.lat]);
 assert.deepEqual(network.renderGeometry.at(-1),expected);
 assert.ok(!network.routingGeometry.some(track=>JSON.stringify(track)===JSON.stringify(expected)));
});

test('passenger layer retains Jochiwon, Bugang and historic train corridors without editing the source',()=>{
 const network=buildRailNetwork(model);
 const baseline=[network.geometry,network.routingGeometry].map(value=>JSON.stringify(value));
 const {sourcePaths:stroke}=passengerDisplayAudit(model);
 const key=(a,b)=>[a.join(','),b.join(',')].sort().join('|');
 const edges=new Set(stroke.flatMap(path=>path.slice(1).map((b,i)=>key(path[i],b))));
 assert.ok(edges.has(key([127.307672,36.604176],[127.305161,36.603198])));
 assert.ok(edges.has(key([127.336053,36.610788],[127.337207,36.609919])));
 assert.ok(stroke.length<network.renderGeometry.length/2);
 for(const no of ['111','575','81','1001','1166','1926']){
  const train=model.trains.find(item=>String(item.no)===no);
  const raw=trainDisplayRoute(model,train),display=passengerTrainRoute(model,train);
  assert.deepEqual(display.paths.map(p=>p.map(x=>x.coord)),raw.paths.map(p=>p.map(x=>x.coord)),no);
  assert.ok(display.visiblePaths.length,no);
 }
 assert.deepEqual([network.geometry,network.routingGeometry].map(value=>JSON.stringify(value)),baseline);
});

test('an operational fallback cannot become a national background track',()=>{
 const network=buildRailNetwork(model);
 const stroke=passengerDisplayGeometry(model);
 const raw=new Set(network.geometry.flatMap(path=>path.map(point=>point.join(','))));
 const key=(a,b)=>[a.join(','),b.join(',')].sort().join('|');
 const background=new Set(stroke.flatMap(path=>path.slice(1).map((b,i)=>key(path[i],b))));
 const train=model.trains.find(item=>String(item.no)==='1198');
 const route=passengerTrainRoute(model,train);
 const synthetic=route.paths.flatMap(path=>path.slice(1).flatMap((point,i)=>{
  const endpoints=[path[i].coord,point.coord].map(({lon,lat})=>[lon,lat]);
  return point.unconfirmedEdge&&endpoints.every(value=>!raw.has(value.join(',')))?[key(...endpoints)]:[];
 }));
 assert.ok(synthetic.length);
 assert.ok(synthetic.some(edge=>!background.has(edge)));
 assert.ok(background.has(key([126.799661,34.677427],[126.802807,34.664719])));
});

test('overview derives source strokes and bounded tapers, keeping both Cheongju approaches',()=>{
 const network=buildRailNetwork(model),source=JSON.stringify(network.renderGeometry),routing=JSON.stringify(network.routingGeometry);
 const key=(a,b)=>[a.join(','),b.join(',')].sort().join('|');
 const edges=paths=>new Set(paths.flatMap(path=>path.slice(1).flatMap((b,i)=>b.join(',')!==path[i].join(',')?[key(path[i],b)]:[])));
 const allowed=edges(network.renderGeometry),{sourcePaths,joins}=passengerDisplayAudit(model),drawn=edges(sourcePaths);
 assert.ok(joins.length>0);
 const degrees=paths=>{
  const graph=new Map();
  for(const path of paths)for(let i=1;i<path.length;i++){
   const a=path[i-1].join(','),b=path[i].join(',');
   if(a===b)continue;
   if(!graph.has(a))graph.set(a,new Set());if(!graph.has(b))graph.set(b,new Set());
   graph.get(a).add(b);graph.get(b).add(a);
  }
  return graph;
 };
 const beforeDegrees=degrees(sourcePaths),afterDegrees=degrees(passengerDisplayGeometry(model));
 const countOpen=graph=>[...graph.values()].filter(neighbors=>neighbors.size===1).length;
 assert.ok(countOpen(afterDegrees)<countOpen(beforeDegrees)*.55,'collapsed approach gaps should be significantly reduced');
 // Cheonan's south-west approach diverges before aligning with the retained
 // station spine. Keep both verified source bends rather than stopping short.
 for(const point of ['127.143681,36.804712','127.143717,36.804678']){
  assert.ok(afterDegrees.get(point)?.size>=2,'Cheonan approach cut: '+point);
  assert.ok(joins.some(join=>join.from?.join(',')===point),'Cheonan verified bend merge: '+point);
 }
 assert.ok(drawn.has(key([127.143681,36.804712],[127.144642,36.805675])));
 for(const join of joins){
  assert.ok(afterDegrees.get(join.path[0].join(','))?.size>=2,'the approach must reach its join');
  assert.ok(afterDegrees.get(join.path.at(-1).join(','))?.size>=2,'the representative must share the join anchor');
  assert.ok(allowed.has(join.source),join.source);
  assert.ok(drawn.has(join.representative),join.representative);
  assert.ok(join.offset<=(join.scope==='station'?210:35));
  const [a,b]=join.path.length?[join.path[0],join.path.at(-1)]:[];
  assert.ok(Math.hypot((a[0]-b[0])*89000,(a[1]-b[1])*111000)<=330.001);
 }
 assert.ok(drawn.size>8000 && drawn.size<allowed.size/2);
 for(const e of drawn)assert.ok(allowed.has(e),e);
 // Bukcheongju continuous through track; do not draw an authored short return.
 assert.ok(drawn.has(key([127.40827,36.70996],[127.41871,36.703138])));
 assert.ok(drawn.has(key([127.41871,36.703138],[127.428166,36.697832])));
 assert.ok(!drawn.has(key([127.41871,36.703138],[127.41607,36.704899])));
 // West Cheongju curves/branches and the existing distinct crossing.
 for(const [a,b] of [
  [[127.495146,36.669458],[127.494531,36.668639]],
  [[127.469951,36.642833],[127.467344,36.642959]],
  [[127.465962,36.673751],[127.453939,36.669367]],
 ])assert.ok(drawn.has(key(a,b)),key(a,b));
 assert.equal(JSON.stringify(network.renderGeometry),source);
 assert.equal(JSON.stringify(network.routingGeometry),routing);
});

test('West Daejeon overview keeps the continuous real trunk and only moves its display marker',async()=>{
 const {passengerDisplayCoordinate}=await import('../js/rail-map.js');
 const network=buildRailNetwork(model),west=network.stationByName.get('서대전'),before=JSON.stringify(west.coord);
 const source=network.renderGeometry.find(path=>path[0].join(',')==='127.420752,36.369497'&&path.at(-1).join(',')==='127.381567,36.296054');
 assert.ok(source);
 const k=(a,b)=>[a.join(','),b.join(',')].sort().join('|');
 const visible=new Set(passengerDisplayAudit(model).sourcePaths.flatMap(p=>p.slice(1).map((b,i)=>k(p[i],b))));
 for(let i=1;i<source.length;i++){
  const a=source[i-1],b=source[i];
  if(a.join(',')===b.join(',')||Math.min(a[1],b[1])<36.3164||Math.max(a[1],b[1])>36.3264)continue;
  assert.ok(visible.has(k(a,b)),k(a,b));
 }
 const display=passengerDisplayCoordinate(model,west.coord);
 assert.ok(Math.hypot((display.lon-west.coord.lon)*89000,(display.lat-west.coord.lat)*111000)<210);
 assert.notEqual(display.lon,west.coord.lon);
 assert.equal(JSON.stringify(west.coord),before);
});

test('large station display centers are stable regardless of selected platform or approach',async()=>{
 const {passengerDisplayStationCoordinate,passengerDisplayCoordinate}=await import('../js/rail-map.js');
 const {stationTrackProjection}=await import('../js/rail-infrastructure.js');
 const network=buildRailNetwork(model),stationCoords=JSON.stringify(network.stations.map(s=>s.coord)),geometry=JSON.stringify(network.renderGeometry);
 const overview=passengerDisplayGeometry(model),layout=buildStationLayouts(network.stations,network.geometry);
 const hubs=network.stations.filter(s=>s.platformNumbers.size>=5);
 assert.ok(hubs.length>=25);
 for(const station of hubs){
  const a=passengerDisplayStationCoordinate(model,station);
  const north={lon:station.coord.lon,lat:station.coord.lat+.006},south={lon:station.coord.lon-.006,lat:station.coord.lat};
  assert.deepEqual(passengerDisplayStationCoordinate(model,station,north),a,station.name);
  assert.deepEqual(passengerDisplayStationCoordinate(model,station,south),a,station.name);
  assert.ok(a,station.name+' missing representative point');
  // Sariwon's older label is not the current game service station.
  const center=station.name==='사리원'?model.data.latestMap.stations.find(s=>s.id==='1125900079988738'):station.coord;
  assert.ok(center&&Math.hypot((a.lon-center.lon)*89000,(a.lat-center.lat)*111000)<=(station.name==='사리원'?30:420.1),station.name);
  if(layout.get(station.name)?.corridors.some(c=>c.lanes.length>=3)){
   assert.ok(overview.some(path=>path.slice(1).some((b,i)=>stationTrackProjection([a.lon,a.lat],path[i],b,0.1))),station.name+' not on representative');
  }
 }
 const ordinary=network.stations.find(s=>s.platformNumbers.size<5&&s.stopping);
 const anchor={lon:ordinary.coord.lon+.0001,lat:ordinary.coord.lat};
 assert.ok(passengerDisplayStationCoordinate(model,ordinary,anchor));
 assert.equal(JSON.stringify(network.stations.map(s=>s.coord)),stationCoords);
 assert.equal(JSON.stringify(network.renderGeometry),geometry);
});

test('Pyeongtaek and Jeonju preserve the passenger main line in the overview',()=>{
 const paths=passengerDisplayGeometry(model);
 const edges=paths.flatMap(path=>path.slice(1).map((b,i)=>[path[i],b]));
 const crosses=(lat,min,max)=>edges.filter(([a,b])=>{
  if(a[1]===b[1])return false;
  const t=(lat-a[1])/(b[1]-a[1]),lon=a[0]+(b[0]-a[0])*t;
  return t>0&&t<1&&lon>min&&lon<max;
 });
 assert.equal(crosses(35.817,127.110,127.114).length,1,'Samcheon crossing');
 assert.equal(crosses(36.9908,127.083,127.088).length,1,'Pyeongtaek station');
});

test('all displayed station icons are attached to a drawn rail near the station',async()=>{
 const {passengerDisplayStationCoordinate,passengerDisplayWaypointStation}=await import('../js/rail-map.js');
 const {stationTrackProjection}=await import('../js/rail-infrastructure.js');
 const paths=passengerDisplayGeometry(model);
 const {stations}=buildRailNetwork(model);
 // Unresolved stops from the legacy coordinate/visible rail mismatch audit;
 // these are tracked explicitly and must not grow or silently pass.
 const unresolvedPassenger=new Set(['평강','숙천','혜산']);
 const intentionallyUnshown=new Set(['수안읍','신계읍','이천읍','화천','성천']);
 const excluded=new Set([...unresolvedPassenger,...intentionallyUnshown]);
 const missing=new Set();
 for(const station of stations){
  const coordinate=passengerDisplayStationCoordinate(model,station);
  if(!coordinate){missing.add(station.name);continue;}
  const point=[coordinate.lon,coordinate.lat];
  assert.ok(paths.some(path=>path.some((b,i)=>b.join()===point.join()||
   i>0&&stationTrackProjection(point,path[i-1],b,.02))),station.name);
 }
 assert.deepEqual(missing,excluded);
 const stopping=new Set(stations.filter(s=>s.stopping).map(s=>s.name));
 assert.equal(stopping.size,388);
 assert.deepEqual(new Set([...missing].filter(name=>stopping.has(name))),unresolvedPassenger);
 // Exercise the same route waypoints as the selected-train renderer, not
 // just default station coordinates. Track-specific anchors must never
 // hide a station that already has a valid representative point.
 const signatures=new Set(),selectedMissing=new Set(),selectedNames=new Set(),unmapped=new Set(),checked=new Set();
 for(const train of model.trains){
  const signature=JSON.stringify([train.grade,train.line,train.stops.map(s=>[
   s.s,s.geoKey,Boolean(s.arr||s.dep),model.data.isPass?.(train,s.s),model.data.platform?.(train.no,s.s),
  ])]);
  if(signatures.has(signature))continue;signatures.add(signature);
  for(const waypoint of passengerTrainRoute(model,train).waypoints.filter(p=>p.stop)){
   const station=passengerDisplayWaypointStation(model,waypoint);
   if(!station){unmapped.add(waypoint.stationName||waypoint.name);continue;}
   selectedNames.add(station.name);
   const coordinate=passengerDisplayStationCoordinate(model,station,waypoint.trackAnchor);
   if(!coordinate){selectedMissing.add(station.name);continue;}
   const point=[coordinate.lon,coordinate.lat],key=point.join();
   if(checked.has(key))continue;checked.add(key);
   assert.ok(paths.some(path=>path.some((b,i)=>b.join()===key||
    i>0&&stationTrackProjection(point,path[i-1],b,.02))),station.name+' selected stop off rail');
  }
 }
 assert.equal(selectedNames.size,385);
 assert.deepEqual(selectedMissing,unresolvedPassenger);
 // Older route-only aliases are separately tracked; they were not present
 // in the station network even before the representative-line redesign.
 assert.deepEqual(unmapped,new Set([
  '옥산','중동','화산','양구','춘천','가평','호평',
  '용천','염주인광','박천','남개성','북숙천','석천','장림','룡포','두단','개풍',
  '만포','시중','강계','성간','송원','전천','동신',
  '금천','온산','모리온','블라디보스토크',
 ]));
});


test('verified current game station IDs retain passenger markers even with a legacy approach anchor',async()=>{
 const {passengerDisplayStationCoordinate}=await import('../js/rail-map.js');
 const {stationTrackProjection}=await import('../js/rail-infrastructure.js');
 const records=[['동림','1125900079333378'],['문덕','1125900079071234'],['평원','1125900078678020'],['사리원','1125900079988738'],['서흥','1125900080644098'],['평산','1125900081037314'],['송림','1125900081168386'],['신양','1125900082216962'],['양덕','1125900081954818']];
 const currentRoutes=JSON.parse(fs.readFileSync(path.join(sourceRoot,'data/nimbi_ingame_line_routes.json'),'utf8')).lines;
 const network=buildRailNetwork(model),paths=passengerDisplayGeometry(model);
 for(const [name,id] of records){
  const station=network.stationByName.get(name),original=JSON.stringify(station.coord);
  const game=model.data.latestMap.stations.find(s=>s.id===id&&s.name===name);
  assert.ok(game&&station?.stopping,name);
  assert.ok(currentRoutes.some(line=>line.stations.some(s=>s.name===name&&s.id===id)),name+' current service identity');
  const point=passengerDisplayStationCoordinate(model,station);
  assert.ok(point,name);
  assert.ok(Math.hypot((point.lon-game.lon)*89000,(point.lat-game.lat)*111000)<30,name);
  assert.deepEqual(passengerDisplayStationCoordinate(model,station,station.coord),point,name);
  assert.ok(paths.some(p=>p.slice(1).some((b,i)=>stationTrackProjection([point.lon,point.lat],p[i],b,.02))),name);
  assert.equal(JSON.stringify(station.coord),original);
 }
});

test('both Songrim service stations retain distinct current-game identities and visible markers',async()=>{
 const {passengerDisplayStationCoordinate}=await import('../js/rail-map.js');
 const network=buildRailNetwork(model);
 const main=network.stationByName.get('송림'),branch=network.stationByName.get('송림(녕원선)');
 const mainGame=model.data.latestMap.stations.find(s=>s.id==='1125900081168386');
 const branchGame=model.data.latestMap.stations.find(s=>s.id==='1125900081561602');
 const currentRoutes=JSON.parse(fs.readFileSync(path.join(sourceRoot,'data/nimbi_ingame_line_routes.json'),'utf8')).lines;
 assert.ok(currentRoutes.some(line=>line.stations.some(s=>s.id===mainGame.id)&&line.stations.some(s=>s.id===branchGame.id)));
 assert.ok(main.stopping&&branch.stopping);
 const a=passengerDisplayStationCoordinate(model,main),b=passengerDisplayStationCoordinate(model,branch);
 assert.ok(a&&b);
 assert.ok(Math.hypot((a.lon-mainGame.lon)*89000,(a.lat-mainGame.lat)*111000)<30);
 assert.ok(Math.hypot((b.lon-branchGame.lon)*89000,(b.lat-branchGame.lat)*111000)<100);
 assert.ok(Math.hypot(a.lon-b.lon,a.lat-b.lat)>0.5);
});

test('verified current-game service aliases select the existing station markers only',async()=>{
 const {passengerDisplayWaypointStation,passengerDisplayStationCoordinate}=await import('../js/rail-map.js');
 const {stationTrackProjection}=await import('../js/rail-infrastructure.js');
 const cases=[['안변','안변읍','1125899949178882'],['고산','고산읍','1125899949047810'],['세포','세포읍','1125899948916738'],['통천','통천읍','1125899943411714'],['청단','청단읍','1125899951013890'],['함주','함주읍','1125899949965314'],['향산','향산읍','1125899947212802'],['희천','희천제사공장','1125899947081730'],['렴성','조선반도;한반도','1125899974868994'],['정평','정평읍','1125900073828360'],['금야','금야읍','1125899943542788'],['고원','고원읍','1125900075008002']];
 const currentRoutes=JSON.parse(fs.readFileSync(path.join(sourceRoot,'data/nimbi_ingame_line_routes.json'),'utf8')).lines;
 const network=buildRailNetwork(model),paths=passengerDisplayGeometry(model);
 for(const [name,label,id] of cases){
  const actual=model.data.latestMap.stations.find(s=>s.id===id&&s.name===name);
  const canonical=network.stationByName.get(label);
  assert.ok(actual&&canonical&&currentRoutes.some(line=>line.stations.some(s=>s.id===id&&s.name===name)));
  assert.equal(network.stationByName.has(name),false);
  const train=model.trains.find(t=>t.stops.some(s=>s.s===name&&(s.arr||s.dep)&&!model.data.isPass?.(t,s.s)));
  assert.ok(train,name);
  const waypoint=passengerTrainRoute(model,train).waypoints.find(p=>p.stop&&p.name===name);
  assert.ok(waypoint,name);
  assert.equal(passengerDisplayWaypointStation(model,waypoint),canonical);
  const coord=passengerDisplayStationCoordinate(model,canonical,waypoint.trackAnchor);
  assert.ok(coord&&paths.some(path=>path.slice(1).some((b,i)=>stationTrackProjection([coord.lon,coord.lat],path[i],b,.02))),name);
 }
 // Buk Sukchon is distinct from the older Sukchon marker.
 assert.equal(passengerDisplayWaypointStation(model,{name:'북숙천'}),null);
});

test('three migrated East Sea station aliases select the newer real running platform without changing default anchors',async()=>{
 const {passengerDisplayWaypointStation,passengerDisplayStationCoordinate}=await import('../js/rail-map.js');
 const train=model.trains.find(t=>String(t.no)==='5201');
 const route=passengerTrainRoute(model,train);
 const refs=[['정평','정평읍','1125900073828360'],['금야','금야읍','1125899943542788'],['고원','고원읍','1125900075008002']];
 const currentRoutes=JSON.parse(fs.readFileSync(path.join(sourceRoot,'data/nimbi_ingame_line_routes.json'),'utf8')).lines;
 const ids=refs.map(r=>r[2]).reverse();
 assert.ok(currentRoutes.some(line=>line.stations.some((s,i)=>ids.every((id,j)=>line.stations[i+j]?.id===id))));
 for(const [name,label,id] of refs){
  const station=buildRailNetwork(model).stationByName.get(label);
  const waypoint=route.waypoints.find(p=>p.stop&&p.name===name);
  const game=model.data.latestMap.stations.find(s=>s.id===id&&s.name===name);
  const before=passengerDisplayStationCoordinate(model,station);
  assert.ok(game&&waypoint&&before);
  assert.equal(passengerDisplayWaypointStation(model,waypoint),station);
  const point=passengerDisplayStationCoordinate(model,station,waypoint.trackAnchor);
  assert.ok(point&&Math.hypot((point.lon-game.lon)*89000,(point.lat-game.lat)*111000)<15,name);
  assert.deepEqual(passengerDisplayStationCoordinate(model,station),before);
 }
});

test('2067 runs through Jeongeup on the simplified display without a false turnaround',()=>{
 const train=model.trains.find(t=>String(t.no)==='2067');
 const raw=trainDisplayRoute(model,train),display=passengerTrainRoute(model,train);
 assert.deepEqual(display.paths.map(p=>p.map(x=>x.coord)),raw.paths.map(p=>p.map(x=>x.coord)));
 const stop=display.paths.flat().find(p=>p.name==='정읍');
 assert.ok(stop.displayEdge?.length>1,'motion follows the display approach without changing the original distances');
 const local=display.visiblePaths.flat().filter(p=>p.coord.lat>35.55&&p.coord.lat<35.59);
 assert.ok(local.length>4);
 assert.ok(local.every(({coord},i)=>!i||coord.lat<=local[i-1].coord.lat));
 const main=passengerDisplayGeometry(model).flatMap(path=>path.slice(1).map((b,i)=>[path[i],b])).filter(([a,b])=>{
  const t=(35.5736-a[1])/(b[1]-a[1]);
  return t>0&&t<1&&Math.abs(a[0]+(b[0]-a[0])*t-126.839507)<.003;
 });
 assert.equal(main.length,1,'one passenger corridor through Jeongeup');

});

// Current metro additions are display-only for the ticket app; intercity routing stays unchanged.
test('current verified metro paths are shared display tracks, not intercity routing edges',()=>{
 const proof=context.RailData.currentMetroGeometry;
 if(!proof)return;
 const network=buildRailNetwork(model);
 assert.equal(network.metroGeometry.length,proof.segments.length);
 assert.ok(!sharedFiles().includes('data/nimbi_current_geo_map.js'));
 assert.ok(!sharedFiles().includes('data/nimbi_metro_20270101_update.js'));
 for(const segment of proof.segments){
  assert.ok(network.metroGeometry.some(path=>JSON.stringify(path)===JSON.stringify(segment.points)));
  assert.ok(!network.routingGeometry.some(path=>JSON.stringify(path)===JSON.stringify(segment.points)));
 }
 assert.equal(network.source.currentMetroGeoSource,proof.source.geoSha256);
});

test('inactive draft metro paths share background geometry without becoming train service',()=>{
 assert.ok(!sharedFiles().includes('data/nimbi_metro_20270101_followup.js'));
 const proof=context.RailData.draftMetroGeometry;
 if(!proof)return;
 const network=buildRailNetwork(model);
 assert.equal(network.draftMetroGeometry.length,proof.segments.length);
 assert.ok(proof.segments.every(s=>s.active===false));
 for(const s of proof.segments){assert.ok(network.draftMetroGeometry.some(p=>JSON.stringify(p)===JSON.stringify(s.points)));assert.ok(!network.routingGeometry.some(p=>JSON.stringify(p)===JSON.stringify(s.points)));}
});


test('Gumi–Namdaegu trains use the verified source curve in both directions instead of the old chord',()=>{
 const chain=[[128.388821,36.011703],[128.391048,36.003115],[128.389552,35.992289],[128.389613,35.961067]];
 const key=(a,b)=>[a.join(','),b.join(',')].sort().join('|');
 const raw=new Set(buildRailNetwork(model).geometry.flatMap(path=>path.slice(1).map((p,i)=>key(path[i],p))));
 assert.ok(chain.slice(1).every((p,i)=>raw.has(key(chain[i],p))));
 let count=0;
 for(const train of model.trains){
  if(!train.line.split('·').includes('경부고속선'))continue;
  const names=train.stops.map(s=>s.s),a=names.indexOf('구미'),b=names.indexOf('남대구');
  if(a<0||b<0||Math.abs(a-b)!==1)continue;
  const desired=a<b?chain:[...chain].reverse();
  const expected=desired.map(p=>p.join(','));
  for(const route of [trainTrackRoute(model,train),trainDisplayRoute(model,train),passengerTrainRoute(model,train)]){
   const path=route.paths.find(p=>p.some(x=>x.coord.lon===desired[0][0]&&x.coord.lat===desired[0][1]));
   assert.ok(path,train.no);
   const at=path.findIndex(x=>x.coord.lon===desired[0][0]&&x.coord.lat===desired[0][1]);
   assert.deepEqual(path.slice(at,at+chain.length).map(x=>[x.coord.lon,x.coord.lat].join(',')),expected,train.no);
   assert.ok(path.slice(at+1,at+chain.length).every(p=>!p.unconfirmedEdge),train.no);
  }
  count++;
 }
 assert.ok(count>200,count);
});

test('Hyangnam–Cheongbuk and Jinbu–Daegwallyeong passenger routes use their saved curved rails',()=>{
 const cases=[
  ['서산선','향남','청북',[[126.900567,37.117389],[126.900399,37.107905],[126.902172,37.096317],[126.904095,37.087959],[126.906194,37.051349]]],
  ['강릉선','진부','대관령',[[128.55441,37.630561],[128.558671,37.634723],[128.56796,37.644229],[128.574425,37.652472]]]
 ];
 const key=(a,b)=>[a.join(','),b.join(',')].sort().join('|');
 const raw=new Set(buildRailNetwork(model).geometry.flatMap(path=>path.slice(1).map((p,i)=>key(path[i],p))));
 for(const [line,from,to,chain] of cases){
  assert.ok(chain.slice(1).every((p,i)=>raw.has(key(chain[i],p))),line);
  let matches=0;const directions=new Set();
  for(const train of model.trains){
   if(!train.line.split('·').includes(line))continue;
   const names=train.stops.map(s=>s.s),a=names.indexOf(from),b=names.indexOf(to);
   if(a<0||b<0||Math.abs(a-b)!==1)continue;
   const desired=a<b?chain:[...chain].reverse(),expected=desired.map(p=>p.join(','));
   for(const route of [trainTrackRoute(model,train),trainDisplayRoute(model,train),passengerTrainRoute(model,train)]){
    const path=route.paths.find(p=>p.some(x=>x.coord.lon===desired[0][0]&&x.coord.lat===desired[0][1]));
    assert.ok(path,line+' '+train.no);
    const at=path.findIndex(x=>x.coord.lon===desired[0][0]&&x.coord.lat===desired[0][1]);
    assert.deepEqual(path.slice(at,at+chain.length).map(x=>[x.coord.lon,x.coord.lat].join(',')),expected,line+' '+train.no);
    assert.ok(path.slice(at+1,at+chain.length).every(p=>!p.unconfirmedEdge),line+' '+train.no);
   }
   matches++;directions.add(a<b);
  }
  assert.ok(matches>0,line);assert.equal(directions.size,2,line);
 }
});
test('Ilsan–Munsan uses both-direction original source curves',()=>{
 const cases=[
 ['경의선','문산','일산',[[126.770872,37.733649],[126.765498,37.722111],[126.762646,37.715727],[126.76159,37.713059],[126.761195,37.711336]]],
 ['경의선','문산','일산',[[126.761195,37.711336],[126.761019,37.707696],[126.7611,37.703727],[126.761156,37.693155],[126.761186,37.689058],[126.761577,37.687092]]]
 ];
 const key=(a,b)=>[a.join(','),b.join(',')].sort().join('|');
 const raw=new Set(buildRailNetwork(model).geometry.flatMap(path=>path.slice(1).map((p,i)=>key(path[i],p))));
 for(const [line,from,to,chain] of cases){
  assert.ok(chain.slice(1).every((p,i)=>raw.has(key(chain[i],p))),line);
  let count=0;const dirs=new Set();
  for(const train of model.trains){
   if(!train.line.split('·').includes(line))continue;
   const names=train.stops.map(s=>s.s),a=names.indexOf(from),b=names.indexOf(to);
   if(a<0||b<0||Math.abs(a-b)!==1)continue;
   for(const route of [trainTrackRoute(model,train),trainDisplayRoute(model,train),passengerTrainRoute(model,train)]){
    const paths=route.paths.map(p=>p.map(x=>[x.coord.lon,x.coord.lat].join(',')));
    const f=chain.map(p=>p.join(',')),r=[...f].reverse();
    const path=paths.find(p=>p.includes(f[0])&&p.includes(f.at(-1)));
    assert.ok(path,line+' '+train.no);
    const forward=path.indexOf(f[0])<path.indexOf(f.at(-1)),expected=forward?f:r,at=path.indexOf(expected[0]);
    assert.deepEqual(path.slice(at,at+chain.length),expected,line+' '+train.no);
    const rawPath=route.paths[paths.indexOf(path)];
    assert.ok(rawPath.slice(at+1,at+chain.length).every(p=>!p.unconfirmedEdge),line+' '+train.no);
    dirs.add(forward);
   }
   count++;
  }
  assert.ok(count>0,line);assert.equal(dirs.size,2,line);
 }
});


test('Okcheon–Panam restores the raw curved running path for 17 affected services without changing the already-confirmed opposite direction',()=>{
 const chain=[[127.490358,36.339204],[127.487854,36.337573],[127.485434,36.335354],[127.479309,36.332331],[127.475706,36.329603]];
 const key=(a,b)=>[a.join(','),b.join(',')].sort().join('|');
 const raw=new Set(buildRailNetwork(model).geometry.flatMap(path=>path.slice(1).map((p,i)=>key(path[i],p))));
 assert.ok(chain.slice(1).every((p,i)=>raw.has(key(chain[i],p))));
 const ids=new Set(['2002','2004','2006','2008','2012','2014','2016','2018','2020','2022','2024','2026','2028','2030','2032','2034','2038']);
 const f=chain.map(p=>p.join(',')),r=[...f].reverse();
 const counts=[{forward:0,reverse:0,direct:0},{forward:0,reverse:0,direct:0},{forward:0,reverse:0,direct:0}];
 for(const train of model.trains){
  const routes=[trainTrackRoute(model,train),trainDisplayRoute(model,train),passengerTrainRoute(model,train)];
  for(const [api,route] of routes.entries()){
   let found=false;
   for(const p of route.paths)for(let i=0;i<p.length;i++){
    const value=x=>[x.coord.lon,x.coord.lat].join(',');
    const a=value(p[i]);if(a!==f[0]&&a!==f.at(-1))continue;
    const expected=a===f[0]?f:r;
    if(p[i+1]&&value(p[i+1])===expected.at(-1))counts[api].direct++;
    if(expected.every((key,j)=>p[i+j]&&value(p[i+j])===key)){
     found=true;counts[api][a===f[0]?'forward':'reverse']++;
     if(ids.has(String(train.no)))assert.ok(p.slice(i+1,i+f.length).every(x=>!x.unconfirmedEdge),train.no);
    }
   }
   if(ids.has(String(train.no)))assert.ok(found,train.no);
  }
 }
 for(const c of counts)assert.deepEqual(c,{forward:62,reverse:44,direct:0});
});
