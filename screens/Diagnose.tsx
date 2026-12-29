import React, { useState, useEffect, useRef } from 'react';
import { Camera as CameraIcon, Upload, X, ChevronRight, CheckCircle, Share2, RotateCcw, ScanLine, ArrowRight } from 'lucide-react';
import { diagnosePlant, ExtendedDiagnosisResult, wakeUpBackend } from '../services/geminiService';
import { PHOTO_SETTINGS } from '../services/photoSize';
import AnalysisProgress from '../components/AnalysisProgress';
import { Plant, Strain, UserProfile } from '../types';
import { getCustomStrains, saveCustomStrain } from '../services/dbService';
import { readPlantHealthSettings, savePlantHealthSettings, type GrowEnvironment } from '../services/plantHealthSettings';
import Growbot from '../components/Growbot';
import { STRAIN_LIBRARY } from '../data/library';
import { matchesStrainSearch } from '../utils/strainSearch';
import { mediaSelectionError } from '../services/mediaSelection';
import AnalysisShareDialog from '../components/AnalysisShareDialog';
import type { AnalysisShareSummary } from '../services/analysisShareCard';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { Capacitor } from '@capacitor/core';
import { noteSavedReport, requestSavedReportReview, REVIEW_SAVE_DELAY_MS } from '../services/analysisReview';
import { buildGrowPlan, previousCheck } from '../services/growPlan';
import { formatDiagnosisReport } from '../utils/diagnosisFormatter';
import {proFirstRelease} from '../services/releaseFeatures';
import {recordEvent} from '../services/conversionEvents';
import {SUPPORT_EMAIL} from '../services/support';

import {isUsableReport} from '../services/firstCheck';
import {clearRecheck} from '../services/recheckReminder';
import {localDate} from '../services/taskRequest';
import type {StageKey} from '../services/stageTargets';
import PlantReport from '../components/PlantReport';
import RecheckCard from '../components/RecheckCard';

/** Reports already being saved after a purchase, so one report never becomes two entries. */
const startedInitial = new WeakSet<object>();

interface DiagnoseProps {
  plant?: Plant;
  /** With more than one plant, the grower chooses which one this photo belongs to. */
  plants?: Plant[];
  onOpenGuide?: (stage: StageKey) => void;
  /** Leaves the finished report for the 7-day plan on Home. */
  onDone?: () => void;
  onBack?: () => void;
  onSaveToJournal?: (entry: any) => void | boolean | Promise<void | boolean>;
  onAddTask?: (title: string, date: string, source: 'ai_diagnosis' | 'user', options?: { plantId?: string }) => void | boolean | Promise<void | boolean>;
  defaultProfile?: UserProfile | null;
  onAddPlant?: (strain: any) => void;
  previewResult?: ExtendedDiagnosisResult;
  previewImage?: string;
  /** A report finished before subscribing. It opens in full until saved, closed, or replaced. */
  initialReport?: { result: ExtendedDiagnosisResult; image: string } | null;
  onInitialReportDone?: () => void;
}

