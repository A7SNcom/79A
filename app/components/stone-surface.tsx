'use client';
import {memo,useId,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {stoneGeometry,stonePoints} from '../lib/stone-geometry';
import {observeElementSize,observeElementVisibility} from '../lib/element-size';

const cssPolygon=(points:string)=>`polygon(${points.split(' ').map(p=>{const [x,y]=p.split(',').map(Number);return `${x/4}% ${y/1.1}%`}).join(',')})`;
/** The seeded material stays painted; only nearby decorative shadows use SVG. */
function StoneSurface({id}:{id:string}){
 const surface=useRef<HTMLDivElement>(null),size=useRef({width:400,height:110});
 const paint=useRef<(force?:boolean)=>void>(()=>{});
 const [visible,setVisible]=useState(false);
 const geometry=useMemo(()=>stoneGeometry(id),[id]);
 const clip=`stone-clip-${useId().replace(/[^a-zA-Z0-9_-]/g,'_')}`;
 const points=useMemo(()=>stonePoints(geometry.points,400,110),[geometry]);
 useLayoutEffect(()=>{
  const el=surface.current,host=el?.parentElement;if(!el||!host)return;
  let previousWidth=0,previousHeight=0;
  const update=(force=false)=>{
   const {width,height}=size.current;
   if(width<=0||height<=0||(!force&&Math.abs(width-previousWidth)<.1&&Math.abs(height-previousHeight)<.1))return;
   previousWidth=width;previousHeight=height;
   const next=stonePoints(geometry.points,width,height);
   el.style.clipPath=cssPolygon(next);el.dataset.stonePoints=next;
   el.querySelectorAll<SVGPolygonElement>('.stone-outline').forEach(p=>p.setAttribute('points',next));
   const edges=el.querySelectorAll<SVGPolygonElement>('.stone-edge');
   if(!edges.length)return;
   const vertices=next.split(' ').map(point=>point.split(',').map(Number));
   vertices.forEach(([x,y],index)=>{
    const [bx,by]=vertices[(index+1)%vertices.length];
    const dx=(bx-x)*width/400,dy=(by-y)*height/110,length=Math.hypot(dx,dy)||1;
    const nx=-dy/length*3*400/width,ny=dx/length*3*110/height;
    edges[index].setAttribute('transform',`matrix(${bx-x} ${by-y} ${nx} ${ny} ${x} ${y})`);
   });
  };
  paint.current=update;update(true);
  return observeElementSize(host,(width,height)=>{size.current={width,height};update()});
 },[geometry]);
 useLayoutEffect(()=>{
  const host=surface.current?.parentElement;if(!host)return;
  return observeElementVisibility(host,setVisible);
 },[]);
 useLayoutEffect(()=>{if(visible)paint.current(true)},[visible,geometry]);
 return <div ref={surface} className="card-surface stone-surface" style={{clipPath:cssPolygon(points)}} data-stone-points={points} data-stone-template={geometry.template} data-stone-id={id} aria-hidden="true">
  {visible&&<svg viewBox="0 0 400 110" preserveAspectRatio="none" focusable="false">
   <defs><clipPath id={clip} clipPathUnits="userSpaceOnUse"><polygon className="stone-outline" points={points}/></clipPath></defs>
   <polygon className="stone-outline stone-fill" points={points} fill="currentColor"/>
   <g clipPath={`url(#${clip})`}>
    {geometry.points.map((_,index)=><polygon key={index} className="stone-edge" points="0,0 1,0 1,1 0,1" fill="url(#stone-soft-inset)"/>)}
   </g>
  </svg>}
 </div>;
}
export default memo(StoneSurface);
