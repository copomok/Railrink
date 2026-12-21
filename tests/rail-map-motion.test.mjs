import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mercatorPoint} from '../js/rail-map.js';
import {prepareTrainMotion,trainMotionAt,travelProgress} from '../js/rail-map-motion.js';

const minute=60000;
const start=Date.parse('2026-12-06T14:58:00Z');
const node=(s,arr,dep,stop=true)=>({s,stop,arrTime:arr===null?null:start+arr*minute,depTime:dep===null?null:start+dep*minute});
const point=(name,lon,lat,stop=Boolean(name))=>({name,stop,coord:{lon,lat}});
const snapshot={nodes:[node('출발',null,0),node('통과',1,1,false),node('정차',4,6),{...node('도착',12,null),arrivalDelay:3}]};
const path=[point('출발',0,0),point('통과',1,0,false),point('',3,0),point('정차',3,1),point('도착',4,1)];

test('rail progress accelerates, cruises, and brakes symmetrically within the schedule',()=>{
 const times=[0,5,10,15,20,60,100,105,110,115,120].map(seconds=>travelProgress(0,120000,seconds*1000));
 assert.equal(times[0],0);
 assert.equal(times.at(-1),1);
 assert.equal(times[5],.5);
 assert.ok(times[1]<times[2]-times[1]);
 assert.ok(times[2]-times[1]<times[3]-times[2]);
 for(let i=0;i<times.length;i++)assert.ok(Math.abs(times[i]+times.at(-1-i)-1)<1e-12);
});

test('rail progress uses curved path distance, skips pass times and stops through midnight',()=>{
 const motion=prepareTrainMotion({paths:[path]},snapshot);
 assert.equal(motion.stops.length,3);
 const half=trainMotionAt(motion,start+2*minute);
 assert.equal(half.progress,.5);
 assert.equal(half.next.s,'정차');
 assert.equal(half.eta,2);
 assert.ok(Math.abs(half.coord.lon-2)<1e-10);
 assert.equal(half.coord.lat,0);
 assert.equal(half.coord.heading,0);
 const dwell=trainMotionAt(motion,start+5*minute);
 assert.equal(dwell.progress,0);
 assert.equal(dwell.state,'정차 중');
 assert.equal(dwell.coord.lon,3);
 assert.equal(dwell.coord.lat,1);
 assert.equal(dwell.arrival,start+12*minute);
 assert.equal(dwell.next.arrivalDelay,3);
 assert.equal(trainMotionAt(motion,start+12*minute,'done').coord,null);
 assert.equal(trainMotionAt(motion,start+minute,'cancelled').coord,null);
});

test('the cursor cannot travel over an unconfirmed link between paths',()=>{
 const motion=prepareTrainMotion({paths:[path.slice(0,3),path.slice(3)]},snapshot);
 assert.equal(trainMotionAt(motion,start+minute).coord,null);
 assert.ok(trainMotionAt(motion,start+8*minute).coord);
});

test('the moving marker stays on the projected rail at maximum zoom',()=>{
 const a=point('출발',127.50,36.62),b=point('도착',127.42,36.45);
 const motion=prepareTrainMotion({paths:[[a,b]]},{nodes:[node('출발',null,0),node('도착',10,null)]});
 const p=mercatorPoint(a.coord,19),q=mercatorPoint(b.coord,19);
 for(const elapsed of [13,30,175,301,588]){
  const position=trainMotionAt(motion,start+elapsed*1000);
  const marker=mercatorPoint(position.coord,19);
  assert.ok(Math.abs(marker.x-(p.x+(q.x-p.x)*position.progress))<1e-6);
  assert.ok(Math.abs(marker.y-(p.y+(q.y-p.y)*position.progress))<1e-6);
 }
});

test('an unsupported representative edge never receives a moving cursor',()=>{
 const unsupported={...point('',1,0),unconfirmedEdge:true};
 const motion=prepareTrainMotion({paths:[[point('출발',0,0),unsupported,point('도착',2,0)]]},
  {nodes:[node('출발',null,0),node('도착',10,null)]});
 assert.equal(trainMotionAt(motion,start+2*minute).coord,null);
 assert.ok(trainMotionAt(motion,start+8*minute).coord);
});

test('a stop at a proven gap can use each side without joining the paths',()=>{
 const motion=prepareTrainMotion({paths:[
  [point('출발',0,0),point('정차',1,0)],[point('정차',1,1),point('도착',2,1)]
 ]},{nodes:[node('출발',null,0),node('정차',4,6),node('도착',10,null)]});
 assert.ok(Math.abs(trainMotionAt(motion,start+2*minute).coord.lat)<1e-10);
 assert.equal(trainMotionAt(motion,start+5*minute).coord,null);
 assert.ok(Math.abs(trainMotionAt(motion,start+8*minute).coord.lat-1)<1e-10);
});
