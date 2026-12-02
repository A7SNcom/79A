'use client';
import {useRef} from 'react';
import {reducedMotion} from './motion';
import {surfaceOutline} from '../lib/surface-outline';
import {cloneVisualElement} from '../lib/svg-clone';
import {cardFlightDuration,cardFlightEasing,startCardFlight} from './proposal-navigation';
import {interactiveProgress} from './interactive-progress';

export const matchDuration=400;
export const matchEase='cubic-bezier(.22,1,.36,1)';
type Slot={id:string,key:string};
/** Identity wins within a list. At a different depth, reuse the available
 * physical card slots so their surfaces survive while their contents change. */
export function reconcileSlots(previous:Slot[],ids:string[],sameScene:boolean,allocate:()=>string):Slot[]{
 const byId=new Map(previous.map(slot=>[slot.id,slot]));
 const reserved=new Set(ids.flatMap(id=>byId.has(id)?[byId.get(id)!.key]:[]));
 const available=sameScene?[]:previous.filter(slot=>!reserved.has(slot.key));
 return ids.map(id=>({id,key:byId.get(id)?.key||available.shift()?.key||allocate()}));
}
export function useCardSlots(ids:string[],scene:string,prefix:string){
 const stored=useRef<{scene:string,slots:Slot[]}>({scene,slots:[]});
 const serial=useRef(0);
 const slots=reconcileSlots(stored.current.slots,ids,stored.current.scene===scene,()=>`${prefix}-${serial.current++}`);
 stored.current={scene,slots};
 return slots.map(slot=>slot.key);
}

type TitleStyle=Pick<CSSStyleDeclaration,'fontFamily'|'fontSize'|'fontWeight'|'lineHeight'|'color'>;
type Snapshot={isTaskCard:boolean,panel:{clone:HTMLElement,rect:DOMRect}|null,node:HTMLElement,rect:DOMRect,clone:HTMLElement,content:HTMLElement|null,contentRect:DOMRect|null,labelRect:DOMRect|null,titleStyle:TitleStyle|null,contentKey:string|undefined,ink:string,surface:{rect:DOMRect,background:string,border:string,radius:string,shadow:string,outline:string}|null};
export type CardFlightSnapshot=Pick<Snapshot,'node'|'surface'|'labelRect'|'titleStyle'|'isTaskCard'|'clone'|'rect'|'ink'>;
export type SharedNavigation={finished:Promise<void>,cancel:()=>void;seek?:(value:number)=>void;settle?:(commit:boolean)=>Promise<void>;hasFlight?:boolean};
type MatchOptions={taskOrigin?:{id:string;rect:DOMRect};mode?:'navigation'|'action',duration?:number,morphTitleId?:string,contentSelector?:string|null,cancelPrevious?:()=>void;interactive?:boolean};
function visualClone(node:HTMLElement){
 const clone=cloneVisualElement(node);
 const values=node.querySelectorAll<HTMLInputElement|HTMLTextAreaElement>('input,textarea');
 clone.querySelectorAll<HTMLInputElement|HTMLTextAreaElement>('input,textarea').forEach((field,i)=>{field.value=values[i]?.value||''});
 return clone;
}
function snapshot(root:HTMLElement,options:MatchOptions={}){
 const result=new Map<string,Snapshot>();
 for(const node of root.querySelectorAll<HTMLElement>('[data-shared-key]')){
  const rect=node.getBoundingClientRect();
  if(rect.bottom<=0||rect.top>=window.innerHeight||!rect.width||!rect.height)continue;
  const surface=node.querySelector<HTMLElement>('.card-surface, .crumb-surface'),style=surface?getComputedStyle(surface):null;
  const selector=options.contentSelector===undefined?'.task-main, .edit-form':options.contentSelector;
  const content=selector?node.querySelector<HTMLElement>(selector):null;
  const panel=node.querySelector<HTMLElement>('.task-actions-panel.is-open');
  const clone=visualClone(node);
  // Clones are visual only. They must never become another control or shared target.
  clone.removeAttribute('id');clone.removeAttribute('data-shared-key');
  clone.querySelectorAll('[id], [data-shared-key]').forEach(el=>{if(el.namespaceURI!=='http://www.w3.org/2000/svg')el.removeAttribute('id');el.removeAttribute('data-shared-key')});
  clone.querySelectorAll('.navigation-old-content').forEach(el=>el.remove());
  clone.setAttribute('aria-hidden','true');clone.inert=true;
  const key=options.morphTitleId&&node.dataset.motionId===options.morphTitleId?`crumb:${options.morphTitleId}`:options.mode==='action'&&node.dataset.motionId?`task:${node.dataset.motionId}`:node.dataset.sharedKey!;
  const label=node.querySelector<HTMLElement>('.crumb-text, .task-title');
  const labelStyle=label&&options.morphTitleId&&key===`crumb:${options.morphTitleId}`?getComputedStyle(label):null;
  const titleStyle=labelStyle?{
   fontFamily:labelStyle.fontFamily,fontSize:labelStyle.fontSize,fontWeight:labelStyle.fontWeight,
   lineHeight:labelStyle.lineHeight,color:labelStyle.color,
  }:null;
  result.set(key,{isTaskCard:!!node.dataset.motionId,panel:panel?{clone:visualClone(panel),rect:panel.getBoundingClientRect()}:null,node,rect,clone,content:content?visualClone(content):null,contentRect:content?.getBoundingClientRect()||null,labelRect:label?.getBoundingClientRect()||null,titleStyle,contentKey:node.dataset.contentKey,ink:getComputedStyle(node).getPropertyValue('--card-ink')||getComputedStyle(node).color,surface:surface&&style?{rect:surface.getBoundingClientRect(),background:surface.classList.contains('stone-surface')?style.color:style.backgroundColor,border:style.borderColor,radius:style.borderRadius,shadow:style.boxShadow,outline:surfaceOutline(surface,surface.getBoundingClientRect(),style)}:null});
 }
 return result;
}

