'use client';
import {spring} from 'motion';
import type {CardFlightSnapshot,SharedNavigation} from './shared-navigation';
export type NavigationProposal='direct'|'arc'|'spring';
export const cardFlightDuration=800;
/** Use Motion's critically damped spring, with a broadly supported fallback. */
export function cardFlightEasing(){
 const curve=spring({keyframes:[0,1],visualDuration:.55,bounce:0});
 const end=curve.next(cardFlightDuration).value;
 const points=Array.from({length:17},(_,index)=>index===16?1:curve.next(index*cardFlightDuration/16).value/end);
 const easing=`linear(${points.map(value=>value.toFixed(5)).join(',')})`;
 return typeof CSS!=='undefined'&&CSS.supports('animation-timing-function',easing)?easing:'cubic-bezier(.3,0,.2,1)';
}

/** One lightweight polygon and one unscaled title travel between real endpoints. */
export function startCardFlight(before:CardFlightSnapshot,after:CardFlightSnapshot,layer:HTMLElement,variant:NavigationProposal,interactiveAnimations?:Animation[]):SharedNavigation{
 const from=before.surface,to=after.surface,fromLabel=before.labelRect,toLabel=after.labelRect;
 const fromType=before.titleStyle,toType=after.titleStyle;
 const destinationLabel=after.node.querySelector<HTMLElement>('.crumb-text, .task-title');
 if(!from||!to||!fromLabel||!toLabel||!fromType||!toType||!destinationLabel)return {finished:Promise.resolve(),cancel(){}};
 const animations:Animation[]=[];
 const previousOpacity=after.node.style.opacity;
 const flight=document.createElement('div');flight.className='card-flight';flight.dataset.variant=variant;flight.setAttribute('aria-hidden','true');flight.inert=true;
 Object.assign(flight.style,{position:'absolute',left:`${from.rect.right}px`,top:`${from.rect.top}px`,width:'0',height:'0',willChange:'transform'});
 const skin=document.createElement('div');skin.className='card-flight-skin';
 Object.assign(skin.style,{position:'absolute',right:'0',top:'0',width:`${from.rect.width}px`,height:`${from.rect.height}px`,transformOrigin:'right top',background:from.background,clipPath:from.outline,border:'0'});
 const title=document.createElement('span');title.className='card-flight-title';title.textContent=destinationLabel.textContent;
 Object.assign(title.style,{position:'absolute',right:'0',top:'0',display:'block',margin:'0',padding:'0',border:'0',width:`${fromLabel.width}px`,whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis',direction:'rtl',textAlign:'right',transformOrigin:'right top',...fromType});
 flight.appendChild(skin);flight.appendChild(title);layer.appendChild(flight);
 let resolveFinished:()=>void=()=>{},cleaned=false,frame:number|undefined,timer:ReturnType<typeof setTimeout>|undefined;
 const finished=new Promise<void>(resolve=>{resolveFinished=resolve});
 const clean=()=>{if(cleaned)return;cleaned=true;clearTimeout(timer);if(frame!==undefined)cancelAnimationFrame(frame);animations.forEach(a=>a.cancel());after.node.style.opacity=previousOpacity;flight.remove();resolveFinished()};
 try{
  after.node.style.opacity='0';
  const options={duration:cardFlightDuration,easing:interactiveAnimations?'linear':cardFlightEasing(),fill:'both' as FillMode};
  const dx=to.rect.right-from.rect.right,dy=to.rect.top-from.rect.top;
  animations.push(flight.animate([{transform:'translate3d(0,0,0)'},{transform:`translate3d(${dx}px,${dy}px,0)`}],options));
  animations.push(skin.animate([{transform:'scale(1,1)',backgroundColor:from.background,clipPath:from.outline},{transform:`scale(${to.rect.width/from.rect.width},${to.rect.height/from.rect.height})`,backgroundColor:to.background,clipPath:to.outline}],options));
  const labelTransform=(label:DOMRect,surface:DOMRect)=>`translate3d(${label.right-surface.right}px,${label.top-surface.top}px,0)`;
  animations.push(title.animate([{transform:labelTransform(fromLabel,from.rect),width:`${fromLabel.width}px`,...fromType},{transform:labelTransform(toLabel,to.rect),width:`${toLabel.width}px`,...toType}],options));
  animations.forEach(a=>a.pause());
  if(interactiveAnimations){interactiveAnimations.push(...animations);return {finished,cancel:clean}}
  frame=requestAnimationFrame(()=>{
   if(cleaned)return;
   const start=document.timeline?.currentTime;
   animations.forEach(a=>{a.currentTime=0;a.play();if(typeof start==='number')a.startTime=start});
  });
  timer=setTimeout(clean,cardFlightDuration+160);
  void Promise.allSettled(animations.map(a=>a.finished)).then(clean);
 }catch{clean()}
 return {finished,cancel:clean};
}
