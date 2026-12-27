import {mercatorCoordinate,mercatorPoint} from './rail-map.js';

// Adapted from NIMBYRAILMETRO geometry.mjs at e87348b. These timestamps are milliseconds.
export function travelProgress(start,end,time){
 if(time<=start)return 0;
 if(time>=end)return 1;
 const duration=end-start,t=(time-start)/duration;
 const ramp=Math.min(.22,20000/duration),elapsed=Math.min(t,1-t),u=elapsed/ramp;
 const distance=elapsed<ramp?ramp*u*u*u*(1-u/2):elapsed-ramp/2;
 const fraction=distance/(1-ramp);
 return t<=.5?fraction:1-fraction;
}

const distance=(a,b)=>Math.hypot((b.lon-a.lon)*Math.cos((a.lat+b.lat)*Math.PI/360),b.lat-a.lat);
const stationName=name=>String(name??'').replace(/역$/,'').trim();
const routeDistances=new WeakMap();
const arrival=node=>node.arrTime??node.depTime;
const departure=node=>node.depTime??node.arrTime;

export function prepareTrainMotion(route,snapshot){
 const stops=snapshot.nodes.filter(node=>node.stop);
 const names=stops.map(stop=>stationName(stop.s));
 const signature=JSON.stringify(names);
 const cached=routeDistances.get(route);
 if(cached?.signature===signature)return {stops,legs:cached.legs,disconnectedStops:cached.disconnectedStops};
 let pathIndex=0,pointIndex=0;
 const anchors=names.map(name=>{
  for(let path=pathIndex;path<route.paths.length;path++){
   const start=path===pathIndex?pointIndex:0;
   const point=route.paths[path].findIndex((item,index)=>index>=start&&item.stop&&item.name===name);
   if(point>=0){
    pathIndex=path;pointIndex=point+1;
    return {incoming:{path,point},outgoing:point===route.paths[path].length-1&&
      route.paths[path+1]?.[0]?.name===name?{path:path+1,point:0}:{path,point}};
   }
  }
  return null;
 });
 const legs=stops.slice(1).map((next,index)=>{
  const from=anchors[index]?.outgoing,to=anchors[index+1]?.incoming;
  if(!from||!to||!route.allowEstimatedMotion&&[stops[index],next].some(stop=>route.incompleteStations?.includes(stationName(stop.s))))return null;
  const vertices=[];
  for(let path=from.path;path<=to.path;path++){
   const section=route.paths[path].slice(path===from.path?from.point:0,path===to.path?to.point+1:undefined);
   if(path!==from.path){
    const before=vertices.at(-1)?.coord,after=section[0]?.coord;
    if(!route.junctions?.some(gap=>gap.allowPositionOnEitherSide&&gap.anchors[1].lon===before?.lon&&gap.anchors[1].lat===before?.lat&&gap.anchors[2].lon===after?.lon&&gap.anchors[2].lat===after?.lat))return null;
    section[0]={...section[0],displayEdge:undefined,unconfirmedEdge:true};
   }
   vertices.push(...section);
  }
  const points=vertices.map(point=>point.coord),unconfirmed=vertices.map(point=>Boolean(point.unconfirmedEdge));
  const projected=points.map(point=>mercatorPoint(point,0));
  const display=vertices.map(({displayEdge})=>{
   if(!displayEdge)return null;
   const samples=displayEdge.map(point=>mercatorPoint(point,0)),lengths=[0];
   for(let i=1;i<samples.length;i++)lengths.push(lengths.at(-1)+Math.hypot(samples[i].x-samples[i-1].x,samples[i].y-samples[i-1].y));
   return {samples,lengths};
  });
  const lengths=[0];
  for(let i=1;i<points.length;i++)lengths.push(lengths.at(-1)+distance(points[i-1],points[i]));
  return points.length>1&&(route.allowEstimatedMotion||lengths.at(-1)>0)?{points,projected,display,lengths,unconfirmed,allowEstimated:route.allowEstimatedMotion}:null;
 });
 const disconnectedStops=anchors.map(anchor=>{
  if(!anchor||anchor.incoming.path===anchor.outgoing.path)return false;
  const a=route.paths[anchor.incoming.path][anchor.incoming.point].coord;
  const b=route.paths[anchor.outgoing.path][anchor.outgoing.point].coord;
  return a.lon!==b.lon||a.lat!==b.lat;
 });
 routeDistances.set(route,{signature,legs,disconnectedStops});
 return {stops,legs,disconnectedStops};
}

