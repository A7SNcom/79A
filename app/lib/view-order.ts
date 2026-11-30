export const VIEW_IDS={today:'__view_today__',week:'__view_week__'} as const;
export type ViewKind=keyof typeof VIEW_IDS;
export type ViewPositions=Record<ViewKind,number|null>;
export const defaultViewPositions:ViewPositions={today:null,week:null};
export function isViewId(id:string):id is (typeof VIEW_IDS)[ViewKind]{return id===VIEW_IDS.today||id===VIEW_IDS.week}
export function weekBounds(today:string){const [y,m,d]=today.split('-').map(Number);const date=new Date(y,m-1,d,12);date.setDate(date.getDate()-date.getDay());const format=(v:Date)=>`${String(v.getFullYear()).padStart(4,'0')}-${String(v.getMonth()+1).padStart(2,'0')}-${String(v.getDate()).padStart(2,'0')}`;const start=format(date);date.setDate(date.getDate()+6);return {start,end:format(date)}}
