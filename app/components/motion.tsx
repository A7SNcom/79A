'use client';
import {useLayoutEffect,useRef,useState,type ReactNode,type RefObject} from 'react';

export const easeOut='cubic-bezier(.22,1,.36,1)';
export const easeIn='cubic-bezier(.4,0,1,1)';
export function reducedMotion(){return window.matchMedia('(prefers-reduced-motion: reduce)').matches}

/** Keep the same DOM alive until its exit actually finishes. Reopening reverses
 * from the current visual position instead of replaying an entrance. */
export function MotionPresence({children,collapse=false}:{children:ReactNode,collapse?:boolean}){
 const present=!!children;
 const retained=useRef(children);
 const [mounted,setMounted]=useState(present);
 const root=useRef<HTMLDivElement>(null);
 const animations=useRef<Animation[]>([]);
 const initial=useRef(present);
 if(present)retained.current=children;
 useLayoutEffect(()=>{if(present&&!mounted)setMounted(true)},[present,mounted]);
 useLayoutEffect(()=>{
  const el=root.current;if(!el||!mounted)return;
  let live=true;
  const first=initial.current;initial.current=false;
  if(collapse&&first&&present)return;
  const targets=collapse?[el]:[el.querySelector<HTMLElement>('.overlay, .toast'),el.querySelector<HTMLElement>('.dialog')].filter((node):node is HTMLElement=>!!node);
  const current=targets.map(node=>({opacity:getComputedStyle(node).opacity,transform:getComputedStyle(node).transform,height:node.getBoundingClientRect().height}));
  const interrupted=animations.current.length>0;
  animations.current.forEach(a=>a.cancel());
  if(reducedMotion()||!el.animate){animations.current=[];el.inert=!present;if(!present)setMounted(false);return}
  const running=targets.map((node,i)=>{
   const from=current[i];
   const frames=collapse
    ?[{height:interrupted?`${from.height}px`:present?'0px':`${el.scrollHeight}px`,opacity:interrupted?from.opacity:present?0:1},{height:present?`${el.scrollHeight}px`:'0px',opacity:present?1:0}]
    :[{opacity:interrupted?from.opacity:present?0:1,transform:interrupted?from.transform:i===1?(present?'translateY(7px)':'none'):from.transform},{opacity:present?1:0,transform:i===1?(present?'none':'translateY(-5px)'):from.transform}];
   return node.animate(frames,{duration:present?440:320,easing:present?easeOut:easeIn,fill:'both'});
  });
  animations.current=running;
  el.inert=!present;
  Promise.all(running.map(a=>a.finished)).then(()=>{if(!live)return;if(!present)setMounted(false);running.forEach(a=>a.cancel());animations.current=[]}).catch(()=>{});
  return()=>{live=false};
 },[present,mounted,collapse]);
 useLayoutEffect(()=>()=>{animations.current.forEach(a=>a.cancel())},[]);
 if(!mounted&&!present)return null;
 return <div ref={root} className={collapse?'motion-collapse':'motion-presence'}>{present?children:retained.current}</div>;
}

/** Animate layout changes, never data polling or a page's individual cards. */
export function useTaskLayout(root:RefObject<HTMLDivElement|null>,scene:string,loading:boolean,navigating:RefObject<boolean>){
 const previous=useRef<{scene:string,rects:Map<string,{x:number,y:number}>}|null>(null);
 const running=useRef(new Map<string,Animation>());
 useLayoutEffect(()=>{
  const el=root.current;if(!el)return;
  const nodes=Array.from(el.querySelectorAll<HTMLElement>('[data-motion-id]'));
  const rects=new Map(nodes.map(node=>[node.dataset.motionId!,{x:node.offsetLeft,y:node.offsetTop}]));
  const old=previous.current;
  if(!loading&&!navigating.current&&old?.scene===scene&&!reducedMotion()){
   for(const node of nodes){
    const id=node.dataset.motionId!,before=old.rects.get(id),after=rects.get(id)!;
    if(before&&Math.abs(before.x-after.x)<1&&Math.abs(before.y-after.y)<1)continue;
    const active=running.current.get(id);
    const transform=active?getComputedStyle(node).transform:'none';
    active?.cancel();
    const matrix=active&&transform!=='none'?new DOMMatrixReadOnly(transform):null;
    const frames=before?[{transform:`translate(${before.x+(matrix?.m41||0)-after.x}px,${before.y+(matrix?.m42||0)-after.y}px)`},{transform:'none'}]:[{opacity:0,transform:transform==='none'?'translateY(8px)':transform},{opacity:1,transform:'none'}];
    const a=node.animate(frames,{duration:440,easing:easeOut});running.current.set(id,a);
    a.finished.then(()=>{if(running.current.get(id)===a)running.current.delete(id)}).catch(()=>{});
   }
  }
  previous.current=loading?null:{scene,rects};
 });
 useLayoutEffect(()=>{const reset=()=>{previous.current=null;running.current.forEach(a=>a.cancel());running.current.clear()};window.addEventListener('resize',reset);return()=>{window.removeEventListener('resize',reset);reset()}},[]);
}
