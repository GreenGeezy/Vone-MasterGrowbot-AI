import React, { useState, useEffect, useRef } from 'react';
import { Camera as CameraIcon, Upload, X, Zap, Activity, CheckSquare, Square, ChevronRight, Droplet, Calendar, Scale, ShieldAlert, Wind, CheckCircle, Share2, Save, RotateCcw, ScanLine, Film, Video, Crown, Eye, RefreshCw, ArrowRight } from 'lucide-react';
import { diagnosePlant, ExtendedDiagnosisResult } from '../services/geminiService';
import { Plant, Strain, UserProfile } from '../types';
import { getCustomStrains, saveCustomStrain } from '../services/dbService';
import { readPlantHealthSettings, savePlantHealthSettings, type GrowEnvironment } from '../services/plantHealthSettings';
import Growbot from '../components/Growbot';
import { STRAIN_DATABASE } from '../data/strains';
import { matchesStrainSearch } from '../utils/strainSearch';
import { mediaSelectionError } from '../services/mediaSelection';
import AnalysisShareDialog from '../components/AnalysisShareDialog';
import type { AnalysisShareSummary } from '../services/analysisShareCard';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { Capacitor } from '@capacitor/core';
import { noteSavedReport, requestSavedReportReview, REVIEW_SAVE_DELAY_MS } from '../services/analysisReview';
import { previousCheck, planChecks } from '../services/growPlan';
import { formatMetricDisplay, formatDiagnosisReport } from '../utils/diagnosisFormatter';
import {proFirstRelease} from '../services/releaseFeatures';
import {recordEvent} from '../services/conversionEvents';
import {SUPPORT_EMAIL} from '../services/support';

/**
 * Health Score Mapping help
 */
const getHealthRating = (score: number) => {
  if (score >= 90) return "Thriving";
  if (score >= 75) return "Great";
  if (score >= 60) return "Good";
  if (score >= 45) return "Average";
  if (score >= 30) return "Suboptimal";
  if (score >= 15) return "Poor";
  return "Struggling"; // 0-14
};

const MetricCard = ({ icon: Icon, label, value, subValue, color = "blue" }: any) => (
  <div className={`bg-white/60 backdrop-blur-md p-3 rounded-2xl border border-${color}-100 shadow-sm flex flex-col items-center text-center h-full justify-between`}>
    <div className={`p-2 bg-${color}-50 text-${color}-600 rounded-full mb-1`}><Icon size={16} /></div>
    <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">{label}</span>
    <span className="text-sm font-black text-gray-800 leading-tight">{value || "--"}</span>
    {subValue && <span className="text-[9px] text-gray-500 font-medium">{subValue}</span>}
  </div>
);

const PreventionSection = ({ tips }: { tips: string[] }) => (
  <div className="bg-orange-50/50 border border-orange-100 rounded-[2rem] p-5 mt-4">
    <div className="flex items-center gap-2 mb-3"><ShieldAlert size={18} className="text-orange-500" /><h3 className="text-xs font-black text-orange-700 uppercase tracking-widest">Prevention & Risks</h3></div>
    <ul className="space-y-2">{tips.map((tip, i) => (<li key={i} className="flex items-start gap-2 text-xs font-medium text-orange-800/80 leading-relaxed"><div className="mt-1 w-1.5 h-1.5 rounded-full bg-orange-300" />{tip}</li>))}</ul>
  </div>
);

interface DiagnoseProps {
  plant?: Plant;
  onBack?: () => void;
  onSaveToJournal?: (entry: any) => void | boolean | Promise<void | boolean>;
  onAddTask?: (title: string, date: string, source: 'ai_diagnosis' | 'user') => void | boolean | Promise<void | boolean>;
  defaultProfile?: UserProfile | null;
  onAddPlant?: (strain: any) => void;
  previewResult?: ExtendedDiagnosisResult;
  previewImage?: string;
  /** A report finished before subscribing. It opens in full until saved, closed, or replaced. */
  initialReport?: { result: ExtendedDiagnosisResult; image: string } | null;
  onInitialReportDone?: () => void;
}

