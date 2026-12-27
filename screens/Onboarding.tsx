import React, { useEffect, useRef, useState } from 'react';
import { Award, BookOpen, Check, Dna, HelpCircle, Leaf, Sprout, Sun, Trees, Warehouse } from 'lucide-react';
import type { UserProfile } from '../types';
import JourneyFrame from '../components/JourneyFrame';
import SampleReport from '../components/SampleReport';
import WelcomeHero from '../components/WelcomeHero';
import PaywallTestimonials from '../components/PaywallTestimonials';
import { STRAIN_DATABASE } from '../data/strains';
import { answerOnboarding, readOnboarding, writeOnboarding } from '../services/onboardingState';
import { recordEvent } from '../services/conversionEvents';
import { readTrialOffer } from '../services/trialOffer';

type Option = { value: string; label: string; detail: string; icon: typeof Leaf };
type Question = { key: 'experience' | 'onboardingGoal' | 'grow_mode'; title: string; description: string; options: Option[]; unsure?: { value: string; label: string } };

/** Three questions. The first one decides whether the rest speaks to a plant or to a plan for one. */
function questions(profile: Partial<UserProfile>): Question[] {
  const isNew = Boolean(profile.notStartedYet);
  return [
    { key: 'experience', title: 'Where are you with growing?', description: 'We’ll match your plan to it.', options: [
      { value: 'not_started', label: 'I haven’t started yet', detail: 'Getting ready for my first plant.', icon: Sprout },
      { value: 'Novice', label: 'This is my first grow', detail: 'I have a plant and want to get it right.', icon: Leaf },
      { value: 'Intermediate', label: 'I’ve done a few grows', detail: 'I know the basics and want better results.', icon: Trees },
      { value: 'Expert', label: 'I’ve done plenty', detail: 'I want tools that keep up with me.', icon: Award }] },
    isNew
      ? { key: 'onboardingGoal', title: 'What would help you most?', description: 'We’ll start your plan there.', unsure: { value: 'explore', label: 'Not sure yet. Show me everything' }, options: [
        { value: 'strain', label: 'Picking the right strain', detail: `Browse ${STRAIN_DATABASE.length} strains with THC, CBD, and terpenes.`, icon: Dna },
        { value: 'skills', label: 'Learning the basics', detail: 'Know what to look for before day one.', icon: Sprout },
        { value: 'health', label: 'Avoiding beginner mistakes', detail: 'Check a photo whenever something looks off.', icon: Leaf },
        { value: 'organize', label: 'Staying on track', detail: 'Tasks, photos, and notes in one place.', icon: BookOpen }] }
      : { key: 'onboardingGoal', title: 'What do you want most from this grow?', description: 'We’ll start your plan there.', unsure: { value: 'explore', label: 'Not sure yet. Show me everything' }, options: [
        { value: 'health', label: 'Healthy plants', detail: 'Catch yellow leaves, pests, and stress early.', icon: Leaf },
        { value: 'size', label: 'Bigger plants', detail: 'Track growth and care at every stage.', icon: Trees },
        { value: 'skills', label: 'Better growing skills', detail: 'Learn what to look for and what to do next.', icon: Sprout },
        { value: 'organize', label: 'One place for my grow', detail: 'Keep photos, notes, and reports together.', icon: BookOpen }] },
    { key: 'grow_mode', title: isNew ? 'Where would you like to grow?' : 'Where are you growing?', description: isNew ? 'You can change this any time.' : 'Your setup changes what to check.', unsure: { value: 'not_sure', label: isNew ? 'Still deciding' : 'Something else' }, options: [
      { value: 'Indoor', label: 'Indoors', detail: 'A tent, closet, or room.', icon: Warehouse },
      { value: 'Outdoor', label: 'Outdoors', detail: 'A garden, yard, or balcony.', icon: Sun },
      { value: 'Greenhouse', label: 'Greenhouse', detail: 'Sunlight with some cover.', icon: Trees }] },
  ];
}

function selectedValue(question: Question, profile: Partial<UserProfile>): string | undefined {
  if (question.key === 'experience') return profile.notStartedYet ? 'not_started' : profile.experienceUndecided ? undefined : profile.experience;
  if (question.key === 'grow_mode') return profile.growSetupUndecided ? 'not_sure' : profile.grow_mode;
  return profile.onboardingGoal;
}

