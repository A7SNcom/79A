'use client';

import {useEffect, useState} from 'react';
import {ArchiveRestore, ChevronDown, ChevronLeft, FileText, Link2, Trash2, X} from 'lucide-react';
import StoneSurface from './stone-surface';
import {readableText,taskColors} from '../lib/task-options';

type ArchivedTask={id:string;title:string;deletedAt:number;color:string|null;done:number;isNote:number;startDate:string|null;dueDate:string|null};
type Attachment={id:string;kind:'file'|'link';name:string;url:string|null};
type Details={description:string;attachments:Attachment[]};

function ArchivedViewer({root,onClose}:{root:ArchivedTask;onClose:()=>void}){
 const [path,setPath]=useState<ArchivedTask[]>([root]);
 const [children,setChildren]=useState<ArchivedTask[]>([]);
 const [details,setDetails]=useState<Details|null>(null);
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState(false);
 const current=path[path.length-1];
 useEffect(()=>{
  let cancelled=false;
  async function load(){
   setLoading(true);setError(false);setChildren([]);setDetails(null);
   try{
    const [tasksResponse,detailsResponse]=await Promise.all([
     fetch(`/api/tasks/deleted?parentId=${encodeURIComponent(current.id)}`,{cache:'no-store'}),
     fetch(`/api/details?taskId=${encodeURIComponent(current.id)}`,{cache:'no-store'}),
    ]);
    if(!tasksResponse.ok||!detailsResponse.ok)throw Error();
    const tasks=await tasksResponse.json() as {items:ArchivedTask[]};
    const data=await detailsResponse.json() as Details;
    if(!cancelled){setChildren(tasks.items);setDetails(data)}
   }catch{if(!cancelled)setError(true)}finally{if(!cancelled)setLoading(false)}
  }
  void load();return()=>{cancelled=true};
 },[current.id]);
 return <div className="overlay archived-view-overlay" onClick={onClose}>
  <div className="dialog archived-view" role="dialog" aria-modal="true" aria-labelledby="archived-view-title" onClick={event=>event.stopPropagation()}>
   <button className="dialog-close icon-button" aria-label="إغلاق" onClick={onClose}><X size={19}/></button>
   <nav className="archived-view-path" aria-label="مسار المهام المؤرشفة">{path.map((task,index)=><span key={task.id}>{index>0&&<ChevronLeft size={14} aria-hidden="true"/>}<button type="button" className="crumb" aria-current={index===path.length-1?'page':undefined} onClick={()=>setPath(path.slice(0,index+1))}>{task.title}</button></span>)}</nav>
   <h2 id="archived-view-title">{current.title}</h2>
   {!current.isNote&&<p className="archived-view-meta">{current.done?'مكتملة':'غير مكتملة'}</p>}
   {(current.startDate||current.dueDate)&&<p className="archived-view-meta">{current.startDate&&`البداية: ${current.startDate}`}{current.startDate&&current.dueDate?' · ':''}{current.dueDate&&`النهاية: ${current.dueDate}`}</p>}
   {loading&&<p role="status">جارٍ التحميل</p>}
   {error&&<p role="alert">تعذر تحميل محتوى المهمة. أغلق النافذة وحاول مجددًا.</p>}
   {details?.description&&<div className="archived-view-description">{details.description}</div>}
   {!!details?.attachments.length&&<div className="archived-view-attachments">{details.attachments.map(item=>item.kind==='link'?<a key={item.id} href={item.url||undefined} target="_blank" rel="noopener noreferrer"><Link2 size={17}/><span dir="auto">{item.name}</span></a>:<a key={item.id} href={`/api/vault/attachments/${encodeURIComponent(item.id)}`} download={item.name}><FileText size={17}/><span dir="auto">{item.name}</span></a>)}</div>}
   {!!children.length&&<div className="cards archived-view-children">{children.map(task=><button key={task.id} type="button" className="task-card archived-child" onClick={()=>setPath(previous=>[...previous,task])}><StoneSurface id={task.id}/><span className="task-title">{task.title}</span><ChevronLeft size={18} aria-hidden="true"/></button>)}</div>}
  </div>
 </div>;
}

