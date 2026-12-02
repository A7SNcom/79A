'use client';

import { decryptAttachment, decryptVault, encryptAttachment, encryptVault, type AttachmentEnvelope, type VaultEnvelope } from './e2ee';
import { assertEncryptedAppData, emptyEncryptedAppData, type EncryptedAppData, type VaultActivity, type VaultAttachment, type VaultTask } from './encrypted-vault-model';
import { VIEW_IDS } from './view-order';
import { intervalOccurrence, recurrenceKey, saudiDate } from './recurrence';

let nativeFetch: typeof fetch | null = null;
function baseFetch(input:RequestInfo|URL,init?:RequestInit){if(!nativeFetch)nativeFetch=window.fetch.bind(window);return nativeFetch(input,init)}
type Snapshot = { vaultId: string; isGuest: boolean; guestDataPending?: boolean; envelope: VaultEnvelope | null; revision: number; updatedAt: number | null };
type LegacyExport = { tasks: VaultTask[]; details: Array<{taskId:string,description:string}>; attachments: Array<{id:string,taskId:string,kind:'file'|'link',name:string,url:string|null,mime:string|null,size:number|null,width:number|null,height:number|null,createdAt:number}>; activity:VaultActivity[]; recurrenceChecks:EncryptedAppData['recurrenceChecks']; journals:Array<{date:string,content:string,updatedAt:number}>; order:Array<{taskId:string,position:number}>; profile:{name:string|null}|null };

type Runtime = { key:CryptoKey; vaultId:string; data:EncryptedAppData; revision:number; queue:Promise<void>; requestQueue:Promise<void>; stopped:boolean };
let runtime:Runtime|null=null;
const json = (body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
type RequestBody = { action?: string; title?: string; parentId?: string | null; done?: boolean; note?: boolean; dueDate?: string | null; ids?: string[]; id?: string; startDate?: string | null; repeat?: string; repeatInterval?: 'monthly' | number | null; color?: string | null; name?: string; date?: string; content?: string; description?: string; url?: string; text?: string; taskId?: string };
const readBody = async (request:unknown): Promise<RequestBody> => { try { const copy=(request as {clone:()=>{text:()=>Promise<string>}}).clone();return JSON.parse(await copy.text()) as RequestBody; } catch { return {}; } };
const id = () => crypto.randomUUID();
const dateNow = () => Date.now();
const taskDefaults = (title:string,parentId:string|null,done:number,isNote:number,createdAt:number):VaultTask => ({id:id(),parentId,title,done,createdAt,deletedAt:null,startDate:null,dueDate:null,color:null,isDaily:0,isWeekly:0,repeatSince:null,dailyAnchor:null,weeklyAnchor:null,isNote,dailyCompleted:0,sortOrder:null,canShare:0});
function taskRows(data:EncryptedAppData){
 const today=saudiDate(),week=recurrenceKey('weekly',today);
 return data.tasks.filter(task=>task.deletedAt===null).sort((a,b)=>(a.sortOrder??a.createdAt)-(b.sortOrder??b.createdAt)||a.createdAt-b.createdAt||a.id.localeCompare(b.id)).map(task=>{
  if(task.repeatInterval){const occurrence=intervalOccurrence(saudiDate(task.repeatSince??task.createdAt),today,task.repeatInterval);const storedKind=task.scheduleEpoch||'interval';const done=occurrence?data.recurrenceChecks.find(row=>row.taskId===task.id&&row.kind===storedKind&&row.date===occurrence)?.done??0:0;return {...task,done}}
  if(!task.isDaily&&!task.isWeekly)return task;
  const kind=task.isDaily?'daily':'weekly';
  const schedule=[...data.activity].reverse().find(item=>item.taskId===task.id&&item.action==='scheduled'&&item.createdAt===task.repeatSince);
  let storageKind=task.scheduleEpoch||kind;try{const epoch=JSON.parse(schedule?.afterValue||'{}').epoch;if(!task.scheduleEpoch&&typeof epoch==='string')storageKind=epoch}catch{}
  const occurrence=task.isDaily?today:week;
  const checks=data.recurrenceChecks.filter(row=>row.taskId===task.id&&row.kind===storageKind);
  return {...task,done:checks.find(row=>row.date===occurrence)?.done??0,dailyCompleted:task.isDaily?checks.filter(row=>row.done&&row.date<=today).length:task.dailyCompleted};
 });
}

async function syncRemote(state:Runtime){
 await state.queue.catch(()=>{});
 const response=await baseFetch('/api/vault',{cache:'no-store'});if(!response.ok)throw new Error('vault_sync_failed');
 const snapshot=await response.json() as Snapshot;
 if(snapshot.revision<=state.revision||!snapshot.envelope)return;
 const fresh=await decryptVault<EncryptedAppData>(state.key,snapshot.envelope);assertEncryptedAppData(fresh);
 state.data=fresh;state.revision=snapshot.revision;
}

async function uploadLegacyFile(vaultId:string,key:CryptoKey,fileId:string,bytes:Uint8Array){
 const encrypted=await encryptAttachment(key,fileId,bytes);
 const response=await baseFetch(`/api/vault/attachments/${fileId}`,{method:'PUT',headers:{'Content-Type':'application/octet-stream'},body:encrypted.ciphertext as unknown as BodyInit,cache:'no-store'});
 if(!response.ok)throw new Error('legacy_attachment_encryption_failed');
 return encrypted.envelope;
}

async function retireLegacyPlaintext(vaultId:string,key:CryptoKey,data:EncryptedAppData,revision:number){
 const verifyResponse=await baseFetch('/api/vault',{cache:'no-store'});
 if(!verifyResponse.ok)throw new Error('vault_verify_failed');
 const verified=await verifyResponse.json() as Snapshot;
 if(!verified.envelope||verified.revision!==revision)throw new Error('vault_verify_failed');
 const verifiedData=await decryptVault<EncryptedAppData>(key,verified.envelope);assertEncryptedAppData(verifiedData);
 const canonical=(value:unknown):string=>{const normalize=(item:unknown):unknown=>Array.isArray(item)?item.map(normalize):item&&typeof item==='object'?Object.fromEntries(Object.keys(item).sort().map(name=>[name,normalize((item as Record<string,unknown>)[name])])):item;return JSON.stringify(normalize(JSON.parse(JSON.stringify(value))))};
 if(canonical(verifiedData)!==canonical(data))throw new Error('vault_verify_mismatch');
 let more=true;
 while(more){
  const finalized=await baseFetch('/api/vault/finalize',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({confirm:'I_HAVE_VERIFIED_MY_ENCRYPTED_VAULT',revision}),cache:'no-store'});
  if(!finalized.ok)throw new Error('legacy_data_retirement_failed');
  const result=await finalized.json() as {ok?:boolean;more?:boolean};more=!!result.more;
 }
 data.legacyDataRetirementPending=false;
 const envelope=await encryptVault(key,data);
 const savedResponse=await baseFetch('/api/vault',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({envelope,revision}),cache:'no-store'});
 if(!savedResponse.ok)throw new Error('vault_retirement_marker_failed');
 const saved=await savedResponse.json() as {revision:number;updatedAt:number};
 return saved.revision;
}