export default function Onboarding({ onComplete, onRestore, initialStep }: { onComplete: (p: UserProfile) => void; onRestore?: () => void; initialStep?: number }) {
  const [draft, setDraft] = useState(() => { const d = readOnboarding(); return { ...d, step: initialStep ?? Math.min(d.step, 4) }; });
  const moving = useRef(false);
  const entry = useRef({ step: -1, answered: false });
  useEffect(() => { void readTrialOffer(); }, []);
  useEffect(() => {
    moving.current = false;
    recordEvent('onboarding_view', 'onboarding', { step: String(draft.step) });
    document.querySelector<HTMLElement>('.journey-content')?.scrollTo({ top: 0 });
    document.querySelector<HTMLElement>('.journey-main h1')?.focus({ preventScroll: true });
  }, [draft.step]);
  const save = (next: typeof draft) => { writeOnboarding(next); setDraft(next); };
  const move = (step: number) => save({ ...draft, step });
  const goOn = (from: typeof draft) => {
    if (from.step < 4) { save({ ...from, step: from.step + 1 }); return; }
    const profile = { ...from.profile, experience: from.profile.experience || 'Novice' } as UserProfile;
    writeOnboarding({ ...from, profile, step: 5 });
    onComplete(profile);
  };
  // One tap answers and moves on. The short pause shows the choice was registered.
  const select = (key: string, value: string) => {
    if (moving.current) return;
    moving.current = true;
    const next = { ...draft, profile: answerOnboarding(draft.profile, key, value) };
    save(next);
    recordEvent('onboarding_answer', 'onboarding', { step: String(draft.step), outcome: value });
    setTimeout(() => goOn(next), 260);
  };

  if (draft.step === 0) return <JourneyFrame title="Know what your plant needs next." action="Grow My Best Plants" onAction={() => move(1)} footer={<button type="button" className="journey-text-button" onClick={onRestore}>Restore Purchases</button>}>
    <WelcomeHero onSeeReport={() => move(1)} />
    <p className="welcome-sub">One photo gives you a health score and clear next steps. Haven’t started growing? Get a plan for your first grow.</p>
    <PaywallTestimonials />
  </JourneyFrame>;
  if (draft.step === 1) return <JourneyFrame title="Yellow leaves. Is it serious?" description="Here’s what MasterGrowbot found in this photo." onBack={() => move(0)} action="Get This for My Grow" onAction={() => move(2)}>
    <SampleReport />
    <p className="journey-note">This is an example. AI reads visible signs in a photo and can be wrong, so check your plant in person too.</p>
  </JourneyFrame>;

  const question = questions(draft.profile)[Math.min(draft.step - 2, 2)];
  const selected = selectedValue(question, draft.profile);
  // Continue is only needed when someone comes back to a question they already answered.
  if (entry.current.step !== draft.step) entry.current = { step: draft.step, answered: Boolean(selected) };
  return <JourneyFrame title={question.title} description={question.description} step={draft.step - 1} onBack={() => move(draft.step - 1)} action={entry.current.answered && selected ? 'Continue' : undefined} onAction={() => { if (!moving.current) goOn(draft); }}>
    <div className="journey-options">
      {question.options.map(({ value, label, detail, icon: Icon }) => <button type="button" key={value} aria-pressed={selected === value} className={`journey-option ${selected === value ? 'is-selected' : ''}`} onClick={() => select(question.key, value)}>
        <span className="journey-option-icon"><Icon size={22} /></span>
        <span className="journey-option-copy"><strong>{label}</strong><span>{detail}</span></span>
        <span className="journey-radio">{selected === value && <Check size={15} />}</span>
      </button>)}
      {question.unsure && <button type="button" aria-pressed={selected === question.unsure.value} className={`journey-unsure ${selected === question.unsure.value ? 'is-selected' : ''}`} onClick={() => select(question.key, question.unsure!.value)}><HelpCircle size={18} aria-hidden="true" /><span>{question.unsure.label}</span>{selected === question.unsure.value && <Check size={17} />}</button>}
    </div>
    <PaywallTestimonials newGrower={Boolean(draft.profile.notStartedYet)} />
  </JourneyFrame>;
}
