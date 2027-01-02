import {buildStationLayouts,connectedStationLanes} from './station-layouts.js';
import {sourceRailOverview,createRailDisplayLayer,railDisplayStroke,passengerConnectorTracks,busanTerminalLead,gumiStationLead,cheonanServiceApproach,jiksanDisplayTracks,suwonThroughTrack,seoulCityHighSpeedPath,stationTrackLimit,stationTrackProjection,jeollaGuiApproach,jeollaGuiOverviewJoin,railLayers,suncheonByeollyangPath,suncheonNamgwangyangPath,suncheonDisplayTracks} from './rail-infrastructure.js';
import {addDays,kstDate} from './model.js';
import {operationPosition,operationSnapshot} from './operations.js';
import {railServiceDate} from './railway-time.js';
import {clippedRailPath,simplifyRailStroke,estimatedBaseJunctions,junctionCommand,junctionSourceVersion,selectedRoutePath} from './rail-junctions.js';

const networkCache=new WeakMap(),routingGraphCache=new WeakMap(),stationRouteCache=new WeakMap(),sourceEdgeCache=new WeakMap(),trainRouteCache=new WeakMap(),displayRouteCache=new WeakMap();
const validCoord=value=>value&&Number.isFinite(+value.lat)&&Number.isFinite(+value.lon)&&Math.abs(+value.lat)<=85&&Math.abs(+value.lon)<=180;
const cleanName=value=>String(value||'').replace(/역$/,'').trim();
const edgeKey=(a,b)=>a<b?`${a}\u0000${b}`:`${b}\u0000${a}`;
const latestSourceVersion=model=>model.data.latestMap?.source?.sha256;
const distanceKm=(a,b)=>{const lat=(a.lat+b.lat)*Math.PI/360,x=(b.lon-a.lon)*Math.cos(lat),y=b.lat-a.lat;return Math.hypot(x,y)*111.195;};
// Representative paths came from an older display-only extractor. Some station
// throats contain a short excursion that returns to the same place. Erase only
// those closed excursions, retaining a subsequence of the supplied rail shape.
// Exact save topology is never changed here.
function representativeGeometry(raw){
 let points=(raw||[]).map(([lon,lat])=>({lat:+lat,lon:+lon})).filter(validCoord);if(points.length<4)return points;
 let changed=true;while(changed){changed=false;let best=null;const along=[0];for(let i=1;i<points.length;i++)along[i]=along[i-1]+distanceKm(points[i-1],points[i]);
  for(let i=0;i<points.length-2;i++)for(let j=i+2;j<points.length;j++){const gap=distanceKm(points[i],points[j]),travel=along[j]-along[i],saving=travel-gap;if(gap<=.75&&travel>=2&&travel>=Math.max(gap*4,2)&&(!best||saving>best.saving))best={i,j,saving};}
  if(best){points=[...points.slice(0,best.i+1),...points.slice(best.j)];changed=true;}
 }
 return points;
}
// Join approaches only at a vertex both running paths actually use. Restrict
// overlap repair to the station throat and reject a reversal at that vertex.
function stationApproachJoin(incoming,outgoing){
 const end=incoming.at(-1).coord,start=outgoing[0].coord;
 if(distanceKm(end,start)>.4)return null;
 const outgoingVertices=new Map();
 for(let i=0;i<outgoing.length-1;i++){
  if(i&&(outgoing[i].name||distanceKm(start,outgoing[i].coord)>.4))break;
  outgoingVertices.set(coordKey(outgoing[i].coord),i);
 }
 for(let i=incoming.length-1;i>0;i--){
  const point=incoming[i];
  if(i!==incoming.length-1&&(point.name||distanceKm(end,point.coord)>.4))break;
  const j=outgoingVertices.get(coordKey(point.coord));
  if(j===undefined)continue;
  const before=incoming[i-1].coord,after=outgoing[j+1].coord;
  if(distanceKm(before,after)**2>=distanceKm(before,point.coord)**2+distanceKm(point.coord,after)**2)return {i,j};
 }
 return null;
}

function smoothStationApproaches(path){
 const points=path.map(point=>({...point,coord:{...point.coord}}));
 for(let index=1;index<points.length-1;index++){const point=points[index];if(!point.name||point.fixedAnchor)continue;const before=points[index-1].coord,after=points[index+1].coord,incoming=distanceKm(before,point.coord),outgoing=distanceKm(point.coord,after),gap=distanceKm(before,after),travel=incoming+outgoing;if(incoming>.8||outgoing>.8||gap>.3||travel<gap*2+.05)continue;point.coord={lat:(before.lat+after.lat)/2,lon:(before.lon+after.lon)/2};}
 return points;
}
const stationAliases=new Map([
 ['고성','고성(강원)'],['신동','신동(태백)'],['춘양','춘양(영동선)'],['장흥','장흥(경전선)']
]),routingAliases=new Map([['은산읍','은산']]),routingName=value=>routingAliases.get(cleanName(value))||cleanName(value);

function stationFor(network,name,coord){
 name=cleanName(name);let station=network.stationByName?.get(stationAliases.get(name))||network.stationByName?.get(name);
 if(station||!validCoord(coord))return station||null;
 let nearest=null,best=Infinity;for(const candidate of network.stations){const current=distanceKm(coord,candidate.coord);if(current<best){best=current;nearest=candidate;}}
 return best<=3?nearest:null;
}

const stationLayoutCache=new WeakMap();
function stationLayouts(network){
 if(!stationLayoutCache.has(network))stationLayoutCache.set(network,buildStationLayouts(network.stations,network.geometry));
 return stationLayoutCache.get(network);
}

// This branch is published as service geometry without a connected
// physical edge in the save. Both display layers use the same station anchors.
function jakcheonGangjinDisplayPath(mainline,stations){
 const routes=mainline?.routes||[];
 const departure=(line,from,to)=>{
  for(const route of routes){
   if(route.line!==line)continue;
   const i=route.stations.findIndex((station,index)=>station.name===from&&route.stations[index+1]?.name===to);
   const point=route.routeSegments?.[i]?.[0]||route.segments?.[i]?.[0];
   if(point)return {lon:point[0],lat:point[1]};
  }
  return stations.get(from)?.coord;
 };
 const start=departure('경전선','작천','영암'),end=departure('제주선','강진','완도');
 if(!start||!end)return null;
 for(const route of mainline?.routes||[]){
  if(route.line!=='제주선')continue;
  const index=route.stations.findIndex((station,i)=>edgeKey(station.name,route.stations[i+1]?.name)===edgeKey('작천','강진'));
  const raw=route.displaySegments?.[index];
  if(!raw||raw.length<3)continue;
  const points=representativeGeometry(route.stations[index].name==='작천'?raw:[...raw].reverse());
  if(points.length<3||distanceKm(start,points[0])>.4||distanceKm(end,points.at(-1))>.4)continue;
  return [start,...points.slice(1,-1),end];
 }
 return null;
}

/** Build the NIMBY Rail original mainline map as a station-to-station network. */
export function buildRailNetwork(model){
 if(networkCache.has(model))return networkCache.get(model);
 const stations=new Map(),edges=new Map(),lineCounts=new Map(),mainline=model.data.mainlineMap;
 const ensure=(name,coord,record={})=>{
  name=cleanName(name);if(!name||!validCoord(coord))return null;let station=stations.get(name);
  if(!station){station={name,id:record.id||'',sourceId:record.sourceId||'',coord:{lat:+coord.lat,lon:+coord.lon},lines:new Set(),grades:new Set(),platformNumbers:new Set(),services:0,stopping:false,mapOnly:record.mapOnly!==false,mainline:Boolean(record.mainline)};stations.set(name,station);}
  if(record.mapOnly===false)station.mapOnly=false;if(record.mainline)station.mainline=true;return station;
 };
 if(mainline?.routes?.length){
  for(const route of mainline.routes){let previous=null;for(const [index,raw] of (route.stations||[]).entries()){const station=ensure(raw.name,{lat:raw.lat,lon:raw.lon},{mainline:true});if(!station)continue;station.lines.add(route.line);if(previous&&previous!==station){const segment=(route.routeSegments?.[index-1]||route.segments?.[index-1]||[]).map(([lon,lat])=>({lat:+lat,lon:+lon})).filter(validCoord);if(segment.length>1){const key=edgeKey(previous.name,station.name);let edge=edges.get(key);if(!edge){edge={a:previous,b:station,lines:new Set(),grades:new Set(),services:0,geometry:segment,verified:true};edges.set(key,edge);}edge.lines.add(route.line);}}previous=station;}}
  const variantStops=new Set((mainline.routeVariants||[]).flatMap(({from,to})=>[from,to]));
  for(const raw of model.data.latestMap?.stations||[]){
   if(variantStops.has(raw.name)&&!stations.has(raw.name))ensure(raw.name,raw,{sourceId:raw.id,mainline:true});
  }
 }else{
  for(const record of model.stationRecords||[])ensure(record.name,record.coordinate,{...record,mapOnly:false});
 }
 let provisional={stations:[...stations.values()],stationByName:stations};
 for(const train of model.trains||[]){
  const line=String(train.line||'노선 미분류'),grade=String(train.grade||'열차');lineCounts.set(line,(lineCounts.get(line)||0)+1);let previous=null;
  for(const raw of train.stops||[]){const coord=model.data.coordinate?.(raw.geoKey||raw.s),station=stationFor(provisional,raw.geoKey||raw.s,coord)||stationFor(provisional,raw.s,coord)||(mainline?null:ensure(raw.s,coord,{mapOnly:false}));if(!station)continue;
   station.lines.add(line);station.grades.add(grade);station.mapOnly=false;if((raw.arr||raw.dep)&&!model.data.isPass?.(train,raw.s)){station.services++;station.stopping=true;const platform=model.data.platform?.(train.no,raw.s);if(platform!=null)station.platformNumbers.add(String(platform));}
   if(!mainline&&previous&&previous!==station){const key=edgeKey(previous.name,station.name);let edge=edges.get(key);if(!edge){edge={a:previous,b:station,lines:new Set(),grades:new Set(),services:0,geometry:[previous.coord,station.coord]};edges.set(key,edge);}edge.lines.add(line);edge.grades.add(grade);edge.services++;}previous=station;
  }
 }
 const rawGeometry=(model.data.latestMap?.tracks||[]).filter(path=>Array.isArray(path)&&path.length>1),geometry=[];
 if(rawGeometry.length)geometry.push(...rawGeometry);else for(const route of mainline?.routes||[]){let current=[];for(const raw of route.displaySegments||route.segments||[]){const segment=(raw||[]).filter(([lon,lat])=>Number.isFinite(+lon)&&Number.isFinite(+lat));if(segment.length<2){if(current.length>1)geometry.push(current);current=[];continue;}const joined=current.length&&current.at(-1)[0]===segment[0][0]&&current.at(-1)[1]===segment[0][1];if(current.length&&!joined){geometry.push(current);current=[];}current.push(...(current.length?segment.slice(1):segment));}if(current.length>1)geometry.push(current);}
 const layers=railLayers(geometry,mainline,model.data.currentMetroGeometry,model.data.draftMetroGeometry);
 const jakcheonGangjin=jakcheonGangjinDisplayPath(mainline,stations);
 const displayBranches=jakcheonGangjin&&rawGeometry.length?[jakcheonGangjin.map(({lon,lat})=>[lon,lat])]:[];
 const result={stations:[...stations.values()],edges:[...edges.values()],...layers,renderGeometry:[...suncheonDisplayTracks(layers.renderGeometry,latestSourceVersion(model)),...jiksanDisplayTracks(model.data.latestMap),...displayBranches],stationByName:stations,jakcheonGangjin,
  lines:[...lineCounts].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'ko')).map(([name,services])=>({name,services})),
  source:mainline?.source?{...mainline.source,currentMetroGeoSource:model.data.currentMetroGeometry?.source?.geoSha256,currentMetroTimetableSource:model.data.currentMetroGeometry?.source?.timetableSha256,draftMetroGeoSource:model.data.draftMetroGeometry?.source?.geoSha256,mainlineOnly:false,routeSelectionMainlineOnly:true,exactTrackGeometry:Boolean(rawGeometry.length),rawTrackCount:rawGeometry.length,trainCount:model.trains.length,renderedStationCount:stations.size,linkedStationCount:[...stations.values()].filter(station=>!station.mapOnly).length}:{kind:'timetable-coordinate-topology',mainlineOnly:false,exactTrackGeometry:false,trainCount:model.trains.length,stationCount:stations.size,linkedStationCount:[...stations.values()].filter(station=>!station.mapOnly).length}
 };
 networkCache.set(model,result);return result;
}

export function trainGeoPath(model,train,display=false){
 const network=buildRailNetwork(model),path=[];
 for(const raw of train?.stops||[]){
  const original=model.data.coordinate?.(raw.geoKey||raw.s),name=cleanName(raw.s);
  const routeName=cleanName(raw.geoKey||raw.s)==='은산'&&String(train?.line||'').split('·').includes('만포선')?'은산읍':raw.geoKey||raw.s;
  const station=stationFor(network,routeName,display?null:original)||(display&&raw.geoKey?null:stationFor(network,raw.s,display?null:original));
  let coord=station?.coord||original;
  if(display&&!validCoord(coord)){
   const matches=(model.data.latestMap?.stations||[]).filter(item=>cleanName(item.name)===cleanName(routeName)&&validCoord(item));
   if(matches.length===1)coord=matches[0];
  }
  const stop=Boolean(raw.arr||raw.dep)&&!model.data.isPass?.(train,raw.s);
  if(!validCoord(coord)&&!(display&&stop))continue;
  const point={name,stationName:station?.name||'',coord:validCoord(coord)?{lat:+coord.lat,lon:+coord.lon}:null,stop,raw};
  if(!path.length||path.at(-1).name!==name)path.push(point);
 }
 if(display)for(let i=0;i<path.length;i++){
  if(path[i].coord)continue;
  const left=i-1,right=path.findIndex((point,index)=>index>i&&point.coord);
  const a=path[left]?.coord,b=path[right]?.coord;
  if(!a||!b){path[i].coord=a||b;continue;}
  const fraction=1/(right-left);
  path[i].coord={lon:a.lon+(b.lon-a.lon)*fraction,lat:a.lat+(b.lat-a.lat)*fraction};
 }
 return path.filter(point=>point.coord);
}

