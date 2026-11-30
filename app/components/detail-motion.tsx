'use client';
import {useLayoutEffect,useRef,type ReactNode} from 'react';
import {easeOut,reducedMotion} from './motion';

/** Measure a natural inner box, so height changes never restart their own
 * observer or depend on a loading indicator's arbitrary fixed height. */
export function AutoHeight({children,className=''}:{children:ReactNode,className?:string}){
 const root=useRef<HTMLDivElement>(null),inner=useRef<HTMLDivElement>(null);
 useLayoutEffect(()=>{
  const outer=root.current,content=inner.current;if(!outer||!content||typeof ResizeObserver==='undefined')return;
  let height=-1;
  const measure=()=>{const next=content.getBoundingClientRect().height;if(Math.abs(next-height)<.5)return;outer.style.transition=height<0||reducedMotion()?'none':`height 320ms ${easeOut}`;outer.style.height=`${next}px`;height=next};
  measure();const observer=new ResizeObserver(measure);observer.observe(content);return()=>observer.disconnect();
 },[]);
 return <div ref={root} className={`auto-height ${className}`}><div ref={inner} className="auto-height-inner">{children}</div></div>;
}

/** Only a changed small region softens; headings and surrounding controls stay. */
export function SoftChange({children,changeKey,className=''}:{children:ReactNode,changeKey:string,className?:string}){
 const root=useRef<HTMLDivElement>(null),previous=useRef(changeKey),animation=useRef<Animation|null>(null);
 useLayoutEffect(()=>{if(previous.current===changeKey)return;previous.current=changeKey;const node=root.current;if(!node||reducedMotion())return;const opacity=animation.current?getComputedStyle(node).opacity:'.55';animation.current?.cancel();const a=node.animate([{opacity,transform:'translateY(2px)'},{opacity:1,transform:'none'}],{duration:260,easing:easeOut});animation.current=a;a.finished.then(()=>{if(animation.current===a)animation.current=null}).catch(()=>{});},[changeKey]);
 useLayoutEffect(()=>()=>animation.current?.cancel(),[]);
 return <div ref={root} className={className}>{children}</div>;
}

export function ProgressValue({value}:{value:number}){
 const node=useRef<HTMLSpanElement>(null),display=useRef(value);
 useLayoutEffect(()=>{
  if(!node.current)return;
  if(display.current===value||reducedMotion()){display.current=value;node.current.textContent=`${value}%`;return}
  const from=display.current,start=performance.now();let frame=0;
  const step=(now:number)=>{const t=Math.min(1,(now-start)/320);display.current=from+(value-from)*(1-Math.pow(1-t,3));if(node.current)node.current.textContent=`${Math.round(display.current)}%`;if(t<1)frame=requestAnimationFrame(step)};
  node.current.textContent=`${Math.round(from)}%`;frame=requestAnimationFrame(step);return()=>cancelAnimationFrame(frame);
 },[value]);
 return <span ref={node}>{value}%</span>;
}
