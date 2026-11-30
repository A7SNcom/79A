import { GET as listTasks, POST as updateTasks } from '../api/tasks/route';
import { getChatGPTUser } from '../chatgpt-auth';
import { validPost } from '../lib/collaboration';
export const dynamic = 'force-dynamic';

const tools = [
  {name:'list_tasks',description:'List the tasks and steps available to the signed-in user. Parent IDs describe the hierarchy.',inputSchema:{type:'object',properties:{},additionalProperties:false},annotations:{readOnlyHint:true,destructiveHint:false}},
  {name:'create_task',description:'Create a task or a step under an accessible parent task.',inputSchema:{type:'object',properties:{title:{type:'string'},parentId:{type:['string','null']}},required:['title'],additionalProperties:false},annotations:{readOnlyHint:false,destructiveHint:false}},
  {name:'rename_task',description:'Change a task title.',inputSchema:{type:'object',properties:{id:{type:'string'},title:{type:'string'}},required:['id','title'],additionalProperties:false},annotations:{readOnlyHint:false,destructiveHint:false}},
  {name:'complete_task',description:'Complete or reopen a task with no child steps.',inputSchema:{type:'object',properties:{id:{type:'string'},done:{type:'boolean'}},required:['id','done'],additionalProperties:false},annotations:{readOnlyHint:false,destructiveHint:false}},
  {name:'schedule_task',description:'Set or clear the start and due dates. Dates use YYYY-MM-DD.',inputSchema:{type:'object',properties:{id:{type:'string'},startDate:{type:['string','null']},dueDate:{type:['string','null']}},required:['id','startDate','dueDate'],additionalProperties:false},annotations:{readOnlyHint:false,destructiveHint:false}},
  {name:'color_task',description:'Set a supported task color or clear it with null.',inputSchema:{type:'object',properties:{id:{type:'string'},color:{type:['string','null'],description:'One of rose, red, orange, yellow, lime, green, teal, blue, purple, or null. Check available colors in task details.'}},required:['id','color'],additionalProperties:false},annotations:{readOnlyHint:false,destructiveHint:false}},
  {name:'delete_task',description:'Delete a task and all of its descendants for all collaborators. Confirm the target with the user.',inputSchema:{type:'object',properties:{id:{type:'string'}},required:['id'],additionalProperties:false},annotations:{readOnlyHint:false,destructiveHint:true}},
];
const actions: Record<string,string> = {create_task:'create',rename_task:'rename',complete_task:'toggle',schedule_task:'schedule',color_task:'color',delete_task:'delete'};
export async function POST(request:Request){
  if (!validPost(request)) return Response.json({error:'invalid'}, {status:403,headers:{'Cache-Control':'no-store'}});
  const user=await getChatGPTUser();
  if(!user)return Response.json({error:'unauthorized'},{status:401,headers:{'Cache-Control':'no-store'}});
  let body:{jsonrpc?:string,id?:string|number|null,method?:string,params?:{name?:string,arguments?:Record<string,unknown>}};
  try { body=await request.json(); } catch { return Response.json({jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}},{status:400}); }
  const id=body.id??null;
  const result=(value:unknown)=>Response.json({jsonrpc:'2.0',id,result:value},{headers:{'Cache-Control':'no-store'}});
  if(body.jsonrpc!=='2.0'||typeof body.method!=='string')return Response.json({jsonrpc:'2.0',id,error:{code:-32600,message:'Invalid Request'}},{status:400});
  if(body.method.startsWith('notifications/'))return new Response(null,{status:202});
  if(body.method==='server/discover')return result({supportedVersions:['2026-07-28'],capabilities:{tools:{}}});
  if(body.method==='initialize')return result({protocolVersion:'2026-07-28',capabilities:{tools:{}},serverInfo:{name:'khutwa-tasks',version:'1.0.0'}});
  if(body.method==='ping')return result({});
  if(body.method==='tools/list')return result({tools});
  if(body.method==='tools/call'){
    const name=body.params?.name||'', args=body.params?.arguments;
    if(!tools.some(t=>t.name===name)||!args||typeof args!=='object'||Array.isArray(args))return result({content:[{type:'text',text:'Invalid tool or arguments'}],isError:true});
    let response:Response;
    try {
      if(name==='list_tasks')response=await listTasks();
      else response=await updateTasks(new Request(new URL('/api/tasks',request.url),{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...args,action:actions[name]})}));
      const data=await response.json();
      return result({content:[{type:'text',text:JSON.stringify(data)}],...(!response.ok?{isError:true}:{})});
    } catch { return result({content:[{type:'text',text:'Task operation failed'}],isError:true}); }
  }
  return Response.json({jsonrpc:'2.0',id,error:{code:-32601,message:'Method not found'}});
}