function selectedPill(root:HTMLElement){
 const node=root.querySelector<HTMLElement>('.floating-navigation .period-tab-indicator, .floating-navigation .crumb.current .crumb-surface');
 if(!node)return null;
 const rect=node.getBoundingClientRect();
 return rect.width&&rect.height?{node,rect}:null;
}

/** Match surfaces in place. The page itself never fades, slides or remounts. */
export function startSharedNavigation(root:HTMLElement,update:()=>void,options:MatchOptions={}):SharedNavigation{
 if(reducedMotion()||typeof root.animate!=='function'){options.cancelPrevious?.();update();return {finished:Promise.resolve(),cancel(){}}}
 const before=snapshot(root,options);
 const previousPill=options.mode!=='action'&&!options.morphTitleId?selectedPill(root):null;
 options.cancelPrevious?.();
 // Stop only animations on matched nodes, not unrelated loading indicators.
 before.forEach(item=>item.node.getAnimations().forEach(a=>a.cancel()));
 root.setAttribute('data-action-morph','');
 let after:Map<string,Snapshot>;
 try{update();after=snapshot(root,options)}finally{root.removeAttribute('data-action-morph')}
 const animations:Animation[]=[],ghosts:HTMLElement[]=[],flights:SharedNavigation[]=[];
 const layer=document.createElement('div');layer.className='navigation-ghost-layer';layer.setAttribute('aria-hidden','true');layer.inert=true;document.body.appendChild(layer);
 let cleaned=false;let frame:number|undefined;let timer:ReturnType<typeof setTimeout>|undefined;let resolveFinished:()=>void=()=>{};
 let progress:ReturnType<typeof interactiveProgress>|undefined;
 const finished=new Promise<void>(resolve=>{resolveFinished=resolve});
 const clean=()=>{if(cleaned)return;cleaned=true;progress?.cancel();clearTimeout(timer);if(frame!==undefined)cancelAnimationFrame(frame);flights.forEach(flight=>flight.cancel());animations.forEach(a=>a.cancel());ghosts.forEach(node=>node.remove());layer.remove();window.removeEventListener('resize',clean);resolveFinished()};
 const play=(node:HTMLElement,frames:Keyframe[],duration=options.duration||(options.morphTitleId?cardFlightDuration:matchDuration))=>{
  const easing=options.interactive?'linear':options.morphTitleId?cardFlightEasing():matchEase;
  const a=node.animate(frames,{duration,easing,fill:'both'});animations.push(a);
 };
 try{
  let cardDestination:HTMLElement|null=null;
  for(const [key,next] of after){
   const old=before.get(key);
   if(!old){play(next.node,[{opacity:0,transform:'translateY(6px)',offset:0},{opacity:0,offset:.18},{opacity:1,transform:'none',offset:1}]);continue}
   const label=next.node.querySelector<HTMLElement>('.crumb-text, .task-title');
   if(old.surface&&next.surface&&old.labelRect&&next.labelRect&&old.titleStyle&&next.titleStyle&&label&&
      old.isTaskCard!==next.isTaskCard){
    cardDestination=next.node;
    flights.push(startCardFlight(old,next,layer,'direct',options.interactive?animations:undefined));
    continue;
   }
   const origin=options.taskOrigin&&key===`task:${options.taskOrigin.id}`?options.taskOrigin.rect:null;
   const dx=(origin??old.rect).left-next.rect.left,dy=(origin??old.rect).top-next.rect.top;
   if(Math.abs(dx)>.5||Math.abs(dy)>.5)play(next.node,[{transform:`translate(${dx}px,${dy}px)`},{transform:'none'}]);
   if(label&&old.labelRect&&next.labelRect){
    const x=old.labelRect.right-next.labelRect.right-(old.rect.left-next.rect.left),y=old.labelRect.top-next.labelRect.top-(old.rect.top-next.rect.top);
    if(Math.abs(x)>.5||Math.abs(y)>.5)play(label,[{transform:`translate(${x}px,${y}px)`},{transform:'none'}]);
   }
   // Only the painted surface resizes, so text never stretches and grid layout
   // cannot fight the position animation of the other cards.
   if(old.panel&&!next.panel){
    const ghost=old.panel.clone;ghost.classList.add('navigation-old-content');ghost.setAttribute('aria-hidden','true');ghost.inert=true;
    Object.assign(ghost.style,{position:'absolute',width:`${old.panel.rect.width}px`,height:`${old.panel.rect.height}px`,left:`${old.panel.rect.left-old.rect.left}px`,top:`${old.panel.rect.top-old.rect.top}px`});
    next.node.appendChild(ghost);ghosts.push(ghost);play(ghost,[{opacity:1},{opacity:0,transform:'translateY(-3px)'}],150);
   }
   const surface=next.node.querySelector<HTMLElement>('.card-surface, .crumb-surface');
   if(surface&&old.surface&&next.surface&&(Math.abs(old.surface.rect.width-next.surface.rect.width)>.5||Math.abs(old.surface.rect.height-next.surface.rect.height)>.5||old.surface.background!==next.surface.background||old.surface.border!==next.surface.border)){
    const material=surface.classList.contains('stone-surface');
    play(surface,[{width:`${old.surface.rect.width}px`,height:`${old.surface.rect.height}px`,...(material?{color:old.surface.background}:{backgroundColor:old.surface.background,borderColor:old.surface.border})},{width:`${next.surface.rect.width}px`,height:`${next.surface.rect.height}px`,...(material?{color:next.surface.background}:{backgroundColor:next.surface.background,borderColor:next.surface.border})}]);
   }
   if(old.contentKey!==next.contentKey&&!(options.morphTitleId&&(old.node.dataset.motionId===options.morphTitleId||next.node.dataset.motionId===options.morphTitleId))){
    const selector=options.contentSelector===undefined?'.task-main, .edit-form':options.contentSelector;
    const content=selector?next.node.querySelector<HTMLElement>(selector):null;
    if(old.content){
     const ghost=old.content;ghost.classList.add('navigation-old-content');ghost.setAttribute('aria-hidden','true');ghost.inert=true;
     Object.assign(ghost.style,{width:`${old.contentRect?.width||old.rect.width}px`,left:`${(old.contentRect?.left??old.rect.left)-old.rect.left}px`,top:`${(old.contentRect?.top??old.rect.top)-old.rect.top}px`});ghost.style.setProperty('--card-ink',old.ink);
     next.node.appendChild(ghost);ghosts.push(ghost);
     play(ghost,[{opacity:1,transform:'none'},{opacity:0,transform:'translateY(-3px)'}],options.mode==='action'?140:200);
    }
    if(content)play(content,[{opacity:0,transform:'translateY(3px)',offset:0},{opacity:0,offset:.3},{opacity:1,transform:'none',offset:1}]);
   }
  }
  const nextPill=previousPill?selectedPill(root):null;
  if(previousPill&&nextPill&&!cardDestination?.contains(nextPill.node)){
   const from=previousPill.rect,to=nextPill.rect;
   const x=from.left-to.left,y=from.top-to.top;
   if(Math.abs(x)>.5||Math.abs(y)>.5||Math.abs(from.width-to.width)>.5){
    play(nextPill.node,[
     {transformOrigin:'left center',transform:`translate(${x}px,${y}px) scaleX(${from.width/to.width})`},
     {transformOrigin:'left center',transform:'none'},
    ],240);
   }
  }
  for(const [key,old] of before){
   if(after.has(key))continue;
   const ghost=old.clone;
   Object.assign(ghost.style,{position:'absolute',margin:'0',left:`${old.rect.left}px`,top:`${old.rect.top}px`,width:`${old.rect.width}px`,height:`${old.rect.height}px`});
   layer.appendChild(ghost);
   play(ghost,[{opacity:1,transform:'none'},{opacity:0,transform:'translateY(-7px)'}],180);
  }
  if(options.interactive){
   progress=interactiveProgress(animations);
   return {finished,cancel:clean,seek:value=>progress?.seek(value),settle:commit=>progress?.settle(commit)??Promise.resolve(),hasFlight:flights.length>0};
  }
  // Begin every part of the match on the same document frame.
  animations.forEach(animation=>animation.pause());
  frame=requestAnimationFrame(()=>{
   if(cleaned)return;
   const startTime=document.timeline?.currentTime;
   animations.forEach(animation=>{animation.currentTime=0;animation.play();if(typeof startTime==='number')animation.startTime=startTime});
  });
  window.addEventListener('resize',clean,{once:true});
  timer=setTimeout(clean,Math.max(options.duration||matchDuration,options.morphTitleId?cardFlightDuration:320)+160);
  void Promise.allSettled([...animations.map(a=>a.finished),...flights.map(flight=>flight.finished)]).then(clean);
  return {finished,cancel:clean};
 }catch{clean();return {finished:Promise.resolve(),cancel:clean}}
}