function hasLegacyData(legacy:LegacyExport){
 return legacy.tasks.length>0||legacy.details.length>0||legacy.attachments.length>0||legacy.activity.length>0||legacy.recurrenceChecks.length>0||legacy.journals.length>0||legacy.order.length>0||!!legacy.profile;
}

async function importLegacyData(vaultId:string,key:CryptoKey,data:EncryptedAppData,legacy:LegacyExport,isGuest:boolean){
 data.activity.push(...legacy.activity);
 const importedTasks=legacy.tasks.map(task=>{
  let scheduleEpoch:string|null=null;
  if(task.isDaily||task.isWeekly){const last=[...legacy.activity].reverse().find(item=>item.taskId===task.id&&item.action==='scheduled');try{const value=JSON.parse(last?.afterValue||'{}');if(typeof value.epoch==='string')scheduleEpoch=value.epoch}catch{}}
  return {...task,canShare:0,scheduleEpoch};
 });
 const taskIds=new Set(data.tasks.map(task=>task.id));
 for(const task of importedTasks){if(!taskIds.has(task.id)){data.tasks.push(task);taskIds.add(task.id)}}
 for(const entry of legacy.details){const target=data.details[entry.taskId]??={description:'',attachments:[]};if(!target.description)target.description=entry.description||''}
 for(const attachment of legacy.attachments){
  const item:VaultAttachment={id:attachment.id,kind:attachment.kind,name:attachment.name,url:attachment.kind==='link'?attachment.url:null,mime:attachment.mime,size:attachment.size,width:attachment.width,height:attachment.height,createdAt:attachment.createdAt};
  if(attachment.kind==='file'){
   const source=await baseFetch(`/api/vault/legacy-export/attachments/${encodeURIComponent(attachment.id)}?taskId=${encodeURIComponent(attachment.taskId)}`,{cache:'no-store'});
   if(!source.ok)throw new Error('legacy_attachment_read_failed');
   const plain=new Uint8Array(await source.arrayBuffer());
   try{item.encrypted=await uploadLegacyFile(vaultId,key,attachment.id,plain)}finally{plain.fill(0)}
  }
  const detail=data.details[attachment.taskId]??={description:'',attachments:[]};
  if(!detail.attachments.some(existing=>existing.id===item.id))detail.attachments.push(item);
 }
 const checks=new Set(data.recurrenceChecks.map(row=>`${row.taskId}\0${row.kind}\0${row.date}`));
 for(const row of legacy.recurrenceChecks){const key=`${row.taskId}\0${row.kind}\0${row.date}`;if(!checks.has(key)){data.recurrenceChecks.push(row);checks.add(key)}}
 for(const journal of legacy.journals){const existing=data.journals[journal.date];if(!existing)data.journals[journal.date]={content:journal.content,updatedAt:journal.updatedAt};else if(journal.content&&journal.content!==existing.content){const pieces=[existing.content,journal.content].filter(Boolean);data.journals[journal.date]={content:[...new Set(pieces)].join('\n\n'),updatedAt:Math.max(existing.updatedAt,journal.updatedAt)}}}
 for(const row of legacy.order){if(row.taskId===VIEW_IDS.today)data.viewPositions.today=row.position;else if(row.taskId===VIEW_IDS.week)data.viewPositions.week=row.position;else{const task=data.tasks.find(item=>item.id===row.taskId);if(task)task.sortOrder=row.position}}
 if(legacy.profile)data.profile={name:legacy.profile.name};else if(isGuest&&!data.profile.name)data.profile={name:'زائر'};
}

