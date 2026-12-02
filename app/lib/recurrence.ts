export type RecurrenceKind = 'daily' | 'weekly';
const DAY = 86_400_000;
/** Dates in the app's Saudi calendar; stored as ISO dates to avoid DST and locale drift. */
export function saudiDate(timestamp=Date.now()):string { return new Date(timestamp + 3 * 60 * 60 * 1000).toISOString().slice(0,10) }
export function addDays(day:string, amount:number):string { return new Date(Date.parse(`${day}T00:00:00Z`) + amount * DAY).toISOString().slice(0,10) }
export function dayDifference(start:string,end:string):number { return Math.floor((Date.parse(`${end}T00:00:00Z`)-Date.parse(`${start}T00:00:00Z`))/DAY) }
export function isWorkingDay(day:string):boolean {const weekday=new Date(`${day}T12:00:00Z`).getUTCDay();return weekday!==5&&weekday!==6}
export function dailyProgress(start:string,today:string,completed:number){
 const days=Math.max(0,dayDifference(start,today)+1);
 let expected=Math.floor(days/7)*5;
 for(let offset=0;offset<days%7;offset++){
  if(isWorkingDay(addDays(start,offset)))expected++;
 }
 return {expected,percent:expected?Math.round(Math.min(completed,expected)*100/expected):null};
}
export function weekStart(day:string):string {return addDays(day,-new Date(`${day}T12:00:00Z`).getUTCDay())}
export function recurrenceKey(kind:RecurrenceKind, day:string):string {return kind==='daily'?day:weekStart(day)}
export function recurrenceDates(kind:RecurrenceKind,start:string,today:string) {
 // The first year contains 360 dates; extend in yearly blocks without losing history.
 const span=Math.max(360,Math.ceil((dayDifference(start,today)+1)/360)*360);
 if(kind==='daily')return Array.from({length:span},(_,i)=>{const date=addDays(start,i);return {date,key:date,available:true}});
 const result:{date:string,key:string,available:boolean}[]=[];
 for(let i=0;i<span;i++){const date=addDays(start,i);if(i===0||weekStart(date)===date)result.push({date,key:weekStart(date),available:true})}
 return result;
}

/** Return the most recent monthly or fixed-day occurrence on or before a date. */
export function intervalOccurrence(start:string,day:string,interval:'monthly'|number):string|null {
 if(day<start)return null;
 if(typeof interval==='number'){
  if(!Number.isSafeInteger(interval)||interval<1)return null;
  return addDays(start,Math.floor(dayDifference(start,day)/interval)*interval);
 }
 const [year,month,date]=start.split('-').map(Number);
 const [endYear,endMonth]=day.split('-').map(Number);
 let offset=(endYear-year)*12+endMonth-month;
 const occurrence=(n:number)=>{
  const target=new Date(Date.UTC(year,month-1+n,1));
  const last=new Date(Date.UTC(target.getUTCFullYear(),target.getUTCMonth()+1,0)).getUTCDate();
  target.setUTCDate(Math.min(date,last));
  return target.toISOString().slice(0,10);
 };
 if(occurrence(offset)>day)offset--;
 return occurrence(offset);
}
