import React, { useEffect, useState } from 'react';
import { Camera, BookOpen, LineChart, Check } from 'lucide-react';
import JourneyFrame from '../components/JourneyFrame';
import Growbot from '../components/Growbot';
import { STRAIN_LIBRARY } from '../data/library';
import { AUTOFLOWERS } from '../data/autoflowers';
export const TUTORIAL_VERSION = 1;

const steps = [
  {title:'Check your first plant.',description:'Take one photo. In a few seconds you get a health score, the main finding, and what to do next.',icon:Camera,items:['Show the problem leaf up close, in normal light.','Follow the steps, starting with the first one.','Every report saves to your journal by itself.']},
  {title:'Watch it change for 7 days.',description:'Take a new photo of the same plant and see its score next to the last one.',icon:LineChart,items:['Five quick check-ins in your first week.','Turn on a reminder for the next photo if you want one.','Compare day 1 with day 7, side by side.']},
  {title:'Know what every stage needs.',description:'Your guide covers seed to harvest: what to do, what to watch for, and when to move on.',icon:BookOpen,items:['Light, water, humidity, and feeding for each stage.',`${STRAIN_LIBRARY.length} strains, with ${AUTOFLOWERS.length} autoflowers and their days to harvest.`,'Tasks and notes for every plant.']},
];
/** Without a plant yet, the guide comes before the photo check. */
const firstGrowOrder=[2,0,1].map(index=>steps[index]);
export default function GetStartedTutorial({onComplete,newGrower=false}:{onComplete:(next?:'photo')=>void;newGrower?:boolean}) {
  const [step,setStep]=useState(0);
  const order=newGrower?firstGrowOrder:steps;
  const current=order[step];const Icon=current.icon;
  useEffect(()=>{document.querySelector<HTMLElement>('.journey-main h1')?.focus();},[step]);
  return <JourneyFrame key={step} title={current.title} description={current.description} onBack={step?()=>setStep(value=>value-1):undefined} action={step<steps.length-1?'Next':newGrower?'Pick My First Strain':'Check My First Plant'} onAction={()=>step===steps.length-1?onComplete('photo'):setStep(value=>value+1)} footer={<button className="journey-text-button" onClick={()=>onComplete()}>{step===steps.length-1?'Look around first':'Skip tutorial'}</button>}>
    <div className="tutorial-progress" role="progressbar" aria-label="Getting started" aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={step+1}><span style={{width:`${(step+1)/steps.length*100}%`}}/></div>
    <p className="tutorial-step">{step+1} of {steps.length}</p>
    <div className="tutorial-art" aria-hidden="true"><Growbot size="xl" mood="happy"/><span><Icon size={38}/></span></div>
    <ul className="tutorial-tips">{current.items.map(item=><li key={item}><Check size={18} aria-hidden="true"/><span>{item}</span></li>)}</ul>
    <p className="journey-note">Replay this guide anytime in Profile → Settings & Support → View Tutorial.</p>
  </JourneyFrame>;
}
