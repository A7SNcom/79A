'use client';
import StoneSurface from './stone-surface';

import {useEffect,useState} from 'react';
import {ChevronLeft,LoaderCircle} from 'lucide-react';
import JournalDate from './journal-date';
import {journalText} from '../lib/journal-text';

type Preview = {date:string, text:string};
type ArchivePage = {entries:{date:string, preview:string}[], nextBefore:string|null};

export default function JournalArchive({today,onOpen}:{today:string,onOpen:(date:string)=>void}){
 const [entries,setEntries]=useState<Preview[]>([]);
 const [cursor,setCursor]=useState(today);
 const [nextBefore,setNextBefore]=useState<string|null>(null);
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState(false);
 const [attempt,setAttempt]=useState(0);

 useEffect(()=>{
  const controller=new AbortController();
  fetch(`/api/journals?before=${cursor}`,{cache:'no-store',signal:controller.signal})
   .then(async response=>{
    if(!response.ok)throw Error();
    const page=await response.json() as ArchivePage;
    if(controller.signal.aborted)return;
    const previews=page.entries.map(({date,preview})=>{
     const text=journalText(preview).replace(/\s+/g,' ').trim();
     return {date,text:text.slice(0,240)};
    });
    if(previews.length===0&&page.nextBefore){
     setCursor(page.nextBefore);
     return;
    }
    setEntries(previous=>[...previous,...previews]);
    setNextBefore(page.nextBefore);
    setLoading(false);
   })
   .catch(()=>{
    if(controller.signal.aborted)return;
    setError(true);
    setLoading(false);
   });
  return()=>controller.abort();
 },[cursor,attempt]);

 return <section className="journal-archive" aria-label="اليوميات السابقة">
  <div className="cards">
   {entries.map(({date,text})=><article key={date} className="task-card journal-archive-card">
    <StoneSurface id={`journal:${date}`}/>
    <button type="button" className="journal-heading" onClick={()=>onOpen(date)}>
     <span className="journal-heading-copy"><JournalDate date={date}/><span className="journal-preview" dir="auto">{text}</span></span>
     <ChevronLeft className="journal-chevron" size={17} aria-hidden="true"/>
    </button>
   </article>)}
  </div>
  {loading&&<div className="journal-archive-loading" role="status" aria-label="جارٍ التحميل"><LoaderCircle size={17} className="saving-spinner" aria-hidden="true"/></div>}
  {error&&<button type="button" className="load-more" onClick={()=>{setError(false);setLoading(true);setAttempt(value=>value+1)}}>إعادة المحاولة</button>}
  {!loading&&!error&&!entries.length&&<p className="today-empty">لا توجد يوميات سابقة</p>}
  {!loading&&!error&&nextBefore&&<button type="button" className="load-more" onClick={()=>{setLoading(true);setCursor(nextBefore)}}>المزيد</button>}
 </section>;
}
