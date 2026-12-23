import {test} from 'node:test';
import assert from 'node:assert/strict';
import {clippedRailPath,curveControls,selectedRoutePath} from '../js/rail-junctions.js';

test('estimated junctions retain approach tangents without backtracking',()=>{
 const start={x:0,y:0},end={x:30,y:0};
 const [a,b]=curveControls({x:-1,y:-1},start,end,{x:31,y:-1});
 assert.ok(a.x>0&&a.y>0&&b.x<30&&b.y>0&&a.x<b.x);
 assert.deepEqual(curveControls({x:1,y:0},start,end,{x:29,y:0}),[{x:10,y:0},{x:20,y:0}]);
 assert.equal(curveControls(start,start,start,end),null);
});

test('selected route strokes stay continuous at confidence changes and declared display joins',()=>{
 const coord=(lon,lat=0)=>({lon,lat});
 const project=({lon,lat})=>({x:lon,y:lat});
 const paths=[
  [{coord:coord(0)},{coord:coord(1),unconfirmedEdge:true},{coord:coord(2)}],
  [{coord:coord(3,1)},{coord:coord(4,1)}]
 ];
 const without=selectedRoutePath(paths,[],project);
 assert.equal(without,'M0.00 0.00 L1.00 0.00 L2.00 0.00 M3.00 1.00 L4.00 1.00');
 const junction={anchors:[coord(1),coord(2),coord(3,1),coord(4,1)],verified:false};
 const withCurve=selectedRoutePath(paths,[junction],project);
 assert.equal(withCurve.match(/M/g).length,1);
 assert.match(withCurve,/C.*3\.00 1\.00 L4\.00 1\.00$/);
 assert.match(selectedRoutePath(paths,[{...junction,verified:true}],project),/L2\.00 0\.00 L3\.00 1\.00/);
 assert.equal(paths[0][1].unconfirmedEdge,true);
});

test('viewport clips distant route geometry and preserves gaps across visible fragments',()=>{
 const xy=(x,y)=>({x,y});
 const bounds={left:-10,top:-10,right:10,bottom:10};
 assert.equal(clippedRailPath([xy(-1e7,1),xy(1e7,1),xy(1e7,2),xy(-1e7,2)],bounds),
  'M-10.00 1.00 L10.00 1.00 M10.00 2.00 L-10.00 2.00');
 assert.equal(clippedRailPath([xy(-30,-20),xy(-20,30)],bounds),'');
 const point=(lon,lat)=>({coord:{lon,lat}});
 const rendered=selectedRoutePath([[point(-100,0),point(0,0),point(2,0),point(100,1)]],[],
  ({lon,lat})=>xy(lon,lat),bounds);
 assert.match(rendered,/^M-10\.00 0\.00 L0\.00 0\.00 L2\.00 0\.00 L10\.00 /);
});
