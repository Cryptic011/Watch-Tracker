// Prefer a hand-written description. For unannotated releases preserve the
// actual action and subject instead of guessing which feature changed.
export function publicChanges(entry,notesBySha){
  const note=notesBySha.get(entry.commit);
  const safe=text=>typeof text==='string'&&text.trim()&&text.length<=400&&!/\b(?:commit|sha|[0-9a-f]{7,})\b|https?:|[<>@]/i.test(text);
  if(safe(note))return [note.trim()];
  const changes=(entry.changes||[]).filter(item=>item!==entry.title&&safe(item));
  if(changes.length)return changes;
  const words={add:'Added',fix:'Fixed',move:'Moved',remove:'Removed',restore:'Restored',show:'Showed',update:'Updated',keep:'Kept',improve:'Improved',prevent:'Prevented',allow:'Allowed',test:'Tested',check:'Checked',make:'Made',reduce:'Reduced',replace:'Replaced',sync:'Synced'};
  const subject=String(entry.title||'').replace(/^(?:feat|fix|perf|chore|test|docs)(?:\([^)]*\))?!?:\s*/i,'')
    .replace(/^Merge pull request #\d+ from [^/]+\/(?:[^/]+\/)?(.+)$/i,(_,name)=>name.replace(/[-_]/g,' '))
    .replace(/\s*\(#\d+\)$/,'').replace(/^\w+/,word=>Object.hasOwn(words,word.toLowerCase())?words[word.toLowerCase()]:word);
  if(!safe(subject))return ['No public description was provided for this update.'];
  return [subject[0].toUpperCase()+subject.slice(1)+(/[.!?]$/.test(subject)?'':'.')];
}

const ukDate=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'});

// Use the original push time. A rerun, edit or artifact expiry can change
// updated_at long after the release. The commit itself may predate the push.
export function publicEntry(number,date,changes,pushedAt,manual){
  const entry={number,date,changes};
  if(pushedAt&&Number.isFinite(Date.parse(pushedAt))){
    entry.pushedAt=pushedAt;
    entry.date=ukDate.format(new Date(pushedAt));
  }
  if(manual)entry.manual=true;
  return entry;
}

// A run number identifies one published update. A retry keeps that number.
// Archive entries survive offline builds and incomplete Cloudflare checkouts.
export function publicHistory(archive,commits,notesBySha){
  const byNumber=new Map(archive.map(({number,date,changes,pushedAt,manual})=>[number,publicEntry(number,date,changes,pushedAt,manual)]));
  const verified=new Map(archive.map(item=>[item.number,item.commit]));
  for(const entry of commits){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(entry.date))continue;
    for(const run of entry.workflowRuns||[]){
      const number=run.workflowRunNumber;
      if(run.status!=='success'||!Number.isSafeInteger(number)||number<1)continue;
      if(verified.has(number)&&verified.get(number)!==entry.commit)throw Error('Mismatched release record #'+number);
      if(!byNumber.has(number))byNumber.set(number,publicEntry(number,entry.date,publicChanges(entry,notesBySha),run.pushedAt,run.manual));
    }
  }
  return [...byNumber.values()].sort((a,b)=>b.number-a.number);
}
