import React, { useState, useEffect, useRef } from 'react';
import { Camera as CameraIcon, Upload, X, Zap, Activity, CheckSquare, Square, ChevronRight, Droplet, Calendar, Scale, ShieldAlert, Wind, CheckCircle, Share2, Save, RotateCcw, ScanLine, Film, Video, Crown, Eye, RefreshCw, ArrowRight } from 'lucide-react';
import { diagnosePlant, ExtendedDiagnosisResult } from '../services/geminiService';
import { Plant, UserProfile } from '../types';
import Growbot from '../components/Growbot';
import { STRAIN_DATABASE } from '../data/strains';
import { matchesStrainSearch } from '../utils/strainSearch';
import VideoHealthReport from '../components/VideoHealthReport';
import { mediaSelectionError } from '../services/mediaSelection';
import AnalysisShareDialog from '../components/AnalysisShareDialog';
import { videoShareFrame } from '../services/shareMedia';
import type { AnalysisShareSummary } from '../services/analysisShareCard';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { Capacitor } from '@capacitor/core';
// InAppReview dynamically imported below — static import crashes on web
import { formatMetricDisplay, formatDiagnosisReport } from '../utils/diagnosisFormatter';
import { analyzePlantVideo, validateVideo, VideoAccessError } from '../services/videoAnalysisService';
import { formatVideoHealthReport, VideoVisualResult } from '../services/videoVisualResult';
import PremiumPaywall from './PremiumPaywall';
import VideoAnalysisContext from '../components/VideoAnalysisContext';
import {proFirstRelease} from '../services/releaseFeatures';
import {hasPremiumAccess} from '../services/premiumCatalog';
import {recordEvent} from '../services/premiumLibrary';
import {canSuggestPremium,dismissPremiumSuggestion,isUnclearReport,markPremiumSuggested,notePhotoReport} from '../services/premiumPrompts';
import {noteSavedReport,requestSavedReportReview} from '../services/analysisReview';
import {previousCheck} from '../services/growPlan';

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
  initialVideo?: boolean;
  /** Where the first Premium page view came from, for the funnel. */
  initialVideoEntry?: 'video' | 'start';
  previewResult?: ExtendedDiagnosisResult;
  previewImage?: string;
  /** A report finished before subscribing. It opens in full, once. */
  initialReport?: { result: ExtendedDiagnosisResult; image: string } | null;
  /** The report was saved, closed, or replaced, so it can stop reopening. */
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

