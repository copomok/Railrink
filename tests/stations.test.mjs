import test from 'node:test';
import assert from 'node:assert/strict';
import {stationEntries,boardEntries} from '../js/stations.js';
import {serviceTimeline,clockAt} from '../js/railway-time.js';

test('station boards distinguish origins, terminating arrivals, and repeated stops after midnight',()=>{
 const train={no:10,stops:[
  {s:'서울',dep:'23:50'},{s:'행신',arr:'00:02',dep:'00:03'},{s:'서울',arr:'00:20'}
 ]};
 const now=new Date('2026-12-06T00:01:00+09:00');
 const model={trains:[train],timetable:()=>({timeline:serviceTimeline(train.stops)}),data:{platform:()=>4}};
 const loop=stationEntries(model,'서울',now);
 assert.deepEqual(loop.map(row=>[row.arrivalAt&&clockAt(row.arrivalAt),row.departureAt&&clockAt(row.departureAt)]),[[null,'23:50'],['00:20',null]]);
 assert.equal(boardEntries(loop,'departure',now).length,0);
 assert.equal(boardEntries(loop,'arrival',now)[0].row.platform,4);
 const stop=stationEntries(model,'행신',now);
 const [delayed]=boardEntries(stop,'departure',now,()=>3);
 assert.equal(clockAt(delayed.expected),'00:06');
 assert.equal(delayed.delay,3);
});
