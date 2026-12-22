import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
const load=(path,deps={})=>{const exports={};new Function('exports','require',ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(exports,id=>deps[id]||{});return exports;};
const memory=(limit=Infinity)=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>{if(v.length>limit)throw new Error('QuotaExceeded');m.set(k,v);}};};
const good={diagnosis:'Magnesium deficiency',severity:'medium',healthScore:64,confidence:80,growthStage:'Vegetative',topAction:'Check pH',fixSteps:['a','b','c'],preventionTips:['x'],harvestWindow:'N/A'};
const check={result:good,image:'data:image/jpeg;base64,AAAA'};
const HOUR=3600000;

test('a finished report uses the free check and is kept until it is saved or closed',()=>{
  const f=load('services/firstCheck.ts');const s=memory();
  assert.equal(f.canRunFirstCheck(s),true);
  f.saveFirstCheck(check,s);
  assert.equal(f.canRunFirstCheck(s),false);
  const restarted=load('services/firstCheck.ts');
  assert.deepEqual(restarted.readFirstCheck(s),check);
  restarted.markFirstCheckOpened(s);
  assert.equal(restarted.readFirstCheck(s),null);
  assert.equal(restarted.canRunFirstCheck(s),false);
});
test('unreadable photos never become a report, and tries are limited',()=>{
  const f=load('services/firstCheck.ts');const s=memory();
  for(const bad of [null,{},{...good,confidence:0},{...good,healthScore:undefined},{...good,healthScore:NaN},{...good,diagnosis:'Analysis Inconclusive'},{...good,diagnosis:'No plant detected'}])assert.equal(f.isUsableReport(bad),false);
  assert.equal(f.isUsableReport(good),true);
  assert.equal(f.isUsableReport({...good,diagnosis:'Healthy',healthScore:92}),true);
  assert.equal(f.isUsableReport({...good,diagnosis:'Severe wilting',healthScore:0}),true);
  assert.match(fs.readFileSync('services/geminiService.ts','utf8'),/healthScore: result\.healthScore \?\? 80/);
  for(let i=0;i<f.MAX_TRIES;i++){assert.equal(f.canRunFirstCheck(s),true);f.noteFirstCheckTry(s);}
  assert.equal(f.canRunFirstCheck(s),false);
});
test('a photo too large for storage still opens this session and cannot be repeated',()=>{
  const f=load('services/firstCheck.ts');const s=memory(200);
  f.saveFirstCheck({result:good,image:'x'.repeat(500)},s);
  assert.equal(f.readFirstCheck(s).result.healthScore,64);
  assert.equal(load('services/firstCheck.ts').canRunFirstCheck(s),false);
});
test('saved reports read as plain text in the journal',()=>{
  const {journalPreview,plainNote}=load('services/journalShare.ts');
  const notes='🌿 **MasterGrowbot Diagnosis**\n📅 Date: 12/22/2026\n🩺 **Diagnosis**: Magnesium deficiency\n❤️ **Health Score**: 64/100';
  assert.equal(journalPreview({notes}),'Magnesium deficiency\nHealth score 64/100');
  assert.equal(journalPreview({notes:'Watered today'}),'Watered today');
  assert.equal(journalPreview({}),'Photo note');
  assert.doesNotMatch(plainNote(notes),/\*\*/);assert.match(plainNote(notes),/Diagnosis: Magnesium deficiency/);
});
test('damaged storage never crashes the first screen',()=>{
  const f=load('services/firstCheck.ts');const s=memory();s.setItem(f.FIRST_CHECK_KEY,'{broken');
  assert.equal(f.readFirstCheck(s),null);assert.equal(f.canRunFirstCheck(s),true);
});
test('locked items are counted from the report and never promise what it lacks',()=>{
  const {lockedParts}=load('services/firstCheck.ts');
  const parts=lockedParts(good).join('|');
  assert.match(parts,/3-step care plan/);assert.match(parts,/1 prevention tip for/);assert.doesNotMatch(parts,/Harvest/);
  assert.match(lockedParts({...good,harvestWindow:'3–5 Weeks'}).join('|'),/Harvest window/);
  assert.doesNotMatch(lockedParts({...good,harvestWindow:'Insufficient detail'}).join('|'),/Harvest/);
  assert.doesNotMatch(lockedParts({...good,fixSteps:[],preventionTips:undefined,topAction:''}).join('|'),/care plan|prevention|first thing/);
});
const trialInfo=(hours,extra={})=>({entitlements:{active:{pro:{isActive:true,periodType:'TRIAL',willRenew:true,expirationDate:new Date(Date.now()+hours*HOUR).toISOString(),...extra}}}});
test('only a verified, renewing trial gets a reminder',()=>{
  const r=load('services/trialReminder.ts');
  assert.ok(r.trialReminderAt(r.activeTrial(trialInfo(72))));
  assert.equal(r.activeTrial(trialInfo(72,{periodType:'NORMAL'})),null);
  assert.equal(r.activeTrial(trialInfo(-1)),null);
  assert.equal(r.activeTrial({}),null);
  assert.equal(r.trialReminderAt(r.activeTrial(trialInfo(72,{willRenew:false}))),null);
  assert.equal(r.trialReminderAt(r.activeTrial(trialInfo(20))),null);
});
test('the reminder always leaves more than 24 hours to cancel and avoids the night',()=>{
  const r=load('services/trialReminder.ts');const start=new Date(2026,11,22,0,30).getTime();
  for(let h=0;h<24;h++){
    const now=start+h*HOUR;const endsAt=now+72*HOUR;const at=r.trialReminderAt({endsAt,willRenew:true},now);
    assert.ok(at&&endsAt-at.getTime()>=36*HOUR,`too late at ${h}`);
    assert.ok(at.getHours()>=9&&at.getHours()<21,`night at ${h}`);
    const re=r.recheckAt(now);assert.ok(re.getHours()>=9&&re.getHours()<21);assert.ok(re.getTime()>now);
  }
});
test('the first saved report asks for a rating once',()=>{
  const {noteSavedReport,REVIEW_KEY}=load('services/analysisReview.ts',{'@capacitor/core':{Capacitor:{getPlatform:()=>'ios'}}});const s=memory();
  assert.equal(noteSavedReport(s),true);
  s.setItem(REVIEW_KEY,JSON.stringify({saves:1,requested:true}));
  assert.equal(noteSavedReport(s),false);
});
test('every new event label is accepted by the live server rules',()=>{
  const {EVENTS,SURFACES,eventMetadata}=load('supabase/functions/premium-library/rules.ts');
  for(const f of ['screens/FirstCheck.tsx','components/TrialReminderPrompt.tsx','screens/Paywall.tsx','App.tsx','screens/Diagnose.tsx']){
    for(const [,event,surface] of fs.readFileSync(f,'utf8').matchAll(/recordEvent\(\s*['"]([a-z_]+)['"]\s*,\s*['"]([a-z_]+)['"]/g)){assert.ok(EVENTS.has(event),`${f} ${event}`);assert.ok(SURFACES.has(surface),`${f} ${surface}`);}
  }
  const sent={step:'first_check_start',entry_point:'weekly_offer',outcome:'free_check'};
  assert.deepEqual(eventMetadata(sent),sent);
});
test('onboarding shows the example report before any question',()=>{
  const source=fs.readFileSync('screens/Onboarding.tsx','utf8');
  assert.match(source,/action="Get started" onAction=\{\(\)=>move\(1\)\}/);
  assert.match(source,/action="Make it yours" onAction=\{\(\)=>move\(2\)\}/);
});
