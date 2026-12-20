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
 if(cached?.signature===signature)return {stops,legs:cached.legs};
 let pathIndex=0,pointIndex=0;
 const anchors=names.map(name=>{
  for(let path=pathIndex;path<route.paths.length;path++){
   const start=path===pathIndex?pointIndex:0;
   const point=route.paths[path].findIndex((item,index)=>index>=start&&item.stop&&item.name===name);
   if(point>=0){pathIndex=path;pointIndex=point+1;return {path,point};}
  }
  return null;
 });
 const legs=stops.slice(1).map((next,index)=>{
  const from=anchors[index],to=anchors[index+1];
  if(!from||!to||from.path!==to.path||[stops[index],next].some(stop=>route.incompleteStations?.includes(stationName(stop.s))))return null;
  const points=route.paths[from.path].slice(from.point,to.point+1).map(point=>point.coord);
  const lengths=[0];
  for(let i=1;i<points.length;i++)lengths.push(lengths.at(-1)+distance(points[i-1],points[i]));
  return points.length>1&&lengths.at(-1)>0?{points,lengths}:null;
 });
 routeDistances.set(route,{signature,legs});
 return {stops,legs};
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
 if(leg&&phase==='running'){
  const target=progress*leg.lengths.at(-1);
  let lo=0,hi=leg.points.length-1;
  while(hi-lo>1){
   const mid=(hi+lo)>>1;
   if(leg.lengths[mid]<=target)lo=mid;else hi=mid;
  }
  const a=leg.points[lo],b=leg.points[hi];
  const fraction=(target-leg.lengths[lo])/(leg.lengths[hi]-leg.lengths[lo]||1);
  coord={lat:a.lat+(b.lat-a.lat)*fraction,lon:a.lon+(b.lon-a.lon)*fraction,
   heading:Math.atan2(a.lat-b.lat,(b.lon-a.lon)*Math.cos((a.lat+b.lat)*Math.PI/360))*180/Math.PI};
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
