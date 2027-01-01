import test from 'node:test';
import assert from 'node:assert/strict';
import {createRailDisplayLayer,railDisplayStroke,railLayers} from '../js/rail-infrastructure.js';
import {prepareTrainMotion,trainMotionAt} from '../js/rail-map-motion.js';

test('display corridors consolidate parallel running tracks but preserve branches and crossings',()=>{
 const layer=createRailDisplayLayer();
 const a=[127,36],b=[127.01,36],middle=[127.005,36.0001];
 const geometry=[[a,middle,b]];
 const layers=railLayers(geometry,{topologyLinks:[{geometry:[b,[127.02,36]]}]});
 const original=JSON.stringify(layers);
 const main=layer.add(geometry[0],{family:'A|B'});
 const parallel=layer.add([b,[127.005,36],a],{family:'A|B'});
 assert.equal(parallel.id,main.id);
 assert.deepEqual(parallel.points,[b,middle,a]);
 const branch=layer.add([a,[127.005,36.002],b],{family:'A|B'});
 assert.notEqual(branch.id,main.id);
 const crossing=layer.add([[127.005,35.995],[127.005,36.005]]);
 assert.equal(crossing.points.length,2);
 const estimate=layer.add(geometry[0],{family:'A|B',estimated:true});
 assert.notEqual(estimate.id,main.id);
 assert.equal(railDisplayStroke(layer.paths).flat().length,8);
 assert.equal(JSON.stringify(layers),original);
});

test('marker follows the representative curve using the original travelled distance',()=>{
 const layer=createRailDisplayLayer();
 const a=[127,36],b=[127.01,36],mid=[127.005,36.0001];
 layer.add([a,mid,b]);
 const raw=[a,b],common=layer.add(raw);
 const coord=([lon,lat])=>({lon,lat});
 const edges=common.edges();
 assert.ok(edges);
 const path=raw.map((point,i)=>({coord:coord(point),stop:true,name:i?'B':'A',displayEdge:edges[i-1]?.map(coord)}));
 const snapshot={nodes:[{s:'A',stop:true,depTime:0},{s:'B',stop:true,arrTime:60000}]};
 const route={paths:[path],allowEstimatedMotion:true};
 const real={paths:[path.map(({displayEdge,...point})=>point)],allowEstimatedMotion:true};
 const physical=prepareTrainMotion(real,snapshot),visible=prepareTrainMotion(route,snapshot);
 assert.deepEqual(visible.legs[0].lengths,physical.legs[0].lengths);
 const {coord:position,progress}=trainMotionAt(visible,30000);
 assert.equal(progress,.5);
 assert.ok(Math.abs(position.lon-mid[0])<1e-6&&Math.abs(position.lat-mid[1])<1e-6);
 assert.equal(trainMotionAt(physical,30000).coord.lat,36);
});

test('zoom simplification keeps existing branch anchors, endpoints and large bends',async()=>{
 const {simplifyRailStroke}=await import('../js/rail-junctions.js');
 const points=[{x:0,y:0},{x:2,y:.05},{x:4,y:0,fixed:true},{x:5,y:.77},{x:8,y:3},{x:11,y:1}];
 assert.deepEqual(simplifyRailStroke(points,.25),[points[0],points[2],points[4],points[5]]);
 assert.deepEqual(simplifyRailStroke(points,0),points);
});

test('source overview never paints guide geometry or merges a distinct crossing',async()=>{
 const {sourceRailOverview}=await import('../js/rail-infrastructure.js');
 const main=[[127,36],[127.01,36],[127.02,36]];
 const parallel=main.map(([x,y])=>[x,y+.00008]);
 const distinct=[[127.01,35.995],[127.01,36.005]];
 const source=[main,parallel,distinct],original=JSON.stringify(source);
 const result=sourceRailOverview(source,{preferred:[main,parallel,distinct],guides:[[[127,36],[127.02,36.001]]]});
 const edge=(a,b)=>[a.join(','),b.join(',')].sort().join('|');
 const allowed=new Set(source.flatMap(path=>path.slice(1).map((p,i)=>edge(path[i],p))));
 const actual=result.sourcePaths.flatMap(path=>path.slice(1).map((p,i)=>edge(path[i],p)));
 assert.ok(actual.includes(edge(...distinct)));
 assert.ok(actual.every(e=>allowed.has(e)));
 assert.ok(result.paths.length<3);
 assert.equal(JSON.stringify(source),original);
 const p=result.snap({lon:127.005,lat:36.00008,heading:0});
 assert.ok(Math.abs(p.lat-36)<1e-7);
});

