import test from 'node:test';
import assert from 'node:assert/strict';
import {createModel} from '../js/model.js';
import {activeTrainMarkers,buildRailNetwork,estimatedTrainSnapshot,mercatorCoordinate,mercatorPoint,snapshotCoordinate,snapshotTrackCoordinate,snapshotTrackPosition,stationServices,stationTimetable,trainGeoPath,trainSnapshotAt,trainTrackRoute} from '../js/rail-map.js';
import {operationSnapshot} from '../js/operations.js';
import {railMapView} from '../js/rail-map-view.js';

const trains=[
 {no:'101',grade:'KTX',line:'시험선',dest:'다',stops:[{s:'가',dep:'23:50'},{s:'나',geoKey:'나좌표',pass:true},{s:'다',arr:'0:20'}]},
 {no:'201',grade:'무궁화호',line:'지선',dest:'라',stops:[{s:'가',dep:'8:00'},{s:'라',arr:'8:30'}]}
];
const coords={가:{lat:37,lon:127},나좌표:{lat:36.8,lon:127.3},다:{lat:36.5,lon:128},라:{lat:36.6,lon:126.8}};
const data={trains,stationDB:{가역:{...coords.가,sourceId:'station-a'},다역:coords.다,라역:coords.라},stops:train=>train.stops.filter(stop=>!stop.pass),coordinate:name=>coords[name]||coords[String(name).replace(/역$/,'')],isPass:(train,name)=>train.stops.find(stop=>stop.s===name)?.pass};
const model=createModel(data,{getItem:()=>null},()=>new Date('2026-11-01T00:00:00+09:00'));

test('map view has a list reopen control and no estimate overlay',()=>{
 const html=railMapView({network:{stations:[]},esc:String});assert.match(html,/data-list-reopen hidden/);assert.doesNotMatch(html,/시간표 기준 예상 위치|rail-live-source/);
});

test('network uses verified timetable order, including coordinate pass points, without claiming exact track geometry',()=>{
 const network=buildRailNetwork(model);assert.equal(network.source.exactTrackGeometry,false);assert.equal(network.source.trainCount,2);
 assert.ok(network.stations.some(station=>station.name==='나'&&!station.stopping));assert.equal(network.stations.find(station=>station.name==='가').sourceId,'station-a');
 const pairs=network.edges.map(edge=>[edge.a.name,edge.b.name].sort().join('-'));assert.deepEqual(pairs.sort(),['가-나','가-라','나-다']);
 assert.deepEqual(stationServices(model,'가').lines,['시험선','지선']);assert.equal(stationTimetable(model,'가')[0].departure,'8:00');
 assert.equal(trainGeoPath(model,trains[0]).length,3);
});

test('network restores every raw track while selected train routing stays intercity-only',()=>{
 const mainlineGeometry=[[126.91,37.49],[127,37.46],[127.09,37.41]],mainlineMap={source:{kind:'nimby-map-lines-exact-topology',mainlineOnly:true,routeCount:1,stationCount:2,edgeCount:1,verifiedSegments:1,representativeSegments:0,unverifiedSegments:0,syntheticEdgeCount:0},routes:[{id:'main:0',line:'본선',stations:[{name:'가',lat:37.5,lon:126.9},{name:'원본전용',lat:37.4,lon:127.1}],displaySegments:[mainlineGeometry],segments:[mainlineGeometry],representativeKinds:['exact'],segmentSources:[[7]]}]};
 const latestMap={source:{exactTrackGeometry:true},tracks:[[[128,35],[129,36]]],stations:[{name:'전철역',lat:35,lon:128}]};
 const mainlineModel=createModel({...data,mainlineMap,latestMap},{getItem:()=>null},()=>new Date('2026-11-01T00:00:00+09:00')),network=buildRailNetwork(mainlineModel),station=network.stations.find(item=>item.name==='가'),mapOnly=network.stations.find(item=>item.name==='원본전용');
 assert.equal(network.source.mainlineOnly,false);assert.equal(network.source.routeSelectionMainlineOnly,true);assert.equal(network.source.kind,'nimby-map-lines-exact-topology');assert.equal(network.source.syntheticEdgeCount,0);assert.equal(network.source.exactTrackGeometry,true);assert.equal(network.source.rawTrackCount,1);assert.deepEqual(network.geometry,latestMap.tracks);assert.notDeepEqual(network.geometry,[mainlineGeometry]);
 assert.deepEqual(station.coord,{lat:37.5,lon:126.9});assert.equal(station.mapOnly,false);assert.equal(mapOnly.mapOnly,true);assert.equal(mapOnly.stopping,false);
 assert.equal(network.stations.some(item=>item.name==='전철'),false);
});