const Diagnose: React.FC<DiagnoseProps> = ({ plant, plants = [], onOpenGuide, onDone, onBack, onSaveToJournal, onAddTask, defaultProfile, onAddPlant, previewResult, previewImage: previewPhoto, initialReport, onInitialReportDone }) => {
  const mediaLock = useRef(false);
  const saveLock = useRef(false);
  const [pickingMedia, setPickingMedia] = useState<'camera' | 'photos' | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');
  const [plantId, setPlantId] = useState<string | undefined>(plant?.id);
  const target = plants.find(item => item.id === plantId) || plant || plants[0];
  const isLocalReview=import.meta.env.DEV && location.pathname.startsWith('/review');
  const [image, setImage] = useState<string | null>(initialReport?.image || (isLocalReview?previewPhoto||null:null));
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ExtendedDiagnosisResult | null>(initialReport?.result || (isLocalReview?previewResult||null:null));
  useEffect(() => {
    if (!result) return;
    (document.activeElement as HTMLElement | null)?.blur();
    document.querySelector('.app-content')?.scrollTo({top:0,left:0});
    window.scrollTo(0,0);
  }, [result]);
  const [shareSummary, setShareSummary] = useState<AnalysisShareSummary | null>(null);
  // LOCAL STATE OVERRIDES (Initialized from Global Defaults)
  const [healthSettings, setHealthSettings] = useState(() => readPlantHealthSettings(defaultProfile?.grow_mode));
  const { strain, growMethod } = healthSettings;
  const [customStrains, setCustomStrains] = useState<Strain[]>(() => getCustomStrains());
  const [strainError, setStrainError] = useState<string | null>(null);
  const updateHealthSettings = (change: Partial<typeof healthSettings>) => {
    const next = { ...healthSettings, ...change };
    setHealthSettings(next);
    savePlantHealthSettings(next);
  };
  const selectStrain = (name: string) => {
    updateHealthSettings({strain:name});
    setShowStrainMenu(false); setShowCustomUi(false); setSearchQuery(''); setStrainError(null);
  };

  const [showStrainMenu, setShowStrainMenu] = useState(false);
  const [showCustomUi, setShowCustomUi] = useState(false); // Toggle for Custom UI
  const [searchQuery, setSearchQuery] = useState('');

  // Custom Strain Form State
  const [customStrainName, setCustomStrainName] = useState('');
  const [customStrainType, setCustomStrainType] = useState<'Indica' | 'Sativa' | 'Hybrid'>('Hybrid');

  const processImage = async (dataUrl: string) => {
    setImage(dataUrl);
    setPreviewImage(null);
    setMediaError(null);
    setSaveState('idle');
    setLoading(true);
    setResult(null);
    try {
      // Use LOCAL STATE `growMethod` for the analysis, preserving global default separately
      const diagnosis = await diagnosePlant(dataUrl, {
        strain,
        growMethod,
        // The current screen selection takes precedence over onboarding/profile defaults.
        userProfile: { ...defaultProfile, experience: defaultProfile?.experience || 'Novice', grow_mode: growMethod } as UserProfile
      });
      if (!isUsableReport(diagnosis)) {
        // A photo the AI could not read is never shown as a sick plant.
        recordEvent('analysis_complete','photo',{outcome:'unclear'});
        setImage(null);
        setMediaError('We couldn’t read that photo clearly. Move closer, use normal light, and try again.');
        return;
      }
      setResult(diagnosis);
      onInitialReportDone?.();
      recordEvent('analysis_complete','photo',{outcome:'success'});
      void saveReport(diagnosis, dataUrl);

    } catch (e: any) {
      recordEvent('analysis_complete','photo',{outcome:'failed',error_category:'analysis_error'});
      console.error("Full Diagnosis Error:", e);
      // Keep the photo, so trying again is one tap.
      setImage(null);
      setPreviewImage(dataUrl);
      setMediaError('The check didn’t finish. Your photo is still here, so please try again.');
    } finally {
      setLoading(false);
    }
  };

  const pickPhoto = async (source: CameraSource) => {
    if (mediaLock.current) return;
    mediaLock.current = true;
    setPickingMedia(source === CameraSource.Camera ? 'camera' : 'photos');
    setMediaError(null);
    void wakeUpBackend(); // The server is ready by the time the photo is chosen.
    try {
      const photo = await Camera.getPhoto({ ...PHOTO_SETTINGS, allowEditing: false, resultType: CameraResultType.DataUrl, source });
      if (!photo.dataUrl) throw new Error('No photo returned');
      if (source === CameraSource.Camera) await processImage(photo.dataUrl);
      else setPreviewImage(photo.dataUrl);
    } catch (error) { setMediaError(mediaSelectionError(error)); }
    finally { mediaLock.current = false; setPickingMedia(null); }
  };
  const handleStartCamera = () => pickPhoto(CameraSource.Camera);
  const handleGalleryUpload = () => pickPhoto(CameraSource.Photos);

  const handleShare = () => {
    if (!result) return;
    setShareSummary({ kind: 'photo', headline: result.diagnosis, score: result.healthScore, imageUrl: image || undefined });
  };

  /** Every finished report goes into the journal by itself. The 7-day plan, the score trend and the comparison all need it. */
  const saveReport = async (report: ExtendedDiagnosisResult, photo: string) => {
    if (!onSaveToJournal || saveLock.current) return;
    saveLock.current = true;
    setSaveState('saving');
    try {
      const saved = await onSaveToJournal({
        id: Date.now().toString(), date: new Date().toLocaleDateString(), type: 'Health Check',
        notes: formatDiagnosisReport(report), image: photo, diagnosisData: { ...report, growMethod }, plantId: target?.id, stay: true,
      });
      if (saved === false) throw new Error('Not saved');
      setSaveState('saved');
      onInitialReportDone?.();
      noteSavedReport();
      void clearRecheck();
    } catch { startedInitial.delete(report); setSaveState('failed'); }
    finally { saveLock.current = false; }
  };
  // A report unlocked by subscribing is saved the same way, once, even if this screen opens twice while it saves.
  useEffect(() => {
    if (!initialReport || startedInitial.has(initialReport.result)) return;
    startedInitial.add(initialReport.result);
    void saveReport(initialReport.result, initialReport.image);
  }, []);

  const askForRating = () => { setTimeout(() => { void requestSavedReportReview().then(asked => { if (asked) recordEvent('review_prompt_requested','journal'); }); }, REVIEW_SAVE_DELAY_MS); };
  // Ask for a rating once the grower is done with a saved report, never while they are reading it.
  const readyForReview = useRef(false);
  readyForReview.current = saveState === 'saved' && Boolean(result);
  useEffect(() => () => { if (readyForReview.current) askForRating(); }, []);
  const closeReport = (next?: () => void) => {
    const ask = readyForReview.current;
    readyForReview.current = false;
    onInitialReportDone?.();
    setResult(null); setImage(null); setSaveState('idle');
    if (ask) askForRating();
    next?.();
  };

  const filteredStrains = [...customStrains, ...STRAIN_LIBRARY].filter(strain => matchesStrainSearch(strain, searchQuery));

  // 1. Loading State
  if (loading) return (
    <div className="fixed inset-0 z-[100] bg-black flex flex-col items-center justify-center">
      {image && <img src={image} className="absolute inset-0 w-full h-full object-cover opacity-50" />}
      <div className="absolute inset-0 bg-green-500/10 animate-pulse"></div>
      <div className="absolute top-0 left-0 w-full h-2 bg-green-400 shadow-[0_0_20px_rgba(74,222,128,1)] animate-[scan_2s_ease-in-out_infinite] z-10"></div>
      <div className="relative z-20 text-center p-8 bg-black/60 rounded-3xl backdrop-blur-md border border-white/10 m-6 w-[80%]">
        <Growbot size="lg" mood="thinking" className="mb-4 mx-auto" />
        <h2 className="text-2xl font-black uppercase tracking-widest text-green-400 mb-4">Checking your plant</h2>
        <AnalysisProgress dark />
      </div>
    </div>
  );

  // 2. Review Step
  if (previewImage) return (
    <div className="fixed inset-0 z-[100] bg-black flex flex-col items-center justify-center h-screen w-screen overflow-hidden">
      <div className="flex-1 w-full bg-black flex items-center justify-center overflow-hidden relative">
        <img src={previewImage} className="max-w-full max-h-full object-contain" alt="The plant photo you chose" />
        {mediaError && <p role="alert" className="absolute top-[max(1rem,env(safe-area-inset-top))] left-4 right-4 rounded-2xl bg-white text-red-800 text-sm font-semibold p-4">{mediaError}</p>}
      </div>
      <div className="w-full bg-gray-900/90 backdrop-blur-md p-6 pb-12 flex items-center justify-between gap-4 shrink-0 absolute bottom-0 left-0 right-0 z-[110]">
        <button data-back onClick={() => { setPreviewImage(null); setMediaError(null); }} className="flex-1 py-4 bg-gray-800 text-white rounded-2xl font-bold flex items-center justify-center gap-2 active:scale-95 transition-transform"><RotateCcw size={18} /> Cancel</button>
        <button onClick={() => processImage(previewImage)} className="flex-[2] py-4 bg-green-500 text-white rounded-2xl font-bold text-lg flex items-center justify-center gap-2 shadow-[0_0_20px_rgba(34,197,94,0.4)] active:scale-95 transition-transform"><ScanLine size={20} /> Check My Plant</button>
      </div>
    </div>
  );

  // 3. Result View
  if (result) {
    const plan = buildGrowPlan(target ? [target] : []);
    const checks = plan.started ? plan.done : 0;
    // The first days of a plan are the check-ins that show a trend. After that, the report says when.
    const recheckDays = checks < 3 ? 1 : Math.min(7, result.recheckDays || 2);
    const plantName = target?.name || 'your plant';
    return (
      <div className="health-report min-h-screen pb-[120px] font-sans">
        <div className="health-report-header sticky top-0 z-[60] bg-white/90 backdrop-blur px-5 py-3 flex justify-between items-center shadow-sm">
          <p className="font-bold text-emerald-950">Plant health report</p>
          <button aria-label="Close report" data-back data-back-confirm={saveState === 'failed' ? 'Leave this report? It isn’t saved yet.' : undefined} onClick={() => closeReport()} className="min-h-11 min-w-11 grid place-items-center bg-gray-100 rounded-full hover:bg-gray-200"><X size={18} /></button>
        </div>
        <div className="p-4 space-y-4 max-w-lg mx-auto">
          <PlantReport report={result} image={image} growMethod={growMethod} prior={previousCheck(target)} onOpenGuide={onOpenGuide}
            onAddSteps={onAddTask ? async steps => {
              for (const step of steps) if (await onAddTask(step, localDate(), 'ai_diagnosis', { plantId: target?.id }) === false) return false;
              return true;
            } : undefined}>
            {onSaveToJournal && saveState !== 'idle' && <p className={`report-saved is-${saveState}`} role="status" data-testid="report-saved">
              {saveState === 'saving' ? 'Saving to your journal…' : saveState === 'saved' ? <><CheckCircle size={17} aria-hidden="true" />Saved to {plantName}</> : <>Not saved yet. <button type="button" onClick={() => image && void saveReport(result, image)}>Try again</button></>}
            </p>}
          </PlantReport>

          {saveState === 'saved' && <RecheckCard plantName={target?.name || ''} days={recheckDays} note={checks > 1 ? 'Your next photo adds a point to this plant’s score trend.' : 'Day 2 of your 7-day plan puts a new photo and score next to this one.'} />}

          <button type="button" className="journey-primary" onClick={() => closeReport(onDone)}>{plan.started && plan.complete ? 'See My Progress' : 'See My 7-Day Plan'}<ArrowRight size={19} aria-hidden="true" /></button>
          <button type="button" onClick={handleShare} className="report-share"><Share2 size={18} aria-hidden="true" /> Share this report</button>
          <p className="text-xs text-center text-gray-500 pb-3">AI results can be inaccurate. <a className="underline font-semibold text-emerald-800 inline-block py-2" data-testid="report-result" href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('Report a problem with an AI result')}&body=${encodeURIComponent(`Result: ${result.diagnosis}\n\nWhat was wrong or inappropriate about this result?\n`)}`}>Report a problem with this result</a></p>
          {shareSummary && <AnalysisShareDialog summary={shareSummary} onClose={() => setShareSummary(null)} />}
        </div>
      </div>
    );
  }

  // 4. Initial View (Main)
  return (
    <div className="bg-gray-50 min-h-full w-full pb-[calc(7rem+env(safe-area-inset-bottom,0px))]">
      <div className="bg-white px-5 pt-[max(1rem,env(safe-area-inset-top))] pb-4 rounded-b-3xl shadow-sm mb-4">
        <div className="flex justify-between items-center mb-4">{onBack && <button onClick={onBack}><ChevronRight className="rotate-180 text-gray-400" /></button>}<Growbot size="sm" mood="happy" /><div className="w-6" /></div>
        <h1 className="text-3xl font-black text-gray-900 mb-2 tracking-tight">Plant Health</h1>
        <p className="text-sm text-gray-600 font-medium">Take one photo. Get a health score, the main finding, and what to do next.</p>
      </div>

      <div className="px-5 space-y-4 max-w-md mx-auto">
        <div className="grid grid-cols-2 gap-3">
          {mediaError && <p role="alert" className="col-span-2 text-sm text-red-700 bg-red-50 p-3 rounded-xl">{mediaError}</p>}
          <button disabled={!!pickingMedia} aria-busy={pickingMedia === 'camera'} onClick={handleStartCamera} className="bg-emerald-600 text-white min-h-[64px] rounded-2xl font-bold flex items-center justify-center gap-2"><CameraIcon size={22} /> {pickingMedia === 'camera' ? 'Opening camera…' : proFirstRelease ? 'Take Photo' : 'Take Pic'}</button>
          <button disabled={!!pickingMedia} aria-busy={pickingMedia === 'photos'} onClick={handleGalleryUpload} className="bg-white text-slate-800 border border-slate-200 min-h-[64px] rounded-2xl font-bold flex items-center justify-center gap-2"><Upload size={20} /> {pickingMedia === 'photos' ? 'Opening photos…' : 'Choose Photo'}</button>
        </div>
        <ul className="photo-tips" aria-label="For the best report">
          <li><CheckCircle size={16} aria-hidden="true" />Show the problem leaf up close, and where it is on the plant</li>
          <li><CheckCircle size={16} aria-hidden="true" />Turn off purple grow lights if you can</li>
        </ul>
        <section className="bg-white p-4 rounded-2xl border border-slate-200 space-y-4" aria-label="Plant analysis settings">
          {plants.length > 1 && <label className="block text-sm font-bold text-slate-700">Which plant is this?
            <select aria-label="Plant to check" value={target?.id || ''} onChange={event => { setPlantId(event.target.value); updateHealthSettings({ strain: plants.find(item => item.id === event.target.value)?.strain || 'Generic' }); }} className="block w-full min-h-12 mt-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 font-semibold text-slate-800">
              {plants.map(item => <option key={item.id} value={item.id}>{item.name || item.strain}</option>)}
            </select>
          </label>}
          <div>
            <span id="health-strain-label" className="block text-sm font-bold text-slate-700 mb-2">Strain</span>
            <button type="button" aria-label={`Strain: ${strain}`} aria-expanded={showStrainMenu} aria-controls="health-strain-picker" onClick={() => {setShowStrainMenu(!showStrainMenu);setStrainError(null);}} className="w-full min-h-12 rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 text-left font-semibold text-slate-800 flex justify-between items-center gap-2">
              <span className="min-w-0 break-words">{strain === 'Generic' ? 'Not sure, or pick a strain' : strain}</span><ChevronRight size={18} className={showStrainMenu?'rotate-90 shrink-0':'shrink-0'}/>
            </button>
            {showStrainMenu && <div id="health-strain-picker" className="mt-3 space-y-3">
              {showCustomUi ? <form onSubmit={event => {
                event.preventDefault(); const name=customStrainName.trim(); if(!name)return;
                try {
                  const saved=saveCustomStrain({name,type:customStrainType,description:'Custom strain',userCreated:true});
                  setCustomStrains(getCustomStrains()); selectStrain(saved.name); setCustomStrainName('');
                } catch {setStrainError('Your custom strain could not be saved. Please retry.');}
              }} className="space-y-3">
                <label className="block text-sm font-semibold text-slate-700">Custom strain name<input autoFocus maxLength={120} required value={customStrainName} onChange={event=>setCustomStrainName(event.target.value)} className="block w-full mt-1 p-3 border border-slate-200 rounded-xl"/></label>
                <label className="block text-sm font-semibold text-slate-700">Strain type<select value={customStrainType} onChange={event=>setCustomStrainType(event.target.value as 'Indica'|'Sativa'|'Hybrid')} className="block w-full mt-1 p-3 border border-slate-200 rounded-xl">{['Indica','Hybrid','Sativa'].map(type=><option key={type}>{type}</option>)}</select></label>
                <button type="submit" disabled={!customStrainName.trim()} className="journey-primary">Save and select strain</button>
                <button type="button" onClick={()=>{setShowCustomUi(false);setStrainError(null);}} className="min-h-11 w-full text-sm underline">Cancel custom strain</button>
              </form> : <>
                <label className="block text-sm font-semibold text-slate-700">Search strain library<input autoFocus value={searchQuery} onChange={event=>setSearchQuery(event.target.value)} className="block w-full mt-1 p-3 border border-slate-200 rounded-xl" placeholder="Search strains"/></label>
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" onClick={()=>selectStrain('Generic')} className="min-h-11 rounded-xl bg-emerald-50 text-emerald-800 font-semibold text-sm">Not sure</button>
                  <button type="button" onClick={()=>{setShowCustomUi(true);setCustomStrainName('');}} className="min-h-11 rounded-xl bg-purple-50 text-purple-800 font-semibold text-sm">Add custom strain</button>
                </div>
                <div className="max-h-60 overflow-y-auto border border-slate-100 rounded-xl" aria-label="Strain library">
                  {filteredStrains.map((entry,index)=><button type="button" key={`${entry.id||entry.name}-${index}`} onClick={()=>selectStrain(entry.name)} className="block min-h-11 w-full px-3 py-3 text-left text-sm text-slate-800 hover:bg-emerald-50 border-b border-slate-100">{entry.name}{entry.userCreated&&<span className="ml-2 text-xs text-purple-700">Custom</span>}</button>)}
                  {!filteredStrains.length&&<p className="p-3 text-sm text-slate-600">No matching strains. Choose Not sure, or add your own.</p>}
                </div>
              </>}
              {strainError&&<p role="alert" className="text-sm text-red-700">{strainError}</p>}
            </div>}
          </div>
          <fieldset><legend className="text-sm font-bold text-slate-700 mb-2">Where it grows</legend>
            <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1">{(['Indoor','Outdoor','Greenhouse'] as GrowEnvironment[]).map(environment=><button type="button" key={environment} aria-pressed={growMethod===environment} onClick={()=>updateHealthSettings({growMethod:environment})} className={`min-h-12 px-1 rounded-lg text-[13px] font-bold ${growMethod===environment?'bg-white text-emerald-800 shadow-sm':'text-slate-600'}`}>{environment}</button>)}</div>
          </fieldset>
        </section>
        <p className="text-xs text-gray-500 px-1">Your photo goes to our outside AI provider to create the report. Reports are saved in your journal, and you can delete them there.</p>
      </div>
      {shareSummary && <AnalysisShareDialog summary={shareSummary} onClose={() => setShareSummary(null)} />}
    </div>
  );
};
export default Diagnose;