export function trainMotionAt(motion,time,phase='running'){
 const {stops,legs}=motion;
 if(stops.length<2)return null;
 const found=stops.findIndex((stop,index)=>index>0&&arrival(stop)>time);
 const index=found<0?stops.length-2:found-1;
 const from=stops[index],next=stops[index+1],end=arrival(next),start=departure(from);
 const progress=travelProgress(start,end,time);
 const leg=legs[index];
 let coord=null;
 if(leg&&phase==='running'&&!(time<=start&&motion.disconnectedStops[index])){
  const target=progress*leg.lengths.at(-1);
  let lo=0,hi=leg.points.length-1;
  while(hi-lo>1){
   const mid=(hi+lo)>>1;
   if(leg.lengths[mid]<=target)lo=mid;else hi=mid;
  }
  const fraction=(target-leg.lengths[lo])/(leg.lengths[hi]-leg.lengths[lo]||1);
  let p=leg.projected[lo],q=leg.projected[hi],visualFraction=fraction;
  const visual=leg.display[hi];
  if(visual){
   const offset=fraction*visual.lengths.at(-1);
   const next=visual.lengths.findIndex((length,i)=>i>0&&length>=offset);
   const end=next<1?visual.samples.length-1:next;
   p=visual.samples[end-1];q=visual.samples[end];
   visualFraction=(offset-visual.lengths[end-1])/(visual.lengths[end]-visual.lengths[end-1]||1);
  }
  const position=!visual&&fraction===0?leg.points[lo]:!visual&&fraction===1?leg.points[hi]:
   mercatorCoordinate({x:p.x+(q.x-p.x)*visualFraction,y:p.y+(q.y-p.y)*visualFraction},0);
  if(leg.allowEstimated||!leg.unconfirmed[hi])coord={...position,estimated:Boolean(leg.unconfirmed[hi]),
   heading:Math.atan2(q.y-p.y,q.x-p.x)*180/Math.PI};
 }
 return {index,from,next,progress,coord,eta:Math.max(0,Math.ceil((end-time)/60000)),arrival:end,
  state:phase==='cancelled'?'사고 운휴':phase==='before'?'운행 전':phase==='done'?'운행 종료':
   time<=start?(time>=arrival(from)?'정차 중':'운행 전'):end-time<=60000?'접근 중':'운행 중'};
}

export function bindTrainFollow(button,change){
 let timer,start,suppress=false;
 const cancel=()=>{clearTimeout(timer);start=null;};
 button.oncontextmenu=event=>event.preventDefault();
 button.onpointerdown=event=>{
  if(!event.isPrimary||event.button!==0)return;
  suppress=false;
  start=[event.clientX,event.clientY];
  button.setPointerCapture(event.pointerId);
  timer=setTimeout(()=>{
   if(!button.isConnected)return;
   suppress=true;
   if(button.dataset.locked!=='true')change('locked');
  },550);
 };
 button.onpointermove=event=>{
  if(start&&Math.hypot(event.clientX-start[0],event.clientY-start[1])>10){suppress=true;cancel();}
 };
 button.onpointerup=button.onpointercancel=button.onlostpointercapture=cancel;
 button.onclick=event=>{
  if(suppress&&event.detail){suppress=false;return;}
  change(button.dataset.locked==='true'?'off':event.shiftKey?'locked':button.getAttribute('aria-pressed')==='true'?'off':'follow');
 };
 return cancel;
}
