// Track geometry in the save has station centers, but no platform polygons.
// Keep inferred platform faces on the sampled tracks and preserve crossing
// corridors as separate groups.
const examples = new Map([
 ['남대전', 'side-bypass'], ['여산', 'center-bypass'],
 ['옥천', 'parallel-platforms'], ['운문', 'main-and-loops'],
 ['단성', 'bypass-and-loops'],
 ...['서울','수원','한강로','광주','목포','부산','천안','구미','서대전','대전'].map(name=>[name,'parallel-platforms']),
]);

// Reference photos identify which existing corridors carry platforms.
// Resolve the photographed sections by endpoints, independent of export order.
const hubSections = new Map([
 ['포항', [{
  platforms: [
   [129.339981,36.110129,129.339758,36.114159],[129.340067,36.109592,129.339843,36.113623],
   [129.340303,36.110139,129.340079,36.114169],[129.340388,36.109602,129.340165,36.113633],
   [129.340401,36.114177,129.340625,36.110147],[129.340487,36.113641,129.34071,36.10961],
   [129.340717,36.114423,129.340945,36.110158],[129.341034,36.109714,129.34081,36.113654],
  ],
 }]],
 ['강릉', [{
  platforms: [
   [128.902662,37.767331,128.899359,37.764646],[128.903096,37.767749,128.899786,37.765056],
   [128.903373,37.767537,128.899587,37.764456],[128.903808,37.767955,128.900021,37.764874],
   [128.903108,37.766948,128.899821,37.764278],[128.902859,37.766378,128.900053,37.764099],
  ],
 }]],
 ['오산', [{
  platforms: [
   [127.065328,37.147713,127.06554,37.154292],[127.065451,37.146791,127.065508,37.151501],
   [127.065716,37.147704,127.065974,37.152358],[127.065944,37.151488,127.066104,37.141906],
   [127.066794,37.147679,127.06684,37.153259],[127.066972,37.14764,127.067019,37.153722],
   [127.067201,37.151455,127.066951,37.1444],
  ],
  through: [[127.067298,37.150025,127.067209,37.14808],[127.067354,37.150023,127.067265,37.148078]],
 },{
  platforms: [
   [127.064206,37.149475,127.098597,37.149873],[127.068043,37.148975,127.057909,37.150874],
  ],
 }]],
 ['서청주', [{
  platforms: [
   [127.479498,36.649298,127.480911,36.647198],[127.47905,36.650182,127.480668,36.648042],
   [127.481262,36.647077,127.479803,36.649296],[127.479878,36.649514,127.481376,36.647358],
  ],
 },{
  platforms: [
   [127.480869,36.648945,127.479467,36.646995],[127.480044,36.647971,127.481446,36.649919],
  ],
 }]],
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

function hubCorridors(station,grid,sections){
 const {lon,lat}=station.coord;
 const nearby=new Map();
 const segmentKey=(a,b)=>[a.join(','),b.join(',')].sort().join('|');
 for(const segment of nearbySegments(grid,lon,lat))nearby.set(segmentKey(...segment),segment);
 const scale=meters*Math.cos(lat*Math.PI/180);
 return sections.flatMap(section=>{
  const lanes=[];
  for(const [role,edges] of [['platform',section.platforms],['through',section.through||[]]]){
   for(const [x1,y1,x2,y2] of edges){
    const source=nearby.get(segmentKey([x1,y1],[x2,y2]));
    if(!source)continue;
    const a=[x1,y1],b=[x2,y2];
    const dx=(b[0]-a[0])*scale,dy=(b[1]-a[1])*meters,length=Math.hypot(dx,dy);
    const fraction=Math.max(0,Math.min(1,((lon-a[0])*scale*dx+(lat-a[1])*meters*dy)/length**2));
    const at=t=>a.map((value,i)=>value+(b[i]-value)*t);
    const center=at(fraction);
    const lateral=((lon-center[0])*scale*dy-(lat-center[1])*meters*dx)/length;
    const geometry=length<=510?[a,b]:[at(Math.max(0,fraction-240/length)),at(Math.min(1,fraction+240/length))];
    lanes.push({role,source,center,lateral,distance:Math.abs(lateral),geometry});
   }
  }
  return lanes.length?[{type:'parallel-platforms',lanes}]:[];
 });
}

export function buildStationLayouts(stations,tracks){
 const grid=indexSegments(tracks),layouts=new Map();
 for(const station of stations){
  const reviewed=hubSections.get(station.name);
  if(reviewed){
   layouts.set(station.name,{reference:true,reviewedHub:true,corridors:hubCorridors(station,grid,reviewed)});
   continue;
  }
  const example=examples.get(station.name);
  const count=station.platformNumbers?.size??0;
  const groups=sampleTracks(grid,station.coord,example||count>=5?120:65);
  const corridors=groups.flatMap((lanes,i)=>{
   if(i>0&&lanes.length<2)return [];
   const type=(i===0&&example)||inferredType(lanes,count);
   return [{type,lanes:assignRoles(lanes,type)}];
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