const RecoveryChecklist = ({ steps, themeColor, onAddTask }: { steps: string[], themeColor: string, onAddTask?: (t: string) => void }) => {
  const [checkedState, setCheckedState] = useState<boolean[]>(new Array(steps.length).fill(false));
  return (
    <div className="space-y-2 mt-3">
      {steps.map((step, idx) => (
        <div key={idx} className={`flex items-start gap-2 p-3 rounded-xl border transition-all ${checkedState[idx] ? 'bg-gray-50 border-gray-100 opacity-60' : 'bg-white border-gray-100 shadow-sm'}`}>
          <button type="button" role="checkbox" aria-checked={checkedState[idx]} onClick={() => { const updated = [...checkedState]; updated[idx] = !updated[idx]; setCheckedState(updated); }} className="flex gap-3 flex-1 min-h-11 text-left cursor-pointer">
            <div className={`mt-0.5 transition-colors ${checkedState[idx] ? 'text-gray-300' : themeColor}`}>{checkedState[idx] ? <CheckSquare size={18} /> : <Square size={18} />}</div>
            <p className={`text-xs sm:text-sm leading-snug transition-all ${checkedState[idx] ? 'text-gray-400 line-through' : 'text-gray-700 font-semibold'}`}>{step}</p>
          </button>
          {!checkedState[idx] && onAddTask && (
            <button
              onClick={() => onAddTask(step)}
              className="p-1.5 bg-blue-50 text-blue-600 rounded-lg hover:bg-blue-100 active:scale-90 transition-transform"
              title="Add to Daily Tasks"
            >
              <Calendar size={14} />
            </button>
          )}
        </div>
      ))}
    </div>
  );
};

const LOADING_PHRASES = [
  "Processing Plant Genetics...",
  "Customizing to your growing goals...",
  "Analyzing with your growing environment...",
  "Checking leaf color and vibrancy...",
  "Scanning for hidden stress...",
  "Identifying nutrient needs...",
  "Building your custom care plan..."
];

