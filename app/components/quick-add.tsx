'use client';
import {useEffect, useId, useRef, useState, type PointerEvent} from 'react';
import {Check, FileText, LoaderCircle, Plus} from 'lucide-react';

export type AddKind='task'|'done'|'note';
type Option=Exclude<AddKind,'task'>;
const options=[{id:'done',label:'مهمة مكتملة',Icon:Check},{id:'note',label:'ملاحظة',Icon:FileText}] as const;
const holdDuration=350;
type Hold={id:number,x:number,y:number,timer:number,open:boolean,moved:boolean};

export default function QuickAdd({disabled,saving,onAdd}:{disabled:boolean,saving:boolean,onAdd:(kind:AddKind)=>void}){
 const [mode,setMode]=useState<'hold'|'keyboard'|null>(null);
 const [highlight,setHighlight]=useState<Option|null>(null);
 const [selected,setSelected]=useState<Option|null>(null);
 const [compact,setCompact]=useState(false);
 const hold=useRef<Hold|null>(null);
 const feedback=useRef<number>(0);
 const suppressClick=useRef(false);
 const group=useRef<HTMLDivElement>(null);
 const plus=useRef<HTMLButtonElement>(null);
 const targets=useRef<Partial<Record<Option,HTMLButtonElement>>>({});
 const menuId=useId();


 function clearHold(){
  if(hold.current)window.clearTimeout(hold.current.timer);
  hold.current=null;
 }
 function close(){
  for(const option of Object.values(targets.current))option?.style.removeProperty('--proximity');
  clearHold();
  setHighlight(null);
  setMode(null);
 }
 useEffect(()=>{
  if(disabled){close()}
 },[disabled]);
 useEffect(()=>()=>{
  clearHold();
  window.clearTimeout(feedback.current);
 },[]);
 useEffect(()=>{
  if(mode==='keyboard')targets.current.done?.focus();
 },[mode]);

 function setLayout(){
  const top=plus.current?.getBoundingClientRect().top??0;
  setCompact(top-(window.visualViewport?.offsetTop??0)<195);
 }
 function begin(event:PointerEvent<HTMLButtonElement>){
  if(!event.isPrimary||event.button!==0||disabled)return;
  event.preventDefault();
  suppressClick.current=true;
  close();
  setSelected(null);
  setLayout();
  const button=event.currentTarget;
  button.setPointerCapture(event.pointerId);
  const gesture:Hold={id:event.pointerId,x:event.clientX,y:event.clientY,timer:0,open:false,moved:false};
  hold.current=gesture;
  gesture.timer=window.setTimeout(()=>{
   if(hold.current!==gesture||gesture.moved)return;
   gesture.open=true;
   setMode('hold');
  },holdDuration);
 }
 function contains(element:HTMLElement|undefined,x:number,y:number,slop=0){
  const rect=element?.getBoundingClientRect();
  return !!rect&&x>=rect.left-slop&&x<=rect.right+slop&&y>=rect.top-slop&&y<=rect.bottom+slop;
 }
 function targetAt(x:number,y:number){
  const origin=plus.current?.getBoundingClientRect();
  if(!origin||Math.abs(x-(origin.left+origin.width/2))>48)return null;
  // Keep the preview above the fingertip while the finger selects a vertical lane.
  const distance=origin.top+origin.height/2-y;
  if(distance<(compact?20:28))return null;
  if(distance>(compact?160:250))return null;
  return distance>(compact?65:102)?'note':'done';
 }
 function move(event:PointerEvent<HTMLButtonElement>){
  const gesture=hold.current;
  if(!gesture||gesture.id!==event.pointerId)return;
  if(gesture.open){
   setHighlight(targetAt(event.clientX,event.clientY));
   const origin=plus.current?.getBoundingClientRect();
   if(origin){
    const centerX=origin.left+origin.width/2,centerY=origin.top+origin.height/2;
    for(const {id} of options){
     const offset=id==='done'?(compact?64:100):(compact?128:174);
     const distance=Math.hypot(event.clientX-centerX,event.clientY-(centerY-offset));
     const proximity=Math.max(0,1-distance/100);
     targets.current[id]?.style.setProperty('--proximity',String(proximity*proximity*(3-2*proximity)));
    }
   }
  }else if(Math.hypot(event.clientX-gesture.x,event.clientY-gesture.y)>12){
   gesture.moved=true;
   window.clearTimeout(gesture.timer);
  }
 }
 function choose(option:Option){
  close();
  setSelected(option);
  window.clearTimeout(feedback.current);
  feedback.current=window.setTimeout(()=>setSelected(null),460);
  onAdd(option);
 }
 function release(event:PointerEvent<HTMLButtonElement>){
  const gesture=hold.current;
  if(!gesture||gesture.id!==event.pointerId)return;
  const {clientX:x,clientY:y}=event;
  const option=gesture.open?targetAt(x,y):null;
  close();
  if(option)choose(option);
  else if(!gesture.open&&!gesture.moved&&contains(event.currentTarget,x,y))onAdd('task');
 }
 function openWithKeyboard(){
  if(disabled)return;
  setLayout();
  setSelected(null);
  setMode('keyboard');
 }

 return <div ref={group} className="quick-add" data-open={mode!==null} data-compact={compact} data-selected={selected??undefined} onBlur={event=>{
  if(mode==='keyboard'&&!group.current?.contains(event.relatedTarget))close();
 }} onKeyDown={event=>{
  if(event.key==='Escape'&&mode){event.preventDefault();close();plus.current?.focus()}
  if(mode==='keyboard'&&['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(event.key)){
   event.preventDefault();
   (event.target===targets.current.done?targets.current.note:targets.current.done)?.focus();
  }
 }}>
  <button ref={plus} className="add-button" type="submit" disabled={disabled} aria-label="إضافة" aria-expanded={mode!==null} aria-controls={menuId} aria-keyshortcuts="ArrowUp"  onPointerDown={begin} onPointerMove={move} onPointerUp={release} onPointerCancel={close} onLostPointerCapture={()=>{if(hold.current)close()}} onClick={event=>{
   if(suppressClick.current&&event.detail>0){event.preventDefault();suppressClick.current=false}
  }} onContextMenu={event=>event.preventDefault()} onKeyDown={event=>{
   if(event.key==='ArrowUp'&&!mode){event.preventDefault();openWithKeyboard()}
  }}>{saving?<LoaderCircle size={21} className="saving-spinner"/>:<Plus size={22}/>}</button>
  <div id={menuId} className="quick-add-options" role="group" aria-label="خيارات الإضافة" aria-hidden={mode!=='keyboard'} inert={mode!=='keyboard'}>
   {options.map(({id,label,Icon})=><button key={id} ref={node=>{if(node)targets.current[id]=node}} type="button" className="quick-add-option" aria-label={label} data-kind={id} data-highlight={highlight===id} onClick={()=>choose(id)}>
    <span className="quick-add-option-icon"><Icon size={23} strokeWidth={2.25} aria-hidden="true"/></span><span className="quick-add-option-label">{label}</span>
   </button>)}
  </div>
 </div>;
}