export async function initializeEncryptedVault(vaultId:string,key:CryptoKey):Promise<{data:EncryptedAppData;revision:number;guestDataPending:boolean}> {
 const response=await baseFetch('/api/vault',{cache:'no-store'});if(!response.ok)throw new Error('vault_read_failed');
 const snapshot=await response.json() as Snapshot;
 let data:EncryptedAppData;
 if(snapshot.envelope){
  data=await decryptVault<EncryptedAppData>(key,snapshot.envelope);assertEncryptedAppData(data);
  const revision=data.legacyDataRetirementPending?await retireLegacyPlaintext(vaultId,key,data,snapshot.revision):snapshot.revision;
  if(data.legacyDataRetirementPending)return {data,revision,guestDataPending:!!snapshot.guestDataPending};
  const legacyResponse=await baseFetch('/api/vault/legacy-export',{cache:'no-store'});
  if(!legacyResponse.ok)throw new Error('legacy_export_failed');
  const legacy=await legacyResponse.json() as LegacyExport;
  if(!hasLegacyData(legacy))return {data,revision,guestDataPending:!!snapshot.guestDataPending};
  await importLegacyData(vaultId,key,data,legacy,false);
  data.legacyDataRetirementPending=true;
  const envelope=await encryptVault(key,data);
  const save=await baseFetch('/api/vault',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({envelope,revision}),cache:'no-store'});
  if(!save.ok)throw new Error('vault_legacy_merge_failed');
  const saved=await save.json() as {revision:number;updatedAt:number};
  const finalRevision=await retireLegacyPlaintext(vaultId,key,data,saved.revision);
  return {data,revision:finalRevision,guestDataPending:!!snapshot.guestDataPending};
 }
 const legacyResponse=await baseFetch('/api/vault/legacy-export',{cache:'no-store'});
 if(!legacyResponse.ok)throw new Error('legacy_export_failed');
 const legacy=await legacyResponse.json() as LegacyExport;
 data=emptyEncryptedAppData();
 await importLegacyData(vaultId,key,data,legacy,snapshot.isGuest);
 data.legacyDataRetirementPending=true;
 const encrypted=await encryptVault(key,data);
 const save=await baseFetch('/api/vault',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({envelope:encrypted,revision:snapshot.revision}),cache:'no-store'});
 if(!save.ok)throw new Error('vault_initial_save_failed');
 const saved=await save.json() as {revision:number;updatedAt:number};
 const finalRevision=await retireLegacyPlaintext(vaultId,key,data,saved.revision);
 return {data,revision:finalRevision,guestDataPending:!!snapshot.guestDataPending};
}

