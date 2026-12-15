// Read the public UK distribution calendar at build time. Searches stay local,
// including offline, and no library data is sent to the distributor.
const months='January February March April May June July August September October November December'.split(' ');
function filmTitle(text){
  const entities={amp:'&',quot:'"',apos:"'",nbsp:' '};
  return text.replace(/&(amp|quot|apos|nbsp|#\d{1,6});/g,(_,key)=>entities[key]??String.fromCodePoint(Number(key.slice(1))))
    .replace(/\s+/g,' ').trim().replace(/^(.+), (The|An|A)$/i,'$2 $1');
}

export function parseSchedule(html,year,month){
  const releases=[];
  let date='';
  for(const block of html.split(/<div class="(?=release-date-row|film-summary-row)/).slice(1)){
    if(block.startsWith('release-date-row')){
      date='';
      const match=block.match(/^release-date-row">\s*<p>\w+ (\d{1,2}) (\w+) (\d{4})<\/p>/);
      if(!match||match[2]!==months[month]||Number(match[3])!==year)continue;
      const day=new Date(Date.UTC(year,month,Number(match[1])));
      if(day.getUTCMonth()===month)date=day.toISOString().slice(0,10);
      continue;
    }
    // Other row classes include VOD and one-off event screenings.
    if(!date||!block.startsWith('film-summary-row">'))continue;
    const title=filmTitle(block.match(/<h4 class="film-title">([^<>]{1,220})<\/h4>/)?.[1]||'');
    if(!title||/[<>\x00-\x1f]|\b(?:anniversary|re-?issue|re-?release|previews?)\b/i.test(title))continue;
    releases.push({title,date});
  }
  return releases;
}

export async function ukCinemaSchedule(now=new Date(),request=fetch){
  const releases=[];
  for(let offset=-1;offset<=4;offset++){
    const start=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()+offset,1));
    const month=start.getUTCMonth(),year=start.getUTCFullYear();
    try{
      const url='https://filmdistributorsassociation.com/print-release-schedule/?showYear='+year+'&showMonth='+months[month];
      const response=await request(url,{signal:AbortSignal.timeout(5000)});
      if(!response.ok)throw Error('HTTP '+response.status);
      const rows=parseSchedule(await response.text(),year,month);
      if(!rows.length||rows.length>250)throw Error('unexpected release count');
      releases.push(...rows);
    }catch(error){console.warn('UK cinema listings unavailable for',months[month],year,error.message);}
  }
  console.log('UK cinema releases found:',releases.length);
  return releases;
}