test('large-station overview collapses local parallel platform lanes without faking connections',async()=>{
 const {sourceRailOverview}=await import('../js/rail-infrastructure.js');
 const a=[127,36],m=[127.002,36],b=[127.004,36],c=[127.006,36];
 const main=[a,m,b,c],second=[a,[127.002,36.0005],[127.004,36.0005],c],third=[a,[127.002,35.9995],[127.004,35.9995],c];
 const crossing=[[127.003,35.995],[127.003,36.005]],remote=[[127.03,36.01],[127.04,36.02]];
 const source=[main,second,third,crossing,remote],snapshot=JSON.stringify(source);
 const preferred=[main,second,third,crossing,remote];
 const base=sourceRailOverview(source,{preferred});
 const lanes=[main,second,third].map(path=>({source:path.slice(1,3),center:path[1]}));
 const overview=sourceRailOverview(source,{preferred,hubs:[{coord:{lon:127.003,lat:36.0002},radius:650,tolerance:150,corridors:[{lanes}]}]});
 const key=(a,b)=>[a.join(','),b.join(',')].sort().join('|');
 const edges=paths=>new Set(paths.flatMap(path=>path.slice(1).map((p,i)=>key(path[i],p))));
 const before=edges(base.sourcePaths),after=edges(overview.sourcePaths),allowed=edges(source);
 assert.ok(after.size<before.size,'parallel lanes remain');
 assert.ok(after.has(key(...crossing)),'distinct crossing missing');
 assert.ok(after.has(key(...remote)),'remote track changed');
 assert.ok([...after].every(e=>allowed.has(e)),'added unsupported geometry');
 assert.equal(JSON.stringify(source),snapshot);
 const station={lon:127.003,lat:36.0002};
 const point=overview.snap(station);
 assert.notEqual(point.lat,station.lat);
 assert.equal(station.lat,36.0002);
});

test('collapsed lane approaches taper into the representative without connecting unrelated crossings',async()=>{
 const {sourceRailOverview}=await import('../js/rail-infrastructure.js');
 const main=[[127,36],[127.002,36],[127.004,36],[127.008,36]];
 const lane=[[127,36.002],[127.001,36.0005],[127.003,36.0003],[127.005,36.0003],[127.007,36.002]];
 const extra=[[127,35.998],[127.001,35.9995],[127.003,35.9996],[127.005,35.9996],[127.007,35.998]];
 const crossing=[[127.003,35.997],[127.003,36.003]];
 const terminal=[[127.006,36.0019],[127.006,36.0008]];
 const source=[main,lane,extra,crossing,terminal],snapshot=JSON.stringify(source);
 const lanes=[main,lane,extra].map(path=>({source:path.slice(2,4),center:path[2]}));
 const overview=sourceRailOverview(source,{preferred:source,hubs:[{coord:{lon:127.004,lat:36},radius:850,tolerance:150,corridors:[{lanes}]}]});
 assert.ok(overview.joins.length>0,'a hidden lane should have a visual merge');
 const key=(a,b)=>[a.join(','),b.join(',')].sort().join('|');
 const edges=new Set(overview.sourcePaths.flatMap(path=>path.slice(1).map((p,i)=>key(path[i],p))));
 assert.ok(edges.has(key(...crossing))&&edges.has(key(...terminal)));
 const points=new Map();
 for(const path of overview.paths)for(const p of new Set(path.map(p=>p.join(','))))points.set(p,(points.get(p)||0)+1);
 for(const join of overview.joins){
  assert.ok(points.get(join.path.at(-1).join(','))>=2,'taper must have an exact shared anchor');
  assert.ok(join.path.every(p=>p.every(Number.isFinite)));
  assert.ok(!join.source.includes(terminal[0].join(','))&&!join.source.includes(crossing[0].join(',')));
 }
 assert.equal(JSON.stringify(source),snapshot);
});

test('large station marker uses the median platform midpoint, not a throat or bypass',async()=>{
 const {sourceRailOverview}=await import('../js/rail-infrastructure.js');
 const paths=[36,36.0004,35.9996].map(y=>[[127,y],[127.002,y],[127.004,y],[127.007,y]]);
 const lanes=paths.map((path,i)=>({source:path.slice(1,3),geometry:path.slice(1,3),center:path[2],role:'platform'}));
 // A separate through lane must not skew the passenger midpoint.
 const bypass=[[127,36.0008],[127.007,36.0008]];
 const hub={name:'test hub',coord:{lon:127.0045,lat:36.0001},radius:850,tolerance:150,
  corridors:[{lanes:[...lanes,{source:bypass,geometry:[[127.005,36.0008],[127.007,36.0008]],center:bypass[0],role:'through'}]}]};
 const source=[...paths,bypass],before=JSON.stringify(source);
 const result=sourceRailOverview(source,{preferred:source,hubs:[hub]});
 const center=result.snapStation(hub.coord,hub.name);
 assert.ok(Math.abs(center.lon-127.003)<.00001,JSON.stringify(center));
 assert.ok([36,36.0004,35.9996].some(y=>Math.abs(center.lat-y)<1e-8));
 assert.ok(Math.abs(result.snap(hub.coord).lon-127.0045)<.00001,'ordinary train snapping should be unchanged');
 const unchanged=sourceRailOverview(source,{preferred:source,hubs:[{...hub,corridors:[{lanes:hub.corridors[0].lanes.map(({geometry,...lane})=>lane)}]}]});
 assert.deepEqual(result.paths,unchanged.paths,'station marker must not modify track geometry');
 assert.equal(JSON.stringify(source),before);
});

