import React, {useState} from 'react';
import Onboarding from './Onboarding';
import GetStartedTutorial from './GetStartedTutorial';
import LaunchScreen from '../components/LaunchScreen';
import PlanReady from './PlanReady';
import FirstCheck from './FirstCheck';
import Paywall from './Paywall';
import PremiumPaywall from './PremiumPaywall';
import Home from './Home';
import Journal from './Journal';
import StrainSearch from './StrainSearch';
import JourneyFrame from '../components/JourneyFrame';
import SampleReport from '../components/SampleReport';
import Growbot from '../components/Growbot';
import Diagnose from './Diagnose';
import sample from '../data/sampleReport.json';
import {writeOnboarding} from '../services/onboardingState';
import type {UserProfile} from '../types';


const screens=[
 ['launch','Splash screen','A persistent splash preview. The actual app proceeds as soon as it is ready.'],
 ['welcome','Welcome','A concrete example establishes value before the subscription decision.'],
 ['sample','Sample report','Real sample content makes the experience easier to understand.'],
 ['experience','Where they are','The first question separates growers from people who have not started.'],
 ['intent','Goal','A relevant starting point makes the first session useful.'],
 ['environment','Environment','Save preferences without promising a generated plan.'],
 ['firstcheck','Free first check','A grower sees a real report on their own plant before any price.'],
 ['firstresult','Free check result','The score and main finding are free. The care plan opens with Pro.'],
 ['prounlock','Pro, from a check','The plan choice is about the plant they just checked.'],
 ['plan','Plan ready','A 7-day plan and the free trial, with an own-photo link below.'],
 ['plannew','Plan ready, first grow','The same step for someone without a plant.'],
 ['pro','Pro subscription','Clear pricing, benefits, and restoration support an informed purchase.'],
 ['tutorial','Tutorial','A short replayable guide helps subscribers use their tools.'],
 ['first','First check-in','Go straight to the selected activity after verified access.'],
 ['report','Report','A clear save action supports an ongoing journal habit.'],
 ['journal','Journal','Readable history and a clear next action support return visits.'],
 ['references','References','Included references remain available; Premium is an optional expansion.'],
 ['premium','Premium subscription','Explain additional features after a relevant user action.'],
 ['recovery','Recovery','Honest errors and retained drafts protect trust and successful saves.']
];
/** Local design fixture only: ?plan=N adds N sample check-ins (ending yesterday, or today with &today=1). */
function previewChecks() {
 const params=new URLSearchParams(location.search);const count=Math.min(5,Number(params.get('plan'))||0);const offset=params.get('today')==='1'?0:1;
 const days=[6,5,4,2,0].slice(5-count);const scores=[71,74,76,81,84].slice(0,count);
 return days.map((d,i)=>{const at=new Date(Date.now()-(d+offset)*86400000);return {id:`plan-${i}`,date:at.toLocaleDateString(),createdAt:at.toISOString(),type:'Health Check',notes:'Sample check-in',imageUri:'/images/V5MasterGrowbotExamplePlant.jpg',diagnosisData:{...(sample as any),healthScore:scores[i]}};});
}
/** Local design fixture only: a plausible mid-severity result. It never ships in a grower-facing screen. */
const issue={...sample,diagnosis:'Magnesium deficiency',severity:'medium',healthScore:64,healthLabel:'Good',growthStage:'Early Flower',confidence:82};
function Preview({name}:{name:string}) {
 const level=new URLSearchParams(location.search).get('experience');
 const [profile,setProfile]=useState<UserProfile>({experience:level==='Expert'?'Expert':level==='Intermediate'?'Intermediate':'Novice',grow_mode:'Indoor',onboardingIntent:'photo',onboardingGoal:'health'});
 const [screen,setScreen]=useState(name);
 const [plants,setPlants]=useState<any[]>([{id:'preview-plant',name:'My plant',strain:'Example plant',imageUri:'/images/V5MasterGrowbotExamplePlant.jpg',journal:[{id:'preview-entry',date:'Oct 12, 2026',createdAt:'2026-10-12T12:00:00Z',type:'note',notes:'Saved a photo check-in. Keeping this report with my notes.',imageUri:'/images/V5MasterGrowbotExamplePlant.jpg'},...previewChecks()]}]);
 const [hint,setHint]=useState(true);
 const next=(n:string)=>setScreen(n);
 if(['welcome','sample','experience','intent','environment'].includes(screen))return <Onboarding key={screen} initialStep={['welcome','sample','experience','intent','environment'].indexOf(screen)} onComplete={p=>{setProfile(p);next('plan');}} onRestore={()=>next('pro')}/>;
 if(screen==='tutorial')return <GetStartedTutorial onComplete={()=>next('first')} onPremium={()=>next('premium')}/>;
 if(screen==='launch')return <LaunchScreen/>;
 const mine={result:issue as any,image:'/images/V5MasterGrowbotExamplePlant.jpg'};
 if(screen==='firstcheck')return <FirstCheck key="start" profile={profile} preview={{view:'start'}} onContinue={()=>next('pro')} onBack={()=>next('plan')}/>;
 if(screen==='firstchecking')return <FirstCheck key="checking" profile={profile} preview={{view:'checking',check:mine}} onContinue={()=>next('pro')} onBack={()=>next('environment')}/>;
 if(screen==='firstresult')return <FirstCheck key="result" profile={profile} preview={{view:'result',check:mine}} onContinue={()=>next('prounlock')} onBack={()=>next('environment')}/>;
 if(screen==='prounlock')return <Paywall profile={profile} entryPoint="first_check" firstCheck={mine} onPurchase={()=>next('first')} onClose={()=>next('firstresult')} onSkip={()=>next('firstresult')}/>;
 const firstGrow:UserProfile={experience:'Novice',notStartedYet:true,grow_mode:'Indoor',onboardingGoal:'strain',onboardingIntent:'references'};
 if(screen==='plan'||screen==='plannew')return <PlanReady key={screen} preview profile={screen==='plannew'?firstGrow:profile} onStart={()=>next(screen==='plannew'?'pronew':'pro')} onOwnPhoto={()=>next('firstcheck')} onEdit={s=>next(['welcome','sample','experience','intent','environment'][s])}/>;
 if(screen==='pro'||screen==='pronew')return <Paywall key={screen} profile={screen==='pronew'?firstGrow:profile} onPurchase={()=>next('first')} onClose={()=>next('plan')} onSkip={()=>next('plan')}/>;
 if(screen==='tutorialnew')return <GetStartedTutorial newGrower onComplete={()=>next('references')}/>;
 if(screen==='premium')return <PremiumPaywall profile={profile} onClose={()=>next('journal')} onUnlocked={()=>next('journal')}/>;
 if(screen==='premiumreport')return <PremiumPaywall entryPoint="report" photo="/images/V5MasterGrowbotExamplePlant.jpg" onClose={()=>next('journal')} onUnlocked={()=>next('journal')}/>;
 if(screen==='premiumcatalog')return <PremiumPaywall entryPoint="catalog" strainName="Example strain" onClose={()=>next('references')} onUnlocked={()=>next('references')}/>;
 if(screen==='report')return <><div className="bg-purple-50 text-purple-900 text-xs p-3 font-semibold">Example report · existing sample · no live analysis</div><Diagnose previewResult={sample as any} previewImage="/images/V5MasterGrowbotExamplePlant.jpg" defaultProfile={profile} plant={plants[0]} onSaveToJournal={()=>{next('journal');return true;}} onAddTask={()=>true}/></>;
 if(screen==='journal')return <Journal plants={plants} tasks={[]} onAddPlant={()=>next('references')} onAddEntry={async(e:any)=>{setPlants(p=>p.map(x=>({...x,journal:[{...e,id:crypto.randomUUID(),date:new Date().toLocaleDateString()},...x.journal]})));return true;}} onAddTask={async()=>true}/>;
 if(screen==='references')return <StrainSearch onAddPlant={()=>next('journal')}/>;
 if(screen==='recovery')return <JourneyFrame title="Your draft is still here." description="We couldn’t save this change. Check your connection and try again." action="Try again" onAction={()=>next('journal')}><div className="summary-next" role="alert"><Growbot mood="neutral" size="lg"/><h2>Nothing to re-enter.</h2><p>When a save fails, the editor keeps your note and selected photo available.</p></div></JourneyFrame>;
 return <div>{hint&&<div className="p-4 bg-emerald-50 flex gap-3 items-center"><p className="text-sm flex-1">Start with your first check-in. Your tools are ready.</p><button className="min-h-11 font-bold" onClick={()=>setHint(false)}>Got it</button></div>}<Home plants={plants} tasks={[]} onCheckPhoto={()=>next('report')} onAddPlant={()=>next('references')} onOpenJournal={()=>next('journal')} onNavigateToPlant={()=>next('journal')}/></div>;
}
export default function ReviewGallery() {
 const params=new URLSearchParams(location.search);const name=params.get('screen')||'launch';
 const [index,setIndex]=useState(Math.max(0,screens.findIndex(x=>x[0]===name)));
 const [experience,setExperience]=useState('Novice');
 const [width,setWidth]=useState(402);const [largeText,setLargeText]=useState(false);
 if(location.pathname==='/review/screen')return <Preview name={name}/>;
 const select=(i:number)=>{history.replaceState(null,'',`/review?screen=${screens[i][0]}`);setIndex(i);writeOnboarding({version:2,step:0,profile:{},completed:false});};
 return <div className="review-gallery"><aside><span className="review-badge">LOCAL DESIGN REVIEW · NO CHARGES</span><h1>MasterGrowbot<br/>Your next iOS experience.</h1><p>Review each screen in order. Subscription prices here are preview fixtures; Apple supplies the real localized prices in the iOS app.</p><nav aria-label="Review screens">{screens.map(([key,label],i)=><button key={key} aria-current={i===index?'step':undefined} onClick={()=>select(i)}><span>{String(i+1).padStart(2,'0')}</span>{label}</button>)}</nav><label>Grower experience <select value={experience} onChange={e=>setExperience(e.target.value)}><option value="Novice">Getting started</option><option value="Intermediate">Some experience</option><option value="Expert">Experienced</option></select></label><label>iPhone layout <select value={width} onChange={e=>setWidth(Number(e.target.value))}>{[375,390,393,402,414,430,440].map(w=><option key={w} value={w}>{w} points wide</option>)}</select></label><label className="review-checkbox"><input type="checkbox" checked={largeText} onChange={e=>setLargeText(e.target.checked)}/> Larger text preview</label><p className="review-reason">{screens[index][2]}</p><div className="review-navigation"><button disabled={index===0} onClick={()=>select(index-1)}>Previous</button><button disabled={index===screens.length-1} onClick={()=>select(index+1)}>Next screen →</button></div></aside><div className="review-stage"><div className="review-phone" style={{width}}><iframe key={`${index}-${largeText}-${experience}`} title={`${screens[index][1]} iPhone preview`} src={`/review/screen?screen=${screens[index][0]}${largeText?'&text=large':''}&experience=${experience}`} style={{width,height:874}}/></div></div></div>;
}
