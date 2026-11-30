export type StonePoint=readonly [number,number];
// Each template retains its original vertex count; jitter never adds corners.
const templates:readonly (readonly StonePoint[])[]=[
 [[0,18],[17,0],[375,3],[400,22],[394,94],[373,110],[16,106],[0,87]],
 [[0,12],[20,0],[384,0],[400,40],[382,98],[345,110],[12,105]],
 [[6,0],[370,5],[400,23],[390,102],[43,110],[0,87]],
];
export function stoneGeometry(id:string){
 let seed=2166136261;
 for(let i=0;i<id.length;i++)seed=Math.imul(seed^id.charCodeAt(i),16777619)>>>0;
 const template=seed%templates.length;
 const random=()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return (seed>>>0)/4294967296};
 const points=templates[template].map(([x,y])=>[
  Math.max(0,Math.min(400,x+(random()*2-1)*2)),
  Math.max(0,Math.min(110,y+(random()*2-1)*.55)),
 ] as StonePoint);
 return {template,points};
}
export function stonePoints(points:readonly StonePoint[],width:number,height:number){
 // Keep chamfers modest in physical pixels on tall notes and wide journals.
 const sx=Math.min(width,400)/width,sy=Math.min(height,72)/height;
 return points.map(([x,y])=>{
  const px=x<60?x*sx:x>340?400-(400-x)*sx:x;
  const py=y<55?y*sy:110-(110-y)*sy;
  return `${px.toFixed(3)},${py.toFixed(3)}`;
 }).join(' ');
}