const Diagnose: React.FC<DiagnoseProps> = ({ plant, onBack, onSaveToJournal, onAddTask, defaultProfile, onAddPlant, previewResult, previewImage: previewPhoto, initialReport, onInitialReportDone }) => {
  const mediaLock = useRef(false);
  const saveLock = useRef(false);
  const [pickingMedia, setPickingMedia] = useState<'camera' | 'photos' | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [savingReport, setSavingReport] = useState(false);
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

  const [loadingText, setLoadingText] = useState(LOADING_PHRASES[0]);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  // Loading Animation Loop
  useEffect(() => {
    let interval: any;
    if (loading) {
      let phraseIndex = 0;
      setLoadingText(LOADING_PHRASES[0]);

      const phraseInterval = setInterval(() => {
        phraseIndex = (phraseIndex + 1) % LOADING_PHRASES.length;
        setLoadingText(LOADING_PHRASES[phraseIndex]);
      }, 4000);

      setElapsedSeconds(0);
      interval = setInterval(() => setElapsedSeconds(prev => prev + 1), 1000);

      return () => {
        clearInterval(phraseInterval);
        clearInterval(interval);
      };
    }
  }, [loading]);

  const processImage = async (dataUrl: string) => {
    setImage(dataUrl);
    setPreviewImage(null);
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
      setResult(diagnosis);
      onInitialReportDone?.();
      recordEvent('analysis_complete','photo',{outcome:'success'});

    } catch (e: any) {
      recordEvent('analysis_complete','photo',{outcome:'failed',error_category:'analysis_error'});
      console.error("Full Diagnosis Error:", e);
      alert(`Analysis failed: ${e.message || JSON.stringify(e)}`);
    } finally {
      setLoading(false);
    }
  };

  const pickPhoto = async (source: CameraSource) => {
    if (mediaLock.current) return;
    mediaLock.current = true;
    setPickingMedia(source === CameraSource.Camera ? 'camera' : 'photos');
    setMediaError(null);
    try {
      const photo = await Camera.getPhoto({ quality: 90, allowEditing: false, resultType: CameraResultType.DataUrl, source });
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

  const handleSave = async () => {
    if (!onSaveToJournal || !result || !image || saveLock.current) return;
    saveLock.current = true;
    setSavingReport(true);
    try {
      const saved = await onSaveToJournal({
        id: Date.now().toString(), date: new Date().toLocaleDateString(), type: 'Health Check',
        notes: formatDiagnosisReport(result), image, diagnosisData: result,
      });
      if (saved === false) throw new Error('Not saved');
      onInitialReportDone?.();
      // Ask for a rating only after completed work: the first saved report.
      if (noteSavedReport()) setTimeout(() => { void requestSavedReportReview().then(asked => { if (asked) recordEvent('review_prompt_requested','journal'); }); }, REVIEW_SAVE_DELAY_MS);
      if (result.healthScore < 70 && onAddTask) {
        try {
          if (await onAddTask(`Review Diagnosis: ${result.diagnosis}`, new Date().toISOString().split('T')[0], 'ai_diagnosis') === false) throw new Error();
        } catch { alert('Your report was saved. The follow-up task could not be added; you can add it in Journal.'); }
      }
    } catch { alert('Could not save your report. It is still here. Please try again.'); }
    finally { saveLock.current = false; setSavingReport(false); }
  };

  const filteredStrains = [...customStrains, ...STRAIN_DATABASE].filter(strain => matchesStrainSearch(strain, searchQuery));

  // 1. Loading State
  if (loading) return (
    <div className="fixed inset-0 z-[100] bg-black flex flex-col items-center justify-center">
      {image && <img src={image} className="absolute inset-0 w-full h-full object-cover opacity-50" />}
      <div className="absolute inset-0 bg-green-500/10 animate-pulse"></div>
      <div className="absolute top-0 left-0 w-full h-2 bg-green-400 shadow-[0_0_20px_rgba(74,222,128,1)] animate-[scan_2s_ease-in-out_infinite] z-10"></div>
      <div className="relative z-20 text-center p-8 bg-black/60 rounded-3xl backdrop-blur-md border border-white/10 m-6 w-[80%]">
        <Growbot size="lg" mood="thinking" className="mb-4 mx-auto" />
        <h2 className="text-2xl font-black uppercase tracking-widest text-green-400 mb-2">Analyzing Photo</h2>
        <p className="text-white/80 text-xs font-bold uppercase tracking-wider mb-6 min-h-[3rem] flex items-center justify-center">{loadingText}</p>
        <div className="text-4xl font-mono text-white font-black">{elapsedSeconds}s elapsed</div>
      </div>
    </div>
  );

  // 2. Review Step
  if (previewImage) return (
    <div className="fixed inset-0 z-[100] bg-black flex flex-col items-center justify-center h-screen w-screen overflow-hidden">
      <div className="flex-1 w-full bg-black flex items-center justify-center overflow-hidden relative">
        <img src={previewImage} className="max-w-full max-h-full object-contain" />
      </div>
      <div className="w-full bg-gray-900/90 backdrop-blur-md p-6 pb-12 flex items-center justify-between gap-4 shrink-0 absolute bottom-0 left-0 right-0 z-[110]">
        <button onClick={() => { setPreviewImage(null); }} className="flex-1 py-4 bg-gray-800 text-white rounded-2xl font-bold flex items-center justify-center gap-2 active:scale-95 transition-transform"><RotateCcw size={18} /> Cancel</button>
        <button onClick={() => processImage(previewImage)} className="flex-[2] py-4 bg-green-500 text-white rounded-2xl font-bold text-lg flex items-center justify-center gap-2 shadow-[0_0_20px_rgba(34,197,94,0.4)] active:scale-95 transition-transform"><ScanLine size={20} /> Analyze</button>
      </div>
    </div>
  );

  // 3. Result View
  if (result) {
    const isCritical = result.severity === 'high';
    const priorCheck = previousCheck(plant);
    const planStarted = planChecks(plant).length > 0;
    const themeColor = isCritical ? 'text-red-500' : result.severity === 'medium' ? 'text-orange-500' : 'text-green-500';
    const bgTheme = isCritical ? 'bg-red-500' : result.severity === 'medium' ? 'bg-orange-500' : 'bg-green-600';

    // Adaptive Logic
    const isNovice = (defaultProfile?.experience || 'Novice') === 'Novice';
    const healthDisplay = formatMetricDisplay(result.healthScore, 'health', defaultProfile?.experience);

    return (
      <div className="health-report bg-gray-50 min-h-screen pb-[120px] font-sans">
        <div className="health-report-header sticky top-0 z-[60] bg-white/90 backdrop-blur px-6 py-4 flex justify-between items-center shadow-sm">
          <div className="flex items-center gap-2 text-gray-800 font-black uppercase text-xs tracking-widest"><Activity size={16} className={themeColor} /> Health Report</div>
          <button aria-label="Close report" onClick={() => { onInitialReportDone?.(); setResult(null); setImage(null); }} className="min-h-11 min-w-11 grid place-items-center bg-gray-100 rounded-full hover:bg-gray-200"><X size={18} /></button>
        </div>

        <div className="p-6 space-y-6 max-w-lg mx-auto">
          {/* Header */}
          <div className="animate-in fade-in slide-in-from-top-4">
            <span className={`inline-block px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest mb-2 text-white ${bgTheme}`}>{result.severity} Severity • {result.confidence}% Conf.</span>
            <h1 className="text-2xl font-bold leading-tight text-emerald-950">{result.diagnosis}</h1>
            <p className="text-xs font-bold text-gray-400 mt-1 uppercase tracking-wide">Detected in {result.growthStage}</p>
          </div>

          {priorCheck && <div className={`plan-compare ${result.healthScore < priorCheck.score - 2 ? 'is-down' : ''}`} data-testid="plan-compare">
            <p className="plan-compare-label">SINCE YOUR LAST CHECK-IN</p>
            <p className="plan-compare-scores"><span>{priorCheck.score}</span><ArrowRight size={18} aria-hidden="true"/><strong>{Math.round(result.healthScore)}</strong><em>{result.healthScore - priorCheck.score > 0 ? '+' : ''}{Math.round(result.healthScore - priorCheck.score)}</em></p>
            <p className="plan-compare-note">Health score, {new Date(priorCheck.at).toLocaleDateString(undefined,{month:'short',day:'numeric'})} to today. Save this check-in to add it to your 7-day grow plan.</p>
          </div>}
          <button disabled={savingReport} onClick={handleSave} className="journey-primary"><Save size={18}/>{savingReport?'Saving…':planStarted?'Save check-in':'Save and start my 7-day plan'}</button>
          <p className="text-sm text-slate-600">{planStarted?'Each saved check-in adds a point to this plant’s trend.':'Saving starts your 7-day grow plan. Re-check tomorrow to see this score next to a new one.'}</p>

          {/* Priority Action */}
          <div className={`${bgTheme} text-white p-6 rounded-[2rem] shadow-xl relative overflow-hidden`}>
            <div className="relative z-10"><div className="flex items-center gap-2 mb-2 opacity-90"><Zap size={16} fill="currentColor" /><span className="text-[10px] font-black uppercase tracking-widest">Priority Action</span></div><p className="text-lg font-bold leading-snug">{result.topAction}</p></div>
            <Activity size={100} className="absolute -right-4 -bottom-4 opacity-10 rotate-12" />
          </div>

          {/* Metric Cards - Context Aware Display */}
          <div className="grid grid-cols-2 gap-3 animate-in fade-in delay-100">
            {isNovice ? (
              <div className="bg-white/60 backdrop-blur-md p-3 rounded-2xl border border-purple-100 shadow-sm flex flex-col items-center text-center h-full justify-between">
                <div className="p-2 bg-purple-50 text-purple-600 rounded-full mb-1"><Scale size={16} /></div>
                <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Health Status</span>
                <div className="w-full mt-2">
                  <div className="text-lg font-black text-purple-700 mb-1">{healthDisplay}</div>
                  <div className="w-full h-2 bg-gray-200 rounded-full overflow-hidden">
                    <div className={`h-full ${result.healthScore >= 75 ? 'bg-green-500' : result.healthScore >= 50 ? 'bg-orange-500' : 'bg-red-500'}`} style={{ width: `${result.healthScore}%` }} />
                  </div>
                </div>
              </div>
            ) : (
              <MetricCard icon={Scale} label="Health Score" value={healthDisplay} color="purple" />
            )}

            <MetricCard icon={Calendar} label="Harvest In" value={formatMetricDisplay(result.harvestWindow, 'harvest', defaultProfile?.experience)} color="green" />

            {/* CONTEXT-AWARE: Nutrients */}
            <MetricCard
              icon={Droplet}
              label={growMethod === 'Outdoor' ? "Watering Needs" : "Nutrients"}
              value={formatMetricDisplay(result.nutrientTargets?.ec, 'nutrient', defaultProfile?.experience, growMethod)}
              subValue={defaultProfile?.experience === 'Expert' && growMethod !== 'Outdoor' ? `pH: ${result.nutrientTargets?.ph || "--"}` : undefined}
              color="blue"
            />

            {/* CONTEXT-AWARE: Environment */}
            <MetricCard
              icon={Wind}
              label="Environment"
              value={result.environmentSummary || formatMetricDisplay(result.environmentTargets?.vpd, 'vpd', defaultProfile?.experience, growMethod)}
              subValue={(!result.environmentSummary && defaultProfile?.experience === 'Expert' && growMethod !== 'Outdoor') ? `${result.environmentTargets?.temp || "--"} / ${result.environmentTargets?.rh || "--"}` : undefined}
              color={(() => {
                const s = result.environmentSummary || "";
                if (/Stress|Risk|Burn|Warning/i.test(s)) return "orange";
                if (/Optimal|Ideal/i.test(s)) return "green";
                return "cyan";
              })()}
            />
          </div>

          <div className="bg-white p-6 rounded-[2.5rem] shadow-sm border border-gray-100">
            <div className="flex items-center gap-2 mb-2 border-b border-gray-50 pb-2"><CheckCircle size={18} className={themeColor} /><h3 className="text-xs font-black text-gray-800 uppercase tracking-widest">Personalized Grow and Recovery Tips</h3></div>
            <RecoveryChecklist
              steps={result.fixSteps}
              themeColor={themeColor}
              onAddTask={(stepTitle) => {
                // Logic to add task for TODAY directly
                if (onAddTask) {
                  const today = new Date().toISOString().split('T')[0];
                  void Promise.resolve(onAddTask(stepTitle, today, 'ai_diagnosis')).then(saved => {
                    if(saved!==false)alert('Task saved.');
                  }).catch(()=>alert('The task could not be saved. Please retry.'));
                }
              }}
            />
            {result.preventionTips && result.preventionTips.length > 0 && <PreventionSection tips={result.preventionTips} />}
          </div>

          {image && (
            <div className="flex justify-center py-4">
              <div className="w-[80%] rounded-2xl overflow-hidden border-2 border-white shadow-lg rotate-1"><img src={image} className="w-full h-full object-cover" /></div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-4 pb-4">
            <button disabled={savingReport} onClick={handleSave} className="py-4 bg-gray-900 text-white rounded-2xl font-bold text-sm flex items-center justify-center gap-2 active:scale-95 transition-transform"><Save size={18} /> {savingReport ? 'Saving…' : planStarted ? 'Save check-in' : 'Save to Journal'}</button>
            <button onClick={handleShare} className="py-4 bg-emerald-100 text-emerald-900 rounded-2xl font-bold text-sm flex items-center justify-center gap-2 active:scale-95 transition-transform hover:bg-emerald-200"><Share2 size={18} /> Share Analysis</button>
          </div>
          <p className="text-xs text-center text-gray-500 pb-3">Share a plant check-in. Invite a second look.</p>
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
        <p className="text-sm text-gray-500 font-medium">Choose a photo for an AI visual check-in.</p>
      </div>

      <div className="px-5 space-y-4 max-w-md mx-auto">
        <section className="bg-white p-4 rounded-2xl border border-slate-200 space-y-4" aria-label="Plant analysis settings">
          <div>
            <span id="health-strain-label" className="block text-sm font-bold text-slate-700 mb-2">Strain</span>
            <button type="button" aria-label={`Strain: ${strain}`} aria-expanded={showStrainMenu} aria-controls="health-strain-picker" onClick={() => {setShowStrainMenu(!showStrainMenu);setStrainError(null);}} className="w-full min-h-12 rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 text-left font-semibold text-slate-800 flex justify-between items-center gap-2">
              <span className="min-w-0 break-words">{strain}</span><ChevronRight size={18} className={showStrainMenu?'rotate-90 shrink-0':'shrink-0'}/>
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
                  <button type="button" onClick={()=>selectStrain('Generic')} className="min-h-11 rounded-xl bg-emerald-50 text-emerald-800 font-semibold text-sm">Generic strain</button>
                  <button type="button" onClick={()=>{setShowCustomUi(true);setCustomStrainName('');}} className="min-h-11 rounded-xl bg-purple-50 text-purple-800 font-semibold text-sm">Add custom strain</button>
                </div>
                <div className="max-h-60 overflow-y-auto border border-slate-100 rounded-xl" aria-label="Strain library">
                  {filteredStrains.map((entry,index)=><button type="button" key={`${entry.id||entry.name}-${index}`} onClick={()=>selectStrain(entry.name)} className="block min-h-11 w-full px-3 py-3 text-left text-sm text-slate-800 hover:bg-emerald-50 border-b border-slate-100">{entry.name}{entry.userCreated&&<span className="ml-2 text-xs text-purple-700">Custom</span>}</button>)}
                  {!filteredStrains.length&&<p className="p-3 text-sm text-slate-600">No matching strains. Use Generic or add your own.</p>}
                </div>
              </>}
              {strainError&&<p role="alert" className="text-sm text-red-700">{strainError}</p>}
            </div>}
          </div>
          <fieldset><legend className="text-sm font-bold text-slate-700 mb-2">Growing environment</legend>
            <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1">{(['Indoor','Outdoor','Greenhouse'] as GrowEnvironment[]).map(environment=><button type="button" key={environment} aria-pressed={growMethod===environment} onClick={()=>updateHealthSettings({growMethod:environment})} className={`min-h-12 px-1 rounded-lg text-xs font-bold ${growMethod===environment?'bg-white text-emerald-800 shadow-sm':'text-slate-600'}`}>{environment}</button>)}</div>
          </fieldset>
          <p className="text-xs text-slate-500">Your next analysis uses the strain and environment selected here.</p>
        </section>
        <div className="grid grid-cols-2 gap-3">
          {mediaError && <p role="alert" className="col-span-2 text-sm text-red-700 bg-red-50 p-3 rounded-xl">{mediaError}</p>}
          <button disabled={!!pickingMedia} aria-busy={pickingMedia === 'camera'} onClick={handleStartCamera} className="bg-emerald-600 text-white min-h-[64px] rounded-2xl font-bold flex items-center justify-center gap-2"><CameraIcon size={22} /> {pickingMedia === 'camera' ? 'Opening camera…' : proFirstRelease ? 'Take Photo' : 'Take Pic'}</button>
          <button disabled={!!pickingMedia} aria-busy={pickingMedia === 'photos'} onClick={handleGalleryUpload} className="bg-white text-slate-800 border border-slate-200 min-h-[64px] rounded-2xl font-bold flex items-center justify-center gap-2"><Upload size={20} /> {pickingMedia === 'photos' ? 'Opening photos…' : 'Analyze Image'}</button>
        </div>
      </div>
      {shareSummary && <AnalysisShareDialog summary={shareSummary} onClose={() => setShareSummary(null)} />}
    </div>
  );
};
export default Diagnose;