test('representative train route erases a station-throat loop without altering raw base tracks',()=>{
 const coords={A:{lat:37,lon:127},B:{lat:37,lon:127.05}},loop=[[127,37],[127.03,37],[127.049,37],[127.035,37.01],[127.048,37.001],[127.05,37]],train={no:'L1',grade:'ITX',line:'본선',stops:[{s:'A',dep:'8:00'},{s:'B',arr:'8:20'}]},mainlineMap={source:{kind:'nimby-map-lines-exact-topology'},routes:[{line:'본선',stations:[{name:'A',...coords.A},{name:'B',...coords.B}],displaySegments:[loop],segments:[null],representativeKinds:['representative'],segmentSources:[[]]}]},latestMap={tracks:[loop],stations:[]},loopModel=createModel({trains:[train],stationDB:{A역:coords.A,B역:coords.B},stops:item=>item.stops,coordinate:name=>coords[name],isPass:()=>false,mainlineMap,latestMap},{getItem:()=>null}),network=buildRailNetwork(loopModel),route=trainTrackRoute(loopModel,train);
 assert.deepEqual(network.geometry,[loop]);assert.equal(route.paths.length,1);assert.equal(route.paths[0].length,4);assert.deepEqual(route.paths[0].map(point=>[point.coord.lon,point.coord.lat]),[loop[0],loop[1],loop[2],loop.at(-1)]);
});

test('save-route-confirmed geometry wins over an exact candidate from the wrong corridor',()=>{
 const coords={청도:{lat:35.64,lon:128.74},부산:{lat:35.12,lon:129.04}},wrong=[[128.74,35.64],[128.76,35.50],[129.04,35.12]],confirmed=[[128.74,35.64],[129.01,35.40],[129.04,35.12]],train={no:'S1',grade:'SRT',line:'경부고속선',stops:[{s:'청도',dep:'8:00'},{s:'부산',arr:'8:30'}]},mainlineMap={source:{kind:'nimby-map-lines-exact-topology',routeConfirmedSegments:1},routes:[{id:'gyeongbuhs:0',line:'경부고속선',stations:[{name:'청도',...coords.청도},{name:'부산',...coords.부산}],displaySegments:[confirmed],routeSegments:[confirmed],segments:[wrong],representativeKinds:['route-confirmed'],segmentSources:[[1]]}]},confirmedModel=createModel({trains:[train],stationDB:{청도역:coords.청도,부산역:coords.부산},stops:item=>item.stops,coordinate:name=>coords[name],isPass:()=>false,mainlineMap},{getItem:()=>null}),route=trainTrackRoute(confirmedModel,train);
 assert.equal(route.missingSegments,0);assert.equal(route.fallbackSegments,0);assert.equal(route.confirmedSegments,1);assert.equal(route.verified,true);assert.deepEqual(route.paths[0].map(point=>[point.coord.lon,point.coord.lat]),confirmed);
});