function log(data:EncryptedAppData,task:VaultTask,action:string,beforeValue:string|null=null,afterValue:string|null=null){
 data.activity.push({id:id(),taskId:task.id,actorName:data.profile.name||'مستخدم حصى',action,taskTitle:task.title,beforeValue,afterValue,createdAt:dateNow()});
}
function filteredActivity(data:EncryptedAppData,params:URLSearchParams){
 const taskId=params.get('taskId'),before=Number(params.get('before')||Number.MAX_SAFE_INTEGER),beforeId=params.get('beforeId');
 const rows=[...data.activity].filter(row=>(!taskId||row.taskId===taskId)&&(row.createdAt<before||(row.createdAt===before&&(!beforeId||row.id<beforeId)))).sort((a,b)=>b.createdAt-a.createdAt||b.id.localeCompare(a.id));
 return {items:rows.slice(0,100),hasMore:rows.length>100};
}
function compatibilityFetch(input:RequestInfo|URL,init?:RequestInit):Promise<Response>{
 const absolute=input instanceof Request?input:new URL(String(input),location.href).toString();
 const original=input instanceof Request?input:new Request(absolute,init);
 const url=new URL(original.url);const method=(init?.method||original.method||'GET').toUpperCase();
 if(!url.pathname.startsWith('/api/')||url.pathname.startsWith('/api/vault')||url.pathname==='/api/guest-session')return baseFetch(input,init);
 if(!runtime||runtime.stopped)return Promise.resolve(json({error:'vault_locked'},423));
 const state=runtime;const params=url.searchParams;
 const persist=async()=>{state.queue=state.queue.catch(()=>{}).then(async()=>{
  if(state.stopped)throw new Error('vault_locked');
  const envelope=await encryptVault(state.key,state.data);
  const response=await baseFetch('/api/vault',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({envelope,revision:state.revision}),cache:'no-store'});
  if(!response.ok)throw new Error(response.status===409?'vault_conflict':'vault_write_failed');
  const saved=await response.json() as {revision:number;updatedAt:number};state.revision=saved.revision;
 });await state.queue;};
 const execute=async():Promise<Response>=>{
  const body=method==='GET'||method==='HEAD'?{}:await readBody(original.clone());
  if(url.pathname==='/api/tasks'&&method==='GET'){
   await syncRemote(state);
   const own=taskRows(state.data).map(task=>({...task,canShare:1})),response=await baseFetch('/api/vault/share',{cache:'no-store'});
   if(!response.ok)return json(own);
   const payload=await response.json() as {shares:Array<{tasks:VaultTask[];recurrenceChecks:EncryptedAppData['recurrenceChecks'];activity:VaultActivity[]}>};
   const known=new Set(own.map(task=>task.id));
   return json([...own,...payload.shares.flatMap(share=>taskRows({...emptyEncryptedAppData(),tasks:share.tasks,recurrenceChecks:share.recurrenceChecks,activity:share.activity}).filter(task=>!known.has(task.id)))]);
  }
  if(url.pathname==='/api/tasks'&&method==='POST'){
   const action=body.action as string;
   if(action==='create'){
    if(body.parentId&&!state.data.tasks.some(task=>task.id===body.parentId)){
     const response=await baseFetch('/api/vault/share',{cache:'no-store'});if(!response.ok)return response;
     const payload=await response.json() as {shares:Array<{ownerId:string;revision:number;tasks:VaultTask[]}>};
     const share=payload.shares.find(item=>item.tasks.some(task=>task.id===body.parentId));if(!share)return json({error:'not_found'},404);
     return baseFetch('/api/vault/share',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'update',ownerId:share.ownerId,revision:share.revision,taskId:body.parentId,createTitle:body.title,createNote:body.note})});
    }
    const parent=body.parentId?state.data.tasks.find(row=>row.id===body.parentId&&row.deletedAt===null):null;
    if(body.parentId&&(!parent||parent.isDaily||parent.isWeekly||parent.repeatInterval))return json({error:'invalid_parent'},400);
    const task=taskDefaults(String(body.title||'').trim(),body.parentId??null,body.done?1:0,body.note?1:0,dateNow());if(!task.title)return json({error:'invalid'},400);task.dueDate=body.dueDate??null;state.data.tasks.push(task);log(state.data,task,'created');if(task.done)log(state.data,task,'completed','0','1');await persist();return json(task);
   }
   if(action==='reorder'&&Array.isArray(body.ids)){
    body.ids.forEach((taskId:string,index:number)=>{const task=state.data.tasks.find(row=>row.id===taskId);if(task)task.sortOrder=index*1000;if(taskId===VIEW_IDS.today)state.data.viewPositions.today=index*1000;if(taskId===VIEW_IDS.week)state.data.viewPositions.week=index*1000});await persist();return json({ok:true});
   }
   if(action==='restore'||action==='delete'){
    const archived=state.data.tasks.find(row=>row.id===body.id&&row.deletedAt!==null);
    if(!archived)return json({error:'archive_required'},409);
    const subtree=new Set([archived.id]);
    let changed=true;
    while(changed){changed=false;for(const child of state.data.tasks)if(child.parentId&&subtree.has(child.parentId)&&!subtree.has(child.id)){subtree.add(child.id);changed=true}}
    if(action==='restore'){
     if(archived.parentId&&state.data.tasks.some(row=>row.id===archived.parentId&&row.deletedAt!==null))return json({error:'parent_archived'},409);
     if(archived.parentId&&!state.data.tasks.some(row=>row.id===archived.parentId))archived.parentId=null;
     const timestamp=archived.deletedAt,batch=archived.archivedBy;
     for(const row of state.data.tasks){
      if(!subtree.has(row.id))continue;
      const inBatch=batch?row.archivedBy===batch:!row.archivedBy&&row.deletedAt===timestamp;
      if(inBatch){row.deletedAt=null;row.archivedBy=null}
     }
     const parent=state.data.tasks.find(row=>row.id===archived.parentId&&row.deletedAt===null);
     if(parent&&!archived.isNote)parent.done=0;
     log(state.data,archived,'restored');
    }else{
     if(state.data.tasks.some(row=>subtree.has(row.id)&&row.deletedAt===null))return json({error:'archive_required'},409);
     const attachments=[...subtree].flatMap(taskId=>state.data.details[taskId]?.attachments.filter(item=>item.kind==='file').map(item=>item.id)||[]);
     state.data.tasks=state.data.tasks.filter(row=>!subtree.has(row.id));
     state.data.recurrenceChecks=state.data.recurrenceChecks.filter(row=>!subtree.has(row.taskId));
     for(const taskId of subtree)delete state.data.details[taskId];
     log(state.data,archived,'deleted');
     await persist();
     await Promise.allSettled(attachments.map(fileId=>baseFetch(`/api/vault/attachments/${fileId}`,{method:'DELETE'})));
     return json({ok:true});
    }
    await persist();return json({ok:true});
   }
   const task=state.data.tasks.find(row=>row.id===body.id&&row.deletedAt===null);
   if(!task){
    const response=await baseFetch('/api/vault/share',{cache:'no-store'});if(!response.ok)return response;
    const payload=await response.json() as {shares:Array<{ownerId:string;revision:number;tasks:VaultTask[]}>};
    const share=payload.shares.find(item=>item.tasks.some(row=>row.id===body.id));if(!share)return json({error:'not_found'},404);
    const change=action==='rename'?{title:body.title}:action==='toggle'?{done:body.done}:action==='note'?{note:body.note}:action==='color'?{color:body.color}:action==='schedule'?{startDate:body.startDate,dueDate:body.dueDate,repeat:body.repeat,repeatInterval:body.repeatInterval??null}:action==='archive'?{archive:true}:action==='move'?{moveTo:body.parentId}:null;
    if(!change)return json({error:'unsupported'},400);
    return baseFetch('/api/vault/share',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'update',ownerId:share.ownerId,revision:share.revision,taskId:body.id,...change})});
   }
   if(action==='move'){
    const parentId=body.parentId;
    if(parentId!==null&&typeof parentId!=='string')return json({error:'invalid'},400);
    const liveTasks=new Map(state.data.tasks.filter(row=>row.deletedAt===null).map(row=>[row.id,row]));
    const parent=parentId===null?undefined:liveTasks.get(parentId);
    if((parentId!==null&&!parent)||(parent&&(parent.isDaily||parent.isWeekly||parent.repeatInterval))){
     return json({error:'invalid_destination'},409);
    }
    const seen=new Set([task.id]);
    for(let ancestor=parent;ancestor;ancestor=ancestor.parentId?liveTasks.get(ancestor.parentId):undefined){
     if(seen.has(ancestor.id))return json({error:'invalid_destination'},409);
     seen.add(ancestor.id);
    }
    const before=task.parentId;
    if(before===parentId)return json({ok:true});
    let lastPosition=dateNow();
    for(const sibling of liveTasks.values()){
     if(sibling.parentId===parentId)lastPosition=Math.max(lastPosition,sibling.sortOrder??sibling.createdAt);
    }
    task.parentId=parentId;
    task.sortOrder=lastPosition+1000;
    if(parent&&!task.isNote)parent.done=0;
    log(state.data,task,'moved',before,parentId);
   }
   else if(action==='toggle'&&typeof body.done==='boolean'){const value=body.done?1:0;if(task.isDaily||task.isWeekly||task.repeatInterval){const kind=task.isDaily?'daily':'weekly',storedKind=task.scheduleEpoch||(task.repeatInterval?'interval':kind),date=task.repeatInterval?intervalOccurrence(saudiDate(task.repeatSince??task.createdAt),saudiDate(),task.repeatInterval):recurrenceKey(kind,saudiDate());if(!date)return json({error:'invalid_occurrence'},400);const existing=state.data.recurrenceChecks.find(row=>row.taskId===task.id&&row.kind===storedKind&&row.date===date);if(existing){existing.done=value;existing.updatedAt=dateNow()}else state.data.recurrenceChecks.push({taskId:task.id,kind:storedKind,date,done:value,updatedAt:dateNow()})}else task.done=value;log(state.data,task,value?'completed':'reopened',String(1-value),String(value));}
   else if(action==='note'){task.isNote=body.note?1:0;}
   else if(action==='rename'){const previous=task.title;task.title=String(body.title||'').trim();log(state.data,task,'edited',previous,task.title);}
   else if(action==='schedule'){
    if(body.repeatInterval!=null&&body.repeatInterval!=='monthly'&&(!Number.isSafeInteger(body.repeatInterval)||body.repeatInterval<1||body.repeatInterval>36500))return json({error:'invalid_recurrence'},400);
    const before=JSON.stringify({start:task.startDate,end:task.dueDate,daily:task.isDaily,weekly:task.isWeekly,interval:task.repeatInterval??null});const oldDaily=task.isDaily,oldWeekly=task.isWeekly,oldInterval=task.repeatInterval??null;
    task.startDate=body.startDate??null;const repeat=body.repeat;task.isDaily=repeat===undefined?task.isDaily:repeat==='daily'?1:0;task.isWeekly=repeat===undefined?task.isWeekly:repeat==='weekly'?1:0;task.dueDate=body.dueDate??null;task.repeatInterval=body.repeatInterval===undefined?(task.repeatInterval??null):body.repeatInterval;
    const changed=oldDaily!==task.isDaily||oldWeekly!==task.isWeekly||oldInterval!==task.repeatInterval;if(task.isDaily||task.isWeekly||task.repeatInterval){if(changed||task.repeatSince===null)task.repeatSince=dateNow();task.dailyAnchor??=task.isDaily?(task.repeatSince??task.createdAt):null;task.weeklyAnchor??=task.isWeekly?(task.repeatSince??task.createdAt):null;task.scheduleEpoch=changed?`${task.repeatInterval?'interval':task.isDaily?'daily':'weekly'}:${task.repeatSince}`:(task.scheduleEpoch??(task.repeatInterval?'interval':task.isDaily?'daily':'weekly'))}else{task.repeatSince=null;task.scheduleEpoch=null}
    if(changed)task.done=0;const after=JSON.stringify({start:task.startDate,end:task.dueDate,daily:task.isDaily,weekly:task.isWeekly,interval:task.repeatInterval,...(changed&&(task.isDaily||task.isWeekly||task.repeatInterval)?{epoch:task.scheduleEpoch}:{})});log(state.data,task,'scheduled',before,after);
   }
   else if(action==='color'){task.color=body.color??null;}
   else if(action==='archive'){const subtree=new Set([task.id]);let changed=true;while(changed){changed=false;for(const child of state.data.tasks)if(child.parentId&&subtree.has(child.parentId)&&!subtree.has(child.id)){subtree.add(child.id);changed=true}}const now=dateNow(),batch=id();for(const row of state.data.tasks)if(subtree.has(row.id)&&row.deletedAt===null){row.deletedAt=now;row.archivedBy=batch}log(state.data,task,'archived',task.title,null);}
   else return json({error:'invalid'},400);
   await persist();return json({ok:true});
  }
  if(url.pathname==='/api/views'&&method==='GET')return json(state.data.viewPositions);
  if(url.pathname==='/api/profile'&&method==='GET')return json(state.data.profile);
  if(url.pathname==='/api/profile'&&method==='POST'){state.data.profile.name=String(body.name||'').trim()||null;await persist();return json(state.data.profile)}
  if(url.pathname==='/api/activity'&&method==='GET'){
   const taskId=params.get('taskId');
   if(taskId&&!state.data.tasks.some(task=>task.id===taskId)){
    const response=await baseFetch('/api/vault/share',{cache:'no-store'});if(!response.ok)return response;
    const payload=await response.json() as {shares:Array<{tasks:VaultTask[];activity:VaultActivity[]}>};
    const share=payload.shares.find(item=>item.tasks.some(task=>task.id===taskId));if(!share)return json({error:'not_found'},404);
    return json(filteredActivity({...emptyEncryptedAppData(),tasks:share.tasks,activity:share.activity},params));
   }
   return json(filteredActivity(state.data,params));
  }
  if(url.pathname==='/api/tasks/deleted'&&method==='GET'){
   await syncRemote(state);
   const parentId=params.get('parentId')||null;
   const archivedIds=new Set(state.data.tasks.filter(task=>task.deletedAt!==null).map(task=>task.id));
   const rows=state.data.tasks.filter(task=>task.deletedAt!==null&&(parentId?task.parentId===parentId:!task.parentId||!archivedIds.has(task.parentId))).sort((a,b)=>(b.deletedAt||0)-(a.deletedAt||0));
   return json({items:rows,more:false});
  }
  if(url.pathname==='/api/recurrence'&&method==='GET'){
   const taskId=params.get('taskId')||'',task=state.data.tasks.find(row=>row.id===taskId);if(!task)return json({periods:[]});
   const events=state.data.activity.filter(row=>row.taskId===taskId&&row.action==='scheduled').sort((a,b)=>a.createdAt-b.createdAt),periods:Array<{kind:'daily'|'weekly';started:number;ended:string|null;storageKind:string;checks:typeof state.data.recurrenceChecks}>=[];
   const kindOf=(value:unknown):'daily'|'weekly'|null=>{if(!value||typeof value!=='object')return null;const v=value as {daily?:number;weekly?:number};return v.daily?'daily':v.weekly?'weekly':null};
   const first=events[0];let initial:unknown=task;try{if(first)initial=JSON.parse(first.beforeValue||'{}')}catch{}const current=kindOf(initial);
   if(current){const started=current==='daily'?(task.dailyAnchor??task.repeatSince??task.createdAt):(task.weeklyAnchor??task.repeatSince??task.createdAt);periods.push({kind:current,started,ended:null,storageKind:current,checks:[]})}
   for(const event of events){let before:unknown={},after:unknown={};try{before=JSON.parse(event.beforeValue||'{}');after=JSON.parse(event.afterValue||'{}')}catch{}const oldKind=kindOf(before),nextKind=kindOf(after);if(oldKind===nextKind)continue;const last=periods.at(-1);if(last)last.ended=saudiDate(event.createdAt);if(nextKind)periods.push({kind:nextKind,started:event.createdAt,ended:null,storageKind:after&&typeof after==='object'&&'epoch' in after&&typeof after.epoch==='string'?after.epoch:nextKind,checks:[]})}
   for(const period of periods)period.checks=state.data.recurrenceChecks.filter(row=>row.taskId===taskId&&row.kind===period.storageKind);
   return json({periods});
  }
  if(url.pathname==='/api/journals'&&method==='GET'){
   const before=params.get('before');if(before){const days=new Set(Object.keys(state.data.journals));for(const row of state.data.activity)if(row.action==='created'||row.action==='completed')days.add(saudiDate(row.createdAt));const entries=[...days].filter(date=>date<before).sort((a,b)=>b.localeCompare(a)).slice(0,15).map(date=>({date,preview:state.data.journals[date]?.content||''}));return json({entries,nextBefore:entries.length===15?entries[14].date:null})}
   const date=params.get('date')||'',entry=state.data.journals[date];const unique=(rows:VaultActivity[])=>[...new Map(rows.map(row=>[row.taskId,row])).values()];const completed=unique(state.data.activity.filter(row=>row.action==='completed'&&saudiDate(row.createdAt)===date)).map(row=>({id:row.taskId,title:row.taskTitle}));const created=unique(state.data.activity.filter(row=>row.action==='created'&&saudiDate(row.createdAt)===date)).map(row=>row.taskTitle);return json({content:entry?.content??'',updatedAt:entry?.updatedAt??null,summary:{completed,created}});
  }
  if(url.pathname==='/api/journals'&&method==='POST'){const date=String(body.date||''),text=String(body.text??body.content??'');const content=text.trim()?text.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\n/g,'<br>'):'';state.data.journals[date]={content,updatedAt:dateNow()};await persist();return json({ok:true,updatedAt:state.data.journals[date].updatedAt})}
  if(url.pathname==='/api/details'&&method==='GET'){
   const taskId=params.get('taskId')||'',attachmentId=params.get('id');
   if(!state.data.tasks.some(task=>task.id===taskId)){
    const response=await baseFetch('/api/vault/share',{cache:'no-store'});if(!response.ok)return response;
    const payload=await response.json() as {shares:Array<{ownerId:string;tasks:VaultTask[];details:Record<string,{description:string;attachments:VaultAttachment[]}>}>};
    const share=payload.shares.find(item=>item.tasks.some(task=>task.id===taskId));if(!share)return json({error:'not_found'},404);
    const detail=share.details[taskId]||{description:'',attachments:[]};
    if(!attachmentId)return json(detail);
    const item=detail.attachments.find(row=>row.id===attachmentId&&row.kind==='file');if(!item)return json({error:'not_found'},404);
    const file=await baseFetch(`/api/vault/share/attachments/${encodeURIComponent(item.id)}?owner=${encodeURIComponent(share.ownerId)}`,{cache:'no-store'});if(!file.ok)return file;
    return new Response(await file.arrayBuffer(),{headers:{'Content-Type':item.mime||'application/octet-stream','Content-Disposition':`inline; filename*=UTF-8''${encodeURIComponent(item.name)}`,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
   }
   const detail=state.data.details[taskId]||{description:'',attachments:[]};
   if(attachmentId){const item=detail.attachments.find(row=>row.id===attachmentId);if(!item||!item.encrypted)return json({error:'not_found'},404);const response=await baseFetch(`/api/vault/attachments/${item.id}`,{cache:'no-store'});if(!response.ok)return response;const ciphertext=new Uint8Array(await response.arrayBuffer());const plain=await decryptAttachment(state.key,item.encrypted,ciphertext);return new Response(plain as unknown as BodyInit,{headers:{'Content-Type':item.mime||'application/octet-stream','Content-Disposition':`inline; filename*=UTF-8''${encodeURIComponent(item.name)}`,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}})}
   return json({description:detail.description,attachments:detail.attachments});
  }
  if(url.pathname==='/api/details'&&method==='POST'){
   const requestedTaskId=String(body.taskId||'');
   if(!state.data.tasks.some(task=>task.id===requestedTaskId)){
    const response=await baseFetch('/api/vault/share',{cache:'no-store'});if(!response.ok)return response;
    const payload=await response.json() as {shares:Array<{ownerId:string;revision:number;tasks:VaultTask[]}>};
    const share=payload.shares.find(item=>item.tasks.some(task=>task.id===requestedTaskId));
    if(!share)return json({error:'not_found'},404);
    if(body.action!=='description'||typeof body.description!=='string')return json({error:'unsupported'},400);
    return baseFetch('/api/vault/share',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'update',ownerId:share.ownerId,revision:share.revision,taskId:requestedTaskId,description:body.description})});
   }
   const taskId=String(body.taskId||''),detail=state.data.details[taskId]??={description:'',attachments:[]},task=state.data.tasks.find(row=>row.id===taskId);if(body.action==='description'){const before=detail.description;detail.description=String(body.description||'');if(task&&before!==detail.description)log(state.data,task,'described',before,detail.description)}else if(body.action==='link'){let link:URL;try{link=new URL(String(body.url))}catch{return json({error:'invalid_url'},400)}const item:VaultAttachment={id:id(),kind:'link',name:link.hostname,url:link.toString(),mime:null,size:null,width:null,height:null,createdAt:dateNow()};detail.attachments.push(item);if(task)log(state.data,task,'attached',null,item.url)}else return json({error:'invalid'},400);await persist();return json({ok:true});
  }
  if(url.pathname==='/api/details'&&method==='PUT'){
   const requestedTaskId=params.get('taskId')||'';
   if(!state.data.tasks.some(task=>task.id===requestedTaskId)){
    const response=await baseFetch('/api/vault/share',{cache:'no-store'});if(!response.ok)return response;
    const payload=await response.json() as {shares:Array<{ownerId:string;revision:number;tasks:VaultTask[]}>};
    const share=payload.shares.find(item=>item.tasks.some(task=>task.id===requestedTaskId));if(!share)return json({error:'not_found'},404);
    const fileId=id(),query=new URLSearchParams({owner:share.ownerId,taskId:requestedTaskId,revision:String(share.revision),name:params.get('name')||'file',mime:original.headers.get('content-type')||'application/octet-stream'});
    return baseFetch(`/api/vault/share/attachments/${fileId}?${query}`,{method:'PUT',headers:{'Content-Type':'application/octet-stream'},body:await original.arrayBuffer()});
   }
   const taskId=params.get('taskId')||'',name=params.get('name')||'file',mime=original.headers.get('content-type')||'application/octet-stream';const plain=new Uint8Array(await original.arrayBuffer());const fileId=id();const encrypted=await encryptAttachment(state.key,fileId,plain);const stored=await baseFetch(`/api/vault/attachments/${fileId}`,{method:'PUT',headers:{'Content-Type':'application/octet-stream'},body:encrypted.ciphertext as unknown as BodyInit,cache:'no-store'});if(!stored.ok)return stored;const detail=state.data.details[taskId]??={description:'',attachments:[]};detail.attachments.push({id:fileId,kind:'file',name,url:null,mime,size:plain.length,width:Number(params.get('width'))||null,height:Number(params.get('height'))||null,createdAt:dateNow(),encrypted:encrypted.envelope});const task=state.data.tasks.find(row=>row.id===taskId);if(task)log(state.data,task,'attached',null,name);plain.fill(0);await persist();return json({id:fileId});
  }
  if(url.pathname==='/api/details'&&method==='DELETE'){
   const requestedTaskId=params.get('taskId')||'';
   if(!state.data.tasks.some(task=>task.id===requestedTaskId)){
    const response=await baseFetch('/api/vault/share',{cache:'no-store'});if(!response.ok)return response;
    const payload=await response.json() as {shares:Array<{ownerId:string;revision:number;tasks:VaultTask[]}>};
    const share=payload.shares.find(item=>item.tasks.some(task=>task.id===requestedTaskId));if(!share)return json({error:'not_found'},404);
    return baseFetch('/api/vault/share',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'update',ownerId:share.ownerId,revision:share.revision,taskId:requestedTaskId,removeAttachment:params.get('id')})});
   }
   const taskId=params.get('taskId')||'',fileId=params.get('id')||'',detail=state.data.details[taskId];if(!detail)return json({error:'not_found'},404);const index=detail.attachments.findIndex(row=>row.id===fileId);if(index<0)return json({error:'not_found'},404);const [removed]=detail.attachments.splice(index,1);const task=state.data.tasks.find(row=>row.id===taskId);if(task)log(state.data,task,'detached',removed.name,null);await persist();await baseFetch(`/api/vault/attachments/${fileId}`,{method:'DELETE'});return json({ok:true});
  }
  if(url.pathname==='/api/share')return json({error:'sharing_unavailable_for_encrypted_data'},423);
  return baseFetch(input,init);
 };
 const run=state.requestQueue.catch(()=>{}).then(async()=>{
  const backup=structuredClone(state.data);
  try{return await execute()}
  catch(error){
   state.data=backup;
   if(error instanceof Error&&error.message==='vault_conflict'){
    try{await syncRemote(state)}catch(syncError){console.error('encrypted vault refresh failed',syncError)}
    return json({error:'vault_conflict'},409);
   }
   console.error('encrypted vault request failed',error);
   return json({error:'encrypted_operation_failed'},500);
  }
 });
 state.requestQueue=run.then(()=>undefined,()=>undefined);
 return run;
}

export function activateEncryptedRuntime(value:Runtime){runtime=value;window.fetch=compatibilityFetch as typeof window.fetch;}
export function installEncryptedRuntime(key:CryptoKey,vaultId:string,data:EncryptedAppData,revision:number){activateEncryptedRuntime({key,vaultId,data,revision,queue:Promise.resolve(),requestQueue:Promise.resolve(),stopped:false});}
export function deactivateEncryptedRuntime(){if(runtime){runtime.stopped=true;runtime=null}if(nativeFetch)window.fetch=nativeFetch;}
