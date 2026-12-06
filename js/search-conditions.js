// Conditions listed here are editable both per search and as saved defaults.
export const searchConditions=[
 {key:'includeAdjacent',section:'route',label:'인접역 포함',hint:'직선거리 10km 이내의 기차 정차역',defaultValue:false},
 {key:'excludeUnavailable',section:'results',label:'예매 불가능 열차 제외',hint:'매진·운휴 등 예매할 수 없는 열차를 숨깁니다.',defaultValue:false}
];

export function searchConditionValues(source){
 return Object.fromEntries(searchConditions.map(({key,defaultValue})=>[key,
  typeof source?.[key]==='boolean'?source[key]:defaultValue]));
}

export function readSearchConditions(form){
 return Object.fromEntries(searchConditions.map(({key})=>[key,form.elements[key].checked]));
}
