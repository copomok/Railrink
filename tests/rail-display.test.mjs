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
 const actual=result.paths.flatMap(path=>path.slice(1).map((p,i)=>edge(path[i],p)));
 assert.ok(actual.includes(edge(...distinct)));
 assert.ok(actual.every(e=>allowed.has(e)));
 assert.ok(result.paths.length<3);
 assert.equal(JSON.stringify(source),original);
 const p=result.snap({lon:127.005,lat:36.00008,heading:0});
 assert.ok(Math.abs(p.lat-36)<1e-7);
});