test('overview restores a short saved turnout through intermediate source vertices',async()=>{
 const {sourceRailOverview}=await import('../js/rail-infrastructure.js');
 const branch=[127.001,35.9985],end=[127.002,36],join=[127.004,36];
 const main=[[127.003,36],join,[127.008,36]];
 const approach=[[127.000,35.995],branch,end];
 const omitted=[[end,[127.003,35.9996]],[[127.003,35.9996],join]];
 const edges=paths=>new Set(paths.flatMap(path=>path.slice(1).map((b,i)=>[path[i].join(),b.join()].sort().join('|'))));
 const result=sourceRailOverview([main,approach,...omitted],{preferred:[main,approach]});
 const visible=edges(result.sourcePaths);
 for(const key of edges(omitted))assert.ok(visible.has(key),key);
 assert.equal(result.joins.length,0);
});

test('current metro multi-feature spans require continuous current source cells and connected prior track ID evidence',async()=>{
 const {currentMetroSegments}=await import('../js/rail-infrastructure.js');
 const p=[[127,37],[127.001,37],[127.001,37.001]],c=p.map(a=>a.map(x=>Math.round(x*1e6)));
 const segment={family:'test',lineId:'1',a:'2',b:'3',points:p,sourcePathIds:[0,1],geometrySourceSha256:'geo',priorRawTrackIds:['11','12','13'],priorRawSourceSha256:'a'.repeat(64),sourceSpans:[{sourcePathId:0,start:0,end:1,entryCell:c[0],exitCell:c[1]},{sourcePathId:1,start:1,end:2,entryCell:c[1],exitCell:c[2]}],junctionProof:[{cell:c[1],fromPathId:0,toPathId:1,rawTrackIds:['11','12']}]};
 const wrap=s=>({source:{geoSha256:'geo',timetableSha256:'time'},families:['test'],segments:[s]});
 const geo={source:{sha256:'geo'},tracks:[[p[0],p[1]],[p[1],p[2]]]};
 assert.equal(currentMetroSegments(wrap(segment),geo).length,1);
 assert.deepEqual(railLayers([],null,wrap(segment)).routingGeometry,[]);
 for(const mutate of [s=>delete s.sourceSpans,s=>s.sourceSpans[1].start=0,s=>s.sourceSpans[1].entryCell=c[2],s=>s.junctionProof[0].rawTrackIds=['11','13'],s=>s.junctionProof[0].rawTrackIds=['99','12'],s=>s.sourceSpans[1].end=1,s=>s.points[2]=[127.02,37.01]]){
  const invalid=structuredClone(segment);mutate(invalid);assert.throws(()=>currentMetroSegments(wrap(invalid),geo));
 }
});

test('inactive draft metro source geometry is render-only and cannot create routing edges',async()=>{
 const {draftMetroSegments}=await import('../js/rail-infrastructure.js');
 const p=[[127,37],[127.001,37],[127.001,37.001]],c=p.map(a=>a.map(x=>Math.round(x*1e6)));
 const proof={source:{geoSha256:'geo',timetableSha256:'time'},segments:[{active:false,points:p,sourcePathIds:[0,1],sourceSpans:[{sourcePathId:0,start:0,end:1,entryCell:c[0],exitCell:c[1]},{sourcePathId:1,start:1,end:2,entryCell:c[1],exitCell:c[2]}],junctionProof:[{cell:c[1],fromPathId:0,toPathId:1,projectionDiscrepancyMetres:.02,turnAngleDeg:.5}]}]};
 const geo={source:{sha256:'geo'},tracks:[[p[0],p[1]],[p[1],p[2]]]};
 assert.equal(draftMetroSegments(proof,geo).length,1);
 const layers=railLayers([],null,null,proof);assert.deepEqual(layers.draftMetroGeometry,[p]);assert.deepEqual(layers.renderGeometry,[p]);assert.deepEqual(layers.routingGeometry,[]);
 for(const modify of [d=>d.active=true,d=>d.sourceSpans[1].start=0,d=>d.junctionProof[0].cell=c[2],d=>d.junctionProof[0].projectionDiscrepancyMetres=1]){const bad=structuredClone(proof);modify(bad.segments[0]);assert.throws(()=>draftMetroSegments(bad,geo));}
});
