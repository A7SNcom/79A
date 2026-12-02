import {weekBounds,type ViewKind} from './view-order';
import {intervalOccurrence,isWorkingDay,saudiDate} from './recurrence';
export type RepeatMode='none'|'daily'|'weekly';
export {isWorkingDay};
export type VisibleTask={dueDate:string|null;isDaily:number;isWeekly:number;repeatSince?:number|null;repeatInterval?:'monthly'|number|null;createdAt?:number};
export function isDueToday(task:VisibleTask,today:string){
 if(task.repeatInterval)return intervalOccurrence(saudiDate(task.repeatSince??task.createdAt),today,task.repeatInterval)===today;
 if(task.isDaily)return (!task.repeatSince||saudiDate(task.repeatSince)<=today);
 if(task.isWeekly)return false;
 return task.dueDate===today;
}
export function isDueThisWeek(task:VisibleTask,today:string){
 const {start,end}=weekBounds(today);
 if(task.repeatInterval){const last=intervalOccurrence(saudiDate(task.repeatSince??task.createdAt),end,task.repeatInterval);return !!last&&last>=start}
 if(task.isDaily||task.isWeekly)return !task.repeatSince||saudiDate(task.repeatSince)<=end;
 return !!task.dueDate&&task.dueDate>=start&&task.dueDate<=end;
}

export type PeriodView=ViewKind|'month';
export const periods=['today','week','month'] as const satisfies readonly PeriodView[];
export const periodLabels:Record<PeriodView,string>={today:'اليوم',week:'الأسبوع',month:'الشهر'};
const scenes=[null,...periods] as const;

export function nextPeriod(view:PeriodView|null,direction:'left'|'right'){
 const index=scenes.indexOf(view),step=direction==='right'?1:-1;
 return scenes[(index+step+scenes.length)%scenes.length];
}
export function monthBounds(today:string){
 const [year,month]=today.split('-').map(Number);
 const lastDay=new Date(Date.UTC(year,month,0)).getUTCDate();
 const prefix=today.slice(0,7);
 return {start:prefix+'-01',end:prefix+'-'+lastDay};
}
export function isInPeriod(task:VisibleTask,view:PeriodView,today:string){
 if(view==='today')return isDueToday(task,today);
 if(view==='week')return isDueThisWeek(task,today);
 const {start,end}=monthBounds(today);
 if(task.repeatInterval){const last=intervalOccurrence(saudiDate(task.repeatSince??task.createdAt),end,task.repeatInterval);return !!last&&last>=start}
 if(task.isDaily||task.isWeekly)return !task.repeatSince||saudiDate(task.repeatSince)<=end;
 return !!task.dueDate&&task.dueDate>=start&&task.dueDate<=end;
}
