'use client';

import type {ReactNode} from 'react';
import {useCallback,useEffect,useRef,useState} from 'react';
import {ChevronDown,LoaderCircle,Save} from 'lucide-react';
import JournalDate from './journal-date';
import {journalText} from '../lib/journal-text';
import {normalizeDigits} from '../lib/digits';

const pendingSaves = new Map<string,Promise<void>>();
const failedDrafts = new Map<string,string>();

export default function JournalPage({date,editable,dailyTasks}:{date:string,editable:boolean,dailyTasks:{id:string,row:ReactNode}[]}){
 const [summary,setSummary]=useState<{completed:{id:string,title:string}[],created:string[]}>({completed:[],created:[]});
 const [value,setValue]=useState('');
 const [loaded,setLoaded]=useState(false);
 const [status,setStatus]=useState<'idle'|'saving'|'saved'|'error'>('idle');
 const [loadError,setLoadError]=useState(false);
 const [attempt,setAttempt]=useState(0);
 const draft=useRef('');
 const revision=useRef(0);
 const timer=useRef<ReturnType<typeof setTimeout>|null>(null);

 const save=useCallback(()=>{
  const text=draft.current;
  const version=revision.current;
  setStatus('saving');
  const write=(pendingSaves.get(date)??Promise.resolve()).then(async()=>{
   try{
    const response=await fetch('/api/journals',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({date,text})});
    if(!response.ok)throw Error();
    failedDrafts.delete(date);
    if(version===revision.current)setStatus('saved');
   }catch{
    failedDrafts.set(date,text);
    if(version===revision.current)setStatus('error');
   }
  });
  pendingSaves.set(date,write);
  void write.then(()=>{if(pendingSaves.get(date)===write)pendingSaves.delete(date)});
 },[date]);

 const flush=useCallback(()=>{
  if(!timer.current)return;
  clearTimeout(timer.current);
  timer.current=null;
  save();
 },[save]);

 useEffect(()=>{
  const controller=new AbortController();
  async function load(){
   try{
    await pendingSaves.get(date);
    if(controller.signal.aborted)return;
    const failedDraft=editable?failedDrafts.get(date):undefined;
    if(failedDraft!==undefined){
     draft.current=failedDraft;
     setValue(failedDraft);
     setLoaded(true);
     setStatus('error');
     return;
    }
    const response=await fetch(`/api/journals?date=${date}`,{cache:'no-store',signal:controller.signal});
    if(!response.ok)throw Error();
    const data=await response.json() as {content:string,updatedAt:number|null,summary:{completed:{id:string,title:string}[],created:string[]}};
    if(controller.signal.aborted)return;
    setSummary(data.summary);
    draft.current=journalText(data.content);
    setValue(draft.current);
    setLoaded(true);
    if(data.updatedAt)setStatus('saved');
   }catch{if(!controller.signal.aborted)setLoadError(true)}
  }
  void load();
  return()=>{controller.abort();flush()};
 },[date,editable,attempt,flush]);

 useEffect(()=>{
  if(!editable)return;
  const controller=new AbortController();
  const timer=window.setInterval(async()=>{
   if(document.visibilityState!=='visible')return;
   try{
    const response=await fetch(`/api/journals?date=${date}`,{cache:'no-store',signal:controller.signal});
    if(response.ok){
     const data=await response.json() as {summary:{completed:{id:string,title:string}[],created:string[]}};
     if(!controller.signal.aborted)setSummary(data.summary);
    }
   }catch{}
  },3000);
  return()=>{window.clearInterval(timer);controller.abort()};
 },[date,editable]);

 function change(next:string){
  draft.current=normalizeDigits(next);
  setValue(draft.current);
  revision.current++;
  setStatus('idle');
  if(timer.current)clearTimeout(timer.current);
  timer.current=setTimeout(flush,650);
 }

 return <section className="journal-page" aria-label="اليومية" data-shared-key="journal:today" data-content-key="journal-page">
  <header className="journal-page-meta">
   <JournalDate date={date}/>
   {editable&&<div className="journal-status" aria-live="polite">
    {status==='saving'&&<span aria-label="جارٍ الحفظ"><LoaderCircle size={16} className="saving-spinner" aria-hidden="true"/></span>}
    {status==='saved'&&<span aria-label="محفوظة"><Save size={16} aria-hidden="true"/></span>}
    {status==='error'&&<button type="button" className="load-more" onClick={save}>إعادة الحفظ</button>}
   </div>}
  </header>
  {loadError?<button type="button" className="load-more" onClick={()=>{setLoadError(false);setAttempt(count=>count+1)}}>إعادة المحاولة</button>:
   !loaded?<div className="journal-archive-loading" role="status" aria-label="جارٍ التحميل"><LoaderCircle size={17} className="saving-spinner" aria-hidden="true"/></div>:
   editable?<textarea className="journal-editor" aria-label="اكتب يوميتك" value={value} placeholder="اكتب يوميتك" onChange={event=>change(event.currentTarget.value)} onBlur={flush} maxLength={20000}/>:
   <div className="journal-reading">{value}</div>}
  {loaded&&<div className="journal-summary">
   <JournalList title="منجز" empty="لا توجد مهام منجزة" items={[
    ...summary.completed.filter(task=>!dailyTasks.some(daily=>daily.id===task.id)).map(task=>task.title),
    ...dailyTasks.map(task=>task.row),
   ]}/>
   <JournalList title="مهام جديدة" items={summary.created} empty="لا توجد مهام جديدة"/>
  </div>}
 </section>;
}

function JournalList({title,items,empty}:{title:string,items:ReactNode[],empty:string}){
 return <details><summary className="completed-heading">{title}<ChevronDown size={18}/></summary>{items.length?<ul>{items.map((item,index)=><li key={index}>{item}</li>)}</ul>:<p>{empty}</p>}</details>;
}
