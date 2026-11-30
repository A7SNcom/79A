export const taskColors = [
 {id:'rose',name:'وردي',background:'#fff0f4',border:'#f5dce3',dark:'#3b2830',darkBorder:'#61404a'},
 {id:'red',name:'أحمر',background:'#fff0ee',border:'#f6dedb',dark:'#3b2828',darkBorder:'#60413e'},
 {id:'orange',name:'برتقالي',background:'#fff3e9',border:'#f5e4d4',dark:'#3b2d24',darkBorder:'#604b3b'},
 {id:'yellow',name:'أصفر',background:'#fff9df',border:'#f0e9c9',dark:'#37321f',darkBorder:'#60573a'},
 {id:'lime',name:'ليموني',background:'#f2f8e6',border:'#e1eccf',dark:'#303724',darkBorder:'#4d5b3b'},
 {id:'green',name:'أخضر',background:'#eaf7ee',border:'#d8eadc',dark:'#23392c',darkBorder:'#3c604b'},
 {id:'teal',name:'تركوازي',background:'#e8f7f5',border:'#d5ebe8',dark:'#20383a',darkBorder:'#3b5d60'},
 {id:'blue',name:'أزرق',background:'#edf4ff',border:'#dbe6f5',dark:'#263247',darkBorder:'#405571'},
 {id:'purple',name:'بنفسجي',background:'#f4efff',border:'#e6dff4',dark:'#312a41',darkBorder:'#514469'},
] as const;
export function isTaskColor(value:unknown):value is string|null{return value===null||(typeof value==='string'&&taskColors.some(c=>c.id===value))}
export function isDateOnly(value:unknown):value is string|null{if(value===null)return true;if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;const [y,m,d]=value.split('-').map(Number);if(y<1000||m<1||m>12||d<1)return false;const leap=y%4===0&&(y%100!==0||y%400===0);return d<=[31,leap?29:28,31,30,31,30,31,31,30,31,30,31][m-1]}
export function dateLabel(value:string){const [y,m,d]=value.split('-');return `${d}/${m}/${y}`}
export function dateFromLocal(date:Date){return `${String(date.getFullYear()).padStart(4,'0')}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`}
// WCAG relative luminance; choose the higher-contrast foreground for every palette surface.
export function contrastRatio(a:string,b:string){const lum=(v:string)=>{const x=[1,3,5].map(i=>parseInt(v.slice(i,i+2),16)/255).map(n=>n<=.04045?n/12.92:((n+.055)/1.055)**2.4);return .2126*x[0]+.7152*x[1]+.0722*x[2]};const x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)}
export function readableText(background:string){const dark=contrastRatio(background,'#17191b'),light=contrastRatio(background,'#f7f8f9');if(Math.max(dark,light)>=4.5)return dark>=light?'#17191b':'#f7f8f9';return contrastRatio(background,'#000000')>=contrastRatio(background,'#ffffff')?'#000000':'#ffffff'}
