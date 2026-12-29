import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import ts from 'typescript';import path from 'node:path';
const memory=()=>{const m=new Map();return{getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>m.set(k,String(v))};};
const cache={};const load=(file,mocks={})=>{const key=path.normalize(file);if(cache[key]&&!Object.keys(mocks).length)return cache[key];const js=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;const m={exports:{}};
  new Function('module','exports','require',js)(m,m.exports,id=>{if(id in mocks)return mocks[id];const base=path.join(path.dirname(file),id);for(const e of['.ts','.tsx'])if(fs.existsSync(base+e))return load(base+e);return {recordEvent(){}};});return cache[key]=m.exports;};
const {AUTOFLOWERS}=load('data/autoflowers.ts'),{STRAIN_LIBRARY}=load('data/library.ts'),{GROW_GUIDE}=load('data/growGuide.ts'),{STAGE_TARGETS,stageKey}=load('services/stageTargets.ts');
const premium=JSON.parse(fs.readFileSync('data/premium-strains.json','utf8'));
test('autoflowers are complete, unique, and never repeat a strain already in the app',()=>{
  const norm=s=>s.toLowerCase().replace(/[^a-z0-9]/g,'');const all=[...STRAIN_LIBRARY,...premium];
  assert.equal(new Set(all.map(s=>norm(s.name))).size,all.length);assert.equal(new Set(all.map(s=>s.id)).size,all.length);
  for(const s of AUTOFLOWERS){assert.equal(s.autoflower,true);assert.match(s.thc_level,/^(Up to )?\d+%$/);assert.match(s.days_to_harvest,/^\d+–\d+ days from (seed|germination)$/);const[a,b]=s.days_to_harvest.match(/\d+/g).map(Number);assert.ok(a>=50&&b<=100&&a<b,s.name);assert.ok(['Barney’s Farm','Royal Queen Seeds'].includes(s.breeder));const shares=s.classification.match(/\d+(?=%)/g).map(Number);assert.equal(shares.reduce((x,y)=>x+y),100,s.name+' '+s.classification);}
});
test('strain counts on screen come from the library itself',()=>{
  for(const f of ['screens/Paywall.tsx','screens/PremiumPaywall.tsx','components/PremiumCatalog.tsx','screens/GetStartedTutorial.tsx','screens/PlanReady.tsx','screens/Onboarding.tsx'])assert.doesNotMatch(fs.readFileSync(f,'utf8'),/\b(300|600) (strains?|Strain|profiles)|from 300 to 600|Unlock 600/,f);
});
test('the guide covers every stage and agrees with the targets in the report',()=>{
  assert.deepEqual(GROW_GUIDE.map(s=>s.id),['setup','seed','seedling','vegetative','early-flower','late-flower','harvest','dry-cure']);
  for(const s of GROW_GUIDE){assert.ok(s.steps.length>=4&&s.watch.length&&s.next&&s.goal,s.id);assert.doesNotMatch(JSON.stringify(s),/—|smok|vape|edible|get high|dose|sell/i,s.id);}
  for(const id of ['seedling','vegetative','early-flower','late-flower']){const t=STAGE_TARGETS[id],facts=Object.fromEntries(GROW_GUIDE.find(s=>s.id===id).facts);assert.equal(facts.VPD,t.vpd);assert.equal(facts.Humidity,t.humidity);}
  assert.equal(stageKey('Something else'),null);
});
test('a reminder is set only on iPhone, only with permission, and never at night',async()=>{
  const log=[];let granted='granted';const mocks={'@capacitor/core':{Capacitor:{getPlatform:()=>'ios'}},'./premiumLibrary':{recordEvent(){}},'@capacitor/local-notifications':{LocalNotifications:{requestPermissions:async()=>({display:granted}),schedule:async x=>log.push(x),cancel:async x=>log.push(x)}}};
  const src=ts.transpileModule(fs.readFileSync('services/recheckReminder.ts','utf8').replace(/await import\(/g,'await load_('),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const make=platform=>{const m={exports:{}};new Function('module','exports','require','load_',src)(m,m.exports,id=>id==='@capacitor/core'?{Capacitor:{getPlatform:()=>platform}}:mocks[id],async id=>mocks[id]);return m.exports;};
  const ios=make('ios'),s=memory();
  for(let h=0;h<24;h++){const now=new Date(2026,11,29,h,30).getTime(),at=ios.recheckAt(1,now);assert.ok(at.getHours()>=9&&at.getHours()<21,String(h));assert.ok(at.getTime()>now);}
  assert.equal(await make('android').remindRecheck('My plant',1,s),null);assert.equal(log.length,0);
  granted='denied';assert.equal(await ios.remindRecheck('My plant',1,s),null);assert.equal(log.length,0);assert.equal(ios.pendingRecheck(s),null);
  granted='granted';assert.ok(await ios.remindRecheck('My plant',1,s));assert.equal(log.length,1);assert.ok(ios.pendingRecheck(s));
  await ios.clearRecheck(s);assert.equal(log.length,2);assert.equal(ios.pendingRecheck(s),null);
});
