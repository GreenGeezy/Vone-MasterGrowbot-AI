import React, { useEffect, useRef, useState } from 'react';
import { Camera as CameraIcon, Images, Lock, RotateCcw } from 'lucide-react';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import type { UserProfile } from '../types';
import JourneyFrame from '../components/JourneyFrame';
import SampleReport from '../components/SampleReport';
import { diagnosePlant } from '../services/geminiService';
import { mediaSelectionError } from '../services/mediaSelection';
import { recordEvent } from '../services/conversionEvents';
import { canRunFirstCheck, isUsableReport, lockedParts, noteFirstCheckTry, readFirstCheck, saveFirstCheck, type FirstCheck as Check } from '../services/firstCheck';

type View = 'start' | 'checking' | 'result' | 'example';
type Props = {
  profile: UserProfile;
  onContinue: (from: 'first_check' | 'example') => void;
  onBack: () => void;
  preview?: { view: View; check?: Check };
};

const WAITING = ['Looking at leaf color and shape…', 'Checking for visible stress…', 'Reading the growth stage…', 'Writing your report…'];

/** The grower sees a real report on their own plant before any price. */
export default function FirstCheck({ profile, onContinue, onBack, preview }: Props) {
  const [check, setCheck] = useState<Check | null>(() => preview?.check || readFirstCheck());
  const [view, setView] = useState<View>(() => preview?.view || (readFirstCheck() ? 'result' : canRunFirstCheck() ? 'start' : 'example'));
  const [photo, setPhoto] = useState<string | null>(preview?.check?.image || null);
  const [error, setError] = useState<string | null>(null);
  const [line, setLine] = useState(0);
  const busy = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { if (!preview) recordEvent('onboarding_view', 'onboarding', { step: `first_check_${view}` }); }, [view, preview]);
  useEffect(() => {
    if (view !== 'checking') return;
    const timer = setInterval(() => setLine(n => Math.min(n + 1, WAITING.length - 1)), 4000);
    return () => clearInterval(timer);
  }, [view]);

  const run = async (source: CameraSource) => {
    if (busy.current) return;
    busy.current = true; setError(null);
    let image = '';
    try {
      // 1600 px keeps leaf detail and lets the finished report be stored on the phone.
      const picked = await Camera.getPhoto({ quality: 80, width: 1600, allowEditing: false, resultType: CameraResultType.DataUrl, source });
      if (!picked.dataUrl) throw new Error('No photo returned');
      image = picked.dataUrl;
    } catch (cause) { setError(mediaSelectionError(cause)); busy.current = false; return; }
    setPhoto(image); setLine(0); setView('checking');
    try {
      const result = await diagnosePlant(image, { growMethod: profile.grow_mode, userProfile: profile });
      noteFirstCheckTry();
      if (!isUsableReport(result)) {
        recordEvent('analysis_complete', 'onboarding', { outcome: 'free_check_unclear' });
        if (!mounted.current) return;
        if (canRunFirstCheck()) { setError('We couldn’t read that photo clearly. Try again in good light with the whole plant in view.'); setView('start'); }
        else setView('example');
        return;
      }
      const finished = { result, image };
      saveFirstCheck(finished);
      recordEvent('analysis_complete', 'onboarding', { outcome: 'free_check' });
      if (mounted.current) { setCheck(finished); setView('result'); }
    } catch {
      recordEvent('analysis_complete', 'onboarding', { outcome: 'free_check_failed' });
      if (mounted.current) { setError('The check didn’t finish. Your free check is still available, so please try again.'); setView('start'); }
    } finally { busy.current = false; }
  };

  if (view === 'checking') return <JourneyFrame title="Checking your plant." description="Keep the app open while we read your photo.">
    <div className="first-check-photo is-checking">{photo && <img src={photo} alt="The plant photo you chose" />}<div className="first-check-scan" aria-hidden="true" /></div>
    <p className="first-check-status" role="status">{WAITING[line]}</p>
  </JourneyFrame>;

  if (view === 'result' && check) {
    const { result, image } = check;
    const score = Math.round(result.healthScore);
    const tone = result.severity === 'high' ? 'is-high' : result.severity === 'medium' ? 'is-medium' : 'is-low';
    return <JourneyFrame title="Your plant’s report is ready." onBack={onBack} action="See my full care plan" onAction={() => onContinue('first_check')}>
      <section className={`first-check-report ${tone}`} data-testid="first-check-result" aria-label="Your plant health report">
        <div className="first-check-photo"><img src={image} alt="Your plant" /></div>
        <div className="first-check-finding">
          <span className="first-check-score" aria-label={`AI health score ${score} out of 100`}><strong>{score}</strong><small>/100</small></span>
          <div><p>{result.growthStage} · {result.severity} severity</p><h2>{result.diagnosis}</h2></div>
        </div>
      </section>
      <section className="first-check-locked" aria-label="Included with Pro"><h3>In your full report</h3><ul>
        {lockedParts(result).map(part => <li key={part}><Lock size={16} aria-hidden="true" />{part}</li>)}
      </ul></section>
      <p className="journey-note">AI reads visible signs in one photo and can be wrong. Check your plant in person before treating it.</p>
    </JourneyFrame>;
  }

  if (view === 'example') return <JourneyFrame title="Here’s what a report looks like." description="A health score, clear next checks, and a record you can come back to." onBack={canRunFirstCheck() && !preview ? () => setView('start') : onBack} action="Continue" onAction={() => onContinue('example')}>
    <SampleReport />
  </JourneyFrame>;

  return <JourneyFrame title="Your first plant check is free." description="See your plant’s health score and main finding. The full care plan is part of Pro." onBack={onBack}
    footer={<><p className="first-check-consent">By adding a photo, you agree to send it to our outside AI provider to create your report.</p><button type="button" className="journey-primary" onClick={() => run(CameraSource.Camera)}><CameraIcon size={19} aria-hidden="true" />Take a photo</button>
      <button type="button" className="first-check-library" onClick={() => run(CameraSource.Photos)}><Images size={18} aria-hidden="true" />Choose from my photos</button>
      <button type="button" className="journey-text-button" onClick={() => onContinue('example')}>No plant with me right now</button></>}>
    {error && <p className="first-check-error" role="alert"><RotateCcw size={17} aria-hidden="true" />{error}</p>}
    <div className="first-check-photo is-guide"><img src="/images/V5MasterGrowbotExamplePlant.jpg" alt="Example of a good photo: the whole plant in even light" /><span>Example photo</span></div>
    <ul className="first-check-tips"><li>Get the whole plant in the picture</li><li>Turn off purple grow lights if you can</li><li>Add a close-up later if something looks off</li></ul>
  </JourneyFrame>;
}
