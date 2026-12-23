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
export function selectedRoutePath(paths,junctions,project){
 const connections=new Map(junctions.map(junction=>[
  `${coordId(junction.anchors[1])}|${coordId(junction.anchors[2])}`,junction
 ]));
 const commands=[];
 let previous;
 for(const path of paths){
  if(path.length<2)continue;
  const start=path[0].coord;
  const join=previous&&connections.get(`${coordId(previous)}|${coordId(start)}`);
  if(join)commands.push(junctionCommand(join,project));
  else if(!previous||coordId(previous)!==coordId(start))commands.push(`M${svgPoint(project(start))}`);
  for(const point of path.slice(1))commands.push(`L${svgPoint(project(point.coord))}`);
  previous=path.at(-1).coord;
 }
 return commands.join(' ');
}