const Diagnose: React.FC<DiagnoseProps> = ({ plant, onBack, onSaveToJournal, onAddTask, defaultProfile, onAddPlant, initialVideo=false, initialVideoEntry='video', previewResult, previewImage: previewPhoto, initialReport, onInitialReportDone }) => {
  const mediaLock = useRef(false);
  const saveLock = useRef(false);
  const [pickingMedia, setPickingMedia] = useState<'camera' | 'photos' | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [savingReport, setSavingReport] = useState(false);
  const [premiumMember,setPremiumMember]=useState(false);
  const [premiumEntry,setPremiumEntry]=useState<'video'|'report'|'start'>(initialVideoEntry);
  const [suggestPremium,setSuggestPremium]=useState(false);
  useEffect(()=>{if(suggestPremium&&!premiumMember){markPremiumSuggested();recordEvent('premium_entry_view','video',{entry_point:'report'});}},[suggestPremium,premiumMember]);
  useEffect(()=>{if(Capacitor.getPlatform()==='ios')void import('@revenuecat/purchases-capacitor').then(({Purchases})=>Purchases.getCustomerInfo()).then(({customerInfo})=>setPremiumMember(hasPremiumAccess(customerInfo))).catch(()=>{});},[]);
  const isLocalReview=import.meta.env.DEV && location.pathname.startsWith('/review');
  const [image, setImage] = useState<string | null>(initialReport?.image || (isLocalReview?previewPhoto||null:null));
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ExtendedDiagnosisResult | null>(initialReport?.result || (isLocalReview?previewResult||null:null));
  useEffect(() => { if (initialReport) notePhotoReport(); }, []);
  useEffect(() => {
    if (!result) return;
    (document.activeElement as HTMLElement | null)?.blur();
    document.querySelector('.app-content')?.scrollTo({top:0,left:0});
    window.scrollTo(0,0);
  }, [result]);
  const [shareSummary, setShareSummary] = useState<AnalysisShareSummary | null>(null);
  const [requireRestore, setRequireRestore] = useState(false);
  const [videoThumbnail, setVideoThumbnail] = useState<string | null>(null);
  const [showPremiumPaywall, setShowPremiumPaywall] = useState(initialVideo);
  const [showVideoFlow, setShowVideoFlow] = useState(false);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [videoDurationSeconds, setVideoDurationSeconds] = useState<number | null>(null);
  const [videoResult, setVideoResult] = useState<VideoVisualResult | null>(null);
  const [videoLoading, setVideoLoading] = useState(false);
  const [videoError, setVideoError] = useState<string | null>(null);
  const recordVideoRef = useRef<HTMLInputElement>(null);
  const chooseVideoRef = useRef<HTMLInputElement>(null);
  const videoSelection = useRef(0);
  const [preparingVideo, setPreparingVideo] = useState(false);
  const videoAbortRef = useRef<AbortController | null>(null);

  // LOCAL STATE OVERRIDES (Initialized from Global Defaults)
  const [strain, setStrain] = useState<string>(plant?.strain || 'Generic');
  // Initialize from defaultProfile, fallback to Indoor if undefined
  const [growMethod, setGrowMethod] = useState<'Indoor' | 'Outdoor' | 'Greenhouse'>(defaultProfile?.grow_mode || 'Indoor');
  const [growthStage, setGrowthStage] = useState('');
  const [temperature, setTemperature] = useState('');
  const [humidity, setHumidity] = useState('');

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

  useEffect(() => () => { ++videoSelection.current; videoAbortRef.current?.abort(); }, []);
  useEffect(() => () => { if (videoUrl) URL.revokeObjectURL(videoUrl); }, [videoUrl]);

  const openVideo = (entry: 'video' | 'report' = 'video') => {
    setPremiumEntry(entry);
    setVideoError(null);
    setRequireRestore(false);
    setShowPremiumPaywall(true);
  };

  const selectVideo = async (file?: File) => {
    if (!file) return;
    const selection = ++videoSelection.current;
    setPreparingVideo(true);
    setVideoFile(null);
    setVideoUrl(null);
    setVideoError(null);
    setVideoResult(null);
    setVideoThumbnail(null);
    try {
      const { duration } = await validateVideo(file);
      if (selection !== videoSelection.current) return;
      if (videoUrl) URL.revokeObjectURL(videoUrl);
      setVideoFile(file);
      setVideoDurationSeconds(duration);
      setVideoUrl(URL.createObjectURL(file));
      const frame = await videoShareFrame(file);
      if (selection === videoSelection.current) setVideoThumbnail(frame);
    } catch (cause: any) {
      if (selection !== videoSelection.current) return;
      setVideoFile(null);
      setVideoDurationSeconds(null);
      setVideoError(cause?.message || 'Choose another video.');
    } finally { if (selection === videoSelection.current) setPreparingVideo(false); }
  };

  const runVideoAnalysis = async () => {
    if (!videoFile || videoLoading || preparingVideo) return;
    const controller = new AbortController();
    videoAbortRef.current = controller;
    setVideoLoading(true);
    setVideoError(null);
    setVideoResult(null);
    try {
      setVideoResult(await analyzePlantVideo(videoFile, controller.signal, {
        strain: strain === 'Leave Blank' || strain === 'Generic' ? undefined : strain,
        growMethod,
        growthStage: growthStage || undefined,
        temperature: temperature.trim() !== '' && Number(temperature) >= 0 && Number(temperature) <= 50 ? Number(temperature) : undefined,
        humidity: humidity.trim() !== '' && Number(humidity) >= 0 && Number(humidity) <= 100 ? Number(humidity) : undefined,
      }));
      recordEvent('analysis_complete','video');
    } catch (cause: any) {
      if (cause instanceof VideoAccessError && cause.code === 'premium_required') {
        setRequireRestore(true);
        setShowVideoFlow(false);
        setShowPremiumPaywall(true);
      } else if (cause?.name !== 'AbortError') setVideoError(cause?.message || 'Video analysis failed. Please try again.');
    } finally {
      if (videoAbortRef.current === controller) videoAbortRef.current = null;
      setVideoLoading(false);
    }
  };

  const resetVideoSelection = () => {
    ++videoSelection.current;
    videoAbortRef.current?.abort();
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    setVideoResult(null);
    setVideoFile(null);
    setVideoUrl(null);
    setVideoThumbnail(null);
    setVideoDurationSeconds(null);
    setVideoError(null);
    setPreparingVideo(false);
    setVideoLoading(false);
  };

  const closeVideoFlow = () => {
    resetVideoSelection();
    setShowVideoFlow(false);
  };

  const saveVideoObservation = async () => {
    if (!videoResult || !onSaveToJournal || saveLock.current) return;
    saveLock.current = true;
    setSavingReport(true);
    try {
      const saved = await onSaveToJournal({
        id: Date.now().toString(), date: new Date().toLocaleDateString(), type: 'Health Check',
        notes: formatVideoHealthReport(videoResult), image: videoThumbnail || undefined,
        shareSummary: { kind: 'video', headline: videoResult.healthLabel, score: videoResult.healthScore },
      });
      if (saved === false) throw new Error('Not saved');
    } catch {
      alert('Could not save your report. It is still here. Please try again.');
    } finally { saveLock.current = false; setSavingReport(false); }
  };

  const processImage = async (dataUrl: string) => {
    setImage(dataUrl);
    setPreviewImage(null);
    setLoading(true);
    setResult(null);
    try {
      // Use LOCAL STATE `growMethod` for the analysis, preserving global default separately
      const diagnosis = await diagnosePlant(dataUrl, {
        strain: strain === 'Leave Blank' ? undefined : strain,
        growMethod,
        userProfile: defaultProfile || { experience: 'Novice' } as UserProfile // Fallback
      });
      setResult(diagnosis);
      onInitialReportDone?.();
      recordEvent('analysis_complete','photo');
      notePhotoReport();
      setSuggestPremium(canSuggestPremium(diagnosis.severity,Date.now(),localStorage,diagnosis.confidence));

    } catch (e: any) {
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
      // Rating request after the first saved report: finished work, not mid-reading.
      if (noteSavedReport()) setTimeout(() => void requestSavedReportReview(), 1500);
      if (result.healthScore < 70 && onAddTask) {
        try {
          if (await onAddTask(`Review Diagnosis: ${result.diagnosis}`, new Date().toISOString().split('T')[0], 'ai_diagnosis') === false) throw new Error();
        } catch { alert('Your report was saved. The follow-up task could not be added; you can add it in Journal.'); }
      }
    } catch { alert('Could not save your report. It is still here. Please try again.'); }
    finally { saveLock.current = false; setSavingReport(false); }
  };

  const filteredStrains = STRAIN_DATABASE.filter(strain => matchesStrainSearch(strain, searchQuery));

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

          {proFirstRelease && priorCheck && <div className={`plan-compare ${result.healthScore < priorCheck.score - 2 ? 'is-down' : ''}`} data-testid="plan-compare">
            <p className="plan-compare-label">SINCE YOUR LAST CHECK-IN</p>
            <p className="plan-compare-scores"><span>{priorCheck.score}</span><ArrowRight size={18} aria-hidden="true"/><strong>{Math.round(result.healthScore)}</strong><em>{result.healthScore - priorCheck.score > 0 ? '+' : ''}{Math.round(result.healthScore - priorCheck.score)}</em></p>
            <p className="plan-compare-note">Health score, {new Date(priorCheck.at).toLocaleDateString(undefined,{month:'short',day:'numeric'})} to today. Save this check-in to add it to your 7-day grow plan.</p>
          </div>}
          <button disabled={savingReport} onClick={handleSave} className="journey-primary"><Save size={18}/>{savingReport?'Saving…':priorCheck?'Save check-in':'Save and start my 7-day plan'}</button>
          <p className="text-sm text-slate-600">{priorCheck?'Each saved check-in adds a point to this plant’s trend.':'Saving starts your 7-day grow plan. Re-check tomorrow to see this score next to a new one.'}</p>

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

          {proFirstRelease && suggestPremium && !premiumMember && <div className="premium-suggest" data-testid="premium-report-card">
            <button type="button" aria-label="Dismiss video suggestion" className="premium-suggest-close" onClick={()=>{dismissPremiumSuggestion();setSuggestPremium(false);}}><X size={16}/></button>
            <span className="premium-tag">PREMIUM</span>
            <p className="premium-suggest-title">{isUnclearReport(result.confidence)?'One photo shows one side.':'See if it’s spreading.'}</p>
            <p className="premium-suggest-sub">Film the whole plant for up to 20 seconds. One report checks the leaves, the canopy, and the room.</p>
            <button type="button" className="premium-suggest-action" onClick={()=>openVideo('report')}><Film size={16}/> See video reports</button>
          </div>}
          {showPremiumPaywall && <PremiumPaywall profile={defaultProfile} entryPoint="report" photo={image} onClose={() => setShowPremiumPaywall(false)} onUnlocked={() => { setPremiumMember(true); setShowPremiumPaywall(false); setResult(null); setImage(null); setShowVideoFlow(true); }} />}

          <div className="grid grid-cols-2 gap-4 pb-4">
            <button disabled={savingReport} onClick={handleSave} className="py-4 bg-gray-900 text-white rounded-2xl font-bold text-sm flex items-center justify-center gap-2 active:scale-95 transition-transform"><Save size={18} /> {savingReport ? 'Saving…' : 'Save to Journal'}</button>
            <button onClick={handleShare} className="py-4 bg-emerald-100 text-emerald-900 rounded-2xl font-bold text-sm flex items-center justify-center gap-2 active:scale-95 transition-transform hover:bg-emerald-200"><Share2 size={18} /> Share Analysis</button>
          </div>
          <p className="text-xs text-center text-gray-500 pb-3">Share a plant check-in. Invite a second look.</p>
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
        <p className="text-xs text-gray-500 mt-1">Photos and videos you check are sent to our outside AI provider to create your report.</p>
      </div>

      <div className="px-5 space-y-4 max-w-md mx-auto">
        <div className="grid grid-cols-2 gap-3">
          {mediaError && <p role="alert" className="col-span-2 text-sm text-red-700 bg-red-50 p-3 rounded-xl">{mediaError}</p>}
          <button disabled={!!pickingMedia} aria-busy={pickingMedia === 'camera'} onClick={handleStartCamera} className="bg-emerald-600 text-white min-h-[64px] rounded-2xl font-bold flex items-center justify-center gap-2"><CameraIcon size={22} /> {pickingMedia === 'camera' ? 'Opening camera…' : proFirstRelease ? 'Take Photo' : 'Take Pic'}</button>
          <button disabled={!!pickingMedia} aria-busy={pickingMedia === 'photos'} onClick={handleGalleryUpload} className="bg-white text-slate-800 border border-slate-200 min-h-[64px] rounded-2xl font-bold flex items-center justify-center gap-2"><Upload size={20} /> {pickingMedia === 'photos' ? 'Opening photos…' : 'Analyze Image'}</button>
        </div>
        {proFirstRelease?<button onClick={()=>openVideo('video')} data-testid="premium-video-card" className={`premium-entry ${premiumMember?'is-member':''}`}><span className="premium-entry-icon"><Film size={22}/></span><span className="flex-1 min-w-0"><span className="premium-entry-title">{premiumMember?'Analyze video':'Video report'}{!premiumMember&&<span className="premium-tag">PREMIUM</span>}</span><span className="premium-entry-sub">{premiumMember?'Record or choose a short clip of your plant.':'Film the whole plant. Get leaf, canopy, and room checks.'}</span></span><ChevronRight size={18}/></button>:<button onClick={()=>openVideo('video')} data-testid="premium-video-card" className="w-full text-left flex items-center gap-3 rounded-2xl bg-slate-950 p-4 text-white shadow-md active:scale-[0.99]">
          <span className="rounded-xl bg-emerald-400/15 p-3 text-emerald-300"><Film size={24} /></span>
          <span className="flex-1"><span className="block text-[10px] tracking-widest font-black text-emerald-300">PREMIUM</span><span className="block text-base font-black">Analyze Video</span><span className="block text-xs text-slate-300">See more angles · View plans</span></span><ChevronRight size={20} />
        </button>}
        <div className="bg-white p-5 rounded-[2rem] shadow-sm border border-gray-100 space-y-5">
          <div className="relative">
            <label className="text-[10px] font-bold text-gray-400 uppercase tracking-widest ml-1 mb-2 block">Genetics</label>
            <div onClick={() => setShowStrainMenu(!showStrainMenu)} className="w-full bg-gray-50 p-4 rounded-xl font-bold text-gray-800 flex justify-between items-center cursor-pointer border border-transparent hover:border-green-200 transition-all">
              {strain || "Select Strain / Generic"}
              <ChevronRight size={16} className={`text-gray-400 transition-transform ${showStrainMenu ? 'rotate-90' : ''}`} />
            </div>
            {showStrainMenu && (
              <div className="absolute top-full left-0 right-0 mt-2 bg-white rounded-2xl shadow-xl border border-gray-100 z-50 p-2 max-h-[22rem] overflow-y-auto animate-in fade-in slide-in-from-top-2">

                {/* Custom Strain Creation UI */}
                {showCustomUi ? (
                  <div className="p-2 bg-gray-50 rounded-xl mb-2">
                    <div className="flex justify-between items-center mb-2">
                      <span className="text-xs font-black uppercase text-gray-500">New Custom Strain</span>
                      <button onClick={() => setShowCustomUi(false)} className="text-xs text-blue-500 font-bold">Cancel</button>
                    </div>
                    <input
                      className="w-full text-sm p-3 bg-white border border-gray-200 rounded-lg mb-3 font-bold text-gray-800 outline-none focus:ring-2 focus:ring-blue-500/20"
                      placeholder="Strain Name (e.g. Purple Haze)"
                      value={customStrainName}
                      onChange={(e) => setCustomStrainName(e.target.value)}
                      autoFocus
                    />
                    <div className="flex gap-2 mb-4">
                      {['Indica', 'Hybrid', 'Sativa'].map(type => (
                        <button
                          key={type}
                          onClick={() => setCustomStrainType(type as any)}
                          className={`flex-1 py-2 text-[10px] font-bold uppercase rounded-md border transition-all ${customStrainType === type ? 'bg-blue-500 text-white border-blue-500' : 'bg-white text-gray-400 border-gray-200'}`}
                        >
                          {type}
                        </button>
                      ))}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        onClick={() => {
                          if (!customStrainName) return;
                          setStrain(customStrainName);
                          setShowCustomUi(false);
                          setShowStrainMenu(false);
                        }}
                        className="py-3 bg-gray-200 text-gray-700 rounded-lg text-xs font-bold"
                      >
                        Select Only
                      </button>
                      <button
                        onClick={() => {
                          if (!customStrainName) return;
                          setStrain(customStrainName);
                          if (onAddPlant) {
                            onAddPlant({ name: customStrainName, type: customStrainType, image: null }); // Placeholder image null
                            alert(`Added ${customStrainName} to Your Plants!`);
                          }
                          setShowCustomUi(false);
                          setShowStrainMenu(false);
                        }}
                        className="py-3 bg-blue-500 text-white rounded-lg text-xs font-bold shadow-lg shadow-blue-200"
                      >
                        Select & Add
                      </button>
                    </div>
                  </div>
                ) : (
                  /* Standard Search UI */
                  <>
                    <input className="w-full text-base p-3 bg-gray-50 rounded-lg mb-2 outline-none font-bold" placeholder="Search Strains..." autoFocus value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} />
                    <div className="grid grid-cols-2 gap-2 mb-2 pb-2 border-b border-gray-50">
                      <button onClick={() => { setStrain("Generic"); setShowStrainMenu(false); (document.activeElement as HTMLElement | null)?.blur(); }} className="p-2 bg-green-50 text-green-700 rounded-lg text-xs font-bold text-center">✨ Generic</button>
                      <button onClick={() => { setShowCustomUi(true); setCustomStrainName(''); }} className="p-2 bg-blue-50 text-blue-600 rounded-lg text-xs font-bold text-center border border-blue-100">+ Custom Strain</button>
                    </div>
                    {filteredStrains.map(s => (
                      <button key={s.id} onClick={() => { setStrain(s.name); setShowStrainMenu(false); (document.activeElement as HTMLElement | null)?.blur(); }} className="w-full text-left p-3 hover:bg-gray-50 rounded-lg text-sm font-bold text-gray-800 flex justify-between items-center group">
                        {s.name}
                      </button>
                    ))}
                  </>
                )}
              </div>
            )}
          </div>
          <div>
            <label className="text-[10px] font-bold text-gray-400 uppercase tracking-widest ml-1 mb-2 block">Growing Environment</label>
            <div className="flex bg-gray-100 p-1 rounded-xl">
              {['Indoor', 'Outdoor', 'Greenhouse'].map((env) => (<button key={env} onClick={() => setGrowMethod(env as any)} className={`flex-1 py-2.5 rounded-lg text-[10px] font-black uppercase transition-all ${growMethod === env ? 'bg-white text-green-600 shadow-sm' : 'text-gray-400'}`}>{env}</button>))}
            </div>
          </div>
        </div>


      </div>

      <input ref={recordVideoRef} className="hidden" type="file" accept="video/mp4,video/quicktime,.mov" capture="environment" onChange={event => { void selectVideo(event.target.files?.[0]); event.currentTarget.value = ''; }} />
      <input ref={chooseVideoRef} className="hidden" type="file" accept="video/mp4,video/quicktime,.mov" onChange={event => { void selectVideo(event.target.files?.[0]); event.currentTarget.value = ''; }} />

      {showPremiumPaywall && <PremiumPaywall profile={defaultProfile} entryPoint={premiumEntry} requireRestore={requireRestore} onClose={() => setShowPremiumPaywall(false)} onUnlocked={() => { setPremiumMember(true); setShowPremiumPaywall(false); setShowVideoFlow(true); }} />}

      {showVideoFlow && (
        <div className={`fixed inset-0 z-[110] flex flex-col ${videoResult ? "bg-gray-50 text-slate-900" : "bg-slate-950 text-white"}`} data-testid="video-workflow">
          <div className="flex items-center justify-between px-5 pt-[max(3rem,env(safe-area-inset-top,0px))] pb-4 border-b border-white/10">
            <div><p className="text-[9px] font-black tracking-[0.18em] text-emerald-300">MASTERGROWBOT AI PREMIUM</p><h2 className="text-xl font-black">Video Plant Analysis</h2></div>
            <button onClick={closeVideoFlow} aria-label="Close video analysis" className="rounded-full bg-slate-500/10 p-3"><X size={20} /></button>
          </div>
          <div className="flex-1 overflow-y-auto p-5 pb-10">
            {!videoResult && <VideoAnalysisContext strain={strain} onStrainChange={setStrain} growMethod={growMethod} onGrowMethodChange={setGrowMethod} growthStage={growthStage} onGrowthStageChange={setGrowthStage} temperature={temperature} onTemperatureChange={setTemperature} humidity={humidity} onHumidityChange={setHumidity} />}
            {!videoFile && !videoResult && !preparingVideo && (
              <div className="max-w-md mx-auto">
                <div className="rounded-[2rem] border border-emerald-400/20 bg-emerald-400/10 p-5 mb-5"><Eye className="text-emerald-300 mb-3" /><p className="text-sm text-slate-200 leading-relaxed">Move slowly around the plant. Keep the leaves in focus and include affected areas from more than one angle.</p><p className="text-xs text-slate-400 mt-2">Maximum 20 seconds and 8 MB. Analysis uses visual evidence only; avoid recording private conversations.</p></div>
                <div className="grid grid-cols-2 gap-3">
                  <button onClick={() => recordVideoRef.current?.click()} className="rounded-2xl bg-emerald-400 text-slate-950 p-5 font-black flex flex-col items-center gap-2"><Video size={25} /> Record Video</button>
                  <button onClick={() => chooseVideoRef.current?.click()} className="rounded-2xl border border-white/15 bg-white/[0.06] p-5 font-black flex flex-col items-center gap-2"><Upload size={25} /> Choose Video</button>
                </div>
              </div>
            )}

            {preparingVideo && <p role="status" className="text-sm text-center py-4">Preparing video preview…</p>}
            {videoFile && !videoResult && (
              <div className="max-w-md mx-auto">
                {videoUrl && <video src={videoUrl} poster={videoThumbnail || undefined} preload="metadata" controls={!videoLoading} muted playsInline className="w-full aspect-video object-contain bg-black rounded-[2rem] border border-white/10" />}
                {!preparingVideo && !videoThumbnail && <p className="text-xs text-slate-400 mt-2">Preview unavailable. Tap play to review your video before analysis.</p>}
                <div className="flex justify-between text-xs text-slate-400 mt-3"><span className="truncate mr-3">{videoFile.name}</span><span>{videoDurationSeconds?.toFixed(1)}s · {(videoFile.size / 1024 / 1024).toFixed(1)} MB</span></div>
                {videoLoading ? (
                  <div className="mt-6 rounded-2xl bg-white/[0.06] border border-white/10 p-5 text-center"><div className="h-10 w-10 mx-auto border-4 border-emerald-400 border-t-transparent rounded-full animate-spin" /><h3 className="font-black mt-4">Reviewing visible plant evidence…</h3><p className="text-xs text-slate-400 mt-2">This can take up to 90 seconds.</p><button onClick={() => videoAbortRef.current?.abort()} className="mt-4 text-sm font-bold text-slate-300">Cancel</button></div>
                ) : (
                  <div className="grid grid-cols-3 gap-3 mt-6"><button onClick={resetVideoSelection} className="rounded-xl bg-white/10 py-3 text-xs font-bold">Choose Again</button><button onClick={() => recordVideoRef.current?.click()} className="rounded-xl bg-white/10 py-3 text-xs font-bold">Record Again</button><button onClick={runVideoAnalysis} disabled={preparingVideo || !strain.trim()} className="rounded-xl bg-emerald-400 text-slate-950 py-3 text-xs font-black disabled:opacity-40">Analyze</button></div>
                )}
              </div>
            )}

            {videoResult && <VideoHealthReport result={videoResult} thumbnail={videoThumbnail} onSave={saveVideoObservation} saving={savingReport}
              onShare={() => setShareSummary({ kind: 'video', headline: videoResult.healthLabel, score: videoResult.healthScore, imageUrl: videoThumbnail || undefined })}
              onAddTask={onAddTask ? (task) => {
                onAddTask(task, new Date().toISOString().split('T')[0], 'ai_diagnosis');
                alert('Added to today\'s grow plan.');
              } : undefined}
              onNew={resetVideoSelection} />}
            {videoError && <div role="alert" className="max-w-md mx-auto mt-5 rounded-2xl bg-red-500/15 border border-red-400/30 p-4 text-sm text-red-100"><p>{videoError}</p><div className="flex gap-3 mt-3"><button onClick={runVideoAnalysis} disabled={!videoFile || videoLoading} className="font-black text-white disabled:opacity-40">Retry</button><button onClick={resetVideoSelection} className="font-bold text-slate-300">Choose another</button></div></div>}
          </div>
        </div>
      )}
      {shareSummary && <AnalysisShareDialog summary={shareSummary} onClose={() => setShareSummary(null)} />}
    </div>
  );
};
export default Diagnose;
