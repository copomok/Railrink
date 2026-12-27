// Display-only gaps documented from the current save's mainline approaches.
// Each row is the incoming neighbor, two endpoints, and outgoing neighbor.
export const junctionSourceVersion='9ef9cd8bec9a773e43830e11d07ea7a2f3b1206f4faa7b374e5e08adbbf61530';
export const estimatedBaseJunctions=[
 {name:'회덕 경부선·호남선 접속부',anchors:[[127.423222,36.369125],[127.42231381195396,36.366966598628224],[127.419633,36.366216],[127.419366,36.365602]]},
 {name:'대전 경부선·판암 방향 접속부',anchors:[[127.433571,36.333972],[127.433836,36.333341],[127.43335,36.333897],[127.436449,36.32809]]},
 {name:'순천 전라선 접속부',anchors:[[127.504181,34.94607],[127.503621,34.946366],[127.503349,34.945959],[127.503903,34.945655]]},
 {name:'세종–서대전 동쪽 진입선 접속부',anchors:[[127.424998,36.385139],[127.424365,36.380452],[127.424627,36.379336],[127.420752,36.369497]]}
].map(({name,anchors})=>({name,anchors:anchors.map(([lon,lat])=>({lon,lat}))}));

export function curveControls(previous,start,end,next){
 const dx=end.x-start.x,dy=end.y-start.y,length=Math.hypot(dx,dy);
 if(length===0)return null;
 const fallback={x:dx/length,y:dy/length};
 const tangent=(x,y)=>{
  const norm=Math.hypot(x,y);
  return norm&&(x*dx+y*dy)>0?{x:x/norm,y:y/norm}:fallback;
 };
 const from=tangent(start.x-previous.x,start.y-previous.y);
 const to=tangent(next.x-end.x,next.y-end.y);
 const handle=length/3;
 return [{x:start.x+from.x*handle,y:start.y+from.y*handle},
  {x:end.x-to.x*handle,y:end.y-to.y*handle}];
}

const svgPoint=({x,y})=>`${x.toFixed(2)} ${y.toFixed(2)}`;
const coordId=({lon,lat})=>`${lon},${lat}`;

export function junctionCommand({anchors,verified},project){
 const [previous,start,end,next]=anchors.map(project);
 const controls=curveControls(previous,start,end,next);
 const finish=svgPoint(end);
 return verified||!controls?`L${finish}`:`C${controls.map(svgPoint).join(' ')} ${finish}`;
}

// Paint the entire selected route with one outline and one foreground. A
// confidence transition is not a stroke endpoint. Actual gaps keep a move
// command unless an explicit display connector exists for those endpoints.
export function selectedRoutePath(paths,junctions,project,bounds){
 const connections=new Map(junctions.map(junction=>[
  `${coordId(junction.anchors[1])}|${coordId(junction.anchors[2])}`,junction
 ]));
 const stroke=railStroke(bounds);
 let previous;
 for(const path of paths){
  if(path.length<2)continue;
  const start=path[0].coord;
  const join=previous&&connections.get(`${coordId(previous)}|${coordId(start)}`);
  if(join)stroke.junction(join,project);
  else if(!previous||coordId(previous)!==coordId(start))stroke.break();
  stroke.lines(path.map(point=>project(point.coord)));
  previous=path.at(-1).coord;
 }
 return stroke.commands.join(' ');
}

export function clippedRailPath(points,bounds){
 const stroke=railStroke(bounds);
 stroke.lines(points);
 return stroke.commands.join(' ');
}

// Keep distant geography out of the SVG path at street zoom.
function railStroke(bounds){
 const commands=[];
 let last;
 const move=point=>{
  const key=svgPoint(point);
  if(last!==key)commands.push(`M${key}`);
 };
 const line=(a,b)=>{
  const clipped=bounds?clipSegment(a,b,bounds):[a,b];
  if(!clipped){last=undefined;return;}
  const [from,to]=clipped,key=svgPoint(to);
  if(svgPoint(from)===key)return;
  move(from);
  commands.push(`L${key}`);
  last=key;
 };
 return {
  commands,
  break(){last=undefined;},
  lines(points){for(let i=1;i<points.length;i++)line(points[i-1],points[i]);},
  junction(junction,project){
   const [a,b,c,d]=junction.anchors.map(project),controls=curveControls(a,b,c,d);
   const visible=point=>!bounds||point.x>=bounds.left&&point.x<=bounds.right&&point.y>=bounds.top&&point.y<=bounds.bottom;
   if(junction.verified||!controls||![b,c,...controls].every(visible)){line(b,c);return;}
   move(b);
   last=svgPoint(c);
   commands.push(`C${controls.map(svgPoint).join(' ')} ${last}`);
  }
 };
}

function clipSegment(a,b,{left,top,right,bottom}){
 if(Math.max(a.x,b.x)<left||Math.min(a.x,b.x)>right||Math.max(a.y,b.y)<top||Math.min(a.y,b.y)>bottom)return null;
 if(a.x>=left&&a.x<=right&&a.y>=top&&a.y<=bottom&&b.x>=left&&b.x<=right&&b.y>=top&&b.y<=bottom)return [a,b];
 const dx=b.x-a.x,dy=b.y-a.y;
 let start=0,end=1;
 for(const [direction,offset] of [[-dx,a.x-left],[dx,right-a.x],[-dy,a.y-top],[dy,bottom-a.y]]){
  if(direction<0)start=Math.max(start,offset/direction);
  else if(direction>0)end=Math.min(end,offset/direction);
 }
 if(start>=end)return null;
 return [{x:a.x+start*dx,y:a.y+start*dy},{x:a.x+end*dx,y:a.y+end*dy}];
}

// Reduce drawing points at the current scale while keeping the topology
// already established by each path. Coordinates are never moved.
export function simplifyRailStroke(points,tolerance){
 if(points.length<3||tolerance<=0)return points;
 const keep=new Set([0,points.length-1]);
 const spans=[];
 let start=0;
 for(let i=1;i<points.length;i++){
  if(i!==points.length-1&&!points[i].fixed)continue;
  keep.add(i);
  if(i-start>1)spans.push([start,i]);
  start=i;
 }
 while(spans.length){
  const [first,last]=spans.pop(),a=points[first],b=points[last];
  const dx=b.x-a.x,dy=b.y-a.y,length=dx*dx+dy*dy;
  let farthest=-1,error=tolerance*tolerance;
  for(let i=first+1;i<last;i++){
   const x=points[i].x-a.x,y=points[i].y-a.y;
   const fraction=length?Math.max(0,Math.min(1,(x*dx+y*dy)/length)):0;
   const distance=(x-dx*fraction)**2+(y-dy*fraction)**2;
   if(distance>error){farthest=i;error=distance;}
  }
  if(farthest<0)continue;
  keep.add(farthest);
  spans.push([first,farthest],[farthest,last]);
 }
 return points.filter((_,i)=>keep.has(i));
}
