import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
const load=(path,deps={})=>{const exports={};new Function('exports','require',ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(exports,id=>deps[id]||{});return exports;};
const memory=(limit=Infinity)=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>{if(v.length>limit)throw new Error('QuotaExceeded');m.set(k,v);}};};
const good={diagnosis:'Magnesium deficiency',severity:'medium',healthScore:64,confidence:80,growthStage:'Vegetative',topAction:'Check pH',fixSteps:['a','b','c'],preventionTips:['x'],harvestWindow:'N/A'};
const check={result:good,image:'data:image/jpeg;base64,AAAA'};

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
test('nothing in the app schedules a notification about a trial ending',()=>{
  const files=['App.tsx',...['screens','components','services'].flatMap(d=>fs.readdirSync(d).filter(x=>/\.tsx?$/.test(x)).map(x=>d+'/'+x))];
  for(const file of files){const source=fs.readFileSync(file,'utf8');assert.doesNotMatch(source,/trial is ending|trial ends (soon|today|tomorrow)/i,file);if(file!=='services/recheckReminder.ts')assert.doesNotMatch(source,/LocalNotifications|local-notifications/,file);}
  // The only notification is the photo reminder a grower asks for, and it never talks about money.
  const reminder=fs.readFileSync('services/recheckReminder.ts','utf8');const sent=/title: '([^']+)', body: `([^`]+)`/.exec(reminder);assert.ok(sent);
  assert.doesNotMatch(sent.slice(1).join(' '),/trial|price|subscri|charge|pro\b|premium|\$\d/i);
  assert.match(fs.readFileSync('components/RecheckCard.tsx','utf8'),/onClick=\{\(\) => void set\(\)\}/);
});
test('ratings are asked after saved reports, spaced out, at most three times',()=>{
  const {noteSavedReport,reviewDue,REVIEW_KEY}=load('services/analysisReview.ts',{'@capacitor/core':{Capacitor:{getPlatform:()=>'ios'}}});const s=memory();
  const day=864e5,now=Date.now(),asked=(asks,at)=>s.setItem(REVIEW_KEY,JSON.stringify({...JSON.parse(s.getItem(REVIEW_KEY)),asks,askedAt:at}));
  assert.equal(reviewDue(s,now),false);
  noteSavedReport(s);assert.equal(reviewDue(s,now),true);
  asked(1,now);assert.equal(reviewDue(s,now),false);
  for(let i=0;i<3;i++)noteSavedReport(s);
  assert.equal(reviewDue(s,now+day),false);assert.equal(reviewDue(s,now+4*day),true);
  asked(2,now);for(let i=0;i<6;i++)noteSavedReport(s);assert.equal(reviewDue(s,now+22*day),true);
  asked(3,now);for(let i=0;i<50;i++)noteSavedReport(s);assert.equal(reviewDue(s,now+400*day),false);
  // A phone that was already asked by an older version is not asked again straight away.
  s.setItem(REVIEW_KEY,JSON.stringify({saves:1,requested:true}));assert.equal(reviewDue(s,now),false);
});
test('every new event label is accepted by the live server rules',()=>{
  const {EVENTS,SURFACES,eventMetadata}=load('supabase/functions/premium-library/rules.ts');
  for(const f of ['screens/FirstCheck.tsx','screens/PlanReady.tsx','screens/Onboarding.tsx','screens/Paywall.tsx','App.tsx','screens/Diagnose.tsx']){
    for(const [,event,surface] of fs.readFileSync(f,'utf8').matchAll(/recordEvent\(\s*['"]([a-z_]+)['"]\s*,\s*['"]([a-z_]+)['"]/g)){assert.ok(EVENTS.has(event),`${f} ${event}`);assert.ok(SURFACES.has(surface),`${f} ${surface}`);}
  }
  const sent={step:'first_check_start',entry_point:'weekly_offer',outcome:'free_check'};
  assert.deepEqual(eventMetadata(sent),sent);
});
test('the example report comes first, then the questions, then the plan with the free trial',()=>{
  const source=fs.readFileSync('screens/Onboarding.tsx','utf8');
  assert.match(source,/action="Grow My Best Plants" onAction=\{\(\) => move\(1\)\}/);
  assert.match(source,/action="Get This for My Grow" onAction=\{\(\) => move\(2\)\}/);
  assert.match(fs.readFileSync('screens/PlanReady.tsx','utf8'),/!isNew && .*Check my own plant first, free/);
});
test('the trial button only names a length the store confirmed',()=>{
  const {trialButton}=load('services/planCopy.ts');
  assert.equal(trialButton('3 days'),'Start My 3-Day Free Trial');assert.equal(trialButton('1 week'),'Start My 1-Week Free Trial');
  for(const unknown of [null,'','soon'])assert.equal(trialButton(unknown),'Unlock My Grow Plan');
});
test('the example words match the example data',()=>{
  const sample=JSON.parse(fs.readFileSync('data/sampleReport.json','utf8'));
  assert.match(sample.diagnosis,/^Healthy/);assert.match(sample.plain.title,/^Healthy/);
  assert.ok(sample.plain.steps[0].includes(sample.environmentTargets.rh.replace('-','–')));
});