export default function DeletedTasks({revision,parentId,onChange}:{revision:number;parentId:string|null;onChange:()=>void}){
 const [items,setItems]=useState<ArchivedTask[]>([]);
 const [open,setOpen]=useState(false);
 const [loading,setLoading]=useState(false);
 const [error,setError]=useState(false);
 const [busy,setBusy]=useState(false);
 const [deleting,setDeleting]=useState<ArchivedTask|null>(null);
 const [viewing,setViewing]=useState<ArchivedTask|null>(null);
 async function load(){
  setLoading(true);setError(false);
  try{
   const params=new URLSearchParams();if(parentId)params.set('parentId',parentId);
   const response=await fetch(`/api/tasks/deleted?${params}`,{cache:'no-store'});
   if(!response.ok)throw Error();
   const data=await response.json() as {items:ArchivedTask[]};setItems(data.items);
  }catch{setError(true)}finally{setLoading(false)}
 }
 useEffect(()=>{if(open)void load()},[open,revision,parentId]);
 async function change(task:ArchivedTask,action:'restore'|'delete'){
  if(busy)return;setBusy(true);setError(false);
  try{
   const response=await fetch('/api/tasks',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,id:task.id})});
   if(!response.ok)throw Error();
   setDeleting(null);setItems(previous=>previous.filter(item=>item.id!==task.id));onChange();
  }catch{setError(true)}finally{setBusy(false)}
 }
 return <section className="completed archived-tasks">
  <button type="button" className="completed-heading" aria-expanded={open} onClick={()=>setOpen(!open)}><span>المؤرشفة</span><ChevronDown size={18} className={open?'':'collapsed'}/></button>
  {open&&<div className="cards">{items.map(task=>{const color=taskColors.find(option=>option.id===task.color);const style=color?{'--task-bg-light':color.background,'--task-bg-dark':color.dark,'--task-border-light':color.border,'--task-border-dark':color.darkBorder,'--task-fg-light':readableText(color.background),'--task-fg-dark':readableText(color.dark)} as React.CSSProperties:undefined;return <article key={task.id} style={style} className={`task-card archived-card ${color?'is-colored':''}`}><StoneSurface id={task.id}/><div className="card-top"><button type="button" className="task-title" onClick={()=>setViewing(task)}>{task.title}</button><div className="archived-actions"><button type="button" className="icon-button" aria-label={`استعادة ${task.title}`} title="استعادة" disabled={busy} onClick={()=>void change(task,'restore')}><ArchiveRestore size={18}/></button><button type="button" className="icon-button" aria-label={`حذف ${task.title}`} title="حذف" disabled={busy} onClick={()=>setDeleting(task)}><Trash2 size={18}/></button></div></div></article>})}</div>}
  {open&&loading&&<p role="status">جارٍ التحميل</p>}
  {open&&error&&<button type="button" className="load-more" onClick={()=>void load()}>تعذر إتمام العملية، حاول مجددًا</button>}
  {open&&!loading&&!error&&!items.length&&<p className="history-empty">لا توجد مهام مؤرشفة</p>}
  {viewing&&<ArchivedViewer root={viewing} onClose={()=>setViewing(null)}/>}
  {deleting&&<div className="overlay" onClick={()=>setDeleting(null)}><div className="dialog" role="dialog" aria-modal="true" aria-labelledby="archive-delete-title" onClick={e=>e.stopPropagation()}><button className="dialog-close icon-button" aria-label="إغلاق" onClick={()=>setDeleting(null)}><X size={19}/></button><div className="dialog-icon"><Trash2 size={21}/></div><h2 id="archive-delete-title">حذف المهمة نهائيًا؟</h2><p>ستُحذف «{deleting.title}» وخطواتها ومرفقاتها.</p><div className="dialog-actions"><button className="cancel" onClick={()=>setDeleting(null)}>إلغاء</button><button className="delete" disabled={busy} onClick={()=>void change(deleting,'delete')}>حذف نهائي</button></div></div></div>}
 </section>;
}
