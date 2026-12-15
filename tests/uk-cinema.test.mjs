import test from 'node:test';
import assert from 'node:assert/strict';
import {parseSchedule,ukCinemaSchedule} from '../scripts/uk-cinema.mjs';

const day=date=>'<div class="release-date-row"> <p>'+date+'</p></div>';
const film=(name,kind='')=>'<div class="film-summary-row'+kind+'"><div class="title"><h4 class="film-title">'+name+'</h4></div></div>';

test('Distribution calendar only admits cinema rows with a valid date in the requested month',()=>{
 const html=film('Undated')+day('Friday 18 December 2026')+film('Dune: Part Three')+film('Stream',' vod')+
  film('Concert',' event-cinema')+film('Old Film (4K Re-Issue)')+film('Friends &amp; Lovers, The')+
  day('Wednesday 32 December 2026')+film('Impossible')+day('Unknown')+film('No date')+day('Friday 1 January 2027')+film('Next');
 assert.deepEqual(parseSchedule(html,2026,11),[{title:'Dune: Part Three',date:'2026-12-18'},{title:'The Friends & Lovers',date:'2026-12-18'}]);
});

test('Cinema listings cross the year boundary without losing other months during an outage',async()=>{
 const rows=await ukCinemaSchedule(new Date('2026-12-15T12:00:00Z'),async url=>{
   const params=new URL(url).searchParams;
   const month=params.get('showMonth'),year=params.get('showYear');
   if(month==='December')throw Error('test outage');
   return {ok:true,text:async()=>day('Friday 1 '+month+' '+year)+film(month)};
 });
 assert.deepEqual(rows.map(row=>row.date),['2026-11-01','2027-01-01','2027-02-01','2027-03-01','2027-04-01']);
});
