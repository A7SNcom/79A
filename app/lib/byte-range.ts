/** Parse a single HTTP byte range, clamped to a known object size. */
export function byteRange(header:string|null,size:number):{offset:number,length:number}|null|'unsatisfiable'{
 if(!header||!Number.isSafeInteger(size)||size<=0)return null;
 const match=/^bytes=(\d*)-(\d*)$/.exec(header.trim());
 if(!match||(!match[1]&&!match[2]))return null;
 const first=match[1]?Number(match[1]):null,last=match[2]?Number(match[2]):null;
 if((first!==null&&!Number.isSafeInteger(first))||(last!==null&&!Number.isSafeInteger(last)))return 'unsatisfiable';
 if(first===null){if(last===null||last===0)return 'unsatisfiable';const length=Math.min(last,size);return {offset:size-length,length}}
 if(first>=size||(last!==null&&last<first))return 'unsatisfiable';
 const end=Math.min(last??size-1,size-1);return {offset:first,length:end-first+1};
}