test('grade-specific shared rail corridor wins for SRT without changing other trains',()=>{
 const coords={잠실:{lat:37.513113,lon:127.100263},동탄:{lat:37.194706,lon:127.088108}},defaultGeometry=[[127.100263,37.513113],[127.25,37.35],[127.088108,37.194706]],srtGeometry=[[127.100263,37.513113],[127.129725,37.332295],[127.088108,37.194706]],srt={no:'S1',grade:'SRT',line:'경부고속선',stops:[{s:'잠실',dep:'8:00'},{s:'동탄',arr:'8:20'}]},ktx={...srt,no:'K1',grade:'KTX'},mainlineMap={source:{kind:'nimby-map-lines-exact-topology'},routeVariants:[{grade:'SRT',from:'잠실',to:'동탄',geometry:srtGeometry,sourceVersion:'save-1',lineEntityIds:['line-1']}],routes:[{id:'gyeongbuhs:0',line:'경부고속선',stations:[{name:'잠실',...coords.잠실},{name:'동탄',...coords.동탄}],displaySegments:[defaultGeometry],routeSegments:[defaultGeometry],segments:[null],representativeKinds:['route-confirmed'],segmentSources:[[]]}]},variantModel=createModel({trains:[srt,ktx],stationDB:{잠실역:coords.잠실,동탄역:coords.동탄},stops:item=>item.stops,coordinate:name=>coords[name],isPass:()=>false,mainlineMap},{getItem:()=>null});
 assert.deepEqual(trainTrackRoute(variantModel,srt).paths[0].map(point=>[point.coord.lon,point.coord.lat]),srtGeometry);
 assert.deepEqual(trainTrackRoute(variantModel,ktx).paths[0].map(point=>[point.coord.lon,point.coord.lat]),defaultGeometry);
});

test('timetable estimate follows an overnight train and returns its geographic position',()=>{
 const active=estimatedTrainSnapshot(model,trains[0],new Date('2026-11-02T00:05:00+09:00'));assert.ok(active);assert.equal(active.query.date,'2026-11-01');
 const coord=snapshotCoordinate(active.snapshot);assert.ok(coord.lon>127.3&&coord.lon<128);assert.ok(coord.lat<36.8&&coord.lat>36.5);
 assert.equal(estimatedTrainSnapshot(model,trains[1],new Date('2026-11-02T00:05:00+09:00')),null);
});

test('web mercator projection round-trips station coordinates at mobile map zooms',()=>{
 const original={lat:37.5665,lon:126.978},point=mercatorPoint(original,8),restored=mercatorCoordinate(point,8);
 assert.ok(Math.abs(restored.lat-original.lat)<1e-9);assert.ok(Math.abs(restored.lon-original.lon)<1e-9);
});

test('selected overnight train keeps the running service instance across midnight and after the 04:00 service-day boundary',()=>{
 const overnight={no:'1198',grade:'ITX-새마을',line:'시험선',stops:[{s:'영덕',dep:'22:40'},{s:'천안',arr:'0:40',dep:'0:42'},{s:'서울',arr:'4:30'}]},coordinates={영덕:{lat:36.4,lon:129.3},천안:{lat:36.8,lon:127.1},서울:{lat:37.55,lon:126.97}},nightData={trains:[overnight],stationDB:Object.fromEntries(Object.entries(coordinates).map(([name,coord])=>[name+'역',coord])),stops:train=>train.stops,coordinate:name=>coordinates[name],isPass:()=>false},nightModel=createModel(nightData,{getItem:()=>null});
 for(const time of ['2026-11-02T23:59:00+09:00','2026-11-03T00:00:00+09:00','2026-11-03T00:50:00+09:00','2026-11-03T03:59:00+09:00','2026-11-03T04:01:00+09:00']){const run=trainSnapshotAt(nightModel,overnight,new Date(time));assert.equal(run.snapshot.trainPhase,'running',time);assert.equal(run.snapshot.serviceDate,'2026-11-02',time);}
 const morning={...overnight,no:'500',stops:[{s:'영덕',dep:'5:00'},{s:'서울',arr:'7:00'}]},morningModel=createModel({...nightData,trains:[morning]},{getItem:()=>null}),future=trainSnapshotAt(morningModel,morning,new Date('2026-11-03T00:10:00+09:00'));assert.equal(future.snapshot.trainPhase,'before');assert.equal(future.snapshot.serviceDate,'2026-11-03');
});