function usesCheonanSharedApproach(train){
 return /^KTX/.test(train?.grade)&&(
  train.line?.split('·').includes('장항선')||train.stops?.some(stop=>cleanName(stop.s)==='서청주')
 );
}

function stationRoute(model,from,to,line='',grade='',sharedApproach=false){
 const network=buildRailNetwork(model),start=stationFor(network,from.stationName||from.name,from.coord),end=stationFor(network,to.stationName||to.name,to.coord);if(!start||!end||start===end)return null;
 let cache=stationRouteCache.get(model);
 if(!cache){cache=new Map();stationRouteCache.set(model,cache);}
 const key=JSON.stringify([start.name,end.name,line,grade,sharedApproach]);
 if(!cache.has(key)){
  const pair=edgeKey(start.name,end.name);
  const west=pair===edgeKey('순천','별량'),east=pair===edgeKey('순천','남광양');
  const latest=model.data.latestMap;
  const suncheon=west?suncheonByeollyangPath(latest):east?suncheonNamgwangyangPath(latest):null;
  const forward=start.name===(west?'별량':'순천');
  const gui=pair===edgeKey('전주','운암'),imsil=pair===edgeKey('운암','임실');
  const southbound=gui?start.name==='전주':start.name==='운암';
  const jeolla=(gui||imsil)&&jeollaGuiApproach(latest,southbound,gui);
  const raw=suncheon?(forward?suncheon:[...suncheon].reverse()):
   jeolla&&(southbound?jeolla:[...jeolla].reverse());
  const geometry=raw&&raw.map(([lon,lat])=>({lon,lat}));
  const route=geometry?{geometry,line:jeolla?'전라선':'경전선',representative:west||gui,confirmed:east||imsil}:
   daejeonHighSpeedApproach(model,start,end,resolveStationRoute(model,start,end,line,grade));
  const adjusted=restoreVerifiedRepresentativeCurve(model,start,end,route);
  cache.set(key,cheonanStationRoute(model,start,end,line,grade,adjusted,sharedApproach)||adjusted);
 }
 return cache.get(key);
}

// These representative chords skip original vertices. Restore only the
// verified saved chains, in either service direction; never infer gaps.
const verifiedRepresentativeCurves=[
 ['경부고속선','구미','남대구',[[128.388821,36.011703],[128.391048,36.003115],[128.389552,35.992289],[128.389613,35.961067]]],
 ['서산선','향남','청북',[[126.900567,37.117389],[126.900399,37.107905],[126.902172,37.096317],[126.904095,37.087959],[126.906194,37.051349]]],
 ['강릉선','진부','대관령',[[128.55441,37.630561],[128.558671,37.634723],[128.56796,37.644229],[128.574425,37.652472]]],
 ['경의선','문산','일산',[[126.770872,37.733649],[126.765498,37.722111],[126.762646,37.715727],[126.76159,37.713059],[126.761195,37.711336]]],
 ['경의선','문산','일산',[[126.761195,37.711336],[126.761019,37.707696],[126.7611,37.703727],[126.761156,37.693155],[126.761186,37.689058],[126.761577,37.687092]]],
 ["경부선","옥천","판암",[[127.490358,36.339204],[127.487854,36.337573],[127.485434,36.335354],[127.479309,36.332331],[127.475706,36.329603]]]
];
function restoreVerifiedRepresentativeCurve(model,start,end,route){
 if(!route?.representative||
  latestSourceVersion(model)!=='9ef9cd8bec9a773e43830e11d07ea7a2f3b1206f4faa7b374e5e08adbbf61530')return route;
 const rows=verifiedRepresentativeCurves.filter(([line,a,b])=>route.line===line&&edgeKey(start.name,end.name)===edgeKey(a,b));
 if(!rows.length)return route;
 const source=sourceEdges(buildRailNetwork(model),true);
 let geometry=route.geometry;
 for(const row of rows){
  const chain=row[3].map(([lon,lat])=>({lon,lat}));
  if(!chain.slice(1).every((point,i)=>supportedSourceEdge(source,chain[i],point)))continue;
  const keys=chain.map(coordKey);
  for(let i=1;i<geometry.length;i++){
   const a=coordKey(geometry[i-1]),b=coordKey(geometry[i]);
   const forward=a===keys[0]&&b===keys.at(-1),reverse=a===keys.at(-1)&&b===keys[0];
   if(!forward&&!reverse)continue;
   const interior=chain.slice(1,-1);
   geometry=[...geometry.slice(0,i),...(forward?interior:interior.reverse()),...geometry.slice(i)];break;
  }
 }
 return geometry===route.geometry?route:{...route,geometry};
}

function cheonanStationRoute(model,start,end,line,grade,base,sharedApproach){
 const startsAtStation=start.name==='천안';
 if(!startsAtStation&&end.name!=='천안')return null;
 const other=startsAtStation?end.name:start.name;
 const highSpeed=/^(KTX|SRT)/.test(grade);
 const lines=line.split('·');
 if(!highSpeed&&!lines.includes('경부선'))return null;
 const north=['수영','동탄','원평','평택'].includes(other);
 const southbound=north?!startsAtStation:startsAtStation;
 const forward=startsAtStation!==north;
 const original=base?.geometry?.map(({lon,lat})=>[lon,lat]);
 const raw=cheonanServiceApproach(model.data.latestMap,other,highSpeed,southbound,original&&(forward?original:original.reverse()),sharedApproach);
 if(!raw)return null;
 const geometry=(forward?raw:raw.reverse()).map(([lon,lat])=>({lon,lat}));
 return {geometry,line:highSpeed&&!sharedApproach?'경부고속선':'경부선',representative:true};
}

