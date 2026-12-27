// Track geometry in the save has station centers, but no platform polygons.
// Keep inferred platform faces on the sampled tracks and preserve crossing
// corridors as separate groups.
const examples = new Map([
 ['남대전', 'side-bypass'], ['여산', 'center-bypass'],
 ['옥천', 'parallel-platforms'], ['운문', 'main-and-loops'],
 ['단성', 'bypass-and-loops'],
 ...['서울','수원','한강로','광주','목포','부산','천안','구미','서대전','대전'].map(name=>[name,'parallel-platforms']),
]);

// The reference cross-sections fill missing exported lanes at these stations.
const referenceSections = new Map([
 ['여산',[-13,-3,3,13]],
 ['단성',[-24,-13,-3,3,13,24]],
]);

const meters = 111195;
const cellSize = .01;
const key = (x,y) => `${x},${y}`;

function indexSegments(tracks){
 const grid=new Map();
 for(const path of tracks)for(let i=1;i<path.length;i++){
  const a=path[i-1],b=path[i];
  if(a[0]===b[0]&&a[1]===b[1])continue;
  const segment=[a,b];
  for(let x=Math.floor(Math.min(a[0],b[0])/cellSize);x<=Math.floor(Math.max(a[0],b[0])/cellSize);x++){
   for(let y=Math.floor(Math.min(a[1],b[1])/cellSize);y<=Math.floor(Math.max(a[1],b[1])/cellSize);y++){
    const id=key(x,y);
    if(!grid.has(id))grid.set(id,[]);
    grid.get(id).push(segment);
   }
  }
 }
 return grid;
}

function nearbySegments(grid,lon,lat){
 const found=new Set();
 const x=Math.floor(lon/cellSize),y=Math.floor(lat/cellSize);
 for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++){
  for(const segment of grid.get(key(x+dx,y+dy))||[])found.add(segment);
 }
 return found;
}

function sampleTracks(grid,{lon,lat},radius){
 const scale=meters*Math.cos(lat*Math.PI/180),groups=[];
 const toLocal=([x,y])=>[(x-lon)*scale,(y-lat)*meters];
 const toGeo=([x,y])=>[lon+x/scale,lat+y/meters];
 const candidates=[];
 for(const segment of nearbySegments(grid,lon,lat)){
  let [a,b]=segment.map(toLocal);
  if(a[0]>b[0]||a[0]===b[0]&&a[1]>b[1])[a,b]=[b,a];
  const dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy);
  if(length<18)continue;
  const ux=dx/length,uy=dy/length,along=-(a[0]*ux+a[1]*uy);
  const near=Math.max(0,Math.min(length,along));
  const distance=Math.hypot(a[0]+ux*near,a[1]+uy*near);
  if(distance>radius||along < -35||along>length+35)continue;
  candidates.push({a,ux,uy,along,length,distance,segment});
 }
 candidates.sort((a,b)=>a.distance-b.distance||b.length-a.length);
 for(const candidate of candidates){
  const {a,ux,uy,along,length,segment}=candidate;
  let group=groups.find(g=>Math.abs(g.ux*ux+g.uy*uy)>.96);
  if(!group){group={ux,uy,lanes:[]};groups.push(group);}
  const at=offset=>[a[0]+ux*offset,a[1]+uy*offset];
  const [x,y]=at(along),lateral=-group.uy*x+group.ux*y;
  if(group.lanes.some(lane=>Math.abs(lane.lateral-lateral)<2.5))continue;
  const start=Math.max(0,along-185),end=Math.min(length,along+185);
  if(end-start<24)continue;
  group.lanes.push({lateral,distance:candidate.distance,center:toGeo(at(Math.max(0,Math.min(length,along)))),source:segment,geometry:[toGeo(at(start)),toGeo(at(end))]});
 }
 return groups.filter(group=>group.lanes.length).map(group=>group.lanes.sort((a,b)=>a.lateral-b.lateral));
}

function inferredType(lanes,count){
 if(lanes.length<=2||count>=lanes.length*2)return 'parallel-platforms';
 const widest=lanes.slice(1).map((lane,i)=>lane.lateral-lanes[i].lateral);
 if(Math.max(...widest)>14&&widest.indexOf(Math.max(...widest))===1&&lanes.length===4)return 'side-bypass';
 if(lanes.length>=6&&count&&count<=lanes.length-2)return 'bypass-and-loops';
 if(lanes.length>=4&&count&&count<lanes.length)return 'center-bypass';
 return 'main-and-loops';
}

function assignRoles(lanes,type){
 const middle=(lanes.length-1)/2;
 const closest=lanes.slice().sort((a,b)=>a.distance-b.distance).slice(0,2);
 return lanes.map((lane,i)=>{
  const outer=i===0||i===lanes.length-1;
  const center=Math.abs(i-middle)<1;
  let role='platform';
  if(type==='side-bypass'&&!closest.includes(lane))role='through';
  if(type==='center-bypass'&&center&&lanes.length>2)role='through';
  if(type==='bypass-and-loops'&&center&&lanes.length>2)role='through';
  if(type==='bypass-and-loops'&&outer)role='outer-platform';
  if(type==='main-and-loops'&&lanes.length>=4)role=center?'main-platform':'loop-platform';
  return {...lane,role};
 });
}