test('selected route follows MAP_LINES station order with one continuous simplified path',()=>{
 const curve={no:'C1',grade:'ITX',line:'곡선',stops:[{s:'A',dep:'8:00'},{s:'B',arr:'8:20'}]},coordinates={A:{lat:37,lon:127},B:{lat:37,lon:127.02}},mainlineMap={source:{kind:'nimby-map-lines-exact-topology',mainlineOnly:true,routeCount:1,stationCount:3,edgeCount:2,verifiedSegments:2,unverifiedSegments:0,syntheticEdgeCount:0},routes:[{line:'곡선',stations:[{name:'A',...coordinates.A},{name:'C',lat:37.01,lon:127.01},{name:'B',...coordinates.B}],segments:[[[127,37],[127.005,37.006],[127.01,37.01]],[[127.01,37.01],[127.015,37.006],[127.02,37]]],segmentSources:[[11],[12]]}]},curveData={trains:[curve],stationDB:{A역:coordinates.A,B역:coordinates.B},stops:train=>train.stops,coordinate:name=>coordinates[name],isPass:()=>false,mainlineMap},curveModel=createModel(curveData,{getItem:()=>null}),route=trainTrackRoute(curveModel,curve);
 assert.equal(route.missingSegments,0);assert.equal(route.paths.length,1);assert.equal(route.fallbackSegments,0);assert.ok(route.paths[0].some(point=>point.coord.lat===37.01));
 const snapshot=operationSnapshot(curveModel,curve,{from:'A',to:'B',date:'2026-11-03'},new Date('2026-11-03T08:10:00+09:00')),position=snapshotTrackCoordinate(curveModel,curve,snapshot);assert.ok(position.lat>37.009);assert.ok(position.lon>127.009&&position.lon<127.011);
 const before={...snapshot,now:snapshot.now-120000},after={...snapshot,now:snapshot.now+120000};
 assert.ok(snapshotTrackPosition(curveModel,curve,before).heading<0,'north-east tangent before the bend');
 assert.ok(snapshotTrackPosition(curveModel,curve,after).heading>0,'south-east tangent after the bend');
});

test('a disconnected source segment remains unavailable without a direct or detour fallback',()=>{
 const display=[[[127,37],[127.01,37.005],[127.02,37]]],train={no:'D1',grade:'ITX',line:'단절',stops:[{s:'A',dep:'8:00'},{s:'B',arr:'8:20'}]},coords={A:{lat:37,lon:127},B:{lat:37,lon:127.02}},mainlineMap={source:{kind:'nimby-map-lines-exact-topology',mainlineOnly:true,routeCount:1,stationCount:2,edgeCount:1,displaySegments:1,verifiedSegments:0,unverifiedSegments:1,syntheticEdgeCount:0},routes:[{line:'단절',stations:[{name:'A',...coords.A},{name:'B',...coords.B}],displaySegments:display,segments:[null],segmentSources:[[]],unverifiedSegments:[0]}]},detourModel=createModel({trains:[train],stationDB:{A역:coords.A,B역:coords.B},stops:item=>item.stops,coordinate:name=>coords[name],isPass:()=>false,mainlineMap},{getItem:()=>null}),route=trainTrackRoute(detourModel,train);
 assert.deepEqual(buildRailNetwork(detourModel).geometry,display);assert.equal(route.paths.length,0);assert.equal(route.missingSegments,1);assert.equal(route.fallbackSegments,0);assert.equal(snapshotTrackCoordinate(detourModel,train,operationSnapshot(detourModel,train,{from:'A',to:'B',date:'2026-11-03'},new Date('2026-11-03T08:10:00+09:00'))),null);const running=activeTrainMarkers(detourModel,new Date('2026-11-03T08:10:00+09:00'));assert.equal(running.length,1);assert.equal(running[0].coord,null);assert.equal(running[0].pathAvailable,false);
});

