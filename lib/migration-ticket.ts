import { appConfig } from '@/lib/runtime-config';
import 'server-only';
import {createHmac,timingSafeEqual} from 'node:crypto';
export type MigrationTicket={uid:string,email:string,nonce:string,exp:number};
export function verifyMigrationTicket(ticket:string):MigrationTicket|null {
 const secret=appConfig('MIGRATION_BRIDGE_SECRET');
 if(!secret || secret.length<32 || ticket.length>2048)return null;
 const parts=ticket.split('.');if(parts.length!==2 || !parts.every(x=>/^[A-Za-z0-9_-]+$/.test(x)))return null;
 const mac=createHmac('sha256',secret).update(parts[0]).digest();let received:Buffer;
 try{received=Buffer.from(parts[1],'base64url')}catch{return null}
 if(received.length!==mac.length || !timingSafeEqual(received,mac))return null;
 try{const x=JSON.parse(Buffer.from(parts[0],'base64url').toString('utf8')) as MigrationTicket;
  if(typeof x.uid!=='string'||x.uid.length<1||x.uid.length>200||typeof x.email!=='string'||x.email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x.email)||typeof x.nonce!=='string'||!/^[0-9a-f-]{36}$/i.test(x.nonce)||!Number.isSafeInteger(x.exp)||x.exp<Date.now()||x.exp>Date.now()+15*60000)return null;
  return {...x,email:x.email.toLowerCase()};
 }catch{return null}
}
