import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
export const appRoot = fileURLToPath(new URL('../', import.meta.url));
export const sourceRoot = path.resolve(process.env.RAIL_SOURCE || path.join(appRoot, '../NIMBYRAILTABLE'));
// The ticket app only consumes intercity railway data. Loading the metro timetable,
// history and notice payloads added more than 4 MiB without contributing to search,
// fares, tickets or boarding guidance.
export const ticketExcludedFiles = Object.freeze([
  'data/nimbi_metro.js',
  'data/nimbi_metro_sched.js',
  'data/nimbi_metro_schedule_updates.js',
  'data/nimbi_metro_service_policy.js',
  'data/nimbi_metro_geo.js',
  'data/nimbi_metro_20260924_update.js',
  'data/nimbi_metro_platform_directions.js',
  'data/nimbi_metro_station_renames.js',
  'data/nimbi_metro_20261023_update.js',
  'data/nimbi_20261027_metro_routes.js',
  'data/nimbi_station_history.js',
  'data/nimbi_rail_notices.js',
  'data/nimbi_current_geo_map.js',
  'data/nimbi_metro_20270101_update.js',
  'data/nimbi_metro_20270101_followup.js'
]);
export function sharedFiles() {
  const html = fs.readFileSync(path.join(sourceRoot, 'index.html'), 'utf8');
  const features = new Set(['nimbi_demand.js', 'nimbi_booking_dynamics.js', 'nimbi_inventory.js', 'nimbi_delay.js', 'nimbi_congestion.js']);
  const files = [...html.matchAll(/<script\s+src="([^"?]+)(?:\?[^"]*)?"/g)].map(m => m[1])
    .filter(f => (f.startsWith('data/') || f.startsWith('js/core/') || f === 'js/shared/nimbi_rail_domain.js' || features.has(path.basename(f))) && !ticketExcludedFiles.includes(f));
  // The homonym migration rebuilds the optional station index when it already exists.
  // Put that index immediately before the migration so the concatenated dev runtime
  // does not see a later top-level const in its temporal dead zone.
  const indexFile='js/core/nimbi_rail_index.js',migration='data/nimbi_homonyms.js',index=files.indexOf(indexFile),migrationIndex=files.indexOf(migration);
  if(index>migrationIndex&&migrationIndex>=0){files.splice(index,1);files.splice(migrationIndex,0,indexFile);}
  if (!files.includes('js/shared/nimbi_rail_domain.js')) throw new Error('NIMBY Rail의 공통 도메인 모듈이 필요합니다. README의 연결 절차를 확인하세요.');
  if (files.some(f => !/^(data|js)\/[\w/.-]+\.js$/.test(f) || f.includes('..'))) throw new Error('Invalid shared file path');
  return files;
}
export function railDataSource(){return `window.RailData=Object.freeze({trains:ALL_TRAINS,grades:GL,gradeMatch,colors:GRADE_COLORS,classes:SEAT_CLASSES,discounts:DISCOUNTS,stops:NIMBI_Demand.getStops,fare:calcFare,discount:applyDiscount,formation:getFormationType,cars:getCarComposition,classCars:getCarsForClass,seatId,inventory:getSeatInventoryState,forecast:_delayForecast,platform:_realPlatform,virtualSeats:generateVirtualBookings,bookedSeats:getBookedSeats,invalidate:invalidateCongestion,duration:durMin,coordinate:_stnCoord,nearbyTrainStations:typeof _nearbyTrainStations==='function'?_nearbyTrainStations:null,isPass:isPassStop,distance:routeDistanceKm,stationDB:STATION_DB,mainlineMap:globalThis.NIMBI_MAINLINE_MAP||null,latestMap:globalThis.NIMBI_LATEST_MAP||null,currentMetroGeometry:globalThis.NIMBI_CURRENT_METRO_GEOMETRY||null,draftMetroGeometry:globalThis.NIMBI_METRO_DRAFT_GEOMETRY||null,incident:globalThis.NIMBI_INCIDENT||null,setSimulation:enabled=>{_simDelayOn=!!enabled;},delayState:_simState,delayAt:_simDelayAtStop,delayPair:_simDelayPairAtStop});`;}
export function runtimeSource() {
  return 'window.NIMBI_DISABLE_WEATHER = true;\n' + sharedFiles().map(f => `\n// Source: NIMBYRAILTABLE/${f}\n${fs.readFileSync(path.join(sourceRoot, f), 'utf8')}\n;`).join('\n') + railDataSource();
}
export function tokenSource() {
  const original = fs.readFileSync(path.join(sourceRoot, 'assets/css/nimbi_rail.css'), 'utf8');
  const redesign = fs.readFileSync(path.join(sourceRoot, 'assets/css/nimbi_redesign.css'), 'utf8');
  return [original.match(/:root\s*\{[^}]+\}/)?.[0], redesign.match(/:root\s*\{[^}]+\}/)?.[0], redesign.match(/\[data-theme="dark"\]\s*\{[^}]+\}/)?.[0]].join('\n');
}

// Reuse the original route sheet styles, without importing unrelated global UI rules.
export function operationStyleSource() {
  const original=fs.readFileSync(path.join(sourceRoot,'assets/css/nimbi_rail.css'),'utf8');
  const redesign=fs.readFileSync(path.join(sourceRoot,'assets/css/nimbi_redesign.css'),'utf8');
  const base=original.match(/#book-route-detail-wrap\{[\s\S]*?(?=\n\.si-network-map-action)/)?.[0];
  const final=redesign.match(/\/\* 운행 정보 헤더는[\s\S]*?(?=\/\* 승차권은)/)?.[0];
  if(!base||!final)throw new Error('원본 운행 정보 스타일 구간을 찾을 수 없습니다. 공통 UI 연결을 확인하세요.');
  return '/* Source: NIMBYRAILTABLE route detail sheet */\n'+base.split('\n').filter(line=>!line.startsWith('.xfer-')).join('\n')+'\n'+final;
}