test('intercity grades share one representative mainline while a metro-shaped mistake stays unavailable',()=>{
 const coords={남안양:{lat:37.4,lon:126.9},수원:{lat:37.25,lon:127.0},남금호:{lat:37.56,lon:127.02},서울:{lat:37.55,lon:126.97}},mugunghwa={no:'M1',grade:'무궁화호',line:'경부선',stops:[{s:'남안양',dep:'8:00'},{s:'수원',arr:'8:20'}]},itx={...mugunghwa,no:'I1',grade:'ITX-새마을'},subwayMistake={no:'M2',grade:'무궁화호',line:'경원선',stops:[{s:'남금호',dep:'9:00'},{s:'서울',arr:'9:10'}]},geometry=[[126.9,37.4],[126.95,37.33],[127,37.25]],mainlineMap={source:{kind:'nimby-map-lines-exact-topology',syntheticEdgeCount:0},routes:[{line:'경부선',stations:[{name:'남안양',...coords.남안양},{name:'수원',...coords.수원}],displaySegments:[geometry],segments:[null],representativeKinds:['representative'],segmentSources:[[]]},{line:'경원선',stations:[{name:'남금호',...coords.남금호},{name:'서울',...coords.서울}],displaySegments:[[[127.02,37.56],[126.97,37.55]]],segments:[null],representativeKinds:['unavailable'],segmentSources:[[]]}]},variantModel=createModel({trains:[mugunghwa,itx,subwayMistake],stationDB:Object.fromEntries(Object.entries(coords).map(([name,coord])=>[name+'역',coord])),stops:train=>train.stops,coordinate:name=>coords[name],isPass:()=>false,mainlineMap},{getItem:()=>null});
 const local=trainTrackRoute(variantModel,mugunghwa),express=trainTrackRoute(variantModel,itx),wrong=trainTrackRoute(variantModel,subwayMistake);for(const route of [local,express]){assert.equal(route.missingSegments,0);assert.equal(route.fallbackSegments,1);assert.equal(route.verified,false);assert.deepEqual(route.paths[0].map(point=>[point.coord.lon,point.coord.lat]),geometry);}assert.equal(wrong.paths.length,0);assert.equal(wrong.missingSegments,1);
});

test('nearby parallel alternatives are not merged or selected when their source sequences differ',()=>{
 const train={no:'P1',grade:'ITX',line:'복선',stops:[{s:'A',dep:'8:00'},{s:'B',arr:'8:20'}]},coords={A:{lat:37,lon:127},B:{lat:37,lon:127.02}},routes=[{line:'복선',stations:[{name:'A',...coords.A},{name:'B',...coords.B}],segments:[[[127,37],[127.02,37]]],segmentSources:[[21]]},{line:'복선',stations:[{name:'A',...coords.A},{name:'B',...coords.B}],segments:[[[127,37.00005],[127.02,37.00005]]],segmentSources:[[22]]}],mainlineMap={source:{kind:'nimby-map-lines-exact-topology',mainlineOnly:true,verifiedSegments:2,unverifiedSegments:0,syntheticEdgeCount:0},routes},parallelModel=createModel({trains:[train],stationDB:{A역:coords.A,B역:coords.B},stops:item=>item.stops,coordinate:name=>coords[name],isPass:()=>false,mainlineMap},{getItem:()=>null}),route=trainTrackRoute(parallelModel,train);
 assert.equal(route.paths.length,0);assert.equal(route.missingSegments,1);
});

