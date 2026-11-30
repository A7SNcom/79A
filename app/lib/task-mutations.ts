export type TaskShape={id:string,parentId:string|null,done:number,createdAt:number,sortOrder?:number|null};
export function patchTask<T extends TaskShape>(tasks:T[],id:string,patch:Partial<T>):T[]{return tasks.map(task=>task.id===id?{...task,...patch}:task)}
/** Restore just the fields this operation changed, retaining unrelated edits. */
export function restorePatch<T extends TaskShape>(tasks:T[],original:T,patch:Partial<T>):T[]{
 return tasks.map(task=>{if(task.id!==original.id)return task;const restored={...task};for(const key of Object.keys(patch) as (keyof T)[])if(task[key]===patch[key])restored[key]=original[key];return restored});
}
export function subtreeIds<T extends TaskShape>(tasks:T[],id:string){const ids=new Set([id]);let size=0;while(size!==ids.size){size=ids.size;for(const task of tasks)if(task.parentId&&ids.has(task.parentId))ids.add(task.id)}return ids}
export function withoutSubtree<T extends TaskShape>(tasks:T[],target:T,ids:Set<string>):T[]{const remaining=tasks.filter(task=>!ids.has(task.id));const emptyParent=target.parentId&&!remaining.some(task=>task.parentId===target.parentId);return emptyParent?patchTask(remaining,target.parentId!,{done:0} as Partial<T>):remaining}
export function restoreSubtree<T extends TaskShape>(tasks:T[],removed:T[],parent:T|undefined):T[]{
 const existing=new Set(tasks.map(task=>task.id));let restored=[...tasks,...removed.filter(task=>!existing.has(task.id))];
 if(parent)restored=restored.map(task=>task.id===parent.id&&task.done===0?{...task,done:parent.done}:task);
 return restored.sort((a,b)=>(a.sortOrder??a.createdAt)-(b.sortOrder??b.createdAt)||a.createdAt-b.createdAt||a.id.localeCompare(b.id));
}
