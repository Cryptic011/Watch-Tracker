// The archive groups already verified Pages runs by the day they shipped.
// Future releases can supply their own public copy with a Whats-New trailer.
// Never show raw commit subjects, hashes or workflow output in Settings.
function publicSummary(title,note){
  const text=String(note||'').trim();
  if(text&&text.length<=200&&!/\b(?:workflow|commit|sha|[0-9a-f]{7,})\b|https?:|[<>]/i.test(text))return text;
  const topics=[
    [/what.s new|changelog|release notes/i,'Updated how you browse past app changes.'],
    [/\b(sync\w*|offline|reconnect\w*)\b/i,'Updated how changes are saved and shared across devices.'],
    [/\b(sign.in|passkeys?|pin|login|session\w*)\b/i,'Updated how the app handles sign-in and account access.'],
    [/\b(reminders?|notifications?|alerts?)\b/i,'Updated release notifications.'],
    [/\b(calendar|schedule\w*|airtime)\b/i,'Updated how upcoming releases appear in Calendar.'],
    [/\b(search|recommendations?|discovery)\b/i,'Updated how you find shows and films.'],
    [/\b(poster\w*|artwork)\b/i,'Updated how posters and artwork are displayed.'],
    [/\b(episode\w*|season\w*|progress)\b/i,'Updated episode and season tracking.'],
    [/\b(library|collection\w*|watchlist)\b/i,'Updated how you manage titles in your Library.'],
    [/\b(navigation|tabs?|menus?|dock)\b/i,'Updated how you move between pages.'],
    [/\bsettings\b/i,'Updated the controls in Settings.']
  ];
  return topics.find(([pattern])=>pattern.test(title))?.[1]||'Updated Watch Tracker behind the scenes.';
}

export function publicHistory(archive,commits,notesBySha){
  const days=new Map(),covered=new Set();
  for(const {date,title,changes,runs} of archive){
    days.set(date,{date,title,changes:[...changes],count:runs.length});
    for(const number of runs)covered.add(number);
  }
  for(const entry of commits){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(entry.date))continue;
    const successes=(entry.workflowRuns||[]).filter(run=>run.status==='success'&&Number.isInteger(run.workflowRunNumber));
    if(!successes.length||successes.some(run=>covered.has(run.workflowRunNumber)))continue;
    for(const run of successes)covered.add(run.workflowRunNumber);
    const day=days.get(entry.date)||{date:entry.date,title:'App improvements',count:0,changes:[]};
    const change=publicSummary(entry.title,notesBySha.get(entry.commit));
    if(!day.changes.includes(change))day.changes.push(change);
    day.count++;
    days.set(day.date,day);
  }
  const current=commits[0];
  const pending=current&&!current.workflowRuns?.some(run=>run.status==='success')&&
    !current.workflowRuns?.some(run=>['failure','cancelled','timed_out','skipped'].includes(run.status));
  return {
    days:[...days.values()].sort((a,b)=>b.date.localeCompare(a.date)),
    pending:pending?{date:current.date,change:publicSummary(current.title,notesBySha.get(current.commit))}:null
  };
}
