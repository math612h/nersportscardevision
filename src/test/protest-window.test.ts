import { briefingRoomName } from "@/lib/briefing-room";
import { describe,it,expect } from 'vitest';
import { protestWindow, discordParty } from '@/lib/protest-window';
import { parseServerSetup, raceDateForResult, serverSchedule } from '@/lib/league-servers';
import { joinerEligibleFrom } from '@/lib/joiner-eligibility';
import { computeTeamRacePoints } from '@/lib/team-points';
import { countDnsSinceSignup, divisionTimestamp } from '@/lib/dns-count';
const d={name:'R1',race_date:'2027-01-05T19:00:00Z',am_race_date:'2027-01-12T19:00:00Z'};
const setup=parseServerSetup({server1_name:'1. Div',server2_name:'2 + 3. Div',server2_classes:['LMGT3|Am']});
describe('server-specific season rules',()=>{
 it('opens exactly after one hour, stays open 24 hours and closes at the boundary',()=>{
  const start=Date.parse(d.race_date); const w=protestWindow(d,{},'server1',start+3600000);
  expect(w.state).toBe('open'); expect(w.closes).toBe(start+25*3600000);
  expect(protestWindow(d,{},'server1',start+3600000-1).state).toBe('before');
  expect(protestWindow(d,{},'server1',start+25*3600000).state).toBe('closed');
 });
 it('uses later server start and division overrides before league defaults',()=>{
  const now=Date.parse(d.race_date)+2*3600000;
  expect(protestWindow(d,{},'server2',now).state).toBe('before');
  expect(protestWindow({...d,protest_open_delay_hours:2,protest_window_hours:48},{protest_open_delay_hours:3,protest_window_hours:12},'server2').closes).toBe(Date.parse(d.am_race_date)+50*3600000);
 });
 it('never opens without a race date',()=>expect(protestWindow({}, {}, 'server1').state).toBe('unscheduled'));
 it('mentions connected parties by name and safe numeric Discord ID only',()=>{
  expect(discordParty('Mathias Skov','123456789012345678')).toBe('Mathias Skov (<@123456789012345678>)');
  expect(discordParty('Kører',null)).toBe('Kører'); expect(discordParty('Kører','@everyone')).toBe('Kører');
 });
 it('keeps both named server dates in calendars and prefers uploaded server identity',()=>{
  expect(serverSchedule(setup,d).map(s=>s.name)).toEqual(['R1 · 1. Div','R1 · 2 + 3. Div']);
  expect(raceDateForResult(setup,d,{car_class:'LMGT3',driver_category:'Pro',source_server:'am'})).toBe(d.am_race_date);
 });
 it('counts DNS after signup using the later server start',()=>{
  const row={user_id:'a',car_class:'LMGT3',driver_category:'Am',dns:true};
  const raceTs=divisionTimestamp({...d,race_date:raceDateForResult(setup,d,row)});
  expect(countDnsSinceSignup('a','LMGT3','2027-01-08T19:00:00Z',[{confirmed:true,raceTs,results:[row]}])).toBe(1);
 });
 it('reserve eligibility uses its own server start only if it drove',()=>{
  const raceTs=Date.parse(d.am_race_date); const e={user_id:'a',car_class:'LMGT3',created_at:d.race_date,division_id:'d',waitlist:false};
  expect(joinerEligibleFrom(e,[{id:'d',raceTs:Date.parse(d.race_date),raceTsByUserClass:new Map([['a|LMGT3',raceTs]]),results:[{user_id:'a',car_class:'LMGT3'}]}])).toBe(raceTs);
 });
 it('team lineup eligibility uses each result server date',()=>{
  const rows=[{user_id:'a',car_class:'LMGT3',driver_category:'Am',class_position:1},{user_id:'b',car_class:'LMGT3',driver_category:'Am',class_position:2}];
  const teams=[{teamId:'t',teamName:'Team',carClass:'LMGT3',userIds:new Set(['a','b']),effectiveFrom:new Map([['a','2027-01-08T19:00:00Z'],['b','2027-01-08T19:00:00Z']])}];
  const result=computeTeamRacePoints({results:rows,teams,pointsPerPosition:[25,20],raceDate:d.race_date,raceDateForRow:r=>raceDateForResult(setup,d,r)});
  expect(result.get('LMGT3')?.[0]?.points).toBe(30);
 });
 it('uses separate audio/chat rooms for the two servers',()=>{
  expect(briefingRoomName('d','server1')).toBe('briefing-d-server1');
  expect(briefingRoomName('d','server2')).toBe('briefing-d-server2');
 });

});
