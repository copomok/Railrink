import test from 'node:test';
import assert from 'node:assert/strict';
import {buildStationLayouts,connectedStationLanes} from '../js/station-layouts.js';

test('reference station layouts preserve directional running lanes and crossings',()=>{
 const names=['남대전','여산','옥천','운문','단성'];
 const stations=names.map((name,i)=>({name,coord:{lon:127+i*.01,lat:36},platformNumbers:new Set([1,2,3,4])}));
 const tracks=stations.flatMap(({name,coord:{lon,lat}})=>[
  ...[-.00022,-.00006,.00006,.00022].map(x=>[[lon+x,lat-.004],[lon+x,lat+.004]]),
  ...(name==='운문'?[-.00006,.00006].map(y=>[[lon-.004,lat+y],[lon+.004,lat+y]]):[]),
 ]);
 const layouts=buildStationLayouts(stations,tracks);
 const first=name=>layouts.get(name).corridors[0];
 assert.deepEqual(names.map(name=>first(name).type),[
  'side-bypass','center-bypass','parallel-platforms','main-and-loops','bypass-and-loops',
 ]);
 assert.equal(first('남대전').lanes.filter(lane=>lane.role==='through').length,2);
 assert.equal(first('여산').lanes.filter(lane=>lane.role==='through').length,2);
 assert.equal(first('옥천').lanes.filter(lane=>lane.role==='platform').length,4);
 assert.equal(first('운문').lanes.filter(lane=>lane.role==='main-platform').length,2);
 assert.equal(layouts.get('운문').corridors.length,2);
 assert.deepEqual(first('단성').lanes.map(lane=>lane.role),[
  'outer-platform','through','through','outer-platform',
 ]);
 for(const {corridors} of layouts.values())for(const {lanes} of corridors){
  assert.ok(lanes.every(lane=>tracks.some(track=>track.includes(lane.source[0])&&track.includes(lane.source[1]))));
 }
 const yeosan=stations[1];
 const sparse=buildStationLayouts([yeosan],[tracks[4]]).get(yeosan.name);
 assert.equal(sparse.corridors[0].lanes.length,1,'reference photos must not generate missing rails');
 assert.equal(buildStationLayouts(stations,[]).size,stations.length);
 assert.ok([...buildStationLayouts(stations,[]).values()].every(layout=>layout.corridors.length===0));
});

test('a station alternative must connect both approaches through saved edges',()=>{
 const entry={lon:127,lat:36},exit={lon:127.004,lat:36};
 const a={lon:127.001,lat:36.0001},b={lon:127.003,lat:36.0001};
 const branch={source:[[a.lon,a.lat],[b.lon,b.lat]],center:[127.002,36.0001],role:'platform'};
 const implied={center:[127.002,36],role:'through',estimated:true};
 const neighbors=new Map();
 const connect=(left,right)=>{
  for(const [p,q] of [[left,right],[right,left]]){
   const id=`${p.lon},${p.lat}`;
   neighbors.set(id,[...(neighbors.get(id)||[]),q]);
  }
 };
 connect(entry,a);
 connect(a,b);
 assert.deepEqual(connectedStationLanes(neighbors,entry,exit,[branch,implied]),[]);
 connect(b,exit);
 const options=connectedStationLanes(neighbors,entry,exit,[branch,implied]);
 assert.equal(options.length,1);
 assert.deepEqual(options[0].points,[entry,a,b,exit]);
 assert.deepEqual(connectedStationLanes(neighbors,exit,entry,[branch])[0].points,[exit,b,a,entry]);
});