test('an adjacent mainline wins over variants that leave for intermediate branch stations',()=>{
 const train={no:'B1',grade:'ITX-새마을',line:'남부내륙선',stops:[{s:'사천',dep:'8:00'},{s:'단성',arr:'8:20'}]},coords={사천:{lat:35.1,lon:128.1},단성:{lat:35.2,lon:128.0},진주:{lat:35.15,lon:128.05}},direct=[[128.1,35.1],[128,35.2]],branchA=[[128.1,35.1],[128.05,35.15]],branchB=[[128.05,35.15],[128,35.2]],mainlineMap={source:{kind:'nimby-map-lines-exact-topology'},routes:[{line:'남부내륙선',stations:[{name:'사천',...coords.사천},{name:'단성',...coords.단성}],displaySegments:[direct],segments:[null],representativeKinds:['representative'],segmentSources:[[]]},{line:'남부내륙선',stations:[{name:'사천',...coords.사천},{name:'진주',...coords.진주},{name:'단성',...coords.단성}],displaySegments:[branchA,branchB],segments:[null,null],representativeKinds:['representative','representative'],segmentSources:[[],[]]}]},branchModel=createModel({trains:[train],stationDB:Object.fromEntries(Object.entries(coords).map(([name,coord])=>[name+'역',coord])),stops:item=>item.stops,coordinate:name=>coords[name],isPass:()=>false,mainlineMap},{getItem:()=>null}),route=trainTrackRoute(branchModel,train);assert.equal(route.missingSegments,0);assert.equal(route.paths.length,1);assert.deepEqual(route.paths[0].map(point=>[point.coord.lon,point.coord.lat]),direct);
});

test('geometric crossings do not create a traversable connection',()=>{
 const train={no:'X1',grade:'ITX',line:'교차',stops:[{s:'서',dep:'8:00'},{s:'북',arr:'8:20'}]},coords={서:{lat:37,lon:126.99},동:{lat:37,lon:127.01},남:{lat:36.99,lon:127},북:{lat:37.01,lon:127}},routes=[{line:'동서',stations:[{name:'서',...coords.서},{name:'동',...coords.동}],segments:[[[126.99,37],[127.01,37]]],segmentSources:[[31]]},{line:'남북',stations:[{name:'남',...coords.남},{name:'북',...coords.북}],segments:[[[127,36.99],[127,37.01]]],segmentSources:[[32]]}],mainlineMap={source:{kind:'nimby-map-lines-exact-topology',mainlineOnly:true,verifiedSegments:2,unverifiedSegments:0,syntheticEdgeCount:0},routes},crossingModel=createModel({trains:[train],stationDB:Object.fromEntries(Object.entries(coords).map(([name,coord])=>[name+'역',coord])),stops:item=>item.stops,coordinate:name=>coords[name],isPass:()=>false,mainlineMap},{getItem:()=>null}),route=trainTrackRoute(crossingModel,train);
 assert.equal(route.paths.length,0);assert.equal(route.missingSegments,1);assert.equal(route.fallbackSegments,0);
});

test('different station approaches cannot create a shortcut between parallel running tracks',()=>{
 const coords={A:{lon:127,lat:37},Hub:{lon:127.01,lat:37.0005},B:{lon:127.02,lat:37.001}};
 const incoming=[[127,37],[127.01,37]],outgoing=[[127.01,37.001],[127.02,37.001]];
 const train={no:'PL',grade:'KTX',line:'본선',stops:[{s:'A',dep:'8:00'},{s:'Hub',arr:'8:10',dep:'8:12'},{s:'B',arr:'8:20'}]};
 const mainlineMap={routes:[{line:'본선',stations:Object.entries(coords).map(([name,coord])=>({name,...coord})),segments:[incoming,outgoing],segmentSources:[[1],[2]]}]};
 const model=createModel({trains:[train],stops:item=>item.stops,coordinate:name=>coords[name],isPass:()=>false,mainlineMap,latestMap:{tracks:[incoming,outgoing]}},{getItem:()=>null});
 const route=trainTrackRoute(model,train);
 assert.equal(route.missingSegments,1);
 assert.deepEqual(route.paths.map(path=>path.map(({coord})=>[coord.lon,coord.lat])),[incoming,outgoing]);
 assert.equal(route.junctions.length,0);
 assert.equal(route.waypoints.find(point=>point.name==='Hub').trackAnchor,null);
 const snapshot=operationSnapshot(model,train,{from:'A',to:'B',date:'2026-11-03'},new Date('2026-11-03T08:11:00+09:00'));
 assert.equal(snapshotTrackPosition(model,train,snapshot),null);
});