// The source contains an uninterrupted north/south running track through
// Daejeon on the Sejong approach. The parallel east/west route has its own
// anchor in routeVariants. The representative south approach is still
// unverified beyond the end of this source slice.
function daejeonHighSpeedApproach(model,start,end,route){
 if(route?.line!=='경부고속선'||!route.geometry?.length)return route;
 const latest=model.data.latestMap;
 if(latest?.source?.sha256!=='9ef9cd8bec9a773e43830e11d07ea7a2f3b1206f4faa7b374e5e08adbbf61530')return route;
 const forward=start.name==='대전';
 if(!forward&&end.name!=='대전')return route;
 const other=forward?end:start;
 const geometry=forward?route.geometry:[...route.geometry].reverse();
 if(coordKey(geometry[0])!=='127.434288,36.331926')return route;
 const track=latest.tracks[107];
 if(track?.[0]?.join(',')!=='127.433005,36.33379'||track[2]?.join(',')!=='127.436247,36.328065')return route;
 const source=[track[0],...track.slice(2,-1)].map(([lon,lat])=>({lon,lat}));
 const [a,b]=source.slice(0,2).map(point=>mercatorPoint(point,0)),p=mercatorPoint(forward?start.coord:end.coord,0);
 const dx=b.x-a.x,dy=b.y-a.y,t=((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy);
 if(t<=0||t>=1)return route;
 const anchor=mercatorCoordinate({x:a.x+t*dx,y:a.y+t*dy},0);
 const north=other.name==='세종'&&coordKey(geometry[1])===coordKey(source[0]);
 const south=other.name==='산내'&&route.representative;
 if(!north&&!south)return route;
 const adjusted=[anchor,...(north?geometry.slice(1):[...source.slice(1),...geometry.slice(1)])];
 return {...route,geometry:forward?adjusted:adjusted.reverse()};
}

function resolveStationRoute(model,start,end,line,grade){
 const wanted=new Set(String(line).split('·').map(value=>value.trim()).filter(Boolean));
 const partial=model.data.mainlineMap?.partialRouteVariants?.find(item=>wanted.has(item.line)&&edgeKey(item.from,item.to)===edgeKey(start.name,end.name));
 if(partial){
  const parts=partial.from===start.name?partial.geometryParts:[...partial.geometryParts].reverse().map(part=>[...part].reverse());
  return {parts:parts.map(part=>part.map(([lon,lat])=>({lon,lat}))),preserveEndpoints:true,allowPositionOnEitherSide:partial.allowPositionOnEitherSide===true};
 }
 const variants=[...(model.data.mainlineMap?.routeVariants||[]).filter(item=>item.grade===grade||(!item.grade&&wanted.has(item.line))),...(model.data.mainlineMap?.passThroughVariants||[]).filter(item=>item.grades?.includes(grade))].filter(item=>((cleanName(item.from)===start.name&&cleanName(item.to)===end.name)||(cleanName(item.from)===end.name&&cleanName(item.to)===start.name)));
 if(variants.length){const unique=[...new Map(variants.map(item=>[JSON.stringify(item.geometry),item])).values()];if(unique.length!==1)return null;const item=unique[0],forward=cleanName(item.from)===start.name,raw=seoulCityHighSpeedPath(model.data.latestMap,item,forward)||item.geometry,geometry=(forward?raw:[...raw].reverse()).map(([lon,lat])=>({lat:+lat,lon:+lon}));return {geometry,line:item.line||item.grade||item.grades?.join('·')||line,confirmed:true,preserveEndpoints:item.preserveEndpoints,signature:`variant:${item.sourceVersion}:${item.id||item.lineEntityIds?.join(',')||''}`};}
 const candidates=[];
 for(const route of model.data.mainlineMap?.routes||[]){const names=route.stations.map(station=>cleanName(station.name)),starts=names.flatMap((name,index)=>name===start.name?[index]:[]),ends=names.flatMap((name,index)=>name===end.name?[index]:[]);for(const a of starts)for(const b of ends){if(a===b)continue;const low=Math.min(a,b),high=Math.max(a,b),kinds=route.representativeKinds||[],raw=route.segments.slice(low,high).map((segment,index)=>route.routeSegments?.[low+index]||segment||(kinds[low+index]==='representative'?route.displaySegments?.[low+index]:null));if(raw.length!==high-low||raw.some(segment=>!segment||segment.length<2))continue;const representative=kinds.slice(low,high).some(kind=>kind==='representative')||route.segments.slice(low,high).some((segment,index)=>!segment&&!route.routeSegments?.[low+index]),confirmed=kinds.slice(low,high).some(kind=>kind==='route-confirmed');let segments=raw.map((segment,index)=>kinds[low+index]==='representative'?representativeGeometry(segment):segment.map(([lon,lat])=>({lat:+lat,lon:+lon})));if(a>b)segments=segments.reverse().map(segment=>[...segment].reverse());const preserveEndpoints=route.segmentVerification?.slice(low,high).some(item=>item?.preserveEndpoints);let geometry=[];for(const segment of segments){if(geometry.length&&(geometry.at(-1).lon!==segment[0].lon||geometry.at(-1).lat!==segment[0].lat)){if(preserveEndpoints||!representative&&!confirmed){geometry=[];break;}segment[0]=geometry.at(-1);}geometry.push(...(geometry.length?segment.slice(1):segment));}if(geometry.length>1)candidates.push({geometry,line:route.line,span:high-low,representative,confirmed,preserveEndpoints,signature:confirmed?`route-confirmed:${route.id}:${low}:${high}`:representative?`representative:${JSON.stringify(geometry)}`:JSON.stringify((a>b?[...route.segmentSources.slice(low,high)].reverse():route.segmentSources.slice(low,high)))});}}
 const confirmed=candidates.filter(candidate=>candidate.confirmed&&!candidate.representative),basis=confirmed.length?confirmed:candidates,preferred=basis.filter(candidate=>wanted.has(candidate.line)),matching=preferred.length?preferred:basis,minSpan=Math.min(...matching.map(candidate=>candidate.span)),pool=matching.filter(candidate=>candidate.span===minSpan),unique=[...new Map(pool.map(candidate=>[JSON.stringify(candidate.geometry),candidate])).values()];if(unique.length===1)return unique[0];if(candidates.length)return null;return graphStationRoute(model,start,end,wanted);
}

function routingGraph(model){
 if(routingGraphCache.has(model))return routingGraphCache.get(model);const adjacency=new Map(),cache=new Map(),add=(name,edge)=>{if(!adjacency.has(name))adjacency.set(name,[]);adjacency.get(name).push(edge);};
 for(const route of model.data.mainlineMap?.routes||[])for(let index=0;index<route.stations.length-1;index++){const kind=route.representativeKinds?.[index]||(route.segments?.[index]?'exact':'unavailable'),raw=route.routeSegments?.[index]||route.segments?.[index]||(kind==='representative'?route.displaySegments?.[index]:null);if(!raw?.length||raw.length<2)continue;const from=routingName(route.stations[index].name),to=routingName(route.stations[index+1].name),geometry=kind==='representative'?representativeGeometry(raw):raw.map(([lon,lat])=>({lat:+lat,lon:+lon})),length=geometry.slice(1).reduce((sum,point,i)=>sum+distanceKm(geometry[i],point),0),base={line:route.line,representative:kind==='representative',confirmed:kind==='route-confirmed',length};add(from,{...base,to,geometry});add(to,{...base,to:from,geometry:[...geometry].reverse()});}
 for(const item of model.data.mainlineMap?.bypassSegments||[]){const geometry=item.geometry.map(([lon,lat])=>({lat:+lat,lon:+lon})),length=geometry.slice(1).reduce((sum,point,i)=>sum+distanceKm(geometry[i],point),0),from=routingName(item.from),to=routingName(item.to),base={line:item.line,representative:false,confirmed:true,length};add(from,{...base,to,geometry});add(to,{...base,to:from,geometry:[...geometry].reverse()});}
 const graph={adjacency,cache};routingGraphCache.set(model,graph);return graph;
}

function graphStationRoute(model,start,end,wanted){
 const graph=routingGraph(model),lines=[...wanted].sort(),startName=routingName(start.name),endName=routingName(end.name),key=`${startName}\0${endName}\0${lines.join('·')}`;if(graph.cache.has(key))return graph.cache.get(key);const reverseKey=`${endName}\0${startName}\0${lines.join('·')}`;if(graph.cache.has(reverseKey)){const known=graph.cache.get(reverseKey),value=known?{...known,geometry:[...known.geometry].reverse()}:null;graph.cache.set(key,value);return value;}
 const costs=new Map([[startName,0]]),previous=new Map(),queue=[[0,startName]];while(queue.length){queue.sort((a,b)=>a[0]-b[0]);const [cost,current]=queue.shift();if(cost!==costs.get(current))continue;if(current===endName)break;for(const edge of graph.adjacency.get(current)||[]){const penalty=wanted.size&&!wanted.has(edge.line)?4:1,next=cost+edge.length*penalty;if(next>= (costs.get(edge.to)??Infinity))continue;costs.set(edge.to,next);previous.set(edge.to,{from:current,edge});queue.push([next,edge.to]);}}
 if(!Number.isFinite(costs.get(endName))){graph.cache.set(key,null);return null;}const edges=[];for(let current=endName;current!==startName;){const step=previous.get(current);if(!step){graph.cache.set(key,null);return null;}edges.push(step.edge);current=step.from;}edges.reverse();const total=edges.reduce((sum,edge)=>sum+edge.length,0),direct=distanceKm(start.coord,end.coord);if(total>Math.max(direct*3,direct+30)){graph.cache.set(key,null);return null;}const geometry=[];let representative=false,confirmed=false;for(const edge of edges){const part=edge.geometry.map(point=>({...point}));representative||=edge.representative;confirmed||=edge.confirmed;if(geometry.length)part[0]=geometry.at(-1);geometry.push(...(geometry.length?part.slice(1):part));}const value=geometry.length>1?{geometry,line:lines.join('·'),representative,confirmed,signature:`graph:${key}`}:null;graph.cache.set(key,value);return value;
}

function isUnconfirmedSegment(model,train,from,to){
 const lines=String(train?.line||'').split('·');
 const stops=(train?.stops||[]).map(stop=>cleanName(stop.s));
 const a=stops.indexOf(cleanName(from)),b=stops.indexOf(cleanName(to));
 if(a<0||b<0)return false;
 return (model.data.mainlineMap?.unconfirmedRouteSegments||[]).some(segment=>{
  if((segment.grade&&segment.grade!==train.grade)||!lines.includes(segment.line)||segment.serviceStop&&!stops.includes(segment.serviceStop))return false;
  const start=stops.indexOf(segment.from),end=stops.indexOf(segment.to);
  return start>=0&&end>=0&&Math.min(a,b)>=Math.min(start,end)&&Math.max(a,b)<=Math.max(start,end);
 });
}

function incompleteApproach(model,line,from,to){
 const lines=String(line||'').split('·');
 const pair=edgeKey(cleanName(from),cleanName(to));
 return model.data.mainlineMap?.incompleteApproaches?.find(item=>lines.includes(item.line)&&pair===edgeKey(item.from,item.to));
}

const coordKey=({lon,lat})=>`${lon},${lat}`;
const rawSourceEdgeCache=new WeakMap();
function sourceEdges(network,rawOnly=false){
 const cache=rawOnly?rawSourceEdgeCache:sourceEdgeCache;
 if(cache.has(network))return cache.get(network);
 const edges=new Set(),neighbors=new Map();
 for(const path of rawOnly?network.geometry:[...network.routingGeometry,...network.recoveredDisplayGeometry])for(let i=1;i<path.length;i++){
  const a=path[i-1],b=path[i],ak=a.join(','),bk=b.join(',');
  if(ak===bk||edges.has(edgeKey(ak,bk)))continue;
  edges.add(edgeKey(ak,bk));
  if(!neighbors.has(ak))neighbors.set(ak,[]);
  if(!neighbors.has(bk))neighbors.set(bk,[]);
  neighbors.get(ak).push({lon:b[0],lat:b[1]});
  neighbors.get(bk).push({lon:a[0],lat:a[1]});
 }
 const graph={edges,neighbors};
 cache.set(network,graph);
 return graph;
}

function supportedSourceEdge(source,a,b){
 const keyA=coordKey(a),keyB=coordKey(b);
 if(keyA===keyB||source.edges.has(edgeKey(keyA,keyB)))return true;
 // A stop may split a source edge. Match an exact endpoint and establish
 // collinearity in the map projection, allowing only arithmetic round-off.
 const atA=source.neighbors.get(keyA),atB=source.neighbors.get(keyB);
 if(!atA&&!atB)return false;
 const p=mercatorPoint(a,0),q=mercatorPoint(b,0),check=(anchor,point,neighbors)=>neighbors?.some(neighbor=>{
  const end=mercatorPoint(neighbor,0),dx=end.x-anchor.x,dy=end.y-anchor.y;
  const u=point.x-anchor.x,v=point.y-anchor.y,length=Math.hypot(dx,dy);
  const along=(u*dx+v*dy)/length;
  return along>=0&&along<=length&&Math.abs(u*dy-v*dx)<=length*1e-10;
 });
 return check(p,q,atA)||check(q,p,atB)||false;
}

// When a representative path goes out and back through the same throat,
// remove the detour only if the bypass is itself a supported source edge.
function alignSuwonThroughTrack(model,train,path){
 const i=path.findIndex(point=>point.stop&&point.name==='수원');
 if(i<1||i>=path.length-1)return;
 const north=path.slice(0,i).findLast(point=>point.name)?.name;
 const south=path.slice(i+1).find(point=>point.name)?.name;
 if(edgeKey(north,south)!==edgeKey('남안양','오산'))return;
 const southbound=north==='남안양',direction=southbound?-1:1;
 const track=suwonThroughTrack(model.data.latestMap,model.data.platform?.(train.no,'수원'),southbound);
 if(!track)return;
 const points=track.points.map(([lon,lat])=>({lon,lat}));
 const first=path.findLastIndex((point,j)=>j>0&&j<i&&!point.name&&distanceKm(point.coord,points[0])<.16&&
  direction*(points[0].lat-path[j-1].coord.lat)>=0);
 const last=path.findIndex((point,j)=>j>i&&j+1<path.length&&!point.name&&distanceKm(point.coord,points.at(-1))<.16&&
  direction*(path[j+1].coord.lat-points.at(-1).lat)>=0);
 if(first<0||last<0)return;
 const stop=path[i],replaced=points.map((coord,index)=>index===track.stop?{...stop,coord,fixedAnchor:true}:{coord,name:'',stop:false});
 path.splice(first,last-first+1,...replaced);
}

function repairHubApproachLoops(model,path){
 const latest=model.data.latestMap;
 const pointFor=([lon,lat])=>({coord:{lon,lat},name:'',stop:false});
 const busan=path.findIndex(point=>point.name==='부산'&&point.stop);
 if(busan>=0){
  const arriving=busan===path.length-1,departing=busan===0,direction=arriving?-1:1;
  const spur=path[busan+direction],join=path[busan+2*direction];
  if((arriving||departing)&&spur&&join&&coordKey(spur.coord)==='129.043482,35.116497'&&
     coordKey(join.coord)==='129.047981,35.126323'){
   const raw=busanTerminalLead(latest);
   if(raw){
    const points=raw.map(pointFor);
    Object.assign(points.at(-1),{name:'부산',stop:true,fixedAnchor:true});
    path.splice(arriving?busan-2:0,3,...(arriving?points:points.reverse()));
   }
  }
 }
 const hangangro=path.findIndex(point=>point.name==='한강로'&&point.stop);
 if(hangangro>=0&&coordKey(path[hangangro].coord)==='126.964628,37.529971'){
  for(const direction of [-1,1]){
   const spur=path[hangangro+direction];
   const signature=spur&&coordKey(spur.coord);
   const skip=signature==='126.962293,37.528896'?9:signature==='126.966237,37.530856'?1:0;
   if(!skip)continue;
   const tail=path[hangangro+(skip+1)*direction];
   const head=path[hangangro+skip*direction];
   if(!tail||!head)continue;
   const tailKey=coordKey(tail.coord);
   if(tailKey!==(skip===1?'126.962513,37.527957':'126.962299,37.528133'))continue;
   const origin=path[hangangro].coord;
   const anchor=stationTrackProjection([origin.lon,origin.lat],
    [head.coord.lon,head.coord.lat],[tail.coord.lon,tail.coord.lat],130)?.point;
   if(!anchor)continue;
   const stop={...path[hangangro],coord:pointFor(anchor).coord,fixedAnchor:true};
   path.splice(direction<0?hangangro-skip:hangangro,skip+1,stop);
   break;
  }
 }
 const seoul=path.findIndex(point=>point.name==='서울'&&point.stop);
 if(seoul>=0&&coordKey(path[seoul].coord)==='126.970895,37.555033'){
  for(const direction of [-1,1]){
   const approach=[1,2,3,4].map(offset=>path[seoul+direction*offset]);
   if(approach.some(point=>!point||point.name))continue;
   if(approach.map(point=>coordKey(point.coord)).join('|')!==
     '126.971546,37.554025|126.971497,37.553518|126.971481,37.554596|126.9714,37.557301')continue;
   const anchor=stationTrackProjection([126.970895,37.555033],
    [126.971481,37.554596],[126.9714,37.557301],100)?.point;
   if(anchor)path.splice(direction<0?seoul-3:seoul,4,{...path[seoul],coord:pointFor(anchor).coord,fixedAnchor:true});
   break;
  }
 }
 const at=path.findIndex(point=>point.name==='구미'&&point.stop);
 if(at<3||at>=path.length-3)return;
 const forward=coordKey(path[at-1].coord)==='128.338188,36.130964',direction=forward?1:-1;
 const western=[1,2,3].map(offset=>path[at-offset*direction]);
 if(western.some(point=>!point||point.name))return;
 if(coordKey(western[0].coord)!=='128.338188,36.130964'||coordKey(western[1].coord)!=='128.352631,36.124518')return;
 const fromSangju=coordKey(western[2].coord)==='128.279114,36.150681';
 if(!fromSangju&&coordKey(western[2].coord)!=='128.266163,36.154325')return;
 const eastern=path[at+direction];
 if(!eastern||eastern.name||coordKey(eastern.coord)!=='128.357373,36.121129')return;
 const lead=gumiStationLead(latest,forward);
 if(!lead)return;
 const first=fromSangju?lead.track.findIndex(([lon])=>lon>=128.2787):0;
 if(first<0)return;
 const points=lead.track.slice(first).map(pointFor);
 points.splice(lead.stop-first,0,{...path[at],coord:pointFor(lead.anchor).coord,fixedAnchor:true});
 path.splice(forward?at-3:at-1,5,...(forward?points:points.reverse()));
}

// Respect explicit geometry first. For an unresolved station, verify the
// entire turnout-to-turnout path before assigning a different running track.
const stationLaneRouteCache=new WeakMap();
function routeStationLanes(model,network,path,source,train){
 const layouts=stationLayouts(network);
 let cache=stationLaneRouteCache.get(network);
 if(!cache){cache=new Map();stationLaneRouteCache.set(network,cache);}
 for(let i=1;i<path.length-1;i++){
  const point=path[i];
  if(!point.name||point.fixedAnchor)continue;
  const station=network.stationByName.get(point.name),layout=layouts.get(point.name);
  const corridors=layout?.corridors.filter(({lanes})=>lanes.length>=2)||[];
  if(!station||!corridors.length)continue;
  const limit=.32;
  const approach=direction=>{
   for(let j=i+direction;path[j];j+=direction){
    const distance=distanceKm(station.coord,path[j].coord);
    if(distance>3.5||path[j].name||path[j].fixedAnchor)return -1;
    if(distance>=limit&&source.neighbors.has(coordKey(path[j].coord)))return j;
   }
   return -1;
  };
  const first=approach(-1),last=approach(1);
  if(first<0||last<0)continue;
  const entry=path[first].coord,exit=path[last].coord;
  const key=JSON.stringify([station.name,coordKey(entry),coordKey(exit)]);
  if(!cache.has(key)){
   cache.set(key,connectedStationLanes(source.neighbors,entry,exit,corridors.flatMap(corridor=>corridor.lanes)));
  }
  const candidates=cache.get(key);
  if(!candidates.length)continue;
  const allowed=candidates.filter(({lane})=>point.stop?lane.role!=='through':lane.role==='through');
  if(!allowed.length)continue;
  const fast=/^(KTX|SRT)/.test(train?.grade);
  const ranking=role=>fast?['main-platform','platform','loop-platform','outer-platform'].indexOf(role):
   ['outer-platform','loop-platform','platform','main-platform'].indexOf(role);
  const roleRank=role=>point.stop?ranking(role):0;
  const bestRank=Math.min(...allowed.map(({lane})=>roleRank(lane.role)));
  const suitable=allowed.filter(({lane})=>roleRank(lane.role)===bestRank);
  const rightSide=suitable.filter(candidate=>candidate.right<=0);
  const choices=(rightSide.length?rightSide:suitable).sort((a,b)=>a.right-b.right||a.cost-b.cost);
  const number=model.data.platform?.(train?.no,point.name);
  const numbered=number!=null&&station.platformNumbers.size===choices.length
   ?[...station.platformNumbers].sort((a,b)=>Number(a)-Number(b)).indexOf(String(number)):-1;
  const chosen=choices[numbered]||choices.reduce((best,candidate)=>candidate.cost<best.cost?candidate:best);
  const current=path.slice(first,last+1);
  if(current.slice(1).every((value,index)=>supportedSourceEdge(source,current[index].coord,value.coord))&&
     candidates.some(candidate=>candidate.lane===chosen.lane&&candidate.points.every(coord=>current.some(value=>coordKey(coord)===coordKey(value.coord)))))continue;
  const {points,split}=chosen,index=points.length-split;
  const a=points[index-1],b=points[index];
  const anchor=stationTrackProjection([station.coord.lon,station.coord.lat],[a.lon,a.lat],[b.lon,b.lat],120);
  if(!anchor)continue;
  const replacement=points.slice(1,-1).map(coord=>({coord,stop:false,name:''}));
  const [lon,lat]=anchor.point;
  replacement.splice(index-1,0,{...point,coord:{lon,lat},fixedAnchor:true,unconfirmedEdge:false});
  path.splice(first+1,last-first-1,...replacement);
  i=first+replacement.length;
 }
}

function connectGangneungTerminal(network,path,source){
 const lanes=stationLayouts(network).get('강릉')?.corridors.flatMap(corridor=>corridor.lanes)||[];
 if(!lanes.length||path.length<2)return;
 for(const fromStart of [false,true]){
  const stop=fromStart?path[0]:path.at(-1);
  if(stop.name!=='강릉'||!stop.stop||stop.fixedAnchor)continue;
  const direction=fromStart?1:-1,start=fromStart?0:path.length-1;
  const station=network.stationByName.get(stop.name);
  for(let i=start+direction;path[i];i+=direction){
   const entry=path[i].coord;
   if(path[i].name||distanceKm(entry,station.coord)>3.5)break;
   if(!source.neighbors.has(coordKey(entry)))continue;
   const options=lanes.flatMap(lane=>lane.source.flatMap(([lon,lat])=>
    connectedStationLanes(source.neighbors,entry,{lon,lat},[lane])));
   options.sort((a,b)=>a.cost-b.cost);
   const best=options[0];
   if(!best)continue;
   const [a,b]=best.points.slice(-2);
   const anchor=stationTrackProjection([station.coord.lon,station.coord.lat],[a.lon,a.lat],[b.lon,b.lat],180);
   if(!anchor)continue;
   const replacement=best.points.slice(1,-1).map(coord=>({coord,stop:false,name:''}));
   const [lon,lat]=anchor.point;
   replacement.push({...stop,coord:{lon,lat},fixedAnchor:true,unconfirmedEdge:false});
   if(fromStart)path.splice(0,i,...replacement.reverse());
   else path.splice(i+1,path.length-i-1,...replacement);
   break;
  }
 }
}

// Shift a stop to the passenger section of the same saved edge already
// used by the service. Retain its original vertex when onward travel uses it.
function alignReviewedHubStops(network,path){
 const layouts=stationLayouts(network);
 for(let i=0;i<path.length;i++){
  const stop=path[i],layout=layouts.get(stop.name);
  if(!stop.stop||stop.fixedAnchor||!layout?.reviewedHub)continue;
  const station=network.stationByName.get(stop.name);
  const position=coordKey(stop.coord);
  const lanes=layout.corridors.flatMap(corridor=>corridor.lanes).filter(lane=>lane.role==='platform');
  for(const direction of [-1,1]){
   const next=path[i+direction];
   if(!next||next.name)continue;
   const section=edgeKey(position,coordKey(next.coord));
   const lane=lanes.find(item=>edgeKey(...item.source.map(coord=>coord.join(',')))===section);
   if(!lane)continue;
   const [a,b]=lane.source;
   const anchor=stationTrackProjection([station.coord.lon,station.coord.lat],a,b,180)?.point;
   if(!anchor||anchor.join(',')===position)continue;
   const [lon,lat]=anchor;
   const adjusted={...stop,coord:{lon,lat},fixedAnchor:true,unconfirmedEdge:false};
   if(i===0||i===path.length-1){path[i]=adjusted;break;}
   const vertex={...stop,name:'',stop:false};
   path.splice(i,1,...(direction<0?[adjusted,vertex]:[vertex,adjusted]));
   i++;
   break;
  }
 }
}

// Accept a platform or a bypass only when the same source track already
// connects both approaches. A visual reference lane is never a routing edge.
function anchorStationLayout(network,path,source){
 const layouts=stationLayouts(network);
 for(let i=1;i<path.length-1;i++){
  const point=path[i];
  if(!point.name||point.fixedAnchor)continue;
  const station=network.stationByName.get(point.name),before=path[i-1].coord,after=path[i+1].coord;
  if(!station||!supportedSourceEdge(source,before,after))continue;
  const a=coordKey(before),b=coordKey(after);
  const lanes=layouts.get(point.name)?.corridors.flatMap(corridor=>corridor.lanes)||[];
  const lane=lanes.find(item=>item.source&&edgeKey(...item.source.map(coord=>coord.join(',')))===edgeKey(a,b));
  if(!lane||point.stop&&lane.role==='through')continue;
  const projection=stationTrackProjection(
   [station.coord.lon,station.coord.lat],[before.lon,before.lat],[after.lon,after.lat],120,
  );
  if(!projection)continue;
  const [lon,lat]=projection.point;
  point.coord={lon,lat};
  point.fixedAnchor=true;
  delete point.unconfirmedEdge;
  delete path[i+1].unconfirmedEdge;
 }
}

function alignStationStops(network,path,source){
 for(const [i,point] of path.entries()){
  if(!point.stop||point.fixedAnchor)continue;
  const station=network.stationByName.get(point.name);
  if(!station)continue;
  const raw=station.coord,limit=stationTrackLimit(point.name,station.platformNumbers.size);
  if(!limit)continue;
  const before=path[i-1]?.coord,after=path[i+1]?.coord;
  const backedBefore=before&&supportedSourceEdge(source,before,point.coord);
  const backedAfter=after&&supportedSourceEdge(source,point.coord,after);
  if(backedBefore||backedAfter)continue;
  const project=(a,b)=>stationTrackProjection([raw.lon,raw.lat],[a.lon,a.lat],[b.lon,b.lat],limit);
  let anchor;
  if(before&&after){
   if(supportedSourceEdge(source,before,after))anchor=project(before,after);
  }else{
   const end=before||after,along=path[before?i-2:i+2]?.coord;
   if(!end||!along||!supportedSourceEdge(source,end,along))continue;
   const candidates=(source.neighbors.get(coordKey(end))||[]).filter(candidate=>{
    const distance=distanceKm(end,candidate);
    return distance>0&&distanceKm(candidate,along)**2>
     distance**2+distanceKm(end,along)**2;
   }).map(candidate=>project(end,candidate)).filter(Boolean).sort((a,b)=>a.distance-b.distance);
   if(candidates[0]&&(!candidates[1]||distanceKm(
    {lon:candidates[0].point[0],lat:candidates[0].point[1]},
    {lon:candidates[1].point[0],lat:candidates[1].point[1]})<.003))anchor=candidates[0];
  }
  if(anchor){
   const [lon,lat]=anchor.point;
   point.coord={lon,lat};
   point.fixedAnchor=true;
   delete point.unconfirmedEdge;
   if(after)delete path[i+1].unconfirmedEdge;
  }
 }
}

function removeUnsupportedTurns(path,source){
 for(let i=1;i<path.length-1;i++){
  const a=path[i-1],b=path[i],c=path[i+1];
  if(b.name||!supportedSourceEdge(source,a.coord,c.coord))continue;
  const incoming=distanceKm(a.coord,b.coord),outgoing=distanceKm(b.coord,c.coord);
  const direct=distanceKm(a.coord,c.coord);
  if(direct===0||incoming+outgoing<direct+0.03||Math.max(incoming,outgoing)>2)continue;
  const angle=(direct**2-incoming**2-outgoing**2)/(2*incoming*outgoing);
  if(angle>-.8||supportedSourceEdge(source,a.coord,b.coord)&&supportedSourceEdge(source,b.coord,c.coord))continue;
  path.splice(i,1);
  i--;
 }
}

const passengerLayers=new WeakMap();

function passengerLayer(model){
 let state=passengerLayers.get(model);
 if(state)return state;
 const network=buildRailNetwork(model),raw=sourceEdges(network,true);
 const layer=createRailDisplayLayer(),routes=new WeakMap();
 for(const path of passengerConnectorTracks(network.geometry))layer.add(path,{family:'junction'});
 // These are individually reviewed background repairs, independent of the
 // timetable fallback used to keep an individual train moving on the map.
 const reviewed=[...jiksanDisplayTracks(model.data.latestMap)];
 const suncheon=suncheonByeollyangPath(model.data.latestMap);
 if(suncheon)reviewed.push(suncheon);
 const gui=jeollaGuiOverviewJoin(model.data.latestMap);
 if(gui)reviewed.push(gui);
 if(network.jakcheonGangjin)reviewed.push(network.jakcheonGangjin.map(({lon,lat})=>[lon,lat]));
 const topology=network.topologyGeometry;
 // Keep the authored line shapes where the save has only partial coverage.
 // These sections come from the line data, not a running train's gap fill.
 const authored=[];
 const serviceLines=new Set(model.trains.flatMap(train=>String(train.line||'').split('·')));
 for(const route of model.data.mainlineMap?.routes||[]){
  if(!serviceLines.has(route.line))continue;
  for(const [i,kind] of (route.representativeKinds||[]).entries()){
   if(kind!=='representative'&&kind!=='route-confirmed')continue;
   const section=route.routeSegments?.[i]||route.segments?.[i]||route.displaySegments?.[i];
   if(section?.length>1)authored.push(representativeGeometry(section).map(({lon,lat})=>[lon,lat]));
  }
 }
 state={layer,routes,reviewed,topology,authored,stroke:null,strokeLength:-1};
 passengerLayers.set(model,state);
 state.adapt=route=>{
  if(routes.has(route))return routes.get(route);
  const motionPaths=[],visiblePaths=[];
  for(const path of route.paths){
   if(!path.length)continue;
   const motion=path.map(point=>({...point})),visible=[path[0]];
   const backed=path.map((point,i)=>i>0&&!point.unconfirmedEdge&&supportedSourceEdge(raw,path[i-1].coord,point.coord));
   let start=0;
   for(let i=1;i<path.length;i++){
    const point=path[i],coord=point.coord;
    const junction=(raw.neighbors.get(coordKey(coord))?.length||0)>2;
    const change=i+1<path.length&&backed[i]!==backed[i+1];
    if(i!==path.length-1&&!point.name&&!junction&&!change)continue;
    const segment=path.slice(start,i+1);
    const ends=[segment[0].name,segment.at(-1).name].sort();
    const common=backed[i]?layer.add(segment.map(({coord})=>[coord.lon,coord.lat]),{
     family:ends.join('|'),
    }):null;
    const edges=common?.edges();
    if(edges)edges.forEach((edge,j)=>motion[start+j+1].displayEdge=edge.map(([lon,lat])=>({lon,lat})));
    if(common)visible.push(...common.points.slice(1).map(([lon,lat])=>({coord:{lon,lat}})));
    else visible.push(...segment.slice(1));
    start=i;
   }
   motionPaths.push(motion);
   visiblePaths.push(visible);
  }
  const value={...route,paths:motionPaths,visiblePaths};
  routes.set(route,value);
  return value;
 };
 // Seed once per distinct service geometry, in timetable order. The route
 // adapter also registers unusual or revised services when they appear.
 const signatures=new Set();
 for(const train of model.trains){
  const key=JSON.stringify([train.grade,train.line,train.stops.map(stop=>[
   stop.s,stop.geoKey,Boolean(stop.arr||stop.dep),model.data.isPass?.(train,stop.s),model.data.platform?.(train.no,stop.s),
  ])]);
  if(signatures.has(key))continue;
  signatures.add(key);
  state.adapt(trainDisplayRoute(model,train));
 }
 return state;
}

function passengerOverview(model){
 const state=passengerLayer(model);
 if(!state.overview){
  const network=buildRailNetwork(model);
  // Railrink's previously verified display layer is the only drawing source.
  // The service adapter and authored line shapes can select full corridors,
  // but cannot add unknown routes. Local tapers only reattach verified
  // collapsed lane approaches to their visible representative.
  const families=new Map();
  for(const route of model.data.mainlineMap?.routes||[])for(const ids of route.segmentSources||[])
   for(const i of ids||[]){if(!families.has(i))families.set(i,new Set());families.get(i).add(route.line);}
  const layouts=stationLayouts(network);
  const hubs=network.stations.filter(station=>station.platformNumbers.size>=4).flatMap(station=>{
   const corridors=layouts.get(station.name)?.corridors||[];
   const riverside=station.name==='전주';
   const minLanes=riverside?2:3;
   if(!corridors.some(corridor=>corridor.lanes.length>=minLanes))return [];
   const limit=stationTrackLimit(station.name,station.platformNumbers.size)||220;
   return [{name:station.name,coord:station.coord,minLanes,radius:riverside?1600:Math.min(900,Math.max(600,limit+400)),
    tolerance:riverside?85:station.platformNumbers.size===4&&station.name!=='평택'?75:Math.min(210,Math.max(140,limit*.55)),corridors,
    duplicatePlatformEdges:station.name==='정읍'?[[[126.837815,35.572164],[126.841557,35.576527]]]:[],
    preferredSpine:riverside?[
     [[127.112646,35.821906],[127.111671,35.812574]],
     [[127.112646,35.821906],[127.112035,35.82751]],
    ]:station.name==='정읍'?[
     [[126.841046,35.575479],[126.83979,35.573965]],
     [[126.83979,35.573965],[126.838577,35.57254]],
     [[126.838577,35.57254],[126.83785,35.571708]],
    ]:[],
   }];
  });
  const localMetroOnly=new Set(network.localMetroDisplayGeometry||[]);
  state.overview=sourceRailOverview(network.renderGeometry.filter(path=>!localMetroOnly.has(path)),{
   preferred:state.layer.paths,guides:state.authored,families,hubs,hideLocalRail:true,
   required:[...state.topology,...network.recoveredDisplayGeometry,...state.reviewed],
  });
 }
 return state.overview;
}

export function passengerDisplayGeometry(model){return passengerOverview(model).paths;}
export function passengerDisplayAudit(model){const {sourcePaths,joins}=passengerOverview(model);return {sourcePaths,joins};}
export function passengerDisplayCoordinate(model,coord,heading){return passengerOverview(model).snap(coord,heading);}
// The current game services use these exact station IDs, not the older
// same-name records or the legacy mainline label coordinates. These
// passenger stops are verified on the saved representative rail. Keep this
// override display-only, scoped to the checked save and exact station ID.
const reviewedPassengerStationIds=new Map([
 ['동림','1125900079333378'],
 ['문덕','1125900079071234'],
 ['평원','1125900078678020'],
 ['사리원','1125900079988738'],
 ['서흥','1125900080644098'],
 ['평산','1125900081037314'],
 // The timetable distinguishes 송림(녕원선), which remains on its own corridor.
 ['송림','1125900081168386'],
 ['신양','1125900082216962'],
 ['양덕','1125900081954818'],
]);
export function passengerDisplayStationCoordinate(model,station,trackAnchor){
 const overview=passengerOverview(model);
 const reviewedId=reviewedPassengerStationIds.get(station.name);
 if(reviewedId&&latestSourceVersion(model)==='9ef9cd8bec9a773e43830e11d07ea7a2f3b1206f4faa7b374e5e08adbbf61530'){
  const verified=model.data.latestMap.stations.find(s=>s.id===reviewedId&&s.name===station.name&&validCoord(s));
  if(verified){
   const source={lon:verified.lon,lat:verified.lat},point=overview.snapStation(source,station.name);
   if(point&&distanceKm(source,point)<=.03)return point;
  }
 }
 // A large hub has one display location independent of the selected train.
 // The train marker and route still use their own original motion geometry.
 const hub=(station.platformNumbers?.size||0)>=4;
 const coordinate=overview.snapStation(station.coord,station.name,hub?null:trackAnchor);
 // A platform-specific approach can lie outside the simplified overview.
 // Retain the verified general station point rather than hiding a selected stop.
 return coordinate||(trackAnchor&&!hub?overview.snapStation(station.coord,station.name):null);
}

// Current game services use these station names while the retained overview
// uses older labels for the same verified station identities.
// Resolve selected-stop decoration only; neither routing nor station names
// (including the detailed station map) are modified.
const reviewedPassengerWaypointAliases=new Map([
 ['안변',['안변읍','1125899949178882']],
 ['고산',['고산읍','1125899949047810']],
 ['세포',['세포읍','1125899948916738']],
 ['통천',['통천읍','1125899943411714']],
 ['청단',['청단읍','1125899951013890']],
 ['함주',['함주읍','1125899949965314']],
 ['향산',['향산읍','1125899947212802']],
 // Historical labels represent the unique same-location stations on the
 // Manpo and Wonsan–Yanggu service corridors respectively.
 ['희천',['희천제사공장','1125899947081730']],
 ['렴성',['조선반도;한반도','1125899974868994']],
 // Explicit timetable aliases with a separately checked older map center.
 ['정평',['정평읍','1125900073828360',{lon:127.388739,lat:39.793552}]],
 ['금야',['금야읍','1125899943542788',{lon:127.228396,lat:39.548766}]],
 ['고원',['고원읍','1125900075008002',{lon:127.239305,lat:39.441617}]],
]);
export function passengerDisplayWaypointStation(model,waypoint){
 const network=buildRailNetwork(model);
 const direct=network.stationByName.get(waypoint.stationName);
 if(direct)return direct;
 const alias=reviewedPassengerWaypointAliases.get(waypoint.stationName||waypoint.name);
 if(!alias||latestSourceVersion(model)!=='9ef9cd8bec9a773e43830e11d07ea7a2f3b1206f4faa7b374e5e08adbbf61530')return null;
 const [label,id,oldCenter]=alias,station=network.stationByName.get(label);
 const game=model.data.latestMap.stations.find(s=>s.id===id&&s.name===(waypoint.stationName||waypoint.name));
 if(!station||!game)return null;
 // Only these separately verified legacy coordinates may differ from the
 // current station center; never widen the default exact-location gate.
 const verified=oldCenter?distanceKm(station.coord,oldCenter)<=.002&&distanceKm(station.coord,game)<=.125:distanceKm(station.coord,game)<=.002;
 return verified?station:null;
}

const overviewTrainRoutes=new WeakMap();

// Remove the out-and-back caused by a representative stop endpoint followed
// by an estimated return to the same approach. A continuing source edge on
// the far side of the stop distinguishes this from a real reversal.
function overviewStationThroughPath(path){
 const points=path.map(point=>({...point}));
 const pieces=[];
 for(let i=1;i<points.length-2;i++){
  const stop=points[i],before=points[i-1],returnTo=points[i+1];
  if(!stop.stop||stop.fixedAnchor||!returnTo.unconfirmedEdge||returnTo.name)continue;
  const p=before.coord,q=stop.coord,r=returnTo.coord;
  const arrive=distanceKm(p,q),back=distanceKm(q,r),cross=distanceKm(p,r);
  if(back<.05||back>1.5||cross+back-arrive>.035||cross>=arrive)continue;
  const approach=stationTrackProjection([r.lon,r.lat],[p.lon,p.lat],[q.lon,q.lat],65);
  if(!approach)continue;
  for(let j=i+2;j<points.length&&!points[j].name;j++){
   const x=points[j-1].coord,y=points[j].coord;
   if(distanceKm(y,q)>1.8)break;
   if(points[j].unconfirmedEdge)continue;
   const point=stationTrackProjection([q.lon,q.lat],[x.lon,x.lat],[y.lon,y.lat],65)?.point;
   if(!point)continue;
   if(distanceKm(p,y)<=arrive||distanceKm(r,y)<=back)break;
   const [lon,lat]=point,anchor={lon,lat};
   pieces.push({first:i-1,stop:i,last:j,inbound:[p,...points.slice(i+1,j).map(point=>point.coord),anchor],outbound:[anchor,y]});
   i=j;
   break;
  }
 }
 return pieces;
}

function applyOverviewStationRepairs(path){
 const outbound=overviewStationThroughPath(path);
 const reversed=[...path].reverse().map((point,i,array)=>({...point,unconfirmedEdge:array[i-1]?.unconfirmedEdge}));
 for(const fix of overviewStationThroughPath(reversed)){
  const end=path.length-1,first=end-fix.last,last=end-fix.first;
  if(!outbound.some(piece=>piece.first<last&&first<piece.last))
   outbound.push({first,stop:end-fix.stop,last,inbound:[...fix.outbound].reverse(),outbound:[...fix.inbound].reverse()});
 }
 if(!outbound.length)return {motion:path,visible:path};
 const motion=path.map(point=>({...point})),visible=[];
 const mapLeg=(first,last,shape)=>{
  const divide=coords=>coords.reduce((out,point,i)=>[...out,i?out.at(-1)+distanceKm(coords[i-1],point):0],[]);
  const actual=divide(path.slice(first,last+1).map(point=>point.coord)),shown=divide(shape);
  const sample=t=>{
   const i=shown.findIndex((d,i)=>i>0&&d>=t);
   if(i<1)return shape.at(-1);
   const f=(t-shown[i-1])/(shown[i]-shown[i-1]||1),a=shape[i-1],b=shape[i];
   return {lon:a.lon+(b.lon-a.lon)*f,lat:a.lat+(b.lat-a.lat)*f};
  };
  for(let i=1;i<actual.length;i++){
   const from=actual[i-1]/(actual.at(-1)||1)*shown.at(-1),to=actual[i]/(actual.at(-1)||1)*shown.at(-1);
   motion[first+i].displayEdge=[sample(from),...shape.filter((_,j)=>shown[j]>from&&shown[j]<to),sample(to)];
  }
 };
 let cursor=0;
 for(const {first,stop,last,inbound,outbound:leave} of outbound.sort((a,b)=>a.first-b.first)){
  visible.push(...path.slice(cursor,first),...inbound.map(coord=>({coord})),...leave.slice(1).map(coord=>({coord})));
  mapLeg(first,stop,inbound);
  mapLeg(stop,last,leave);
  cursor=last+1;
 }
 visible.push(...path.slice(cursor));
 return {motion,visible};
}

export function passengerTrainRoute(model,train){
 const route=trainDisplayRoute(model,train);
 let display=overviewTrainRoutes.get(route);
 if(display)return display;
 const paths=route.paths.map(applyOverviewStationRepairs);
 display={...route,paths:paths.map(path=>path.motion),visiblePaths:paths.map(path=>path.visible)};
 overviewTrainRoutes.set(route,display);
 return display;
}

export function trainDisplayRoute(model,train){return trainTrackRoute(model,train,true);}

export function trainTrackRoute(model,train,display=false){
 if(!train)return buildTrainTrackRoute(model,train,display);
 const routes=display?displayRouteCache:trainRouteCache;
 let cache=routes.get(model);
 if(!cache){cache=new WeakMap();routes.set(model,cache);}
 const cached=cache.get(train);
 if(cached&&cached.stops===train.stops)return cached.route;
 const route=buildTrainTrackRoute(model,train,display);
 cache.set(train,{stops:train.stops,route});
 return route;
}

// Keep estimates in the display route only. Use the published line shape
// before fitting a curve, and avoid borrowing unrelated corridors by proximity.
function estimatedStationRoute(model,from,to,line){
 const lines=String(line||'').split('·');
 if(lines.includes('제주선')&&edgeKey(from.stationName,to.stationName)===edgeKey('작천','강진')){
  const path=buildRailNetwork(model).jakcheonGangjin;
  if(path)return from.stationName==='작천'?path:[...path].reverse();
 }
 for(const route of model.data.mainlineMap?.routes||[]){
  if(!lines.includes(route.line))continue;
  const a=route.stations.findIndex(station=>station.name===from.stationName);
  const b=route.stations.findIndex(station=>station.name===to.stationName);
  if(a<0||b<0||a===b)continue;
  const segments=route.displaySegments?.slice(Math.min(a,b),Math.max(a,b));
  if(!segments?.length||segments.length!==Math.abs(a-b)||segments.some(part=>!part?.length))continue;
  const raw=segments.flat().map(([lon,lat])=>({lon,lat}));
  const length=raw.slice(1).reduce((sum,point,i)=>sum+distanceKm(raw[i],point),0);
  const direct=distanceKm(from.coord,to.coord);
  if(length<=Math.max(direct*2.5,direct+4))return representativeGeometry((a<b?raw:raw.reverse()).map(({lon,lat})=>[lon,lat]));
 }
 return null;
}

function estimatedConnector(before,start,end,after){
 const a=mercatorPoint(start,0),b=mercatorPoint(end,0),dx=b.x-a.x,dy=b.y-a.y;
 if(dx===0&&dy===0)return [];
 const handle=(reference,anchor,reverse)=>{
  if(!reference)return {x:dx/3,y:dy/3};
  const p=mercatorPoint(reference,0),sign=reverse?-1:1;
  const x=(anchor.x-p.x)*sign,y=(anchor.y-p.y)*sign;
  const length=Math.hypot(x,y),forward=(x*dx+y*dy)/(length*Math.hypot(dx,dy));
  if(!(forward>.25))return {x:dx/3,y:dy/3};
  const scale=Math.hypot(dx,dy)*Math.min(.33,forward*.5)/length;
  return {x:x*scale,y:y*scale};
 };
 const first=handle(before,a,false),last=handle(after,b,true);
 return Array.from({length:7},(_,i)=>{
  const t=(i+1)/8,u=1-t;
  return mercatorCoordinate({
   x:a.x+(3*u*t*t+t**3)*dx+3*u*u*t*first.x-3*u*t*t*last.x,
   y:a.y+(3*u*t*t+t**3)*dy+3*u*u*t*first.y-3*u*t*t*last.y
  },0);
 });
}

function buildTrainTrackRoute(model,train,display){
 const waypoints=trainGeoPath(model,train,display),network=buildRailNetwork(model),rawMapped=[];
 for(const waypoint of waypoints){const station=stationFor(network,waypoint.stationName||waypoint.name,display?null:waypoint.coord);if(display&&!station){rawMapped.push({...waypoint,station:{name:waypoint.name}});continue;}if(station&&(display||rawMapped.at(-1)?.station!==station))rawMapped.push({...waypoint,station,stationName:station.name,coord:station.coord});}
 const shortcuts=[...(model.data.mainlineMap?.passThroughVariants||[]),...(model.data.mainlineMap?.bypassSegments||[])].filter(item=>!item.grades||item.grades.includes(train?.grade)),mapped=[...rawMapped];
 for(const item of shortcuts){const allowed=new Set((Array.isArray(item.via)?item.via:[item.via]).filter(Boolean).map(cleanName));for(let index=0;index<mapped.length-2;index++){const from=mapped[index].station.name,forward=cleanName(item.from)===from,target=forward?cleanName(item.to):cleanName(item.from);if(!forward&&cleanName(item.to)!==from)continue;let end=index+1;while(end<mapped.length&&mapped[end].station.name!==target&&allowed.has(mapped[end].station.name)&&!mapped[end].stop)end++;if(end>index+1&&mapped[end]?.station.name===target)mapped.splice(index+1,end-index-1);}}
 if(mapped.length<2)return {paths:[],missingSegments:Math.max(0,waypoints.length-1),fallbackSegments:0,matched:false,verified:false,waypoints};
 const paths=[],junctions=[],incompleteStations=new Set();
 let current=[],keepEndpoint=false,missingSegments=0,fallbackSegments=0,confirmedSegments=0;
 const finish=()=>{
  if(current.length>1)paths.push(current);
  current=[];
  keepEndpoint=false;
 };
 const sharedApproach=usesCheonanSharedApproach(train);
 for(let index=1;index<mapped.length;index++){
  const from=mapped[index-1],to=mapped[index];
  let route=(display&&(!from.stationName||!to.stationName))||isUnconfirmedSegment(model,train,from.name,to.name)?null:stationRoute(model,from,to,train?.line,train?.grade,sharedApproach);
  if(!route){
   missingSegments++;
   if(!display){finish();continue;}
   const sameAnchor=coordKey(from.coord)===coordKey(to.coord);
   const a=sameAnchor&&validCoord(from.raw&&model.data.coordinate?.(from.raw.geoKey||from.raw.s))
    ?model.data.coordinate(from.raw.geoKey||from.raw.s):from.coord;
   const b=sameAnchor&&validCoord(to.raw&&model.data.coordinate?.(to.raw.geoKey||to.raw.s))
    ?model.data.coordinate(to.raw.geoKey||to.raw.s):to.coord;
   const geometry=estimatedStationRoute(model,from,to,train?.line);
   route={geometry:geometry||[a,...estimatedConnector(current.at(-2)?.coord,a,b,mapped[index+1]?.coord),b],estimated:true};
  }
  const incomplete=incompleteApproach(model,train?.line,from.name,to.name);
  if(incomplete)incompleteStations.add(incomplete.station);
  if(route.representative)fallbackSegments++;
  if(route.confirmed)confirmedSegments++;
  const parts=route.parts||[route.geometry];
  for(const [partIndex,part] of parts.entries()){
   if(partIndex>0)missingSegments++;
   const points=part.map(coord=>({coord,stop:false,name:'',...(route.estimated?{unconfirmedEdge:true}:{})}));
   if(partIndex===0)Object.assign(points[0],{stop:from.stop,name:from.name,fixedAnchor:route.preserveEndpoints});
   if(partIndex===parts.length-1)Object.assign(points.at(-1),{stop:to.stop,name:to.name,fixedAnchor:route.preserveEndpoints});
   const last=current.at(-1),first=points[0];
   const sameStop=partIndex===0&&last?.name&&last.name===first.name;
   const flexible=sameStop&&!keepEndpoint&&!route.preserveEndpoints;
   const sameCoord=last?.coord.lon===first.coord.lon&&last?.coord.lat===first.coord.lat;
   if(last&&(partIndex>0||!sameCoord)){
    const source=sameStop?sourceEdges(network):null;
    const join=sameStop?stationApproachJoin(current,points):null;
    // A pinned endpoint can be moved only to remove an unsupported spur
    // attached to the very same running-track vertex on both approaches.
    const pinnedSpur=join&&network.source.exactTrackGeometry&&(
     join.i===current.length-2&&join.j===0&&!supportedSourceEdge(source,current[join.i].coord,last.coord)||
     join.i===current.length-1&&join.j===1&&!supportedSourceEdge(source,first.coord,points[join.j].coord)
    )&&supportedSourceEdge(source,current[join.i-1].coord,current[join.i].coord)&&
     supportedSourceEdge(source,points[join.j].coord,points[join.j+1].coord);
    if(join&&(flexible||pinnedSpur)){
     const anchor=points[join.j];
     points.splice(0,join.j+1);
     current.splice(join.i,current.length-join.i,{...last,coord:anchor.coord,fixedAnchor:true});
     current.push(...points);
     keepEndpoint=Boolean(route.preserveEndpoints);
     continue;
    }
    const incomingBacked=source&&current.length>1&&supportedSourceEdge(source,current.at(-2).coord,last.coord);
    const outgoingBacked=source&&points.length>1&&supportedSourceEdge(source,first.coord,points[1].coord);
    if(flexible&&(!incomingBacked||!outgoingBacked)){

     // Display-only estimates may include an off-track station centroid.
     // Prefer the known track endpoint when just one approach is estimated.
     if(!incomingBacked&&outgoingBacked)last.coord=first.coord;
    }else {
     if(partIndex===0)missingSegments++;
     if(display){
      if(current.length>1&&points.length>1)junctions.push({anchors:[current.at(-2).coord,last.coord,first.coord,points[1].coord]});
      // When the outgoing route returns almost exactly to the arrival
      // anchor, omit that short out-and-back before estimating the join.
      const next=points[1];
      const outgoingSpur=sameStop&&points.length>2&&distanceKm(last.coord,next.coord)<.075&&
       distanceKm(last.coord,first.coord)+distanceKm(first.coord,next.coord)>.12;
      if(outgoingSpur)points.shift();
      const start=points[0],bridge=estimatedConnector(current.at(-2)?.coord,last.coord,start.coord,points[1]?.coord);
      current.push(...bridge.map(coord=>({coord,stop:false,name:'',unconfirmedEdge:true})));
      if(sameStop&&!outgoingSpur)Object.assign(start,{name:'',stop:false});
      start.unconfirmedEdge=true;
      current.push(...points);
      keepEndpoint=Boolean(route.preserveEndpoints);
      continue;
     }
     if(!sameCoord&&current.length>1&&points.length>1&&partIndex>0&&distanceKm(last.coord,first.coord)<=.4){
      const anchors=[current.at(-2).coord,last.coord,first.coord,points[1].coord];
      // An overlap is already drawn by one approach. No second stroke is needed.
      if(coordKey(anchors[0])!==coordKey(anchors[2])&&coordKey(anchors[1])!==coordKey(anchors[3])){
       const verified=supportedSourceEdge(sourceEdges(network),last.coord,first.coord);
       junctions.push({allowPositionOnEitherSide:partIndex>0&&route.allowPositionOnEitherSide,name:last.name||`${from.name}–${to.name} 접속부`,anchors,verified});
      }
     }
     finish();
    }
   }
   current.push(...(current.length?points.slice(1):points));
   keepEndpoint=Boolean(route.preserveEndpoints);
  }
 }
 finish();

 if(display&&network.source.exactTrackGeometry)for(const path of paths){
  repairHubApproachLoops(model,path);
  alignSuwonThroughTrack(model,train,path);
  routeStationLanes(model,network,path,sourceEdges(network,true),train);
  connectGangneungTerminal(network,path,sourceEdges(network,true));
  alignReviewedHubStops(network,path);
  alignStationStops(network,path,sourceEdges(network));
  anchorStationLayout(network,path,sourceEdges(network,true));
 }
 const smoothedPaths=paths.map(smoothStationApproaches);
 if(network.source.exactTrackGeometry){
  const source=sourceEdges(network);
  for(const path of smoothedPaths){
   removeUnsupportedTurns(path,source);
   for(let i=1;i<path.length;i++){
   const point=path[i];
   if(!supportedSourceEdge(source,path[i-1].coord,point.coord))point.unconfirmedEdge=true;
   }
  }
 }
 const stopAnchors=new Map();
 for(const path of smoothedPaths)for(const [i,point] of path.entries()){
  if(!point.stop||!point.name)continue;
  const supported=(i>0&&!point.unconfirmedEdge)||(i+1<path.length&&!path[i+1].unconfirmedEdge);
  if(!supported&&!display)continue;
  const old=stopAnchors.get(point.name);
  stopAnchors.set(point.name,old===undefined||old&&coordKey(old)===coordKey(point.coord)?point.coord:null);
 }
 for(const waypoint of waypoints)if(waypoint.stop)waypoint.trackAnchor=stopAnchors.get(waypoint.name)||null;
 const estimated=smoothedPaths.some(path=>path.slice(1).some(point=>point.unconfirmedEdge));
 return {paths:smoothedPaths,junctions,estimated,allowEstimatedMotion:display,missingSegments,fallbackSegments,confirmedSegments,incompleteStations:[...incompleteStations],matched:paths.length>0&&missingSegments===0&&!incompleteStations.size,verified:paths.length>0&&missingSegments===0&&fallbackSegments===0&&!incompleteStations.size,waypoints};
}

export function stationServices(model,name){
 const normalized=cleanName(name),lines=new Set(),trains=[];
 for(const train of model.trains){
  if((train.stops||[]).some(stop=>cleanName(stop.s)===normalized&&(stop.arr||stop.dep)&&!model.data.isPass?.(train,stop.s))){lines.add(train.line||'노선 미분류');trains.push(train);}
 }
 return {lines:[...lines].sort((a,b)=>a.localeCompare(b,'ko')),trains};
}

export function stationTimetable(model,name,now=new Date()){
 const normalized=cleanName(name),rows=[],serviceDate=railServiceDate(now);
 for(const train of model.trains){
  const stops=model.data.stops(train),index=stops.findIndex(stop=>cleanName(stop.s)===normalized);
  if(index<0)continue;const stop=stops[index],origin=stops[0]?.s||'',destination=stops.at(-1)?.s||train.dest||'';
  rows.push({train,stop,origin,destination,serviceDate,cancelled:Boolean(model.data.incident?.isCancelled(train,serviceDate,now)),line:train.line||'노선 미분류',departure:stop.dep||'',arrival:stop.arr||''});
 }
 const minutes=value=>{const match=String(value||'').match(/^(\d{1,2}):(\d{2})$/);return match?+match[1]*60+ +match[2]:9999;};
 return rows.sort((a,b)=>minutes(a.departure||a.arrival)-minutes(b.departure||b.arrival)||String(a.train.no).localeCompare(String(b.train.no),'ko'));
}

export function trainRunQuery(model,train,date=kstDate()){
 const stops=model.data.stops(train),first=stops.find(stop=>stop.dep),last=[...stops].reverse().find(stop=>stop.arr);
 return first&&last?{from:first.s,to:last.s,date}:null;
}

export function estimatedTrainSnapshot(model,train,now=new Date()){
 const selected=trainSnapshotAt(model,train,now);return selected?.snapshot.trainPhase==='running'?selected:null;
}

export function trainSnapshotAt(model,train,now=new Date()){
 const today=kstDate(now),service=railServiceDate(now),dates=[service,today,addDays(service,-1),addDays(today,-1)].filter((date,index,all)=>all.indexOf(date)===index),runs=[];
 for(const date of dates){const query=trainRunQuery(model,train,date);if(!query)continue;try{runs.push({snapshot:operationSnapshot(model,train,query,now),query});}catch{}}
 return runs.find(run=>run.snapshot.trainPhase==='running')||runs.filter(run=>run.snapshot.trainPhase==='before').sort((a,b)=>a.snapshot.departure-b.snapshot.departure)[0]||runs.sort((a,b)=>b.snapshot.arrival-a.snapshot.arrival)[0]||null;
}

export function snapshotCoordinate(snapshot){
 const points=snapshot.nodes.filter(node=>validCoord(node.coord)),position=operationPosition(snapshot,points);
 if(!position)return null;
 const a=points[position.index]?.coord,b=points[position.nextIndex]?.coord;if(!a||!b)return null;
 return {lat:a.lat+(b.lat-a.lat)*position.fraction,lon:a.lon+(b.lon-a.lon)*position.fraction};
}

export function snapshotTrackPosition(model,train,snapshot){
 const network=buildRailNetwork(model);
 const nodes=snapshot.nodes.map(node=>validCoord(node.coord)?node:{...node,coord:network.stationByName.get(cleanName(node.s))?.coord}).filter(node=>validCoord(node.coord)),position=operationPosition(snapshot,nodes);if(!position)return null;
 const a=nodes[position.index],b=nodes[position.nextIndex];if(!a||!b)return null;if(a===b||position.index===position.nextIndex){
  const route=trainTrackRoute(model,train);
  const stops=route.waypoints.filter(point=>point.stop&&point.name===cleanName(a.s));
  return stops.length===1?stops[0].trackAnchor||null:null;
 }
 if(isUnconfirmedSegment(model,train,a.s,b.s)||incompleteApproach(model,train?.line,a.s,b.s))return null;
 const route=stationRoute(model,{name:a.s,coord:a.coord},{name:b.s,coord:b.coord},train?.line,train?.grade,usesCheonanSharedApproach(train))?.geometry;if(!route?.length)return null;
 const segments=[];let total=0;
 for(let index=1;index<route.length;index++){
  const from=route[index-1],to=route[index],length=distanceKm(from,to);
  if(length>0){segments.push({from,to,length,start:total});total+=length;}
 }
 if(!segments.length)return route[0];
 const target=total*position.fraction,segment=segments.find(item=>target<item.start+item.length)||segments.at(-1);
 const {from,to,start,length}=segment,fraction=(target-start)/length;
 const east=(to.lon-from.lon)*Math.cos((from.lat+to.lat)*Math.PI/360),north=to.lat-from.lat;
 return {lat:from.lat+(to.lat-from.lat)*fraction,lon:from.lon+(to.lon-from.lon)*fraction,
  heading:Math.atan2(-north,east)*180/Math.PI};
}

export function snapshotTrackCoordinate(model,train,snapshot){
 const position=snapshotTrackPosition(model,train,snapshot);
 return position?{lat:position.lat,lon:position.lon}:null;
}

export function activeTrainMarkers(model,now=new Date(),grades=[],locate=snapshotTrackPosition){
 const allowed=new Set(grades),markers=[];
 for(const train of model.trains){
  if(allowed.size&&!allowed.has(train.grade))continue;
  const active=estimatedTrainSnapshot(model,train,now);if(!active)continue;
  const coord=locate(model,train,active.snapshot);markers.push({coord,train,query:active.query,snapshot:active.snapshot,color:model.data.colors?.[train.grade]||'#176cf4',label:`${train.grade} ${train.no}`,pathAvailable:Boolean(coord)});
 }
 return markers;
}

export function mercatorPoint(coord,zoom){
 const size=256*2**zoom,lat=Math.max(-85.05112878,Math.min(85.05112878,+coord.lat)),sin=Math.sin(lat*Math.PI/180);
 return {x:(+coord.lon+180)/360*size,y:(.5-Math.log((1+sin)/(1-sin))/(4*Math.PI))*size};
}

export function mercatorCoordinate(point,zoom){
 const size=256*2**zoom,lon=point.x/size*360-180,n=Math.PI-2*Math.PI*point.y/size;
 return {lat:180/Math.PI*Math.atan(.5*(Math.exp(n)-Math.exp(-n))),lon};
}

const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const lineColor=name=>{let hash=0;for(const char of String(name))hash=(hash*31+char.codePointAt(0))|0;return `hsl(${Math.abs(hash)%360} 62% 46%)`;};

// Metro caps its geographic projection at 370,000 px per degree (approximately zoom 19).
const MAX_MAP_ZOOM=19;
const MAX_TILE_ZOOM=18;
const clampMapZoom=zoom=>Math.max(5,Math.min(MAX_MAP_ZOOM,zoom));

export function mountRailMap(host,options){
 let state={center:options.center||{lat:36.1,lon:127.8},zoom:clampMapZoom(options.zoom||6),network:options.network,paths:options.paths||[],selectedStops:options.selectedStops||[],selectedColor:options.selectedColor,markers:options.markers||[],settings:{tracks:true,stationNames:true,background:true,...options.settings}};
 host.classList.add('rail-map-engine');
 host.classList.toggle('rail-passenger-display',Boolean(options.displayGeometry));
 host.innerHTML='<div class="rail-map-tiles" aria-hidden="true"></div><svg class="rail-map-overlay" preserveAspectRatio="none" role="group" aria-label="NIMBIRAIL 철도 지도"></svg><div class="rail-map-controls"><button type="button" data-map-zoom="in" aria-label="지도 확대">＋</button><button type="button" data-map-zoom="out" aria-label="지도 축소">−</button><button type="button" data-map-home aria-label="전국 보기">⌾</button></div><span class="rail-map-scale"></span><a class="rail-map-attribution" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>';
 const tiles=host.querySelector('.rail-map-tiles'),svg=host.querySelector('.rail-map-overlay'),scale=host.querySelector('.rail-map-scale');
 svg.innerHTML='<g class="rail-map-static"></g><g class="rail-map-trains"></g>';
 const staticLayer=svg.firstElementChild,trainLayer=svg.lastElementChild,markerNodes=new Map();
 const pad=180;
 let cachedView=null,staticDirty=true,paintedViewport;
 const tileNodes=new Map();
 tiles.addEventListener('error',event=>{if(event.target instanceof HTMLImageElement)event.target.hidden=true;},true);
 let frame=0,destroyed=false,gesture=null,moved=false,geometrySource=null,projectedGeometry=[],tileRange='';
 let viewportWidth=0,viewportHeight=0,nearCenter,nearZoom,nearPoint;
 const pointers=new Map();
 const schedule=()=>{if(!frame)frame=requestAnimationFrame(render);};
 const attr=(element,name,value)=>{if(element.getAttribute(name)!==value)element.setAttribute(name,value);};
 const screen=(coord,center,width,height)=>{const p=mercatorPoint(coord,state.zoom);return {x:p.x-center.x+width/2,y:p.y-center.y+height/2};};
 const geometry=()=>{
  const source=options.displayGeometry?.()||state.network.renderGeometry||state.network.geometry;
  if(geometrySource!==source){
   geometrySource=source;
   const fixed=new Set(state.network.stations.map(station=>coordKey(station.coord)));
   if(options.displayGeometry){
    const seen=new Set();
    for(const path of source||[])for(const coord of path){
     const key=coord.join(',');
     if(seen.has(key))fixed.add(key);
     seen.add(key);
    }
   }
   projectedGeometry=(source||[]).filter(path=>path.length>1).map(path=>{
    let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
    const points=path.map(([lon,lat])=>{
     const point=mercatorPoint({lat,lon},0);
     left=Math.min(left,point.x);right=Math.max(right,point.x);
     top=Math.min(top,point.y);bottom=Math.max(bottom,point.y);
     return options.displayGeometry?{...point,fixed:fixed.has(`${lon},${lat}`)}:point;
    });
    return {left,right,top,bottom,points,strokeZoom:null,stroke:points};
   });
  }
  return projectedGeometry;
 };
 const overviewCoord=coord=>options.displayCoordinate?.(coord)||coord;
 const stationOverviewCoord=(station,trackAnchor)=>options.displayStationCoordinate?options.displayStationCoordinate(station,trackAnchor):overviewCoord(trackAnchor||station.coord);
 const centerForTrain=(coord,height)=>{
  const point=mercatorPoint(overviewCoord(coord),state.zoom),visible=options.visibleHeight?.();
  const room=Number.isFinite(visible)&&visible>0?Math.min(visible,height):height;
  return mercatorCoordinate({x:point.x,y:point.y+(height-room)/2},state.zoom);
 };
 function render(){
  frame=0;
  if(destroyed)return;
  const width=host.clientWidth||540,height=host.clientHeight||620;
  viewportWidth=width;viewportHeight=height;
  if(state.tracking&&state.target)state.center=centerForTrain(state.target,height);
  const viewCenter=mercatorPoint(state.center,state.zoom),center=viewCenter,worldScale=2**state.zoom,tileZoom=Math.min(MAX_TILE_ZOOM,Math.floor(state.zoom)),tileScale=2**(state.zoom-tileZoom),tileSize=256*tileScale,worldTiles=2**tileZoom;
  const viewportChanged=!paintedViewport||[width,height,state.zoom,center.x,center.y,state.settings.background].some((value,index)=>value!==paintedViewport[index]);
  if(viewportChanged){
  paintedViewport=[width,height,state.zoom,center.x,center.y,state.settings.background];
  host.style.setProperty('--rail-track-width',`${state.zoom<=6?2:state.zoom<=9?3:4.2}px`);host.style.setProperty('--rail-selected-width',`${state.zoom<=6?5.5:state.zoom<=9?6.5:7.5}px`);
  if(state.settings.background){
   const minX=Math.floor((center.x-width/2-pad)/tileSize),maxX=Math.floor((center.x+width/2+pad)/tileSize),minY=Math.floor((center.y-height/2-pad)/tileSize),maxY=Math.floor((center.y+height/2+pad)/tileSize);
   const range=[tileZoom,minX,minY,maxX,maxY].join('/');
   if(range!==tileRange){
    const visibleTiles=new Set();
    for(let y=minY;y<=maxY;y++)for(let x=minX;x<=maxX;x++){
     if(y<0||y>=worldTiles)continue;
     const key=`${tileZoom}/${x}/${y}`;
     visibleTiles.add(key);
     let tile=tileNodes.get(key);
     if(!tile){
      tile=document.createElement('img');
      tile.alt='';
      tile.referrerPolicy='no-referrer';
      const tx=(x%worldTiles+worldTiles)%worldTiles;
      tile.src=`https://tile.openstreetmap.org/${tileZoom}/${tx}/${y}.png`;
      tileNodes.set(key,tile);
      tiles.append(tile);
     }
     tile.style.setProperty('--tile-column',x-minX);
     tile.style.setProperty('--tile-row',y-minY);
    }
    for(const [key,tile] of tileNodes)if(!visibleTiles.has(key)){tile.remove();tileNodes.delete(key);}
    tileRange=range;
   }
   tiles.style.setProperty('--tile-x',`${width/2+minX*tileSize-center.x}px`);
   tiles.style.setProperty('--tile-y',`${height/2+minY*tileSize-center.y}px`);
   tiles.style.setProperty('--tile-size',`${tileSize}px`);
  }else if(tileRange){tiles.replaceChildren();tileNodes.clear();tileRange='';}
  tiles.hidden=!state.settings.background;
  host.querySelector('.rail-map-attribution').hidden=!state.settings.background;
  }

  // Draw rails, stops and markers directly in viewport pixels. Do not
  // leave the rail layer on a separately transformed camera.
  if(staticDirty||!cachedView||state.settings.tracks&&options.displayGeometry&&geometrySource!==options.displayGeometry()||cachedView.zoom!==state.zoom||
     cachedView.width!==width||cachedView.height!==height||
     Math.hypot(cachedView.center.x-viewCenter.x,cachedView.center.y-viewCenter.y)>=.35){
  cachedView={center:viewCenter,zoom:state.zoom,width,height};
  staticDirty=false;
  const visible=point=>point.x>-pad&&point.y>-pad&&point.x<width+pad&&point.y<height+pad,parts=[],labelCells=new Set(),labelCell=point=>`${Math.floor(point.x/88)},${Math.floor(point.y/34)}`;
  const bounds={left:-pad,top:-pad,right:width+pad,bottom:height+pad};
  const project=coord=>screen(coord,center,width,height);
  const selectedJunctions=state.junctions||[];
  const layouts=!options.displayGeometry&&state.settings.tracks&&state.zoom>=17?stationLayouts(state.network):null;
  if(layouts){
   const platforms=[];
   for(const station of state.network.stations){
    if(!visible(screen(station.coord,center,width,height)))continue;
    for(const {lanes} of layouts.get(station.name)?.corridors||[]){
     for(const lane of lanes){
      const [a,b]=lane.geometry.map(([lon,lat])=>screen({lon,lat},center,width,height));
      if(Math.hypot(b.x-a.x,b.y-a.y)<3)continue;
      if(lane.role==='through')continue;
      const length=Math.hypot(b.x-a.x,b.y-a.y);
      const side=Math.sign(lane.lateral)||1,offset=4;
      const dx=-(b.y-a.y)*side*offset/length,dy=(b.x-a.x)*side*offset/length;
      platforms.push(`M${(a.x+dx).toFixed(2)} ${(a.y+dy).toFixed(2)}L${(b.x+dx).toFixed(2)} ${(b.y+dy).toFixed(2)}`);
     }
    }
   }
   if(platforms.length)parts.push(`<path class="rail-platform-estimate" d="${platforms.join('')}"><title>저장본 선로 기준 추정 승강장</title></path>`);
  }
  if(state.settings.tracks&&state.network.geometry?.length){
   const left=(center.x-width/2-pad)/worldScale,right=(center.x+width/2+pad)/worldScale;
   const top=(center.y-height/2-pad)/worldScale,bottom=(center.y+height/2+pad)/worldScale;
   const commands=[];
   for(const path of geometry()){
    if(path.right<left||path.left>right||path.bottom<top||path.top>bottom)continue;
    if(options.displayGeometry&&path.strokeZoom!==state.zoom){
     path.stroke=simplifyRailStroke(path.points,(state.zoom<14?.55:.28)/worldScale);
     path.strokeZoom=state.zoom;
    }
    commands.push(clippedRailPath(path.stroke.map(point=>({x:point.x*worldScale-center.x+width/2,y:point.y*worldScale-center.y+height/2})),bounds));
   }
   if(state.network.source?.sourceVersion===junctionSourceVersion){
    const keyFor=({anchors})=>edgeKey(coordKey(anchors[1]),coordKey(anchors[2]));
    const drawnKeys=new Set(selectedJunctions.map(keyFor));
    for(const junction of estimatedBaseJunctions){
     if(drawnKeys.has(keyFor(junction)))continue;
     const start=project(junction.anchors[1]),end=project(junction.anchors[2]);
     if((!visible(start)&&!visible(end))||Math.hypot(end.x-start.x,end.y-start.y)<2)continue;
     commands.push(`M${start.x.toFixed(2)} ${start.y.toFixed(2)} ${junctionCommand(junction,project)}`);
    }
   }
   if(commands.length)parts.push(`<path class="rail-source-track" d="${commands.join('')}"><title>NIMBY Rails 일반철도 노선도</title></path>`);
  }
  else if(state.settings.tracks)for(const edge of state.network.edges){const a=screen(edge.a.coord,center,width,height),b=screen(edge.b.coord,center,width,height);if(!visible(a)&&!visible(b)&&((a.x<0&&b.x<0)||(a.x>width&&b.x>width)||(a.y<0&&b.y<0)||(a.y>height&&b.y>height)))continue;const primary=[...edge.lines][0];parts.push(`<line class="rail-network-edge" x1="${a.x.toFixed(1)}" y1="${a.y.toFixed(1)}" x2="${b.x.toFixed(1)}" y2="${b.y.toFixed(1)}" style="--line-color:${lineColor(primary)}"><title>${escapeHtml([...edge.lines].join(' · '))}</title></line>`);}
  const color=escapeHtml(state.selectedColor||'#176cf4');
  const routeDirections=new Map();
  if(options.displayCoordinate)for(const path of state.paths)for(let i=0;i<path.length;i++){
   const point=path[i].coord,other=path[i+1]?.coord||path[i-1]?.coord;
   if(!other)continue;
   const a=mercatorPoint(point,0),b=mercatorPoint(other,0);
   routeDirections.set(coordKey(point),Math.atan2(b.y-a.y,b.x-a.x)*180/Math.PI);
  }
  const routePath=selectedRoutePath(state.paths,selectedJunctions,point=>{
   const heading=routeDirections.get(coordKey(point));
   return project(Number.isFinite(heading)?options.displayCoordinate?.({...point,heading})||point:point);
  },bounds);
  if(routePath){
   parts.push(`<path class="rail-selected-outline" d="${routePath}"></path><path class="rail-selected-path" d="${routePath}" style="--train-color:${color}"></path>`);
  }
  if(state.closure){
   const [a,b]=state.closure.endpoints.map(coord=>screen(coord,center,width,height));
   parts.push(`<line class="rail-incident-closure" x1="${a.x.toFixed(1)}" y1="${a.y.toFixed(1)}" x2="${b.x.toFixed(1)}" y2="${b.y.toFixed(1)}" aria-label="${escapeHtml(state.closure.label)}"><title>${escapeHtml(state.closure.label)}</title></line>`);
  }
  // Running geometry can end at a track anchor offset from the station center.
  // Selected stops decorate the existing station marker at its own coordinates.
  let nextSelectedStation=state.nextStop;
  const stops=new Map(),stopAnchors=new Map(),labelEvery=Math.max(1,Math.ceil(state.selectedStops.length/8));
  state.selectedStops.forEach((waypoint,index)=>{
   const station=options.displayWaypointStation?options.displayWaypointStation(waypoint):state.network.stationByName.get(waypoint.stationName);
   if(!station)return;
   if(options.displayWaypointStation&&waypoint.name===state.nextStop)nextSelectedStation=station.name;
   const label=index===0||index===state.selectedStops.length-1||index%labelEvery===0||waypoint.name===state.nextStop;
   stops.set(station.name,label||stops.get(station.name)||false);
   if(waypoint.trackAnchor)stopAnchors.set(station.name,waypoint.trackAnchor);
   const coord=stationOverviewCoord(station,waypoint.trackAnchor);
   if(!coord)return;
   const point=screen(coord,center,width,height);
   if(label&&visible(point))labelCells.add(labelCell(point));
  });
  const stationThreshold=state.zoom<=6?100:state.zoom<8?120:state.zoom<9?60:state.zoom<10?20:state.zoom<11?5:0;
  for(const station of state.network.stations){
   const selected=stops.has(station.name),next=station.name===nextSelectedStation&&selected;
   const coord=stationOverviewCoord(station,stopAnchors.get(station.name));
   if(!coord)continue;
   const p=screen(coord,center,width,height);
   if(!visible(p)||(!selected&&(station.mapOnly||(!station.stopping&&state.zoom<9))))continue;
   const major=station.stopping&&(stationThreshold===0||station.services>=stationThreshold);
   if(!selected&&!major&&state.zoom<9)continue;
   const cell=labelCell(p);
   const showName=stops.get(station.name)||(state.settings.stationNames&&(major||state.zoom>=11)&&!labelCells.has(cell));
   if(showName)labelCells.add(cell);
   parts.push(`<g class="rail-station${major?' major':''}${selected?' rail-route-stop':''}${next?' rail-route-next':''}"${selected?` style="--train-color:${color}"`:''} data-map-station="${escapeHtml(station.name)}" tabindex="0" role="button" aria-label="${escapeHtml(station.name)}역 정보"><circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${next?7:major||showName&&selected?5:3}"></circle>${showName?`<text x="${(p.x+8).toFixed(1)}" y="${(p.y-7).toFixed(1)}">${escapeHtml(station.name)}</text>`:''}<title>${escapeHtml(station.name)}역</title></g>`);
  }
  const focusedStation=document.activeElement?.dataset.mapStation;
  staticLayer.innerHTML=parts.join('');
  if(focusedStation)[...staticLayer.querySelectorAll('[data-map-station]')].find(item=>item.dataset.mapStation===focusedStation)?.focus({preventScroll:true});
  }

  attr(svg,'viewBox',`0 0 ${width} ${height}`);
  const selected=state.markers.find(item=>item.selected);
  const neighbors=Boolean(state.hasSelection&&state.zoom>=10);
  const selectedPoint=selected&&screen(overviewCoord(selected.coord),viewCenter,width,height);
  const occupied=selectedPoint?[selectedPoint]:[],seen=new Set();
  for(const marker of state.markers){
   if(state.hasSelection&&!marker.selected&&!neighbors)continue;
   const p=screen(overviewCoord(marker.coord),viewCenter,width,height);
   if(p.x<-20||p.x>width+20||p.y<-20||p.y>height+20)continue;
   if(neighbors&&!marker.selected&&occupied.some(other=>Math.hypot(other.x-p.x,other.y-p.y)<(other===selectedPoint?29:23)))continue;
   if(!marker.selected)occupied.push(p);
   seen.add(marker.key);
   let group=markerNodes.get(marker.key);
   if(!group){
    group=document.createElementNS('http://www.w3.org/2000/svg','g');
    group.dataset.mapTrain=marker.key;
    group.setAttribute('tabindex','0');
    group.setAttribute('role','button');
    group.setAttribute('aria-label',marker.label);
    group.style.setProperty('--marker-color',marker.color||'#176cf4');
    group.innerHTML='<circle class="rail-marker-hit" r="15"/><circle/><path class="rail-marker-heading"/>';
    markerNodes.set(marker.key,group);
    trainLayer.append(group);
   }
   const kind=`rail-train-marker${marker.selected?' selected':neighbors?' rail-neighbor':''}`;
   if(group.getAttribute('class')!==kind){
    group.setAttribute('class',kind);
    group.children[1].setAttribute('r',marker.selected?11:8);
    if(marker.selected)trainLayer.append(group);
   }
   attr(group,'transform',`translate(${p.x} ${p.y})`);
   const heading=marker.coord.heading,arrow=group.lastElementChild;
   attr(arrow,'d',Number.isFinite(heading)?'M-2.5-4 2 0-2.5 4':'M-2.5 2H2.5M-2.5-2H2.5');
   if(Number.isFinite(heading))attr(arrow,'transform',`rotate(${heading})`);else if(arrow.hasAttribute('transform'))arrow.removeAttribute('transform');
  }
  for(const [key,group] of markerNodes)if(!seen.has(key)){group.remove();markerNodes.delete(key);}
  attr(host,'data-tracking-selection',String(Boolean(state.hasSelection)));
  if(viewportChanged){
   attr(host,'data-zoom',state.zoom.toFixed(3));
   attr(host,'data-center',`${state.center.lat},${state.center.lon}`);
   const label=`확대 수준 ${+state.zoom.toFixed(1)}`;
   if(scale.textContent!==label)scale.textContent=label;
  }
 }
 const local=(x,y)=>{const box=host.getBoundingClientRect();return {x:x-box.left-host.clientWidth/2,y:y-box.top-host.clientHeight/2};};
 const anchorAt=(offset)=>{const center=mercatorPoint(state.center,state.zoom);return mercatorCoordinate({x:center.x+offset.x,y:center.y+offset.y},state.zoom);};
 const setView=(zoom,anchor,offset)=>{
  state.zoom=clampMapZoom(zoom);
  const point=mercatorPoint(anchor,state.zoom);
  state.center=mercatorCoordinate({x:point.x-offset.x,y:point.y-offset.y},state.zoom);
  schedule();
 };
 const releaseCamera=()=>{
  if(!state.tracking||state.tracking==='locked')return;
  state.tracking=null;
  options.onPan?.();
 };
 const zoomBy=(delta,offset={x:0,y:0})=>{
  if(clampMapZoom(state.zoom+delta)===state.zoom)return;
  releaseCamera();
  setView(state.zoom+delta,anchorAt(offset),offset);
 };
 host.querySelector('[data-map-zoom=in]').onclick=()=>zoomBy(1);host.querySelector('[data-map-zoom=out]').onclick=()=>zoomBy(-1);host.querySelector('[data-map-home]').onclick=()=>{releaseCamera();state.center={lat:36.1,lon:127.8};state.zoom=6;schedule();};
 const activate=target=>{
  if(state.tracking==='locked')return;
  const station=target.closest('[data-map-station]'),train=target.closest('[data-map-train]');
  if(station)options.onStation?.(station.dataset.mapStation);
  if(train)options.onTrain?.(train.dataset.mapTrain);
 };
 svg.addEventListener('click',event=>{
  if(moved)return;
  const marker=event.target.closest('[data-map-train]');
  if(event.detail>0&&marker&&marker===document.activeElement)marker.blur();
  activate(event.target);
 });
 svg.addEventListener('keydown',event=>{if(!['Enter',' '].includes(event.key))return;event.preventDefault();activate(event.target);});
 host.addEventListener('wheel',event=>{
  if(!event.deltaY)return;
  event.preventDefault();
  const units=event.deltaMode===1?16:event.deltaMode===2?host.clientHeight:1;
  zoomBy(Math.max(-1,Math.min(1,-event.deltaY*units/240)),local(event.clientX,event.clientY));
 },{passive:false});
 host.addEventListener('dblclick',event=>{
  if(event.target.closest('button,a,[data-map-station],[data-map-train]'))return;
  zoomBy(1,local(event.clientX,event.clientY));
 });
 const pointerFrame=()=>{
  const [a,b]=pointers.values();
  if(!b)return {x:a.x,y:a.y,distance:0};
  return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,distance:Math.hypot(b.x-a.x,b.y-a.y)};
 };
 const beginGesture=()=>{
  const start=pointerFrame(),offset=local(start.x,start.y);
  gesture={start,zoom:state.zoom,anchor:anchorAt(offset)};
 };
 host.addEventListener('pointerdown',event=>{
  if(event.button!==0||event.target.closest('button,a')||pointers.size>=2)return;
  if(!pointers.size)moved=false;
  pointers.set(event.pointerId,{x:event.clientX,y:event.clientY});
  beginGesture();
  if(pointers.size===1&&!event.target.closest('[data-map-station],[data-map-train]'))host.setPointerCapture(event.pointerId);
  if(pointers.size===2){
   moved=true;
   for(const id of pointers.keys())host.setPointerCapture(id);
  }
 });
 host.addEventListener('pointermove',event=>{
  if(!pointers.has(event.pointerId))return;
  pointers.set(event.pointerId,{x:event.clientX,y:event.clientY});
  const current=pointerFrame(),{start,zoom,anchor}=gesture;
  if(!moved&&Math.hypot(current.x-start.x,current.y-start.y)<5&&Math.abs(current.distance-start.distance)<5)return;
  moved=true;
  if(!host.hasPointerCapture(event.pointerId))host.setPointerCapture(event.pointerId);
  const pinching=start.distance&&current.distance;
  const delta=pinching?Math.log2(current.distance/start.distance):0;
  if(state.tracking==='locked'&&!pinching)return;
  releaseCamera();
  setView(zoom+delta,anchor,local(current.x,current.y));
 });
 const end=event=>{
  if(!pointers.delete(event.pointerId))return;
  if(pointers.size)beginGesture();
  else{gesture=null;setTimeout(()=>{if(!pointers.size)moved=false;},0);}
 };
 host.addEventListener('pointerup',end);host.addEventListener('pointercancel',end);host.addEventListener('lostpointercapture',event=>{if(event.target===host)end(event);});
 host.addEventListener('pointerleave',event=>{if(!host.hasPointerCapture(event.pointerId))end(event);});
 const observer=new ResizeObserver(()=>{staticDirty=true;schedule();});observer.observe(host);render();
 return {view(){return {center:state.center,zoom:state.zoom};},
 nearViewport(coord){
  if(nearCenter!==state.center||nearZoom!==state.zoom){
   nearCenter=state.center;nearZoom=state.zoom;nearPoint=mercatorPoint(nearCenter,nearZoom);
  }
  const point=mercatorPoint(coord,nearZoom);
  return Math.abs(point.x-nearPoint.x)<viewportWidth/2+pad&&Math.abs(point.y-nearPoint.y)<viewportHeight/2+pad;
 },
 centerTrain(coord){
  state.center=centerForTrain(coord,host.clientHeight||viewportHeight);
  schedule();
 },
 update(next){
  for(const key of ['paths','junctions','selectedStops','selectedColor','nextStop','closure','settings'])if(key in next&&next[key]!==state[key])staticDirty=true;
  state={...state,...next,settings:{...state.settings,...next.settings}};schedule();},focus(coord,zoom=Math.max(state.zoom,9)){if(validCoord(coord)){state.center={lat:+coord.lat,lon:+coord.lon};state.zoom=clampMapZoom(zoom);schedule();}},fit(coords,padding={top:70,right:40,bottom:175,left:40}){const valid=coords.filter(validCoord);if(!valid.length)return;const base=valid.map(coord=>mercatorPoint(coord,0)),minX=Math.min(...base.map(point=>point.x)),maxX=Math.max(...base.map(point=>point.x)),minY=Math.min(...base.map(point=>point.y)),maxY=Math.max(...base.map(point=>point.y)),width=Math.max(120,host.clientWidth-padding.left-padding.right),height=Math.max(120,host.clientHeight-padding.top-padding.bottom),zoom=Math.max(5,Math.min(11,Math.floor(Math.log2(Math.min(width/Math.max(.000001,maxX-minX),height/Math.max(.000001,maxY-minY))))));state.zoom=zoom;state.center=mercatorCoordinate({x:(minX+maxX)/2*2**zoom+(padding.right-padding.left)/2,y:(minY+maxY)/2*2**zoom+(padding.bottom-padding.top)/2},zoom);schedule();},destroy(){destroyed=true;cancelAnimationFrame(frame);observer.disconnect();host.innerHTML='';host.classList.remove('rail-map-engine','rail-passenger-display');}};
}
