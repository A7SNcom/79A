'use client';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync, createPortal } from 'react-dom';
import { keyboardInset as getKeyboardInset } from './lib/keyboard-inset';
import { MotionPresence, reducedMotion, easeOut, easeIn } from './components/motion';
import { startSharedNavigation, useCardSlots, type SharedNavigation } from './components/shared-navigation';
import { AutoHeight, SoftChange, ProgressValue } from './components/detail-motion';
import { patchTask, restorePatch, subtreeIds, withoutSubtree, restoreSubtree } from './lib/task-mutations';
import { normalizeDigits } from './lib/digits';
import { taskColors, dateLabel, readableText } from './lib/task-options';
import {VIEW_IDS,defaultViewPositions,weekBounds,type ViewKind,type ViewPositions} from './lib/view-order';
import {isInPeriod,monthBounds,nextPeriod,periodLabels,periods,type PeriodView,type RepeatMode} from './lib/view-tasks';
import StoneSurface from './components/stone-surface';
import {cloneVisualElement} from './lib/svg-clone';
import QuickAdd,{type AddKind} from './components/quick-add';
import TaskDatePicker from './components/task-date-picker';
import TaskDetails from './components/task-details';
import RecurrenceHistory from './components/recurrence-history';
import DailyJournal from './components/daily-journal';
import JournalArchive from './components/journal-archive';
import DeletedTasks from './components/deleted-tasks';
import JournalDate from './components/journal-date';
import JournalPage from './components/journal-page';
import {dailyProgress,saudiDate} from './lib/recurrence';
import {BackSwipeTracker} from './lib/touch-swipe';
import {DndContext, DragOverlay, MeasuringStrategy, useDndContext, TouchSensor, MouseSensor, KeyboardSensor, useSensor, useSensors, closestCenter, pointerWithin, useDroppable, type CollisionDetection, type DragEndEvent} from '@dnd-kit/core';
import {SortableContext, useSortable, rectSortingStrategy, sortableKeyboardCoordinates, arrayMove} from '@dnd-kit/sortable';
import {initializeEncryptedVault,installEncryptedRuntime,deactivateEncryptedRuntime} from './lib/encrypted-runtime';
import { Check, ChevronLeft, ChevronDown, Trash2, Archive, Pencil, X, House, Share2, History, Copy, CalendarDays, Palette, Flag, Link2, LogOut, FileText, ListChecks } from 'lucide-react';
const connectionPrompt=(origin:string)=>`@Plugin Creator
أنشئ لي إضافة خاصة باسم حصى تربطني بتطبيق المهام الخاص بي.
رابط خادم MCP: ${origin}/mcp
استخدم تسجيل الدخول والتفويض الآمن للحساب الحالي عبر OAuth إذا كان مدعومًا. لا تطلب مني نسخ كلمة مرور أو رمز وصول إلى المحادثة. حافظ على صلاحيات حسابي والمهام المشتركة معي. اختبر قراءة المهام ثم أخبرني بخطوات الاتصال، وإن تعذر الربط أو تعذر التحقق من فصل الحسابات فأخبرني بذلك بوضوح.`;
type Task={id:string,parentId:string|null,title:string,done:number,createdAt:number,startDate:string|null,dueDate:string|null,color:string|null,isDaily:number,isWeekly:number,isNote:number,repeatSince:number|null,dailyCompleted?:number|null,sortOrder:number|null,canShare?:number;repeatInterval?:'monthly'|number|null};
type DropIntent = 'before' | 'after' | 'nest';
function DragPreview({children}:{children:React.ReactNode}){
 const {collisions}=useDndContext();
 const nesting=collisions?.[0]?.data?.intent==='nest';
 return <div className="task-drag-preview" data-nesting={nesting||undefined} inert aria-hidden="true" dir="rtl">{children}</div>;
}
function SortableCard({task, group, children, disabled=false}: {
 task:Task; group:'active'|'completed'; children:React.ReactNode; disabled?:boolean;
}){
 const {attributes,listeners,setNodeRef,isDragging}=useSortable({
  id:task.id, disabled,
  data:{kind:'card',group,parentId:task.parentId,canNest:!task.isDaily&&!task.isWeekly&&!task.repeatInterval},
 });
 const {collisions}=useDndContext();
 const collision=collisions?.[0];
 const intent=collision?.id===task.id?collision.data?.intent:undefined;
 return <div ref={setNodeRef} className="sortable-card" data-drag-source={isDragging||undefined}
  data-drop-intent={intent} {...attributes} {...listeners}
  aria-label="اضغط مطولًا لتحريك المهمة" onContextMenu={e=>e.preventDefault()}>{children}{intent==='nest'&&<span className="nest-drop-label" aria-hidden="true">إفلات داخل المهمة</span>}</div>;
}
function MoveDropButton({id,parentId,children,className,onClick,label,sharedKey,current}:{id:string,parentId:string|null,children:React.ReactNode,className:string,onClick:()=>void,label:string,sharedKey?:string,current?:boolean}){const {setNodeRef,isOver}=useDroppable({id,data:{kind:'move',parentId}});return <button ref={setNodeRef} type="button" className={`${className} ${isOver?'drop-target-over':''}`} onClick={onClick} aria-label={label} data-shared-key={sharedKey} aria-current={current?'page':undefined} title={current?label:undefined}>{children}</button>}
const taskCollisionDetection:CollisionDetection=args=>{
 const source=args.active.data.current;
 const eligible=args.droppableContainers.filter(target=>target.id!==args.active.id);
 if(!args.pointerCoordinates){
  return closestCenter({...args,droppableContainers:args.droppableContainers.filter(target=>target.data.current?.group===source?.group)});
 }
 // Scroll during a touch drag can leave dnd-kit with stale target rectangles.
 // Measure the live elements so the drop follows their current screen position.
 const liveRects=new Map(args.droppableRects);
 for(const target of eligible){const node=target.node.current;if(node){const rect=node.getBoundingClientRect();liveRects.set(target.id,{top:rect.top,bottom:rect.bottom,left:rect.left,right:rect.right,width:rect.width,height:rect.height})}}
 const hit=pointerWithin({...args,droppableContainers:eligible,droppableRects:liveRects})[0];
 if(!hit)return [];
 const target=eligible.find(container=>container.id===hit.id)?.data.current;
 if(target?.kind==='move')return target.parentId!==source?.parentId?[hit]:[];
 const rect=liveRects.get(hit.id);
 if(!rect||target?.kind!=='card')return [];
 const {x,y}=args.pointerCoordinates;
 const left=(x-rect.left)/rect.width<.5;
 if(left)return target.canNest?[{...hit,data:{...hit.data,intent:'nest' satisfies DropIntent}}]:[];
 if(target.group!==source?.group)return [];
 const intent:DropIntent=y<rect.top+rect.height/2?'before':'after';
 const items=(source?.sortable?.items ?? []) as string[];
 if(items.indexOf(String(args.active.id))===items.indexOf(String(hit.id))+(intent==='before'?-1:1))return [];
 return [{...hit,data:{...hit.data,intent}}];
};
type Activity={id:string,taskId:string,actorName:string,action:string,taskTitle:string,beforeValue:string|null,afterValue:string|null,createdAt:number};
type HistoryState={taskId:string|null,items:Activity[],hasMore:boolean,loading:boolean,error:boolean};
type Progress={total:number,done:number};
function DailyCompletion({task,today}:{task:Task,today:string}){
 const completed=task.dailyCompleted??0;
 const {expected,percent}=dailyProgress(saudiDate(task.repeatSince??task.createdAt),today,completed);
 return <span className="daily-completion" title={`${completed} يوم منجز من ${expected} يوم مطلوب`}>{percent===null?'—':`${percent}%`}</span>;
}
function InvitationExpiry({expiresAt,onExpire}:{expiresAt:number,onExpire:()=>void}){
 const [remaining,setRemaining]=useState(()=>Math.max(0,expiresAt-Date.now())),notified=useRef(false);
 useEffect(()=>{const update=()=>setRemaining(Math.max(0,expiresAt-Date.now()));update();const timer=window.setInterval(update,1000);return()=>clearInterval(timer)},[expiresAt]);
 useEffect(()=>{if(!remaining&&!notified.current){notified.current=true;onExpire()}},[remaining,onExpire]);
 if(!remaining)return <p className="share-expiry expired">انتهت صلاحية الرابط</p>;
 const minutes=Math.floor(remaining/60_000),seconds=Math.ceil(remaining%60_000/1000);
 return <p className="share-expiry">صالح لمدة {minutes}:{String(seconds).padStart(2,'0')} دقيقة</p>;
}
type JournalScreen={kind:"archive"}|{kind:"today"|"entry",date:string};
export default function TaskApp({invitationToken,initialHistory=false,isAuthenticated=true}:{invitationToken?:string,initialHistory?:boolean,isAuthenticated?:boolean,accountLabel?:string}){
 const [customRepeat,setCustomRepeat]=useState(''),[customRepeatOpen,setCustomRepeatOpen]=useState(false);
 const [conversionNotice,setConversionNotice]=useState<{id:string,text:string}|null>(null);
 useEffect(()=>{if(!conversionNotice)return;const timer=window.setTimeout(()=>setConversionNotice(null),3000);return()=>window.clearTimeout(timer)},[conversionNotice]);
 const [tasks,setTasks]=useState<Task[]>([]),[path,setPath]=useState<string[]>([]),[draft,setDraft]=useState(''),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[creating,setCreating]=useState(false),[online,setOnline]=useState(true),[editing,setEditing]=useState<string|null>(null),[editText,setEditText]=useState(''),[deleting,setDeleting]=useState<Task|null>(null),[showDone,setShowDone]=useState(true);
 const [invitationPending,setInvitationPending]=useState(!!invitationToken),[nativeShare,setNativeShare]=useState(false),[guestReady,setGuestReady]=useState(false),[vaultError,setVaultError]=useState(false),[guestDataPending,setGuestDataPending]=useState(false);
 const [profile,setProfile]=useState<string|null|undefined>(undefined),[nameDraft,setNameDraft]=useState(''),[profileError,setProfileError]=useState(false),[share,setShare]=useState<{task:Task,url:string,expiresAt:number|null,loading:boolean,copied:boolean,confirmRevoke:boolean}|null>(null),[shareError,setShareError]=useState(''),[historyView,setHistoryView]=useState<HistoryState|null>(null),[inviteError,setInviteError]=useState(false);
 const sensors=useSensors(useSensor(TouchSensor,{activationConstraint:{delay:350,tolerance:8}}),useSensor(MouseSensor,{activationConstraint:{distance:6}}),useSensor(KeyboardSensor,{coordinateGetter:sortableKeyboardCoordinates}));
 const [draggedTask,setDraggedTask]=useState<Task|null>(null);
 const [moveNotice,setMoveNotice]=useState<{task:Task;destination:string;scene:string;index:number}|null>(null);
 const moveNoticeTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
 useEffect(()=>()=>{if(moveNoticeTimer.current)clearTimeout(moveNoticeTimer.current)},[]);
 const [historyOrigin,setHistoryOrigin]=useState<string|null>(null);
 const [view,setView]=useState<PeriodView|null>(null),[tabView,setTabView]=useState<PeriodView|null>(null),[viewPositions,setViewPositions]=useState<ViewPositions>(defaultViewPositions),[reorderBusy,setReorderBusy]=useState(false);
 const [journalScreen,setJournalScreen]=useState<JournalScreen|null>(null);
 const journalScreenRef=useRef<JournalScreen|null>(null);
 function navigateJournal(next:JournalScreen|null,returnHome=false){
  if(navBusy.current)return;
  const apply=()=>{flushSync(()=>{journalScreenRef.current=next;setJournalScreen(next);if(returnHome){setView(null);setTabView(null)}});window.scrollTo({top:0,behavior:'instant'})};
  const el=scene.current;
  if(!el){apply();return}
  navBusy.current=true;
  sharedNavigation.current=startSharedNavigation(el.closest<HTMLElement>('.app-shell')||el,apply,{contentSelector:'.journal-heading, .journal-page-meta',cancelPrevious:()=>actionMotion.current?.cancel()});
  void sharedNavigation.current.finished.finally(()=>{sharedNavigation.current=null;navBusy.current=false});
 }
 const [today,setToday]=useState(()=>saudiDate());
 useEffect(()=>{const update=()=>setToday(saudiDate());update();const timer=setInterval(update,60000);window.addEventListener('focus',update);return()=>{clearInterval(timer);window.removeEventListener('focus',update)}},[]);
 const [linkOpen,setLinkOpen]=useState(false),[connectionCopied,setConnectionCopied]=useState(false);
 const command=draft.trim();
 const [portalTarget,setPortalTarget]=useState<HTMLElement|null>(null);
 const [picker,setPicker]=useState<{type:'date'|'color'|'repeat',task:Task}|null>(null),[showCurrent,setShowCurrent]=useState(false),[dockHeight,setDockHeight]=useState(100),[keyboardInset,setKeyboardInset]=useState(0);
 const historyOpened=useRef(false); const joining=useRef(false); const pending=useRef(0); const input=useRef<HTMLTextAreaElement>(null); const dock=useRef<HTMLDivElement>(null); const navBusy=useRef(false); const scene=useRef<HTMLDivElement>(null); const sceneAnimation=useRef<Animation|null>(null); const sharedNavigation=useRef<SharedNavigation|null>(null); const mounted=useRef(true); const [navigating,setNavigating]=useState(false);
 const navigationSwipe=useRef(new BackSwipeTracker()); const dragActive=useRef(false);
 const periodAnimation=useRef<Animation|null>(null),adding=useRef(false);
 const [mutationVersion,setMutationVersion]=useState(0);
 const tasksValue=useRef<Task[]>([]),pathValue=useRef<string[]>([]),viewValue=useRef<PeriodView|null>(null),viewPositionsValue=useRef<ViewPositions>(defaultViewPositions);useLayoutEffect(()=>{tasksValue.current=tasks;pathValue.current=path;viewValue.current=view;viewPositionsValue.current=viewPositions},[tasks,path,view,viewPositions]);
 const toggleIntents=useRef(new Map<string,{desired:number,saved:number}>());
 const actionMotion=useRef<SharedNavigation|null>(null),taskMutations=useRef(new Set<string>()),dataRevision=useRef(0),historyRequest=useRef(0),shareRequest=useRef(0);
 function animateAction(update:()=>void,contentSelector:string|null=null,taskOrigin?:{id:string;rect:DOMRect}){
  if(navBusy.current&&sharedNavigation.current){void sharedNavigation.current.finished.then(()=>{if(mounted.current)animateAction(update,contentSelector,taskOrigin)});return}
  if(!scene.current){flushSync(update);return}
  actionMotion.current=startSharedNavigation(scene.current,()=>flushSync(update),{mode:'action',duration:220,contentSelector,taskOrigin,cancelPrevious:()=>{actionMotion.current?.cancel();sharedNavigation.current?.cancel()}});
 }
 async function mutateTask(task:Task,patch:Partial<Task>,body:object,onApply?:()=>void,onRollback?:()=>void){
  if(taskMutations.current.has(task.id))return false;
  taskMutations.current.add(task.id);
  const request=act(body);
  animateAction(()=>{setTasks(previous=>patchTask(previous,task.id,patch));onApply?.()},'title' in patch?'.task-title':'startDate' in patch?'.task-dates':null);
  const result=await request;
  taskMutations.current.delete(task.id);setMutationVersion(value=>value+1);
  if(!result)animateAction(()=>{setTasks(previous=>restorePatch(previous,task,patch));onRollback?.()},'title' in patch?'.task-title':'startDate' in patch?'.task-dates':null);
  return !!result;
 }
 useEffect(()=>{let alive=true;(async()=>{try{const session=await fetch('/api/guest-session',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});if(!session.ok)throw Error();const response=await fetch('/api/vault',{cache:'no-store'});if(!response.ok)throw Error();const snapshot=await response.json() as {vaultId?:unknown;guestDataPending?:boolean};if(typeof snapshot.vaultId!=='string')throw Error();const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);const initialized=await initializeEncryptedVault(snapshot.vaultId,key);installEncryptedRuntime(key,snapshot.vaultId,initialized.data,initialized.revision);if(alive){setVaultError(false);setGuestDataPending(initialized.guestDataPending);setGuestReady(true)}}catch(error){console.error('server-encrypted vault initialization failed',error);if(alive){setOnline(false);setLoading(false);setVaultError(true)}}})();return()=>{alive=false}},[]);
 useEffect(()=>()=>deactivateEncryptedRuntime(),[]);
 const refresh=useCallback(async()=>{try{const revision=dataRevision.current;const res=await fetch('/api/tasks',{cache:'no-store'}); if(!res.ok) throw Error(); const data=await res.json() as Task[]; if(!pending.current&&!navBusy.current&&!rail.current&&!dragActive.current&&revision===dataRevision.current&&!(data.length===tasksValue.current.length&&data.every((row,i)=>Object.keys(row).every(key=>row[key as keyof Task]===tasksValue.current[i][key as keyof Task])))) setTasks(data); setOnline(true)}catch{setOnline(false)}finally{setLoading(false)}},[]);
 useEffect(()=>{if(invitationPending||!guestReady)return;refresh(); const timer=setInterval(()=>{if(document.visibilityState==='visible') refresh()},3000); const f=()=>refresh(); window.addEventListener('focus',f);return()=>{clearInterval(timer);window.removeEventListener('focus',f)}},[refresh,invitationPending,guestReady]);
 useEffect(()=>{if(invitationPending||!guestReady)return;let alive=true;const sync=async()=>{const revision=dataRevision.current;try{const r=await fetch('/api/views',{cache:'no-store'});if(!r.ok)throw Error();const next=await r.json() as ViewPositions;if(alive&&!pending.current&&!navBusy.current&&!rail.current&&!dragActive.current&&revision===dataRevision.current)setViewPositions(previous=>previous.today===next.today&&previous.week===next.week?previous:next)}catch{}};void sync();const timer=setInterval(()=>{if(document.visibilityState==='visible')void sync()},3000);window.addEventListener('focus',sync);return()=>{alive=false;clearInterval(timer);window.removeEventListener('focus',sync)}},[invitationPending,guestReady]);
 useEffect(()=>{if(!guestReady)return;setNativeShare(typeof navigator.share==='function');fetch('/api/profile',{cache:'no-store'}).then(async r=>{if(!r.ok)throw Error();return await r.json() as {name:string|null}}).then(p=>setProfile(p.name)).catch(()=>setProfileError(true))},[guestReady]);
 useEffect(()=>{setPortalTarget(document.body)},[]);
 useEffect(()=>{const el=dock.current;if(!el)return;const measure=()=>setDockHeight(el.offsetHeight);measure();const observer=typeof ResizeObserver!=='undefined'?new ResizeObserver(measure):null;observer?.observe(el);window.addEventListener('resize',measure);return()=>{observer?.disconnect();window.removeEventListener('resize',measure)}},[portalTarget]);
 useEffect(()=>{const viewport=window.visualViewport;if(!viewport)return;let frame=0,baseline=viewport.height,baselineWidth=window.innerWidth;const measure=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{const focused=document.activeElement===input.current;if(window.innerWidth!==baselineWidth){baselineWidth=window.innerWidth;baseline=viewport.height;setKeyboardInset(0);return}if(!focused){baseline=viewport.height;setKeyboardInset(0);return}if(viewport.height>baseline)baseline=viewport.height;setKeyboardInset(getKeyboardInset(true,baseline,viewport.height,window.innerHeight,viewport.offsetTop,viewport.scale))})};viewport.addEventListener('resize',measure);viewport.addEventListener('scroll',measure);window.addEventListener('resize',measure);document.addEventListener('focusin',measure);document.addEventListener('focusout',measure);return()=>{cancelAnimationFrame(frame);viewport.removeEventListener('resize',measure);viewport.removeEventListener('scroll',measure);window.removeEventListener('resize',measure);document.removeEventListener('focusin',measure);document.removeEventListener('focusout',measure)}},[]);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;sceneAnimation.current?.cancel();periodAnimation.current?.cancel();sharedNavigation.current?.cancel();actionMotion.current?.cancel()}},[]);
 useLayoutEffect(()=>{if(loading||!scene.current||reducedMotion())return;const a=scene.current.animate([{opacity:0},{opacity:1}],{duration:420,easing:easeOut});return()=>a.cancel()},[loading]);

 useEffect(()=>{if(loading)return;const ids=new Set(tasks.map(t=>t.id));const index=path.findIndex(id=>!ids.has(id));if(index>=0)setPath(path.slice(0,index));if(editing&&!ids.has(editing))setEditing(null);if(picker&&!ids.has(picker.task.id))setPicker(null);if(deleting&&!ids.has(deleting.id))setDeleting(null);if(share&&!ids.has(share.task.id)){shareRequest.current++;setShare(null)}},[tasks,path,loading,editing,picker,deleting,share]);

 function normalizedInput(el:HTMLInputElement|HTMLTextAreaElement){const value=normalizeDigits(el.value);if(value!==el.value){const start=el.selectionStart,end=el.selectionEnd,direction=el.selectionDirection;el.value=value;if(start!==null&&end!==null)el.setSelectionRange(start,end,direction||undefined)}return value}
 function sizeText(el:HTMLTextAreaElement){const before=el.getBoundingClientRect().height;el.getAnimations().forEach(a=>a.cancel());el.style.height='auto';const cap=Number.parseFloat(getComputedStyle(el).maxHeight)||320;const height=Math.min(el.scrollHeight,cap,320);el.style.height=height+'px';if(Math.abs(before-height)>1&&!reducedMotion())el.animate([{height:before+'px'},{height:height+'px'}],{duration:200,easing:easeOut})}
 async function act(body:object){pending.current++;dataRevision.current++;setBusy(true);try{const r=await fetch('/api/tasks',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});if(!r.ok)throw Error();setOnline(true);return await r.json()}catch{setOnline(false);return null}finally{pending.current--;dataRevision.current++;setBusy(pending.current>0)}}
 useEffect(()=>{if(!invitationToken||!profile||joining.current)return;joining.current=true;(async()=>{try{const r=await fetch('/api/vault/share',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'join',token:invitationToken})});if(!r.ok)throw Error();const joined=await r.json() as {taskId:string};const response=await fetch('/api/tasks',{cache:'no-store'});if(!response.ok)throw Error();const data=await response.json() as Task[];if(!data.some(t=>t.id===joined.taskId))throw Error();setTasks(data);setPath([joined.taskId]);setLoading(false);setInvitationPending(false);window.history.replaceState(null,'','/')}catch{setInviteError(true);setInvitationPending(false);window.history.replaceState(null,'','/')}})()},[invitationToken,profile]);
 async function saveName(e:React.FormEvent){e.preventDefault();const name=nameDraft.trim();if(!name)return;try{const r=await fetch('/api/profile',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name})});if(!r.ok)throw Error();setProfile(name);setProfileError(false)}catch{setProfileError(true)}}
 async function startShare(task:Task){const requestId=++shareRequest.current;setShareError('');setShare({task,url:'',expiresAt:null,loading:true,copied:false,confirmRevoke:false});try{const r=await fetch('/api/vault/share',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'create',taskId:task.id})});if(!r.ok)throw Error();const {token,expiresIn}=await r.json() as {token:string,expiresIn:number};if(requestId!==shareRequest.current)return;setShare(prev=>prev?.task.id===task.id?{...prev,url:`${window.location.origin}/share/${token}`,expiresAt:Date.now()+expiresIn*1000,loading:false}:prev)}catch{if(requestId!==shareRequest.current)return;setShareError('تعذر إنشاء الرابط');setShare(prev=>prev?{...prev,loading:false}:prev)}}
 async function copyShare(){if(!share?.url||!share.expiresAt||share.expiresAt<=Date.now()){setShareError('انتهت صلاحية الرابط، أنشئ رابطًا جديدًا');return}const url=share.url,requestId=shareRequest.current;try{await navigator.clipboard.writeText(url);setShare(current=>current?.url===url&&requestId===shareRequest.current?{...current,copied:true}:current)}catch{if(requestId===shareRequest.current)setShareError('حدد الرابط وانسخه')}}
 async function nativeSend(){if(!share?.url||!share.expiresAt||share.expiresAt<=Date.now()){setShareError('انتهت صلاحية الرابط، أنشئ رابطًا جديدًا');return}const requestId=shareRequest.current;try{await navigator.share({url:share.url})}catch(error){if(requestId===shareRequest.current&&!(error instanceof Error&&error.name==='AbortError'))setShareError('تعذرت المشاركة، انسخ الرابط')}}
 async function revokeShare(){if(!share)return;const requestId=shareRequest.current;try{const r=await fetch('/api/vault/share',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'revoke',taskId:share.task.id})});if(!r.ok)throw Error();if(requestId===shareRequest.current){shareRequest.current++;setShare(null)}}catch{if(requestId===shareRequest.current)setShareError('تعذر إيقاف المشاركة')}}

 async function openHistory(taskId:string|null,previous?:Activity[]){const requestId=++historyRequest.current;const items=previous||[];setHistoryView({taskId,items,hasMore:false,loading:true,error:false});try{const params=new URLSearchParams();if(taskId)params.set('taskId',taskId);if(items.length){const last=items[items.length-1];params.set('before',String(last.createdAt));params.set('beforeId',last.id)}const r=await fetch(`/api/activity?${params}`,{cache:'no-store'});if(!r.ok)throw Error();const data=await r.json() as {items:Activity[],hasMore:boolean};if(requestId!==historyRequest.current)return;setHistoryView({taskId,items:[...items,...data.items],hasMore:data.hasMore,loading:false,error:false})}catch{if(requestId!==historyRequest.current)return;setHistoryView({taskId,items,hasMore:false,loading:false,error:true})}}
 useEffect(()=>{if(initialHistory&&profile&&!historyOpened.current){historyOpened.current=true;openHistory(null)}},[initialHistory,profile]);
 const {byParent,progress}=useMemo(()=>{const byParent=new Map<string|null,Task[]>();for(const t of tasks){const list=byParent.get(t.parentId)||[];list.push(t);byParent.set(t.parentId,list)}const progress=new Map<string,Progress>(),visiting=new Set<string>();for(const task of tasks){if(progress.has(task.id))continue;const stack:{task:Task;visited:boolean}[]=[{task,visited:false}];while(stack.length){const item=stack.pop()!;if(progress.has(item.task.id))continue;const kids=(byParent.get(item.task.id)||[]).filter(child=>!child.isNote);if(item.task.isNote){progress.set(item.task.id,{total:0,done:0})}else if(item.task.isDaily||item.task.isWeekly||!kids.length){progress.set(item.task.id,{total:1,done:item.task.done?1:0})}else if(item.visited){visiting.delete(item.task.id);let total=0,done=0;for(const k of kids){const p=progress.get(k.id);if(p){total+=p.total;done+=p.done}}progress.set(item.task.id,{total,done})}else if(!visiting.has(item.task.id)){visiting.add(item.task.id);stack.push({task:item.task,visited:true});for(const k of kids)if(!progress.has(k.id)&&!visiting.has(k.id))stack.push({task:k,visited:false})}}}return {byParent,progress}},[tasks]);
 const current=path.length?tasks.find(t=>t.id===path[path.length-1]):null; const parentId=current?.id||null;
 const children=view&&!current?tasks.filter(t=>isInPeriod(t,view,today)):[...(byParent.get(parentId)||[])];
 if(moveNotice&&moveNotice.scene===JSON.stringify([path,view,journalScreen])&&!children.some(task=>task.id===moveNotice.task.id))children.splice(Math.min(moveNotice.index,children.length),0,moveNotice.task);
 const isDone=(t:Task)=>{const p=progress.get(t.id);return !!p&&p.total>0&&p.done===p.total};
 const active=children.filter(t=>!isDone(t)), completed=children.filter(isDone);
 const sceneKey=JSON.stringify([path,view,journalScreen]);
 function taskPath(t:Task){const ids=[t.id];let parent=t.parentId;const seen=new Set(ids);while(parent&&!seen.has(parent)){const item=tasks.find(x=>x.id===parent);if(!item)break;ids.unshift(item.id);seen.add(item.id);parent=item.parentId}return ids}
 function openTask(t:Task){if(view){setView(null);void goTo(taskPath(t))}else void goTo([...path,t.id])}
 const activeSlots=useCardSlots(active.map(t=>t.id),sceneKey,'active');
 const completedSlots=useCardSlots(completed.map(t=>t.id),sceneKey,'completed');
 const activeSlotsById=new Map(active.map((task,index)=>[task.id,activeSlots[index]]));
 const homeItems=active.map(t=>({id:t.id,task:t,position:t.sortOrder??t.createdAt})).sort((a,b)=>a.position-b.position||a.id.localeCompare(b.id));
 async function finishDrag(event:DragEndEvent){
  const previewRect=document.querySelector(".task-drag-preview > .task-card")?.getBoundingClientRect();
  dragActive.current=false;
  setDraggedTask(null);
  const {active:source,over,collisions}=event;
  if(!over||source.id===over.id||reorderBusy||navBusy.current)return;
  const sourceTask=tasksValue.current.find(task=>task.id===String(source.id));
  if(!sourceTask)return;
  const intent=collisions?.[0]?.data?.intent as DropIntent|undefined;
  const targetData=over.data.current;
  if(intent==='nest'||targetData?.kind==='move'){
   const destinationId=intent==='nest'?String(over.id):targetData?.parentId as string|null;
   const parent=tasksValue.current.find(task=>task.id===destinationId);
   if(destinationId===sourceTask.parentId||
      (destinationId!==null&&(!parent||parent.isDaily||parent.isWeekly||parent.repeatInterval||
       subtreeIds(tasksValue.current,sourceTask.id).has(parent.id))))return;
   setReorderBusy(true);
   try{
    const result=await act({action:'move',id:sourceTask.id,parentId:destinationId});
    if(result){
     if(intent==='nest'&&parent){
      if(moveNoticeTimer.current)clearTimeout(moveNoticeTimer.current);
      flushSync(()=>setMoveNotice({task:sourceTask,destination:parent.title,scene:sceneKey,index:children.findIndex(task=>task.id===sourceTask.id)}));
      moveNoticeTimer.current=setTimeout(()=>{setMoveNotice(null);moveNoticeTimer.current=null},3500);
     }
     await refresh();
     if(intent!=='nest')await goTo(parent?taskPath(parent):[]);
    }
   }finally{setReorderBusy(false)}
   return;
  }
  const activeIds=!current&&!view?homeItems.map(item=>item.id):active.map(t=>t.id),completedIds=completed.map(t=>t.id);
  const list=activeIds.includes(String(source.id))?activeIds:completedIds,from=list.indexOf(String(source.id)),to=list.indexOf(String(over.id));if(from<0||to<0)return;
  const ids=intent?list.filter(id=>id!==sourceTask.id):arrayMove(list,from,to);
  if(intent)ids.splice(ids.indexOf(String(over.id))+(intent==='after'?1:0),0,sourceTask.id);
  if(ids.every((id,index)=>id===list[index]))return;
  const positions=new Map(ids.map((id,index)=>[id,index*1000]));
  const previousPositions=new Map(tasksValue.current.filter(t=>positions.has(t.id)).map(t=>[t.id,t.sortOrder])),previousViews=viewPositionsValue.current;
  const sortTasks=(items:Task[])=>items.sort((a,b)=>(a.sortOrder??a.createdAt)-(b.sortOrder??b.createdAt)||a.createdAt-b.createdAt||a.id.localeCompare(b.id));
  setReorderBusy(true);
  animateAction(()=>setTasks(previous=>sortTasks(previous.map(t=>positions.has(t.id)?{...t,sortOrder:positions.get(t.id)!}:t))),null,previewRect?{id:sourceTask.id,rect:previewRect}:undefined);
  setViewPositions(previous=>({today:positions.get(VIEW_IDS.today)??previous.today,week:positions.get(VIEW_IDS.week)??previous.week}));
  try{const result=await act({action:'reorder',ids});if(!result){setTasks(previous=>sortTasks(previous.map(t=>previousPositions.has(t.id)&&t.sortOrder===positions.get(t.id)?{...t,sortOrder:previousPositions.get(t.id)!}:t)));setViewPositions(previous=>({today:positions.has(VIEW_IDS.today)&&previous.today===positions.get(VIEW_IDS.today)?previousViews.today:previous.today,week:positions.has(VIEW_IDS.week)&&previous.week===positions.get(VIEW_IDS.week)?previousViews.week:previous.week}))}else await refresh()}finally{setReorderBusy(false)}
 }
 async function add(kind:AddKind){
  const title=draft.trim();
  if(!title||adding.current||navBusy.current||title==='خروج'||title==='ربط')return;
  const creatingView=view;
  const viewDueDate=!parentId&&creatingView?(creatingView==='today'?today:creatingView==='week'?weekBounds(today).end:monthBounds(today).end):null;
  adding.current=true;
  setCreating(true);
  try{
   const r=await act({action:'create',title,parentId,dueDate:viewDueDate,done:kind==='done',note:kind==='note'}) as Task|null;
   if(!r)return;
   const stillHere=(pathValue.current.at(-1)||null)===parentId&&viewValue.current===creatingView;
   const untouched=stillHere&&input.current?.value.trim()===title;
   animateAction(()=>{
    setTasks(previous=>{
     if(previous.some(t=>t.id===r.id))return previous;
     const updated=parentId&&!r.isNote?patchTask(previous,parentId,{done:0}):previous;
     return [...updated,r];
    });
    if(untouched)setDraft(value=>value.trim()===title?'':value);
    if(stillHere&&r.done)setShowDone(true);
   });
   if(untouched&&input.current){input.current.style.height='auto';input.current.blur()}
  }finally{
   adding.current=false;
   setCreating(false);
  }
 }
 async function toggle(t:Task){
  if(t.isNote||(!t.isDaily&&!t.isWeekly&&!t.repeatInterval&&byParent.get(t.id)?.some(child=>!child.isNote)))return;
  const existing=toggleIntents.current.get(t.id);
  if(taskMutations.current.has(t.id)&&!existing)return;
  const desired=(existing?.desired??t.done)?0:1;
  if(existing){existing.desired=desired;animateAction(()=>setTasks(previous=>patchTask(previous,t.id,{done:desired})));return}
  const intent={desired,saved:t.done};toggleIntents.current.set(t.id,intent);taskMutations.current.add(t.id);
  animateAction(()=>setTasks(previous=>patchTask(previous,t.id,{done:desired})));
  try{
   // Keep immediate undo responsive, but serialize/coalesce writes for this task.
   while(intent.desired!==intent.saved){const target=intent.desired;const result=await act({action:'toggle',id:t.id,done:!!target});if(!result){animateAction(()=>setTasks(previous=>patchTask(previous,t.id,{done:intent.saved})));break}intent.saved=target}
  }finally{toggleIntents.current.delete(t.id);taskMutations.current.delete(t.id);setMutationVersion(value=>value+1);if(t.isDaily||t.isWeekly||t.repeatInterval)void refresh()}
 }

 async function rename(t:Task){
  const title=editText.trim();if(!title)return;
  if(title===t.title){animateAction(()=>setEditing(null),'.task-main, .edit-form');return}
  await mutateTask(t,{title},{action:'rename',id:t.id,title},()=>setEditing(null),()=>{setEditing(t.id);setEditText(title)});
 }
 async function remove(){
  if(!deleting)return;
  const target=deleting,gone=subtreeIds(tasks,target.id);
  if([...gone].some(id=>taskMutations.current.has(id)))return;
  const removed=tasks.filter(t=>gone.has(t.id)),parent=tasks.find(t=>t.id===target.parentId);
  gone.forEach(id=>taskMutations.current.add(id));
  const request=act({action:'archive',id:target.id});
  animateAction(()=>{setDeleting(null);setTasks(previous=>withoutSubtree(previous,target,gone));setPath(previous=>previous.filter(id=>!gone.has(id)))});
  const result=await request;gone.forEach(id=>taskMutations.current.delete(id));setMutationVersion(value=>value+1);
  if(!result)animateAction(()=>setTasks(previous=>restoreSubtree(previous,removed,parent)));
 }

 async function goTo(next:string[]){
  if(navBusy.current||JSON.stringify(next)===JSON.stringify(path))return;
  const el=scene.current;
  const apply=()=>{
   flushSync(()=>{setShowCurrent(false);setEditing(null);setDraft('');setPath(next);setNavigating(true)});
   window.scrollTo({top:0,behavior:'instant'});
   // Horizontal path scrolling belongs to the same match operation. Measuring
   // after it keeps existing crumbs in place instead of sliding them twice.
   const trail=scene.current?.closest<HTMLElement>('.app-shell')?.querySelector<HTMLElement>('.breadcrumbs');
   const crumb=trail?.querySelector<HTMLElement>('.crumb.current');
   if(trail&&crumb){const target=crumb.getBoundingClientRect(),bounds=trail.getBoundingClientRect();if(target.left<bounds.left)trail.scrollLeft+=target.left-bounds.left;if(target.right>bounds.right)trail.scrollLeft+=target.right-bounds.right}
  };
  if(input.current){input.current.style.height='auto';input.current.blur()}
  navBusy.current=true;
  if(el)el.inert=true;
  try{
   const opening=next.length>path.length;
   // On a jump back, match the ancestor whose card is in the destination list.
   const id=opening?next[next.length-1]:path[next.length];
   const cancelPrevious=()=>actionMotion.current?.cancel();
   sharedNavigation.current=el?startSharedNavigation(el.closest<HTMLElement>('.app-shell')||el,apply,{morphTitleId:id,cancelPrevious})
    :{finished:Promise.resolve().then(apply),cancel(){}};
   await sharedNavigation.current.finished;
  }finally{sharedNavigation.current=null;navBusy.current=false;if(el)el.inert=false;if(mounted.current)setNavigating(false)}
 }

 async function signOut(){
  if(navBusy.current)return;navBusy.current=true;setNavigating(true);
  const shell=scene.current?.closest<HTMLElement>('.app-shell');
  if(shell&&!reducedMotion()){
   sceneAnimation.current=shell.animate([{opacity:1},{opacity:0}],{duration:320,easing:easeIn,fill:'forwards'});
   try{await sceneAnimation.current.finished}catch{}
  }
  if(mounted.current){
   try { const response=await fetch('/signout-with-chatgpt',{method:'POST',cache:'no-store'}); if(response.ok)window.location.assign('/'); }
   catch { /* Keep the current session if sign-out fails. */ }
   finally { if(mounted.current){navBusy.current=false;setNavigating(false)} }
  }
 }

 async function saveDates(task:Task,startDate:string|null,dueDate:string|null,repeat:RepeatMode,repeatInterval:'monthly'|number|null=task.repeatInterval??null){
  const live=tasksValue.current.find(t=>t.id===task.id);if(!live){setPicker(null);return}task=live;
  const isDaily=repeat==='daily'?1:0,isWeekly=repeat==='weekly'?1:0;
  if(task.startDate===startDate&&task.dueDate===dueDate&&task.isDaily===isDaily&&task.isWeekly===isWeekly&&(task.repeatInterval??null)===repeatInterval){setPicker(null);return}
  const recurrenceChanged=task.isDaily!==isDaily||task.isWeekly!==isWeekly||(task.repeatInterval??null)!==repeatInterval;
  const saved=await mutateTask(task,{startDate,dueDate,isDaily,isWeekly,repeatInterval,...(recurrenceChanged?{repeatSince:isDaily||isWeekly||repeatInterval?Date.now():null,done:0}:{})},{action:'schedule',id:task.id,startDate,dueDate,repeat,repeatInterval},()=>setPicker(null));if(saved)void refresh();
 }
 async function saveColor(task:Task,color:string|null){
  const live=tasksValue.current.find(t=>t.id===task.id);if(!live){setPicker(null);return}task=live;
  if(task.color===color){setPicker(null);return}
  await mutateTask(task,{color},{action:'color',id:task.id,color},()=>setPicker(null));
 }

 async function toggleNote(task:Task){const saved=await mutateTask(task,{isNote:task.isNote?0:1},{action:'note',id:task.id,note:!task.isNote});if(saved)setConversionNotice({id:task.id,text:task.isNote?'تم تحويل الملاحظة إلى مهمة':'تم تحويل المهمة إلى ملاحظة'})}
 function openPicker(task:Task,type:'date'|'color'|'repeat'){if(type==='repeat'){setCustomRepeat(typeof task.repeatInterval==='number'?String(task.repeatInterval):'');setCustomRepeatOpen(typeof task.repeatInterval==='number')}setPicker({task,type})}
 function scheduleHistory(value:string|null){if(!value)return '—';try{const d=JSON.parse(value) as {start?:string|null,end?:string|null,daily?:number|boolean,weekly?:number|boolean};return <span className="schedule-history">{d.start?<JournalDate date={d.start}/>:'—'}<span>–</span>{d.end?<JournalDate date={d.end}/>:'—'}{d.daily?' · يومية':d.weekly?' · أسبوعية':''}</span>}catch{return '—'}}
 function card(t:Task,slot:string){if(moveNotice&&moveNotice.task.id===t.id&&moveNotice.scene===sceneKey&&slot!=='drag-preview')return <div className="move-notice" role="status">تم نقله إلى <span>{moveNotice.destination}</span></div>;const kids=byParent.get(t.id)||[],p=progress.get(t.id),done=isDone(t),percentage=p&&p.total?Math.floor(100*p.done/p.total):0,color=taskColors.find(c=>c.id===t.color);const colorStyle=color?{'--task-bg-light':color.background,'--task-bg-dark':color.dark,'--task-border-light':color.border,'--task-border-dark':color.darkBorder,'--task-fg-light':readableText(color.background),'--task-fg-dark':readableText(color.dark)} as React.CSSProperties:undefined;return <article key={slot} data-shared-key={`card:${slot}`} data-content-key={JSON.stringify([t.title,t.done,percentage,t.startDate,t.dueDate,t.isDaily,t.isWeekly,editing===t.id])} data-motion-id={t.id} style={colorStyle} className={`task-card ${color?'is-colored':''} ${done?'is-done':''}`}>
 <StoneSurface id={t.id}/><div className="card-top">{t.isNote?null:(!t.isDaily&&!t.isWeekly&&!t.repeatInterval&&kids.some(child=>!child.isNote))?<span className="progress-box" role="img" aria-label={`الإنجاز ${percentage} بالمئة`} style={{'--completion':percentage} as React.CSSProperties}><ProgressValue value={percentage}/></span>:<button className={`check ${t.done?'checked':''}`} aria-label={t.done?'إلغاء الإنجاز':'إنجاز'} onPointerDown={e=>e.stopPropagation()} onTouchStart={e=>e.stopPropagation()} onClick={()=>toggle(t)} disabled={(taskMutations.current.has(t.id)&&!toggleIntents.current.has(t.id))} aria-busy={taskMutations.current.has(t.id)}><Check size={15} strokeWidth={2.5} aria-hidden="true"/></button>}
 <div className="task-main"><div className="task-title-row"><button className="task-title" onClick={()=>openTask(t)}>{t.title}</button>{(!!t.isDaily||!!t.isWeekly||!!t.repeatInterval)&&<span className="task-repeat-meta"><span>{t.repeatInterval?(t.repeatInterval==='monthly'?'شهرية':`كل ${t.repeatInterval} يوم`):t.isDaily?'يومية':'أسبوعية'}</span>{!!t.isDaily&&!t.isNote&&<DailyCompletion task={t} today={today}/>}</span>}</div>{(t.startDate||t.dueDate)&&<button className="task-dates" onClick={()=>openTask(t)} aria-label={`تواريخ المهمة${t.startDate?'، البداية '+dateLabel(t.startDate):''}${t.dueDate?'، النهاية '+dateLabel(t.dueDate):''}${t.isDaily?'، يومية':t.isWeekly?'، أسبوعية':''}`}>{t.startDate&&<span className="date-chip"><CalendarDays size={14}/><JournalDate date={t.startDate}/></span>}{t.dueDate&&<span className="date-chip"><Flag size={14}/><JournalDate date={t.dueDate}/></span>}</button>}</div></div><div className="card-hitbox" aria-hidden="true" onClick={()=>openTask(t)} onContextMenu={e=>e.preventDefault()}/></article>}

 const rail=useRef<{old:PeriodView|null,next:PeriodView|null,ghost:HTMLElement,width:number,sign:number,distance:number,scene:string,settling:boolean,scrollY:number,matches:{node:HTMLElement,target:HTMLElement,source:HTMLElement,dx:number,dy:number}[]}|null>(null);
 const backRail=useRef<{path:string[];scrollY:number;width:number;distance:number;motion:SharedNavigation;settling:boolean}|null>(null);
 const backUnavailable=useRef(false);
 const releaseTouchListeners=useRef<(()=>void)|null>(null);
 useEffect(()=>()=>{releaseTouchListeners.current?.();rail.current?.ghost.remove();rail.current?.matches.forEach(match=>match.node.remove());backRail.current?.motion.cancel()},[]);
 useEffect(()=>{
  let width=window.innerWidth;
  const resize=()=>{if(window.innerWidth!==width){width=window.innerWidth;if((rail.current&&!rail.current.settling)||(backRail.current&&!backRail.current.settling))cancelSwipe()}};
  const suspend=()=>{if((rail.current&&!rail.current.settling)||(backRail.current&&!backRail.current.settling))cancelSwipe()};
  const visibility=()=>{if(document.hidden)suspend()};
  window.addEventListener('resize',resize);
  window.addEventListener('blur',suspend);
  document.addEventListener('visibilitychange',visibility);
  return()=>{window.removeEventListener('resize',resize);window.removeEventListener('blur',suspend);document.removeEventListener('visibilitychange',visibility)};
 },[]);
 const periodSwipe=path.length===0&&!journalScreen;
 const periodIndicator=useRef<HTMLSpanElement>(null);
 const periodOrder:readonly (PeriodView|null)[]=[null,...periods];
 useEffect(()=>{if(!rail.current)setTabView(view)},[view]);
 function indicatorGeometry(from:PeriodView|null,to=from,progress=0){
  const startIndex=periodOrder.indexOf(from),endIndex=periodOrder.indexOf(to);
  const periodOffset=(index:number)=>Math.max(0,index-1)/3;
  const mix=(a:number,b:number)=>a+(b-a)*progress;
  const offset=mix(periodOffset(startIndex),periodOffset(endIndex));
  const homeOffset=mix(Number(startIndex>0),Number(endIndex>0));
  const periodWidth=mix(Number(startIndex>0),Number(endIndex>0))/3;
  return {
   right:`calc(4px + (100% - 8px - var(--home-slot)) * ${offset} + var(--home-slot) * ${homeOffset})`,
   width:`calc(var(--home-slot) * ${1-periodWidth*3} + (100% - 8px - var(--home-slot)) * ${periodWidth})`,
  };
 }
 function indicatorFrame(from:PeriodView|null,to:PeriodView|null,progress:number){
  const track=periodIndicator.current?.parentElement;
  if(!track)return indicatorGeometry(from,to,progress);
  const home=track.firstElementChild?.nextElementSibling;
  const homeWidth=home?.getBoundingClientRect().width??42;
  const periodWidth=(track.clientWidth-8-homeWidth)/3;
  const rect=(value:PeriodView|null)=>{
   const index=periodOrder.indexOf(value);
   return index===0?[4,homeWidth]:[4+homeWidth+(index-1)*periodWidth,periodWidth];
  };
  const [right,width]=rect(from),[endRight,endWidth]=rect(to);
  return {
   right:'4px',
   width:`${width+(endWidth-width)*progress}px`,
   transform:`translate3d(${(right-endRight)*progress+4-right}px,0,0)`,
  };
 }
 function positionRail(distance:number){
  const state=rail.current,el=scene.current;
  if(!state||!el||state.settling)return;
  state.distance=Math.max(0,Math.min(state.width,distance*state.sign))*state.sign;
  state.ghost.style.transform=`translateX(${state.distance}px)`;
  el.style.transform=`translate(${state.distance-state.sign*state.width}px,${state.scrollY}px)`;
  const progress=Math.abs(state.distance)/state.width;
  if(periodIndicator.current)Object.assign(periodIndicator.current.style,indicatorFrame(state.old,state.next,progress));
  state.matches.forEach(match=>{match.node.style.transform=`translate(${match.dx*progress}px,${match.dy*progress}px)`});

 }
 function beginRail(next:PeriodView|null,sign:number){
  const el=scene.current;
  if(!el||rail.current||next===viewValue.current)return;
  actionMotion.current?.cancel();
  const ghost=el.cloneNode(false) as HTMLElement;
  const sceneTop=el.getBoundingClientRect().top+window.scrollY;
  for(const child of Array.from(el.children)){
   if(!(child instanceof HTMLElement))continue;
   const bounds=child.getBoundingClientRect();
   if(bounds.bottom<=0||bounds.top>=window.innerHeight)continue;
   const branch=child.cloneNode(false) as HTMLElement;
   if(child.matches('.cards')){
    for(const card of Array.from(child.children)){
     if(!(card instanceof HTMLElement))continue;
     const rect=card.getBoundingClientRect();
     if(rect.bottom<=0||rect.top>=window.innerHeight)continue;
     const copy=cloneVisualElement(card);
     Object.assign(copy.style,{position:'absolute',left:`${rect.left-bounds.left}px`,top:`${rect.top-bounds.top}px`,width:`${rect.width}px`,height:`${rect.height}px`,margin:'0'});
     branch.appendChild(copy);
    }
   }else branch.replaceChildren(...Array.from(cloneVisualElement(child).childNodes));
   Object.assign(branch.style,{position:'absolute',left:`${bounds.left-el.getBoundingClientRect().left}px`,top:`${bounds.top+window.scrollY-sceneTop}px`,width:`${bounds.width}px`,height:`${bounds.height}px`,margin:'0'});
   ghost.appendChild(branch);
  }
  ghost.style.height=el.offsetHeight+'px';
  ghost.classList.add('period-page-copy');
  ghost.removeAttribute('aria-busy');
  ghost.setAttribute('aria-hidden','true');
  ghost.inert=true;
  ghost.querySelectorAll('[id]').forEach(node=>{if(node.namespaceURI!=='http://www.w3.org/2000/svg')node.removeAttribute('id')});
  const width=el.parentElement!.clientWidth;
  ghost.style.width=el.offsetWidth+'px';
  ghost.style.top=el.offsetTop+'px';
  ghost.style.left=el.offsetLeft+'px';
  rail.current={old:viewValue.current,next,ghost,width,sign,distance:0,scene:sceneKey,settling:false,scrollY:window.scrollY,matches:[]};
  el.parentElement!.setAttribute('data-sliding','');
  el.parentElement!.style.minHeight=el.parentElement!.offsetHeight+'px';
  el.parentElement!.appendChild(ghost);
  flushSync(()=>setView(next));
  el.inert=true;
  const state=rail.current!;
  // Preserve the shared heading as well as identical cards across periods.
  const matchKey=(node:HTMLElement)=>node.dataset.motionId?`task:${node.dataset.motionId}`:node.dataset.sharedKey==='completed-heading'?'completed-heading':undefined;
  const matchSelector='[data-motion-id], [data-shared-key="completed-heading"]';
  const targets=new Map(Array.from(el.querySelectorAll<HTMLElement>(matchSelector)).map(node=>[matchKey(node),node]));
  for(const source of ghost.querySelectorAll<HTMLElement>(matchSelector)){
   const target=targets.get(matchKey(source));
   if(!target||source.dataset.contentKey!==target.dataset.contentKey)continue;
   const from=source.getBoundingClientRect(),to=target.getBoundingClientRect();
   const targetY=to.top+state.scrollY;
   const visibleBottom=window.innerHeight-dockHeight;
   if(!from.width||!from.height||!to.width||!to.height||from.top<0||from.bottom>visibleBottom||targetY<0||targetY+to.height>visibleBottom)continue;
   if(Math.abs(from.width-to.width)>1||Math.abs(from.height-to.height)>1)continue;
   const node=cloneVisualElement(source);
   node.removeAttribute('data-motion-id');
   node.removeAttribute('data-shared-key');
   node.setAttribute('aria-hidden','true');
   node.inert=true;
   node.classList.add('period-matched-card');
   Object.assign(node.style,{position:'fixed',top:from.top+'px',left:from.left+'px',width:from.width+'px',height:from.height+'px',margin:'0'});
   document.body.appendChild(node);
   source.style.visibility='hidden';
   target.style.visibility='hidden';
   state.matches.push({node,target,source,dx:to.left-from.left,dy:targetY-from.top});
  }
  positionRail(0);
 }
 async function settleRail(commit:boolean){
  const state=rail.current,el=scene.current;
  if(!state||!el||navBusy.current)return;
  state.settling=true;
  navBusy.current=true;
  setNavigating(true);
  const destination=commit?state.sign*state.width:0;
  const animations:Animation[]=[];
  try{
   if(!reducedMotion()){
    const options={duration:260,easing:'cubic-bezier(.22,.72,.25,1)',fill:'forwards' as FillMode};
    animations.push(state.ghost.animate([{transform:`translateX(${state.distance}px)`},{transform:`translateX(${destination}px)`}],options));
    animations.push(el.animate([{transform:`translate(${state.distance-state.sign*state.width}px,${state.scrollY}px)`},{transform:`translate(${destination-state.sign*state.width}px,${state.scrollY}px)`}],options));
    const progress=Math.abs(state.distance)/state.width,end=commit?1:0;
    if(periodIndicator.current)animations.push(periodIndicator.current.animate([
     indicatorFrame(state.old,state.next,progress),
     indicatorFrame(state.old,state.next,end),
    ],options));
    state.matches.forEach(match=>animations.push(match.node.animate([
     {transform:`translate(${match.dx*progress}px,${match.dy*progress}px)`},
     {transform:`translate(${match.dx*end}px,${match.dy*end}px)`},
    ],options)));
    let fallback:ReturnType<typeof setTimeout>|undefined;
    await Promise.race([Promise.allSettled(animations.map(animation=>animation.finished)),new Promise(resolve=>{fallback=setTimeout(resolve,500)})]);
    clearTimeout(fallback);
   }
  }finally{
   flushSync(()=>{if(!commit)setView(state.old);setTabView(commit?state.next:state.old)});
   if(periodIndicator.current)Object.assign(periodIndicator.current.style,{...indicatorGeometry(commit?state.next:state.old),transform:""});
   state.matches.forEach(match=>{match.target.style.removeProperty('visibility');match.source.style.removeProperty('visibility');match.node.remove()});
   el.style.transform='translateX(0px)';
   if(commit)window.scrollTo({top:0,behavior:'instant'});
   state.ghost.style.visibility='hidden';
   animations.forEach(animation=>animation.cancel());
   state.ghost.remove();
   el.style.removeProperty('transform');
   el.parentElement?.removeAttribute('data-sliding');
   el.parentElement?.style.removeProperty('min-height');
   el.inert=false;
   rail.current=null;
   navBusy.current=false;
   if(mounted.current)setNavigating(false);
  }
 }
 function cancelSwipe(){
  navigationSwipe.current.cancel();
  releaseTouchListeners.current?.();
  void settleRail(false);
  void settleBack(false);
 }
 function beginBack(){
  const el=scene.current,old=pathValue.current;
  if(!el||!old.length||navBusy.current||backUnavailable.current)return;
  // A preview remounts task details; keep unsaved forms and ongoing uploads intact.
  if(el.querySelector('.detail-edit, .current-edit, .saving-spinner')){backUnavailable.current=true;return}
  const scrollY=window.scrollY,width=window.innerWidth;
  navBusy.current=true;setNavigating(true);
  const motion=startSharedNavigation(el.closest<HTMLElement>('.app-shell')||el,()=>{flushSync(()=>setPath(old.slice(0,-1)));window.scrollTo({top:0,behavior:'instant'})},{morphTitleId:old[old.length-1],interactive:true,cancelPrevious:()=>actionMotion.current?.cancel()});
  if(!motion.hasFlight){flushSync(()=>setPath(old));motion.cancel();window.scrollTo({top:scrollY,behavior:'instant'});el.inert=false;navBusy.current=false;setNavigating(false);backUnavailable.current=true;return}
  backRail.current={path:old,scrollY,width,distance:0,motion,settling:false};
 }
 function positionBack(distance:number){const state=backRail.current;if(!state||state.settling)return;state.distance=Math.max(0,Math.min(state.width,-distance));state.motion.seek?.(state.distance/state.width)}
 async function settleBack(commit:boolean){
  const state=backRail.current;if(!state||state.settling)return;
  state.settling=true;
  try{await state.motion.settle?.(commit)}finally{
   if(!commit&&mounted.current){flushSync(()=>setPath(state.path));window.scrollTo({top:state.scrollY,behavior:'instant'})}
   if(commit&&mounted.current){setEditing(null);setDraft('');setShowCurrent(false)}
   state.motion.cancel();if(scene.current)scene.current.inert=false;backRail.current=null;navBusy.current=false;if(mounted.current)setNavigating(false);
  }
 }
 function openPeriod(next:PeriodView|null,direction?:'left'|'right'){
  if(next===viewValue.current||navBusy.current||dragActive.current||rail.current)return;
  if(reducedMotion()){
   flushSync(()=>{setView(next);setTabView(next)});
   window.scrollTo({top:0,behavior:'instant'});
   return;
  }
  const order=[null,...periods];
  const sign=direction?direction==='right'?1:-1:order.indexOf(next)>order.indexOf(viewValue.current)?1:-1;
  beginRail(next,sign);
  void settleRail(true);
 }
 function startSwipe(e:React.TouchEvent<HTMLElement>){
  if(e.touches.length!==1){cancelSwipe();return}
  const taskFormOpen=!!current&&!!scene.current?.querySelector('.detail-edit, .current-edit, .saving-spinner');
  const canNavigate=!taskFormOpen&&!navBusy.current&&!loading&&!!profile&&!picker&&!showCurrent&&!deleting&&!share&&!historyView&&!linkOpen;
  backUnavailable.current=false;
  navigationSwipe.current.begin(e.touches[0],e.touches.length,e.target as Element,sceneKey,canNavigate&&(periodSwipe||!!current||!!journalScreen),dragActive.current,Date.now());
  releaseTouchListeners.current?.();
  if(canNavigate&&(periodSwipe||!!current)){
   const target=e.target as HTMLElement;
   const move=(event:TouchEvent)=>{
    if(!rail.current&&!backRail.current)return;
    const distance=navigationSwipe.current.move(event.touches[0],event.touches.length,dragActive.current);
    if(distance===undefined){cancelSwipe();return}
    if(backRail.current&&event.cancelable)event.preventDefault();
    if(rail.current)positionRail(distance);else positionBack(distance);
   };
   const end=(event:TouchEvent)=>{
    releaseTouchListeners.current?.();
    if(rail.current||backRail.current)finishSwipe(event as unknown as React.TouchEvent<HTMLElement>);
   };
   const cancel=()=>cancelSwipe();
   target.addEventListener('touchmove',move,{passive:false});
   target.addEventListener('touchend',end);
   target.addEventListener('touchcancel',cancel);
   releaseTouchListeners.current=()=>{
    target.removeEventListener('touchmove',move);
    target.removeEventListener('touchend',end);
    target.removeEventListener('touchcancel',cancel);
    releaseTouchListeners.current=null;
   };
  }
 }
 function moveSwipe(e:React.TouchEvent<HTMLElement>){
  const distance=navigationSwipe.current.move(e.touches[0],e.touches.length,dragActive.current);
  if(backRail.current){if(distance===undefined)void settleBack(false);else positionBack(distance);return}
  if(!periodSwipe&&current&&!journalScreen&&!reducedMotion()&&distance!==undefined&&distance<0&&!navBusy.current){beginBack();positionBack(distance);return}
  if(!periodSwipe||!scene.current||navBusy.current||reducedMotion())return;
  if(distance===undefined){void settleRail(false);return}
  if(!rail.current&&distance)beginRail(nextPeriod(viewValue.current,distance>0?'right':'left'),distance>0?1:-1);
  positionRail(distance);
 }
 function finishSwipe(e:React.TouchEvent<HTMLElement>){
  const activeBack=backRail.current;
  if(activeBack){navigationSwipe.current.cancel();if(e.cancelable)e.preventDefault();void settleBack(e.touches.length===0&&activeBack.distance>Math.min(90,activeBack.width*.22));return}
  const state=rail.current;
  if(state){
   navigationSwipe.current.cancel();
   if(e.cancelable)e.preventDefault();
   void settleRail(e.touches.length===0&&Math.abs(state.distance)>Math.min(90,state.width*.22));
   return;
  }
  const direction=navigationSwipe.current.finishDirection(e.changedTouches,e.touches.length,dragActive.current,sceneKey,Date.now());
  if(!direction||(direction==='right'&&!periodSwipe))return;
  if(e.cancelable)e.preventDefault();
  if(periodSwipe){openPeriod(nextPeriod(view,direction),direction);return}
  const from=sceneKey;
  const back=()=>{if(!mounted.current||JSON.stringify([pathValue.current,viewValue.current,journalScreenRef.current])!==from)return;const journal=journalScreenRef.current;if(journal){navigateJournal(journal.kind==='entry'?{kind:'archive'}:null);return}if(pathValue.current.length)void goTo(pathValue.current.slice(0,-1))};
  if(navBusy.current&&sharedNavigation.current)void sharedNavigation.current.finished.then(back);else back();
 }

 return <DndContext sensors={sensors} collisionDetection={taskCollisionDetection} measuring={{droppable:{strategy:MeasuringStrategy.Always}}} accessibility={{
  screenReaderInstructions:{draggable:'اضغط مسافة لبدء الترتيب، ثم استخدم الأسهم واضغط مسافة للإفلات. اضغط Escape للإلغاء.'},
  announcements:{
   onDragStart:()=> 'بدأ تحريك المهمة',
   onDragOver:({over})=>over?'وصلت إلى موضع إفلات':undefined,
   onDragEnd:()=> 'انتهى التحريك',
   onDragCancel:()=> 'أُلغي التحريك',
  },
 }} onDragStart={({active})=>{cancelSwipe();actionMotion.current?.cancel();dragActive.current=true;setDraggedTask(tasksValue.current.find(task=>task.id===active.id)??null)}} onDragCancel={()=>{dragActive.current=false;setDraggedTask(null)}} onDragEnd={finishDrag}><div className="app-shell"><MotionPresence>{guestDataPending&&<div className="overlay"><div className="dialog" role="dialog" aria-modal="true" aria-labelledby="guest-data-title"><h2 id="guest-data-title">بيانات الزائر محفوظة</h2><p>تعذر دمج بعض بيانات الزائر تلقائيًا. يمكنك عرضها بتسجيل الخروج على هذا الجهاز.</p><div className="dialog-actions"><button className="primary" onClick={()=>{setGuestDataPending(false);void signOut()}}>عرض بيانات الزائر</button><button className="cancel" onClick={()=>setGuestDataPending(false)}>متابعة للحساب</button></div></div></div>}</MotionPresence><MotionPresence>{vaultError&&<div className="overlay"><div className="dialog"><h2>تعذر فتح البيانات المشفرة</h2><p>تحقق من اتصالك ثم أعد المحاولة.</p><div className="dialog-actions"><button className="primary" onClick={()=>window.location.reload()}>إعادة المحاولة</button></div></div></div>}</MotionPresence><header className="floating-navigation">{periodSwipe&&<nav className="period-tabs" aria-label="عرض المهام حسب الفترة"><span ref={periodIndicator} className="period-tab-indicator" aria-hidden="true" style={indicatorGeometry(tabView)}/>{periodOrder.map(period=><button key={period??"all"} type="button" className="period-tab" aria-current={period===tabView?"page":undefined} aria-label={period===null?"المهام الرئيسية":undefined} onClick={()=>openPeriod(period)}>{period===null?<span className="home-icon" data-shared-key="crumb:home"><House size={17} aria-hidden="true"/></span>:periodLabels[period]}</button>)}</nav>} {journalScreen?<div className="task-context">
  <nav className="breadcrumbs" aria-label="المسار">
   <button type="button" className="crumb-home" aria-label="المهام الرئيسية" onClick={()=>navigateJournal(null,true)}><span className="home-icon" data-shared-key="crumb:home"><House size={17} aria-hidden="true"/></span></button>
   <ChevronLeft size={15} aria-hidden="true"/>
   <button type="button" className="crumb" onClick={()=>navigateJournal(null)}>اليوم</button>
   <ChevronLeft size={15} aria-hidden="true"/>
   {journalScreen.kind==='entry'&&<>
    <button type="button" className="crumb" onClick={()=>navigateJournal({kind:'archive'})}>اليوميات السابقة</button>
    <ChevronLeft size={15} aria-hidden="true"/>
   </>}
   <span className="crumb current" aria-current="page"><span className="crumb-surface" aria-hidden="true"/><span className="crumb-text">{journalScreen.kind==='archive'?'اليوميات السابقة':'يومية'}</span></span>
  </nav>
 </div>:null}
{!journalScreen&&<> <div className="task-context">{current&&<nav className="breadcrumbs" aria-label="مسار المهمة" tabIndex={0}><MoveDropButton id="move:home" parentId={null} className="crumb-home" onClick={()=>goTo([])} label="المهام الرئيسية"><span className="crumb-surface" aria-hidden="true"/><span className="home-icon" data-shared-key="crumb:home"><House size={17} aria-hidden="true"/></span></MoveDropButton>{path.map((id,i)=>{const task=tasks.find(t=>t.id===id);if(!task)return null;return <span className="crumb-group" key={id}><ChevronLeft size={15} aria-hidden="true"/>{i===path.length-1?<MoveDropButton id={`move:${id}`} parentId={id} className="crumb current" sharedKey={`crumb:${id}`} current label={`المهمة الحالية: ${task.title}`} onClick={()=>setShowCurrent(true)}><span className="crumb-surface" aria-hidden="true"/><span className="crumb-text">{task.title}</span></MoveDropButton>:<MoveDropButton id={`move:${id}`} parentId={id} className="crumb" sharedKey={`crumb:${id}`} label={task.title} onClick={()=>goTo(path.slice(0,i+1))}><span className="crumb-surface" aria-hidden="true"/><span className="crumb-text">{task.title}</span></MoveDropButton>}</span>})}</nav>}</div>
</>}{conversionNotice&&current?.id===conversionNotice.id&&<div className="conversion-notice" role="status">{conversionNotice.text}</div>}</header><main className={`workspace ${periodSwipe?'period-swipe':''}`} onTouchStartCapture={startSwipe} onTouchMoveCapture={moveSwipe} onTouchEndCapture={finishSwipe} onTouchCancelCapture={cancelSwipe} style={{paddingBottom:journalScreen?24:dockHeight+24}}><div ref={scene} className="content-scene" aria-busy={navigating}>
 {journalScreen&&journalScreen.kind!=='today'&&<div hidden={journalScreen.kind==='entry'}>
  <JournalArchive key={today} today={today} onOpen={date=>navigateJournal({kind:'entry',date})}/>
 </div>}
 {journalScreen&&journalScreen.kind!=='archive'&&<JournalPage key={journalScreen.date} date={journalScreen.date} editable={journalScreen.kind==='today'} dailyTasks={journalScreen.kind==='today'?tasks.filter(t=>t.isDaily&&!t.isNote).map(t=>({id:t.id,row:<div className="journal-daily-task"><button type="button" className={`check ${t.done?'checked':''}`} aria-label={t.title} aria-pressed={!!t.done} onClick={()=>void toggle(t)}><Check size={15} aria-hidden="true"/></button><button type="button" className="task-title" onClick={()=>{navigateJournal(null);openTask(t)}}>{t.title}</button><DailyCompletion task={t} today={today}/></div>})):[]}/>}
 {!journalScreen&&<>
 {current&&<div className="current-details">{editing===current.id&&<form className="edit-form current-edit" onSubmit={e=>{e.preventDefault();rename(current)}}><textarea autoFocus rows={2} value={editText} onChange={e=>{setEditText(normalizedInput(e.currentTarget));sizeText(e.currentTarget)}} onFocus={e=>sizeText(e.currentTarget)} onKeyDown={e=>{if(e.key==='Escape')setEditing(null);if(e.key==='Enter'&&(e.metaKey||e.ctrlKey)){e.preventDefault();rename(current)}}} maxLength={10000} aria-label="تعديل المهمة"/><button className="edit-save" type="submit" disabled={taskMutations.current.has(current.id)} aria-label="حفظ"><Check size={19}/></button><button className="icon-button" type="button" onClick={()=>setEditing(null)} aria-label="إلغاء"><X size={19}/></button></form>}<TaskDetails key={current.id} taskId={current.id} onDate={()=>openPicker(current,'date')} onRepeat={()=>openPicker(current,'repeat')} primaryActions={<><button className="icon-button" aria-label="تعديل المهمة" title="تعديل المهمة" disabled={taskMutations.current.has(current.id)} onClick={()=>{setEditing(current.id);setEditText(current.title)}}><Pencil size={18}/></button><button className="icon-button" aria-label={current.isNote?'تحويل إلى مهمة':'تحويل إلى نوته'} title={current.isNote?'تحويل إلى مهمة':'تحويل إلى نوته'} disabled={taskMutations.current.has(current.id)} onClick={()=>toggleNote(current)}>{current.isNote?<ListChecks size={18}/>:<FileText size={18}/>}</button></>} actions={<><button className="icon-button" aria-label="اللون" title="اللون" disabled={taskMutations.current.has(current.id)} onClick={()=>openPicker(current,'color')}><Palette size={18}/></button>{isAuthenticated&&!!current.canShare&&<button className="icon-button" aria-label="مشاركة" title="مشاركة" onClick={()=>startShare(current)}><Share2 size={18}/></button>}<button className="icon-button" aria-label="السجل" title="السجل" onClick={()=>{setHistoryOrigin(current.id);openHistory(current.id)}}><History size={18}/></button><button className="icon-button" aria-label="أرشفة المهمة" title="أرشفة المهمة" onClick={()=>setDeleting(current)}><Archive size={18}/></button></>}/></div>}
 {current&&(!!current.isDaily||!!current.isWeekly)&&<RecurrenceHistory key={`${current.id}:${current.isDaily}:${current.isWeekly}`} taskId={current.id} today={today}/>}
 {loading?<div className="loading"><span/></div>:<>
 {view&&!current&&children.length===0&&<p className="today-empty">{{today:'لا توجد مهام لهذا اليوم',week:'لا توجد مهام لهذا الأسبوع',month:'لا توجد مهام لهذا الشهر'}[view]}</p>}
 {view==='today'&&!current&&<div className="cards journal-cards"><DailyJournal date={today} onOpen={()=>navigateJournal({kind:'today',date:today})} onArchive={()=>navigateJournal({kind:'archive'})}/></div>}
 {view?<div className="cards active-cards">{active.map((task,i)=>card(task,activeSlots[i]))}</div>:<SortableContext items={(!current?homeItems.map(item=>item.id):active.map(t=>t.id))} strategy={rectSortingStrategy}><div className="cards active-cards">{!isAuthenticated&&!current&&<a className="task-card login-task-card" href="/signin-with-chatgpt?return_to=%2F" target="_top" aria-label="تسجيل الدخول"><StoneSurface id="system:login"/><span className="card-top"><span className="task-title">تسجيل الدخول</span></span></a>}{!current?homeItems.map(item=><SortableCard key={item.id} task={item.task} group="active" disabled={reorderBusy||navigating||!!moveNotice}>{card(item.task,activeSlotsById.get(item.id)!)}</SortableCard>):active.map((task,i)=><SortableCard key={task.id} task={task} group="active" disabled={reorderBusy||navigating||!!moveNotice}>{card(task,activeSlots[i])}</SortableCard>)}</div></SortableContext>}
 <section className="completed" hidden={!completed.length}><button className="completed-heading" aria-expanded={showDone} data-shared-key="completed-heading" onClick={()=>setShowDone(!showDone)}><span>المكتملة</span><ChevronDown size={18} className={showDone?'':'collapsed'}/></button><div className={`completed-content ${showDone?'is-open':''}`} inert={!showDone} aria-hidden={!showDone}><div>{view?<div className="cards">{completed.map((task,i)=>card(task,completedSlots[i]))}</div>:<SortableContext items={completed.map(t=>t.id)} strategy={rectSortingStrategy}><div className="cards">{completed.map((task,i)=><SortableCard key={task.id} task={task} group="completed" disabled={reorderBusy||navigating||!showDone||!!moveNotice}>{card(task,completedSlots[i])}</SortableCard>)}</div></SortableContext>}</div></div></section>
 {!view&&<DeletedTasks revision={mutationVersion} parentId={parentId} onChange={()=>{setMutationVersion(value=>value+1);void refresh()}}/>}
 </>}
 </>}
 </div></main>{portalTarget&&createPortal(<div ref={dock} hidden={!!journalScreen||(!!current&&(!!current.isDaily||!!current.isWeekly||!!current.repeatInterval))} inert={navigating} className={`composer-dock ${keyboardInset?'keyboard-open':''}`} style={{bottom:keyboardInset}}><form className="composer" onSubmit={e=>{e.preventDefault();void add('task')}}><textarea ref={input} rows={1} value={draft} onChange={e=>{setDraft(normalizedInput(e.currentTarget));sizeText(e.currentTarget)}} enterKeyHint="enter" onKeyDown={e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)&&!e.nativeEvent.isComposing){e.preventDefault();e.currentTarget.form?.requestSubmit()}}} placeholder={current?'أضف خطوة...':'أضف مهمة...'} maxLength={10000} aria-label={current?'إضافة خطوة':'إضافة مهمة'}/>{(command==='ربط'||command==='خروج')&&<button className="command-button" type="button" aria-label={command==='ربط'?'ربط ChatGPT':'تسجيل الخروج'} onClick={()=>{input.current?.blur();if(command==='ربط'){setLinkOpen(true);navigator.clipboard.writeText(connectionPrompt(window.location.origin)).then(()=>setConnectionCopied(true)).catch(()=>setConnectionCopied(false))}else signOut()}}>{command==='ربط'?<Link2 size={20}/>:<LogOut size={20}/>}</button>}<QuickAdd disabled={!draft.trim()||creating||command==='ربط'||command==='خروج'||navigating} saving={creating} onAdd={kind=>void add(kind)}/></form></div>,portalTarget)}
 <MotionPresence>{linkOpen&&<div className="overlay" onClick={()=>setLinkOpen(false)}><div className="dialog" role="dialog" aria-modal="true" aria-labelledby="link-title" onClick={e=>e.stopPropagation()}><button className="dialog-close icon-button" onClick={()=>setLinkOpen(false)} aria-label="إغلاق"><X size={19}/></button><div className="dialog-icon"><Link2 size={20}/></div><h2 id="link-title">ربط ChatGPT</h2><p>{connectionCopied?'تم نسخ الطلب. الصقه في محادثة جديدة واختر Plugin Creator.':'انسخ الطلب والصقه في محادثة جديدة.'}</p><textarea className="share-url link-prompt" readOnly rows={6} value={connectionPrompt(window.location.origin)} aria-label="طلب الربط" onFocus={e=>e.currentTarget.select()}/><div className="dialog-actions"><button className="primary" onClick={async()=>{try{await navigator.clipboard.writeText(connectionPrompt(window.location.origin));setConnectionCopied(true)}catch{setConnectionCopied(false)}}}><Copy size={16}/><span key={connectionCopied?'copied':'copy'} className="feedback-label">{connectionCopied?'تم النسخ':'نسخ الرابط'}</span></button><a className="cancel link-action" href="https://chatgpt.com/plugins" target="_blank" rel="noopener noreferrer">ChatGPT</a></div></div></div>}</MotionPresence>
 <MotionPresence>{showCurrent&&current&&<div className="overlay" onClick={()=>setShowCurrent(false)}><div className="dialog current-dialog" role="dialog" aria-modal="true" aria-label="المهمة الحالية" onClick={e=>e.stopPropagation()}><button className="dialog-close icon-button" onClick={()=>setShowCurrent(false)} aria-label="إغلاق"><X size={19}/></button><p>{current.title}</p></div></div>}</MotionPresence>
 <MotionPresence>{picker?.type==='repeat'&&<div className="overlay" onClick={()=>setPicker(null)}><div className="dialog recurrence-dialog" role="dialog" aria-modal="true" aria-label="تكرار" onClick={event=>event.stopPropagation()}><button type="button" className="dialog-close icon-button" aria-label="إغلاق" onClick={()=>setPicker(null)}><X size={19}/></button><h2>تكرار</h2>{([['none','بدون تكرار'],['daily','يومياً'],['weekly','أسبوعياً']] as const).map(([mode,label])=><button key={mode} type="button" className="recurrence-option" aria-pressed={(!picker.task.repeatInterval&&(picker.task.isDaily?'daily':picker.task.isWeekly?'weekly':'none')===mode)} onClick={()=>saveDates(picker.task,picker.task.startDate,picker.task.dueDate,mode,null)}>{label}</button>)}<button type="button" className="recurrence-option" aria-pressed={picker.task.repeatInterval==='monthly'} onClick={()=>saveDates(picker.task,picker.task.startDate,picker.task.dueDate,'none','monthly')}>شهرياً</button><button type="button" className="recurrence-option" aria-expanded={customRepeatOpen} onClick={()=>setCustomRepeatOpen(value=>!value)}>كل فترة مخصصة</button>{customRepeatOpen&&<form className="recurrence-custom" onSubmit={event=>{event.preventDefault();const days=Number(customRepeat);if(Number.isSafeInteger(days)&&days>0)void saveDates(picker.task,picker.task.startDate,picker.task.dueDate,'none',days)}}><label>كل كم يوم تحتاج المهمة تظهر من جديد<input type="number" min="1" step="1" required value={customRepeat} onChange={event=>setCustomRepeat(event.target.value)} /></label><button type="submit" className="date-save">حفظ</button></form>}</div></div>}</MotionPresence>
 <MotionPresence>{picker?.type==='date'&&<TaskDatePicker key={picker.task.id} startDate={picker.task.startDate} dueDate={picker.task.dueDate} isDaily={!!picker.task.isDaily} isWeekly={!!picker.task.isWeekly} busy={taskMutations.current.has(picker.task.id)} onClose={()=>setPicker(null)} onSave={(start,end,repeat)=>saveDates(picker.task,start,end,repeat)}/>}</MotionPresence>
 <MotionPresence>{picker?.type==='color'&&<div className="overlay" onClick={()=>setPicker(null)}><div className="dialog color-dialog" role="dialog" aria-modal="true" aria-label="لون المهمة" onClick={e=>e.stopPropagation()}><button className="dialog-close icon-button" onClick={()=>setPicker(null)} aria-label="إغلاق"><X size={19}/></button><span className="dialog-icon"><Palette size={20}/></span><div className="color-grid"><button className="color-choice color-none" aria-label="بدون لون" aria-pressed={!picker.task.color} onClick={()=>saveColor(picker.task,null)} disabled={taskMutations.current.has(picker.task.id)}>{!picker.task.color&&<Check size={19}/>}</button>{taskColors.map(c=><button key={c.id} className="color-choice is-colored" aria-label={c.name} aria-pressed={picker.task.color===c.id} style={{'--task-bg-light':c.background,'--task-bg-dark':c.dark,'--task-border-light':c.border,'--task-border-dark':c.darkBorder,'--task-fg-light':readableText(c.background),'--task-fg-dark':readableText(c.dark)} as React.CSSProperties} onClick={()=>saveColor(picker.task,c.id)} disabled={taskMutations.current.has(picker.task.id)}>{picker.task.color===c.id&&<Check size={19}/>}</button>)}</div></div></div>}</MotionPresence>
 <MotionPresence>{isAuthenticated&&profile===null&&<div className="overlay"><form className="dialog" onSubmit={saveName}><h2>اسمك الأول</h2><input className="dialog-input" autoFocus value={nameDraft} onChange={e=>setNameDraft(normalizedInput(e.currentTarget))} maxLength={60} aria-label="اسمك الأول"/><div className="dialog-actions"><button className="primary" type="submit" disabled={!nameDraft.trim()}>حفظ</button></div>{profileError&&<p className="dialog-error">تعذر الحفظ</p>}</form></div>}</MotionPresence>
 <MotionPresence>{profile===undefined&&profileError&&<div className="overlay"><div className="dialog"><p>تعذر الاتصال</p><div className="dialog-actions"><button className="primary" onClick={()=>window.location.reload()}>إعادة المحاولة</button></div></div></div>}</MotionPresence>
 <MotionPresence>{inviteError&&<div className="overlay" onClick={()=>setInviteError(false)}><div className="dialog" role="dialog" aria-modal="true" onClick={e=>e.stopPropagation()}><h2>الرابط غير متاح</h2><div className="dialog-actions"><button className="primary" onClick={()=>setInviteError(false)}>حسنًا</button></div></div></div>}</MotionPresence>
 <MotionPresence>{share&&<div className="overlay" onClick={()=>{shareRequest.current++;setShare(null)}}><div className="dialog share-dialog" role="dialog" aria-modal="true" aria-labelledby="share-title" onClick={e=>e.stopPropagation()}><button className="dialog-close icon-button" onClick={()=>{shareRequest.current++;setShare(null)}} aria-label="إغلاق"><X size={19}/></button><div className="dialog-icon"><Share2 size={20}/></div><h2 id="share-title">مشاركة</h2><p>الرابط صالح خمس دقائق. من ينضم خلالها يستطيع مواصلة تعديل المهمة وخطواتها حتى إيقاف المشاركة.</p><AutoHeight><SoftChange changeKey={`${share.loading}:${share.confirmRevoke}`} >{share.loading?<div className="dialog-wait">...</div>:<><input className="share-url" readOnly value={share.url} aria-label="رابط المشاركة" onFocus={e=>e.currentTarget.select()}/>{share.expiresAt!==null&&<InvitationExpiry expiresAt={share.expiresAt} onExpire={()=>setShare(current=>current?.expiresAt===share.expiresAt?{...current,expiresAt:0}:current)}/>}<div className="dialog-actions">{share.expiresAt===0&&<button className="cancel" onClick={()=>startShare(share.task)}>إنشاء رابط جديد</button>}{nativeShare&&<button className="cancel share-native" disabled={!share.url||!share.expiresAt||share.expiresAt<=Date.now()} onClick={nativeSend}><Share2 size={16}/>مشاركة</button>}<button className="primary" disabled={!share.url||!share.expiresAt||share.expiresAt<=Date.now()} onClick={copyShare}><Copy size={16}/><span key={share.copied?'copied':'copy'} className="feedback-label">{share.copied?'تم النسخ':'نسخ الرابط'}</span></button></div>{share.confirmRevoke?<div className="revoke-confirm"><span>إيقاف كل روابط هذه المهمة؟</span><button onClick={revokeShare}>إيقاف</button><button onClick={()=>setShare({...share,confirmRevoke:false})}>إلغاء</button></div>:<button className="revoke-link" onClick={()=>setShare({...share,confirmRevoke:true})}>إيقاف روابط هذه المهمة</button>}</>}{shareError&&<p className="dialog-error">{shareError}</p>}</SoftChange></AutoHeight></div></div>}</MotionPresence>
 <MotionPresence>{historyView&&<div className="overlay" onClick={()=>{historyRequest.current++;setHistoryView(null)}}><div className="dialog history-dialog" role="dialog" aria-modal="true" aria-labelledby="history-title" onClick={e=>e.stopPropagation()}><button className="dialog-close icon-button" onClick={()=>{historyRequest.current++;setHistoryView(null)}} aria-label="إغلاق"><X size={19}/></button><div className="history-header"><div className="dialog-icon"><History size={20}/></div><h2 id="history-title">السجل</h2>{historyOrigin&&<button className="history-scope" onClick={()=>openHistory(historyView.taskId?null:historyOrigin)}>{historyView.taskId?'السجل الكامل':'سجل المهمة'}</button>}</div><AutoHeight className="history-size"><SoftChange changeKey={`${historyView.taskId}:${historyView.loading}:${historyView.items.length}`}><div className="history-list">{historyView.items.map(item=><div className="history-item" key={item.id}><div className="history-line"><strong>{item.actorName}</strong><span>{({created:'أضاف',edited:'عدّل',completed:'أنجز',reopened:'أعاد فتح',deleted:'حذف',archived:'أرشف',restored:'استعاد',scheduled:'غيّر التواريخ لـ',colored:'غيّر لون',described:'عدّل وصف',attached:'أضاف مرفقًا إلى',detached:'أزال مرفقًا من',shared:'أنشأ رابطًا لـ',joined:'انضم إلى',unshared:'أوقف روابط'} as Record<string,string>)[item.action]||item.action}</span><span className="history-title">{item.taskTitle}</span></div>{(item.action==='edited'||item.action==='described')&&item.beforeValue&&<div className="history-before">{item.beforeValue}</div>}{item.action==='scheduled'&&<div className="history-before history-dates">{scheduleHistory(item.beforeValue)} ← {scheduleHistory(item.afterValue)}</div>}{item.action==='colored'&&<div className="history-before">{taskColors.find(c=>c.id===item.beforeValue)?.name||'بدون لون'} ← {taskColors.find(c=>c.id===item.afterValue)?.name||'بدون لون'}</div>}<JournalDate date={saudiDate(item.createdAt)} timestamp={item.createdAt}/></div>)}{historyView.loading&&<p className="history-empty">...</p>}{!historyView.loading&&!historyView.items.length&&!historyView.error&&<p className="history-empty">لا يوجد نشاط بعد</p>}{historyView.error&&<p className="history-empty">تعذر عرض السجل</p>}{historyView.hasMore&&<button className="load-more" onClick={()=>openHistory(historyView.taskId,historyView.items)}>المزيد</button>}</div></SoftChange></AutoHeight></div></div>}</MotionPresence>
 <MotionPresence>{deleting&&<div className="overlay" onClick={()=>setDeleting(null)}><div role="dialog" aria-modal="true" aria-labelledby="delete-title" className="dialog" onClick={e=>e.stopPropagation()}><button className="dialog-close icon-button" onClick={()=>setDeleting(null)} aria-label="إغلاق"><X size={19}/></button><div className="dialog-icon"><Archive size={21}/></div><h2 id="delete-title">أرشفة المهمة؟</h2><p>ستُنقل هذه المهمة وخطواتها إلى المؤرشفة.</p><div className="dialog-actions"><button className="cancel" onClick={()=>setDeleting(null)}>إلغاء</button><button className="delete" disabled={busy} onClick={remove}>أرشفة</button></div></div></div>}</MotionPresence><MotionPresence>{!online&&<div className="toast" style={{bottom:dockHeight+keyboardInset+12}}>تعذر الاتصال، حاول مجددًا</div>}</MotionPresence></div>{portalTarget&&createPortal(<DragOverlay zIndex={60} dropAnimation={null} adjustScale={false} style={{pointerEvents:'none'}}>
  {draggedTask&&<DragPreview>{card(draggedTask,'drag-preview')}</DragPreview>}
 </DragOverlay>,portalTarget)}</DndContext>
}
