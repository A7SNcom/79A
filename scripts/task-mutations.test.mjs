import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const compile=code=>ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const m={exports:{}};vm.runInNewContext(compile(fs.readFileSync('app/lib/task-mutations.ts','utf8')),{module:m,exports:m.exports});
const {patchTask,restorePatch,subtreeIds,withoutSubtree,restoreSubtree}=m.exports;
const parent={id:'p',parentId:null,title:'parent',done:1,color:null,createdAt:1};
const a={id:'a',parentId:'p',title:'first',done:0,color:null,createdAt:2};
const b={id:'b',parentId:null,title:'other',done:0,color:'green',createdAt:3};
let checks=0;
const patched=patchTask([parent,a,b],'a',{done:1});assert.equal(patched[1].done,1);assert.equal(a.done,0);assert.equal(patched[2],b);checks++;
const changed=patchTask(patched,'a',{title:'concurrent edit'});const restored=restorePatch(changed,a,{done:1});assert.equal(restored[1].done,0);assert.equal(restored[1].title,'concurrent edit');checks++;
const newer=patchTask(patched,'a',{done:2});assert.equal(restorePatch(newer,a,{done:1})[1].done,2);checks++;
const grandchild={...a,id:'grandchild',parentId:'a',createdAt:4};const all=[parent,a,b,grandchild];const ids=subtreeIds(all,'a');assert.equal(ids.size,2);assert.ok(ids.has('grandchild'));checks++;
const removed=withoutSubtree(all,a,ids);assert.equal(removed.length,2);assert.equal(removed[0].done,0);checks++;
const otherChanged=patchTask(removed,'b',{title:'keep this'});const back=restoreSubtree(otherChanged,[a,grandchild],parent);assert.equal(back.length,4);assert.equal(back.find(t=>t.id==='b').title,'keep this');assert.equal(back.find(t=>t.id==='p').done,1);checks++;
assert.equal(restoreSubtree(back,[a,grandchild],parent).length,4);checks++;
const app=fs.readFileSync('app/task-app.tsx','utf8');
// Parse exact declarations: surrounding hooks must never execute in this unit harness.
const source=ts.createSourceFile('task-app.tsx',app,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
function functionSource(name){let found;const visit=node=>{if(ts.isFunctionDeclaration(node)&&node.name?.text===name)found=node;else ts.forEachChild(node,visit)};visit(source);assert.ok(found,`Missing function ${name}`);return found.getText(source)}

const mutate=functionSource('mutateTask');
const act=functionSource('act');
const refresh=app.slice(app.indexOf('const refresh=useCallback(')+'const refresh=useCallback('.length,app.indexOf('},[]);',app.indexOf('const refresh='))+1);
let tasks=[{...a},{...b}],busy=false,online=true,version=0;
const fetches=[];const refs={taskMutations:{current:new Set()},pending:{current:0},dataRevision:{current:0},navBusy:{current:false},tasksValue:{get current(){return tasks}}};
const context={module:{exports:{}},...refs,patchTask,restorePatch,animateAction:fn=>fn(),setTasks:fn=>{tasks=typeof fn==='function'?fn(tasks):fn},setBusy:v=>busy=v,setOnline:v=>online=v,setLoading(){},setMutationVersion:fn=>version=fn(version),fetch:()=>new Promise(resolve=>fetches.push(resolve)),Error,JSON,Object};
vm.runInNewContext(compile(mutate+act+'\nconst refresh='+refresh+';\nmodule.exports={mutateTask,refresh}'),context);
const api=context.module.exports;
const first=api.mutateTask(tasks[0],{done:1},{action:'toggle',id:'a',done:true});
assert.equal(tasks[0].done,1,'completion is visible before the network resolves');assert.equal(refs.pending.current,1);checks++;
const duplicate=await api.mutateTask(a,{done:1},{action:'toggle'});assert.equal(duplicate,false);assert.equal(fetches.length,1,'double taps must not issue duplicate writes');checks++;
const second=api.mutateTask(tasks[1],{done:1},{action:'toggle',id:'b',done:true});assert.equal(tasks[1].done,1,'another task stays responsive while the first saves');assert.equal(fetches.length,2);checks++;
fetches[0]({ok:true,json:async()=>({ok:true})});await first;
assert.equal(refs.taskMutations.current.has('a'),false);assert.equal(refs.taskMutations.current.has('b'),true);assert.equal(busy,true);assert.equal(version,1,'unlocking one task forces a render even while another is busy');checks++;
fetches[1]({ok:true,json:async()=>({ok:true})});await second;assert.equal(busy,false);assert.equal(refs.pending.current,0);assert.equal(refs.dataRevision.current,4);checks++;
const original={...tasks[0]};const failure=api.mutateTask(original,{color:'orange'},{action:'color'});
assert.equal(tasks[0].color,'orange');tasks=patchTask(tasks,'a',{title:'newer title'});
fetches[2]({ok:false});await failure;assert.equal(tasks[0].color,null);assert.equal(tasks[0].title,'newer title');assert.equal(online,false);checks++;
const poll=api.refresh();const toggleBack=api.mutateTask(tasks[0],{done:0},{action:'toggle'});
fetches[4]({ok:true,json:async()=>({ok:true})});await toggleBack;
fetches[3]({ok:true,json:async()=>[a,b]});await poll;assert.equal(tasks[0].title,'newer title','a poll begun before a write must not overwrite the newer state');checks++;
const deletion=functionSource('remove');
let deleting=a,path=['p','a'];tasks=[{...parent},{...a},{...b}];
Object.assign(context,{subtreeIds,withoutSubtree,restoreSubtree,get tasks(){return tasks},deleting, setDeleting:v=>deleting=v,setPath:fn=>path=fn(path)});
// Getter cannot be copied with Object.assign; expose live tasks for the function.
Object.defineProperty(context,'tasks',{get:()=>tasks});
vm.runInNewContext(compile(deletion+'\nmodule.exports.remove=remove'),context);
const remove=context.module.exports.remove();assert.equal(tasks.some(t=>t.id==='a'),false,'deletion does not wait for either a timer or the server');assert.equal(path.includes('a'),false);checks++;
tasks=patchTask(tasks,'b',{title:'edited during delete'});fetches[5]({ok:false});await remove;
assert.ok(tasks.some(t=>t.id==='a'));assert.equal(tasks.find(t=>t.id==='b').title,'edited during delete');checks++;
assert.ok(!deletion.includes('setTimeout')&&!deletion.includes('await exit.finished'));checks++;
// An asynchronous history/copy result must not reopen a closed dialog.
const history=functionSource('openHistory');
let historyView=null;const historyRequest={current:0};Object.assign(context,{historyRequest,setMenu(){},setHistoryView:value=>historyView=value,URLSearchParams});
vm.runInNewContext(compile(history+'\nmodule.exports.openHistory=openHistory'),context);
const open=context.module.exports.openHistory('a');historyRequest.current++;historyView=null;
fetches[6]({ok:true,json:async()=>({items:[{id:'late'}],hasMore:false})});await open;assert.equal(historyView,null);checks++;
const copy=functionSource('copyShare');
let share={url:'https://example.test/one',expiresAt:Date.now()+300_000,copied:false},clipboardResolve;const shareRequest={current:1};
Object.assign(context,{share,shareRequest,navigator:{clipboard:{writeText:()=>new Promise(resolve=>clipboardResolve=resolve)}},setShare:fn=>share=typeof fn==='function'?fn(share):fn,setShareError(){}});
vm.runInNewContext(compile(copy+'\nmodule.exports.copyShare=copyShare'),context);
const copying=context.module.exports.copyShare();share=null;shareRequest.current++;clipboardResolve();await copying;assert.equal(share,null);checks++;
// Undo is responsive even before the first request returns. Only the latest
// intention is queued, and a superseded response cannot flash the old state.
const toggleCode=functionSource('toggle');
const toggleIntents={current:new Map()};Object.assign(context,{toggleIntents,byParent:new Map()});
vm.runInNewContext(compile(toggleCode+'\nmodule.exports.toggle=toggle'),context);
tasks=[{...a},{...b}];const base=fetches.length;
const checking=context.module.exports.toggle(tasks[0]);assert.equal(tasks[0].done,1);checks++;
await context.module.exports.toggle(tasks[0]);assert.equal(tasks[0].done,0);assert.equal(fetches.length,base+1,'undo must not race another write');checks++;
fetches[base]({ok:true,json:async()=>({ok:true})});for(let i=0;i<6;i++)await Promise.resolve();assert.equal(tasks[0].done,0,'the superseded first response must not flash checked');assert.equal(fetches.length,base+2);checks++;
fetches[base+1]({ok:true,json:async()=>({ok:true})});await checking;assert.equal(toggleIntents.current.size,0);assert.equal(refs.taskMutations.current.size,0);checks++;
const again=fetches.length;const triple=context.module.exports.toggle(tasks[0]);await context.module.exports.toggle(tasks[0]);await context.module.exports.toggle(tasks[0]);assert.equal(tasks[0].done,1);fetches[again]({ok:true,json:async()=>({ok:true})});await triple;assert.equal(fetches.length,again+1,'rapid check/undo/check coalesces to a single saved request');checks++;
console.log(`PASS: ${checks} optimistic action, rollback, concurrency, stale data and closed-dialog checks`);
