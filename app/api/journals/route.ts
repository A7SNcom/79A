import {env} from '@/lib/selfhost-storage';
import {getChatGPTUser} from '../../chatgpt-auth';
import {addDays} from '../../lib/recurrence';
import {normalizeDigits} from '../../lib/digits';
import {reply,validPost} from '../../lib/collaboration';
import {rejectLegacyDataAccess} from '../../lib/e2ee-server';
export const dynamic='force-dynamic';

function validDate(value:unknown):value is string{if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;const date=new Date(`${value}T00:00:00Z`);return !Number.isNaN(date.getTime())&&date.toISOString().slice(0,10)===value}
function cleanHtml(value:string){
 const source=value.replace(/<(script|style|iframe|object|svg|math)[^>]*>[\s\S]*?<\/\1\s*>/gi,'');
 const allowed=new Set(['p','br','strong','b','em','i','u','ul','ol','li','blockquote','h2','h3']);
 return source.replace(/<\/?([a-z0-9-]+)(?:\s[^>]*)?>/gi,(tag,name)=>{const key=name.toLowerCase();if(!allowed.has(key))return '';return tag.startsWith('</')?`</${key}>`:key==='br'?'<br>':`<${key}>`}).slice(0,20000);
}
async function ensureTable(){await env.DB!.prepare('CREATE TABLE IF NOT EXISTS daily_journals (user_id TEXT NOT NULL, journal_date TEXT NOT NULL, content TEXT NOT NULL DEFAULT \'\', updated_at INTEGER NOT NULL, PRIMARY KEY(user_id,journal_date))').run()}
export async function GET(request:Request){
 const user=await getChatGPTUser();if(!user)return reply({error:'unauthorized'},401);
 if(await rejectLegacyDataAccess(user.userId))return reply({error:'encrypted_vault_enabled'},423);
 const params=new URL(request.url).searchParams;
 const before=params.get('before'),date=params.get('date');
 if(before===null?!validDate(date):date!==null||!validDate(before))return reply({error:'invalid_date'},400);
 try{
  await ensureTable();
  if(before!==null){
   const pageSize=15;
   const {results}=await env.DB!.prepare(`WITH dates AS (
      SELECT journal_date AS date FROM daily_journals WHERE user_id=? AND trim(content)<>''
      UNION
      SELECT date(created_at/1000,'unixepoch','+3 hours') FROM activity WHERE actor_id=? AND action IN ('created','completed')
     )
     SELECT dates.date, COALESCE(j.content,'') AS preview
     FROM dates LEFT JOIN daily_journals j ON j.user_id=? AND j.journal_date=dates.date
     WHERE dates.date<? ORDER BY dates.date DESC LIMIT ?`).bind(user.userId,user.userId,user.userId,before,pageSize+1).all<{date:string,preview:string}>();
   const entries=results.slice(0,pageSize);
   return reply({entries,nextBefore:results.length>pageSize?entries[entries.length-1].date:null});
  }
  const row=await env.DB!.prepare('SELECT content,updated_at AS updatedAt FROM daily_journals WHERE user_id=? AND journal_date=?').bind(user.userId,date).first<{content:string,updatedAt:number}>();
  const start=Date.parse(`${date}T00:00:00+03:00`);
  const end=Date.parse(`${addDays(date!,1)}T00:00:00+03:00`);
  const {results}=await env.DB!.prepare(`SELECT DISTINCT task_id AS id, action, task_title AS title
    FROM activity WHERE actor_id=? AND created_at>=? AND created_at<? AND action IN ('created','completed')
    ORDER BY created_at ASC`).bind(user.userId,start,end).all<{id:string,action:string,title:string}>();
  return reply({...row,content:row?.content??'',updatedAt:row?.updatedAt??null,summary:{
   completed:results.filter(event=>event.action==='completed').map(({id,title})=>({id,title})),
   created:results.filter(event=>event.action==='created').map(event=>event.title),
  }});
 }catch{return reply({error:'failed'},500)}
}
export async function POST(request:Request){
 const user=await getChatGPTUser();if(!user)return reply({error:'unauthorized'},401);if(await rejectLegacyDataAccess(user.userId))return reply({error:'encrypted_vault_enabled'},423);if(!validPost(request))return reply({error:'invalid'},403);
 try{const body=await request.json() as {date?:unknown,content?:unknown,text?:unknown};
  const plain=typeof body.text==='string'?body.text:null;
  const legacy=typeof body.content==='string'?body.content:null;
  const input=plain??legacy;
  if(!validDate(body.date)||input===null||input.length>20000)return reply({error:'invalid'},400);
  // Keep the existing storage format readable by deployed clients and legacy entries.
  const content=normalizeDigits(plain===null?cleanHtml(input):input.trim()?input.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\n/g,'<br>'):'');await ensureTable();const now=Date.now();await env.DB!.prepare('INSERT INTO daily_journals(user_id,journal_date,content,updated_at) VALUES(?,?,?,?) ON CONFLICT(user_id,journal_date) DO UPDATE SET content=excluded.content,updated_at=excluded.updated_at').bind(user.userId,body.date,content,now).run();return reply({ok:true,updatedAt:now})}catch{return reply({error:'failed'},500)}
}
