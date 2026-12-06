import {trainFamilies} from './train-families.js';

export const stationTimetableChoices=[
 ['kind','표시할 열차',[['all','전체'],['departure','출발'],['arrival','도착']]],
 ['sort','정렬',[['asc','시간 빠른 순'],['desc','시간 늦은 순']]],
 ['dir','방향',[['all','전체'],['down','하행'],['up','상행']]],
 ['pass','통과 열차',[['all','포함'],['stop','정차만']]],
 ['grade','등급',trainFamilies],
 ['line','노선',[['all','전체'],...['경부선','경부고속선','호남선','전라선','경전선','중앙선','동해선','강릉선','중부내륙선'].map(value=>[value,value])]],
 ['terminal','당역 종착',[['all','포함'],['exclude','제외']]],
 ['night','심야 열차',[['all','전체'],['only','심야만'],['highlight','하이라이트']]],
 ['timeMode','시간 이후',[['any','시간 제한 없음'],['current','현재 시각 이후'],['fixed','지정 시각 이후']]]
];

export function stationTimetablePreferences(values){
 const result=Object.fromEntries(stationTimetableChoices.map(([key,,options])=>[key,
  options.some(([value])=>value===values?.[key])?values[key]:options[0][0]]));
 return {...result,fixedTime:/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(values?.fixedTime||'')?values.fixedTime:'08:00'};
}
