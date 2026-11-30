import { appConfig } from '@/lib/runtime-config';
import { env } from '@/lib/selfhost-storage';
import type { ChatGPTUser } from '../chatgpt-auth';
import { normalizeDigits } from './digits';
export const noCache={'Cache-Control':'no-store'};
export function reply(data:unknown,status=200){return Response.json(data,{status,headers:noCache})}
export function validPost(request:Request){const origin=request.headers.get('origin');return request.headers.get('content-type')?.split(';',1)[0].trim().toLowerCase()==='application/json' && (!origin || origin===appConfig('ORIGIN'))}
export async function actorName(user:ChatGPTUser){const row=await env.DB!.prepare('SELECT name FROM profiles WHERE user_id=?').bind(user.userId).first<{name:string}>();const name=row?.name||user.fullName?.trim().slice(0,120)||null;return name?normalizeDigits(name):null}
export type TaskRow={id:string;user_id:string;parent_id:string|null;title:string;done:number;created_at:number};
export async function accessTask(taskId:string,userId:string){return env.DB!.prepare(`WITH RECURSIVE ancestors(id,parent_id) AS (SELECT id,parent_id FROM tasks WHERE id=? AND deleted_at IS NULL UNION ALL SELECT p.id,p.parent_id FROM tasks p JOIN ancestors a ON p.id=a.parent_id WHERE p.deleted_at IS NULL) SELECT t.id,t.user_id,t.parent_id,t.title,t.done,t.created_at FROM tasks t WHERE t.id=? AND t.deleted_at IS NULL AND (t.user_id=? OR EXISTS(SELECT 1 FROM share_members m JOIN share_links s ON s.id=m.share_id JOIN ancestors a ON a.id=s.root_task_id WHERE m.user_id=? AND s.revoked_at IS NULL))`).bind(taskId,taskId,userId,userId).first<TaskRow>()}
export const lineage=(alias:string)=>`(WITH RECURSIVE lineage(id,parent_id) AS (SELECT id,parent_id FROM tasks WHERE id=${alias}.id UNION ALL SELECT p.id,p.parent_id FROM tasks p JOIN lineage l ON p.id=l.parent_id) SELECT json_group_array(id) FROM lineage)`;
export function validId(value:unknown):value is string{return typeof value==='string'&&value.length>0&&value.length<=128}
export async function hashToken(token:string){const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('')}
export function newToken(){const bytes=crypto.getRandomValues(new Uint8Array(32));return btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')}
// The two parameters are the acting user's id. Evaluated again inside each write batch.
export const accessGuard=(alias:string)=>`(${alias}.user_id=? OR EXISTS (SELECT 1 FROM share_members m JOIN share_links s ON s.id=m.share_id WHERE m.user_id=? AND s.revoked_at IS NULL AND s.root_task_id IN (WITH RECURSIVE parents(id,parent_id) AS (SELECT id,parent_id FROM tasks WHERE id=${alias}.id AND deleted_at IS NULL UNION ALL SELECT p.id,p.parent_id FROM tasks p JOIN parents a ON p.id=a.parent_id WHERE p.deleted_at IS NULL) SELECT id FROM parents)))`;
