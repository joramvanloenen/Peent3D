export function normalizeNumber(value,min,max,step){
 if(value===null||value===undefined||String(value).trim()==='')return null;
 const parsed=Number(value);
 if(!Number.isFinite(parsed))return null;
 const decimals=String(step).includes('.')?String(step).split('.')[1].length:0;
 const snapped=min+Math.round((parsed-min)/step)*step;
 return Number(Math.max(min,Math.min(max,snapped)).toFixed(Math.min(decimals,8)));
}
