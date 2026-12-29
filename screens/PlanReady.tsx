import React, { useEffect, useState } from 'react';
import { BookOpen, Camera, Check, Dna, LineChart, RefreshCw, Sprout } from 'lucide-react';
import type { UserProfile } from '../types';
import JourneyFrame from '../components/JourneyFrame';
import Growbot from '../components/Growbot';
import PaywallTestimonials from '../components/PaywallTestimonials';
import { STRAIN_LIBRARY } from '../data/library';
import { canRunFirstCheck, readFirstCheck } from '../services/firstCheck';
import { goalDetails } from '../services/onboardingState';
import { recordEvent } from '../services/conversionEvents';
import { trialButton } from '../services/planCopy';
import { readTrialOffer } from '../services/trialOffer';

type Props = { profile: UserProfile; onStart: () => void; onOwnPhoto: () => void; onEdit: (step: number) => void; preview?: boolean };

/** Days 1, 2, 3 and 7 are the check-ins of the in-app 7-day grow plan. */
const GROWING = [
  { when: 'Day 1', title: 'Your first plant check', detail: 'One photo gives you a health score, the main finding, and what to do next.', icon: Camera },
  { when: 'Day 2', title: 'See what changed', detail: 'Take a new photo and compare it with the first one.', icon: RefreshCw },
  { when: 'Day 3', title: 'Know where it’s heading', detail: 'Three check-ins show whether your plant is improving.', icon: LineChart },
  { when: 'Day 7', title: 'Your progress report', detail: 'Day 1 and day 7, side by side.', icon: Check },
];
const FIRST_GROW = [
  { when: 'Now', title: 'Pick your strain', detail: `Browse ${STRAIN_LIBRARY.length} strains, with autoflowers and their days to harvest.`, icon: Dna },
  { when: 'Next', title: 'Follow your seed-to-harvest guide', detail: 'What to buy, what to do at every stage, and when to move on.', icon: BookOpen },
  { when: 'When it sprouts', title: 'Check it with a photo', detail: 'Get a health score and what to do next, any time something looks off.', icon: Sprout },
  { when: 'Every week', title: 'Watch it progress', detail: 'Re-check, save, and see how your plant’s score changes.', icon: LineChart },
];

export default function PlanReady({ profile, onStart, onOwnPhoto, onEdit, preview }: Props) {
  const [trial, setTrial] = useState<string | null>(null);
  const isNew = Boolean(profile.notStartedYet);
  const report = !preview && Boolean(readFirstCheck());
  const goal = goalDetails(profile);
  useEffect(() => {
    let live = true;
    if (!preview) recordEvent('onboarding_view', 'onboarding', { step: isNew ? 'plan_first_grow' : 'plan_growing' });
    void readTrialOffer().then(value => { if (live) setTrial(value); });
    return () => { live = false; };
  }, [isNew, preview]);
  const setup = profile.growSetupUndecided || !profile.grow_mode ? null : profile.grow_mode === 'Indoor' ? 'Indoors' : profile.grow_mode === 'Outdoor' ? 'Outdoors' : 'Greenhouse';
  const level = isNew ? 'Not started yet' : profile.experienceUndecided ? null : profile.experience === 'Expert' ? 'Experienced' : profile.experience === 'Intermediate' ? 'A few grows' : 'First grow';
  return <JourneyFrame title={isNew ? 'Your first-grow plan is ready.' : 'Your grow plan is ready.'} onBack={() => onEdit(4)} action={trialButton(trial)} onAction={onStart} footer={<>
    <p className="plan-ready-terms">{trial ? 'No payment due today. Plans and prices are next.' : 'Plans and prices are next.'}</p>
    {!isNew && (report || canRunFirstCheck()) && <button type="button" className="journey-text-button" onClick={onOwnPhoto}>{report ? 'See my plant’s report' : 'Check my own plant first, free'}</button>}
  </>}>
    <section className="plan-ready-goal">
      <div><p>Your goal</p><h2>{goal?.title || 'Grow with confidence'}</h2></div>
      <Growbot size="lg" mood="happy" />
      {(level || setup) && <ul aria-label="Your answers">{[level, setup].filter(Boolean).map(item => <li key={item}>{item}</li>)}</ul>}
    </section>
    <ol className="plan-ready-steps" aria-label={isNew ? 'Your first grow' : 'Your first 7 days'}>
      {(isNew ? FIRST_GROW : GROWING).map(({ when, title, detail, icon: Icon }) => <li key={title}><span aria-hidden="true"><Icon size={19} /></span><div><small>{when}</small><strong>{title}</strong><p>{detail}</p></div></li>)}
    </ol>
    <button type="button" className="plan-ready-edit" onClick={() => onEdit(2)}>Change my answers</button>
    <PaywallTestimonials newGrower={isNew} />
  </JourneyFrame>;
}
