const hijriDate = new Intl.DateTimeFormat('en-GB-u-ca-islamic-umalqura-nu-latn', {
 day:'2-digit', month:'2-digit', year:'numeric', timeZone:'UTC',
});

const weekday = new Intl.DateTimeFormat('ar-SA',{weekday:'long',timeZone:'UTC'});
const clock = new Intl.DateTimeFormat('en-GB',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Riyadh'});

export default function JournalDate({date,timestamp}:{date:string,timestamp?:number}){
 const dayName=weekday.format(new Date(date+'T12:00:00Z'));
 const [year,month,day]=date.split('-');
 const parts=hijriDate.formatToParts(new Date(`${date}T12:00:00Z`));
 const hijri=['day','month','year'].map(type=>parts.find(part=>part.type===type)?.value).join('/');
 return <time className="journal-date" dateTime={timestamp===undefined?date:new Date(timestamp).toISOString()}>
  <span className="date-calendar"><bdi dir="ltr">{day}/{month}/{year}</bdi><span>م</span></span>
  <span className="date-weekday">{dayName}</span>
  <span className="date-calendar"><bdi dir="ltr">{hijri}</bdi><span>هـ</span></span>
  {timestamp!==undefined&&<bdi dir="ltr">{clock.format(timestamp)}</bdi>}
 </time>;
}
