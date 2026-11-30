'use client';
import StoneSurface from './stone-surface';

import {Archive,ChevronLeft,NotebookPen} from 'lucide-react';
import JournalDate from './journal-date';

export default function DailyJournal({date,onOpen,onArchive}:{date:string,onOpen:()=>void,onArchive:()=>void}){
 return <article className="task-card journal-card" data-shared-key="journal:today" data-content-key="journal-card">
  <StoneSurface id={`journal:${date}`}/>
  <button type="button" className="journal-heading" onClick={onOpen}>
   <span className="journal-icon"><NotebookPen size={18} aria-hidden="true"/></span>
   <span className="journal-heading-copy"><strong>يومية</strong><JournalDate date={date}/></span>
   <ChevronLeft className="journal-chevron" size={17} aria-hidden="true"/>
  </button>
  <button type="button" className="icon-button journal-archive-toggle" aria-label="اليوميات السابقة" title="اليوميات السابقة" onClick={onArchive}>
   <Archive size={19} aria-hidden="true"/>
  </button>
 </article>;
}
