import {test} from 'node:test';
import assert from 'node:assert/strict';
import {curveControls} from '../js/rail-junctions.js';

test('estimated junctions retain approach tangents without backtracking',()=>{
 const start={x:0,y:0},end={x:30,y:0};
 const [a,b]=curveControls({x:-1,y:-1},start,end,{x:31,y:-1});
 assert.ok(a.x>0&&a.y>0&&b.x<30&&b.y>0&&a.x<b.x);
 assert.deepEqual(curveControls({x:1,y:0},start,end,{x:29,y:0}),[{x:10,y:0},{x:20,y:0}]);
 assert.equal(curveControls(start,start,start,end),null);
});
