'use client';
import StoneSurface from './stone-surface';
import {useEffect,useMemo,useState} from 'react';
import {Check} from 'lucide-react';
import JournalDate from './journal-date';
import {recurrenceDates,saudiDate,type RecurrenceKind} from '../lib/recurrence';
type Period={kind:RecurrenceKind,started:number,ended:string|null,checks:{date:string,done:number}[]};
type History={periods:Period[]};
function HistoryPeriod({taskId,period,today,showLabel}:{taskId:string,period:Period,today:string,showLabel:boolean}){
 const rows=useMemo(()=>recurrenceDates(period.kind,saudiDate(period.started),today).filter(row=>!period.ended||row.date<=period.ended),[period,today]);
 const checked=useMemo(()=>new Set(period.checks.filter(c=>c.done).map(c=>c.date)),[period]);
 return <section>{showLabel&&<h3 className="recurrence-period-label">{period.kind==='daily'?'السجل اليومي':'السجل الأسبوعي'}{period.ended?' السابق':''}</h3>}<div className="cards recurrence-history" role="list" aria-label={period.kind==='daily'?'سجل اليومية':'سجل الأسبوعية'}>{rows.map(({date,key})=><div role="listitem" key={date} className="recurrence-row" aria-label={checked.has(key)?'مكتملة':'غير مكتملة'}><StoneSurface id={`recurrence:${taskId}:${period.started}:${key}`}/><span className={`check ${checked.has(key)?'checked':''}`} aria-hidden="true">{checked.has(key)&&<Check size={15} strokeWidth={2.5}/>}</span><JournalDate date={date}/></div>)}</div></section>
}
export default function RecurrenceHistory({taskId,today}:{taskId:string,today:string}){
 const [history,setHistory]=useState<History|null>(null),[failed,setFailed]=useState(false);
 useEffect(()=>{let active=true;async function load(){try{const response=await fetch(`/api/recurrence?taskId=${encodeURIComponent(taskId)}`,{cache:'no-store'});if(!response.ok)throw Error();const next=await response.json() as History;if(active){setHistory(previous=>JSON.stringify(previous)===JSON.stringify(next)?previous:next);setFailed(false)}}catch{if(active)setFailed(true)}}void load();const timer=window.setInterval(()=>{if(document.visibilityState==='visible')void load()},5000);return()=>{active=false;clearInterval(timer)}},[taskId]);
 if(!history)return failed?<p className="details-error" role="status">تعذر عرض التواريخ</p>:null;
 return <>{history.periods.map((period,index)=><HistoryPeriod key={`${period.started}:${index}`} taskId={taskId} period={period} today={today} showLabel={history.periods.length>1}/>)}</>;
}
