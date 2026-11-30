'use client';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import useEmblaCarousel from 'embla-carousel-react';
import {MotionPresence} from './motion';
import {CalendarDays,ChevronLeft,ChevronRight,ChevronsLeft,ChevronsRight,Eraser,X} from 'lucide-react';
import JournalDate from './journal-date';
import {dateFromLocal,dateLabel} from '../lib/task-options';
import type {RepeatMode} from '../lib/view-tasks';
type Props={startDate:string|null,dueDate:string|null,isDaily:boolean,isWeekly:boolean,busy:boolean,onClose:()=>void,onSave:(start:string|null,end:string|null,repeat:RepeatMode)=>void};
const names=['الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت'],short=['ح','ن','ث','ر','خ','ج','س'];
function monthAt(year:number,month:number,offset:number){const total=year*12+month+offset;return {year:Math.floor(total/12),month:((total%12)+12)%12}}
function monthDays(year:number,month:number){const first=new Date(year,month,1).getDay(),last=new Date(year,month+1,0).getDate();return [...Array(first).fill(null),...Array.from({length:last},(_,i)=>i+1),...Array(42-first-last).fill(null)] as (number|null)[]}
export default function TaskDatePicker({startDate,dueDate,isDaily,isWeekly,busy,onClose,onSave}:Props){
 const [repeat,setRepeat]=useState<RepeatMode>(isDaily?'daily':isWeekly?'weekly':'none');
 const recurring=repeat!=='none';
 const [start,setStart]=useState(startDate||(!dueDate?dateFromLocal(new Date()):null)),[end,setEnd]=useState(dueDate),[active,setActive]=useState<'start'|'end'>('end');
 const initial=(startDate||dueDate||dateFromLocal(new Date())).split('-').map(Number),[year,setYear]=useState(initial[0]),[month,setMonth]=useState(initial[1]-1),today=dateFromLocal(new Date());
 const [viewportRef,carousel]=useEmblaCarousel({direction:'rtl',startIndex:1,align:'start',watchDrag:!recurring});
 const resetting=useRef(false),invalid=!!(start&&end&&start>end);
 function shift(n:number){const next=monthAt(year,month,n);if(next.year>=1000&&next.year<=9999){setYear(next.year);setMonth(next.month)}else{carousel?.scrollTo(1,true);resetting.current=false}}
 useEffect(()=>{if(!carousel)return;const settled=()=>{if(resetting.current)return;const selected=carousel.selectedScrollSnap();if(selected!==1){resetting.current=true;shift(selected-1)}};carousel.on('settle',settled);return()=>{carousel.off('settle',settled)}},[carousel,year,month]);
 useLayoutEffect(()=>{if(carousel){carousel.scrollTo(1,true);resetting.current=false}},[carousel,year,month]);
 function setTab(tab:'start'|'end'){setActive(tab);const value=tab==='start'?start:end;if(value){const [y,m]=value.split('-').map(Number);setYear(y);setMonth(m-1)}}
 function duration(n:number){const base=(start||today).split('-').map(Number),d=new Date(base[0],base[1]-1,base[2]);d.setDate(d.getDate()+n);const v=dateFromLocal(d);setStart(start||today);setEnd(v);setYear(d.getFullYear());setMonth(d.getMonth());setActive('end')}
 function pick(value:string){if(active==='start'){setStart(value);if(!end)setActive('end')}else setEnd(value)}
 function moveMonth(n:-1|1){if(carousel){n<0?carousel.scrollPrev():carousel.scrollNext()}else shift(n)}
 return <div className="overlay" onClick={onClose}><div className="dialog date-dialog" role="dialog" aria-modal="true" aria-label="تواريخ المهمة" onClick={e=>e.stopPropagation()}>
 <div className="date-top"><span className="dialog-icon"><CalendarDays size={20}/></span><div className="repeat-group">{([['daily','يومية'],['weekly','أسبوعية']] as const).map(([mode,label])=><button key={mode} type="button" className="daily-toggle" aria-pressed={repeat===mode} onClick={()=>setRepeat(repeat===mode?'none':mode)}><span>{label}</span>{repeat===mode&&<span className="daily-dot" aria-hidden="true"/>}</button>)}</div><button type="button" className="icon-button date-close" onClick={onClose} aria-label="إغلاق"><X size={19}/></button></div>
 <fieldset className={`calendar-fields ${recurring?'is-disabled':''}`} disabled={recurring} aria-label="التقويم">
 <div className="date-tabs"><button type="button" className={active==='start'?'date-tab selected':'date-tab'} aria-pressed={active==='start'} onClick={()=>setTab('start')}><span>البداية</span><b>{start?<JournalDate date={start}/>:'—'}</b></button><button type="button" className={active==='end'?'date-tab selected':'date-tab'} aria-pressed={active==='end'} onClick={()=>setTab('end')}><span>النهاية</span><b>{end&&repeat!=='daily'?<JournalDate date={end}/>:'—'}</b></button></div>
 <div className="date-presets">{[1,3,7,14].map(n=><button key={n} type="button" className="date-preset" onClick={()=>duration(n)}>+{n} يوم</button>)}</div>
 <div className="calendar-nav"><div><button type="button" className="icon-button" onClick={()=>shift(-12)} aria-label="السنة السابقة"><ChevronsRight size={17}/></button><button type="button" className="icon-button" onClick={()=>moveMonth(-1)} aria-label="الشهر السابق"><ChevronRight size={19}/></button></div><strong dir="ltr">{String(month+1).padStart(2,'0')} / {year}</strong><div><button type="button" className="icon-button" onClick={()=>moveMonth(1)} aria-label="الشهر التالي"><ChevronLeft size={19}/></button><button type="button" className="icon-button" onClick={()=>shift(12)} aria-label="السنة التالية"><ChevronsLeft size={17}/></button></div></div>
 <div className="calendar-grid weekday-grid" aria-hidden="true">{short.map((d,i)=><span key={i}>{d}</span>)}</div>
 <div className="calendar-viewport" ref={viewportRef}><div className="calendar-track">{[-1,0,1].map(offset=>{const pane=monthAt(year,month,offset);return <div className="calendar-slide" key={offset} aria-hidden={offset!==0} inert={offset!==0}><div className="calendar-grid days-grid">{monthDays(pane.year,pane.month).map((day,i)=>{if(day===null)return <span key={`empty-${i}`}/>;const value=`${pane.year}-${String(pane.month+1).padStart(2,'0')}-${String(day).padStart(2,'0')}`,chosen=value===start||value===end,between=!!(start&&end&&value>start&&value<end);return <button key={value} type="button" className={`day ${chosen?'chosen':''} ${between?'between':''} ${value===today?'today':''}`} aria-label={`${names[i%7]} ${dateLabel(value)}`} aria-pressed={chosen} onClick={()=>pick(value)}>{day}</button>})}</div></div>})}</div></div>
 <MotionPresence collapse>{invalid&&<p className="date-error">النهاية قبل البداية</p>}</MotionPresence>
 </fieldset>
 <div className="date-footer"><div><button type="button" className="icon-button" disabled={recurring} onClick={()=>{const n=new Date();setYear(n.getFullYear());setMonth(n.getMonth())}} aria-label="الشهر الحالي" title="الشهر الحالي"><CalendarDays size={18}/></button><button type="button" className="icon-button" disabled={recurring||(active==='start'?!start:!end)} onClick={()=>active==='start'?setStart(null):setEnd(null)} aria-label="مسح التاريخ المحدد" title="مسح التاريخ"><Eraser size={18}/></button></div><button type="button" className="date-save" disabled={(!recurring&&invalid)||busy} onClick={()=>onSave(recurring?startDate:start,repeat==='daily'?null:recurring?dueDate:end,repeat)}>حفظ</button></div>
 </div></div>
}