function applyReferenceSection(station,lanes,offsets){
 const direction=lanes.reduce((best,lane)=>lane.distance<best.distance?lane:best,lanes[0]);
 if(!direction)return lanes;
 const [a,b]=direction.geometry,scale=meters*Math.cos(station.coord.lat*Math.PI/180);
 const dx=(b[0]-a[0])*scale,dy=(b[1]-a[1])*meters,length=Math.hypot(dx,dy);
 if(!length)return lanes;
 const ux=dx/length,uy=dy/length,{lon,lat}=station.coord;
 const point=(along,lateral)=>[lon+(along*ux-lateral*uy)/scale,lat+(along*uy+lateral*ux)/meters];
 return offsets.map(lateral=>{
  const measured=lanes.find(lane=>Math.abs(lane.lateral-lateral)<2.5);
  return measured||{lateral,distance:Math.abs(lateral),center:point(0,lateral),geometry:[point(-185,lateral),point(185,lateral)],estimated:true};
 });
}

export function buildStationLayouts(stations,tracks){
 const grid=indexSegments(tracks),layouts=new Map();
 for(const station of stations){
  const example=examples.get(station.name);
  const count=station.platformNumbers?.size??0;
  const groups=sampleTracks(grid,station.coord,example||count>=5?120:65);
  const corridors=groups.flatMap((lanes,i)=>{
   if(i>0&&lanes.length<2)return [];
   const type=(i===0&&example)||inferredType(lanes,count);
   const section=i===0&&referenceSections.get(station.name);
   return [{type,lanes:assignRoles(section?applyReferenceSection(station,lanes,section):lanes,type)}];
  });
  layouts.set(station.name,{reference:Boolean(example),corridors});
 }
 return layouts;
}

// The two searches follow opposite directions along the same corridor.
// A crossing or a reference-only rail cannot become a turnout here.
export function connectedStationLanes(neighbors,entry,exit,lanes){
 const id=point=>key(point.lon,point.lat);
 const dx=(exit.lon-entry.lon)*Math.cos(entry.lat*Math.PI/180),dy=exit.lat-entry.lat;
 const cos=Math.cos(entry.lat*Math.PI/180),span=Math.hypot(dx,dy)*meters;
 if(span<20||span>7000)return [];
 const relative=point=>{
  const x=(point.lon-entry.lon)*cos,y=point.lat-entry.lat;
  return {
   along:(x*dx+y*dy)*meters**2/span,
   across:(y*dx-x*dy)*meters**2/span,
  };
 };
 const search=(start,sign)=>{
  const startId=id(start),records=new Map([[startId,{point:start,cost:0,previous:null}]]),queue=[startId];
  let visited=0;
  while(queue.length&&visited++<220){
   queue.sort((a,b)=>records.get(b).cost-records.get(a).cost);
   const currentId=queue.pop(),current=records.get(currentId),at=relative(current.point);
   for(const point of neighbors.get(currentId)||[]){
    const next=relative(point),forward=(next.along-at.along)*sign;
    if(forward<-.35||next.along<-.35||next.along>span+.35||Math.abs(next.across)>240)continue;
    const cost=current.cost+Math.hypot(next.along-at.along,next.across-at.across);
    const nextId=id(point);
    if(cost>span*1.16+40||cost>=(records.get(nextId)?.cost??Infinity))continue;
    const pending=queue.indexOf(nextId);
    if(pending>=0)queue.splice(pending,1);
    records.set(nextId,{point,cost,previous:currentId});
    queue.push(nextId);
   }
  }
  return records;
 };
 const from=search(entry,1),to=search(exit,-1);
 const trace=(records,end)=>{
  const points=[];
  for(let cursor=end;cursor!==null;cursor=records.get(cursor).previous)points.push(records.get(cursor).point);
  return points;
 };
 return lanes.flatMap(lane=>{
  if(!lane.source)return [];
  const [a,b]=lane.source.map(([lon,lat])=>({lon,lat})).sort((p,q)=>relative(p).along-relative(q).along);
  const first=id(a),second=id(b),u=relative(a),v=relative(b);
  const cost=(from.get(first)?.cost??Infinity)+Math.hypot(v.along-u.along,v.across-u.across)+(to.get(second)?.cost??Infinity);
  if(cost>span*1.16+40)return [];
  const points=[...trace(from,first).reverse(),...trace(to,second)];
  if(new Set(points.map(id)).size!==points.length)return [];
  return [{lane,points,split:trace(to,second).length,cost,right:relative({lon:lane.center[0],lat:lane.center[1]}).across}];
 });
}
