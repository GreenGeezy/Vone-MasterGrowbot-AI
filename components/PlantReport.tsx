import React, { useState } from 'react';
import { ArrowRight, BookOpen, CalendarDays, Check, Droplets, FlaskConical, Leaf, ListPlus, Search, Sparkles, Thermometer, Wind, Zap } from 'lucide-react';
import type { ExtendedDiagnosisResult } from '../services/geminiService';
import type { PlanCheck } from '../services/growPlan';
import { stageKey, targetsFor, type StageKey } from '../services/stageTargets';

type Props = {
  report: ExtendedDiagnosisResult;
  image?: string | null;
  growMethod?: 'Indoor' | 'Outdoor' | 'Greenhouse';
  prior?: PlanCheck | null;
  /** Adds the steps to the task list. Resolves to false when they could not be saved. */
  onAddSteps?: (steps: string[]) => Promise<boolean>;
  onOpenGuide?: (stage: StageKey) => void;
  children?: React.ReactNode;
};

export const scoreWord = (score: number): string => score >= 90 ? 'Thriving' : score >= 75 ? 'Great' : score >= 60 ? 'Fair' : score >= 40 ? 'Needs care' : 'Needs help now';
export const isHealthyReport = (report: Partial<ExtendedDiagnosisResult>): boolean => /^healthy\b/i.test(String(report.diagnosis || '').trim());
const known = (value?: string) => Boolean(value && !/^(n\/?a|unknown|insufficient|--)/i.test(value.trim()));

/** The full report. It has the same shape as the example shown before subscribing, so nothing is a surprise. */
export default function PlantReport({ report, image, growMethod = report.growMethod || 'Indoor', prior, onAddSteps, onOpenGuide, children }: Props) {
  const [broken, setBroken] = useState(false);
  const [adding, setAdding] = useState<'idle' | 'busy' | 'done' | 'failed'>('idle');
  const score = Math.max(0, Math.min(100, Math.round(Number(report.healthScore) || 0)));
  const healthy = isHealthyReport(report);
  const tone = report.severity === 'high' ? 'is-high' : report.severity === 'medium' ? 'is-medium' : 'is-low';
  const urgency = report.severity === 'high' ? 'Act today' : report.severity === 'medium' ? 'Fix this week' : healthy ? 'Looking good' : 'Keep an eye on it';
  const steps = (report.fixSteps || []).filter(Boolean);
  const tips = (report.preventionTips || []).filter(Boolean);
  const targets = targetsFor(report.growthStage);
  const key = stageKey(report.growthStage);
  // Outdoors nobody sets the room, so room targets would be useless advice.
  const facts = [
    known(report.harvestWindow) ? { icon: CalendarDays, label: 'Harvest in', value: report.harvestWindow! } : null,
    ...(targets && growMethod !== 'Outdoor' ? [
      { icon: Thermometer, label: 'Temperature', value: targets.temp },
      { icon: Droplets, label: 'Humidity', value: targets.humidity },
      { icon: Wind, label: 'VPD', value: targets.vpd },
    ] : []),
    ...(targets ? [{ icon: FlaskConical, label: 'Water pH', value: targets.ph, wide: true }] : []),
  ].filter(Boolean) as { icon: typeof Wind; label: string; value: string; wide?: boolean }[];
  const change = prior ? score - Math.round(prior.score) : 0;
  const addSteps = async () => {
    if (!onAddSteps || adding === 'busy' || adding === 'done') return;
    setAdding('busy');
    setAdding(await onAddSteps(steps).catch(() => false) ? 'done' : 'failed');
  };
  return <section className={`example-report plant-report ${tone}`} data-testid="plant-report" aria-label="Plant health report">
    <div className={`example-photo ${image && !broken ? "" : "is-empty"}`}>
      {image && !broken && <img src={image} alt="Your plant" onError={() => setBroken(true)} />}
      <span className="example-score" style={{ '--health-score': `${score}%` } as React.CSSProperties} aria-label={`AI health score ${score} out of 100`}><strong>{score}</strong><small>/100</small></span>
    </div>
    <div className="example-body">
      <p className="example-eyebrow"><Leaf size={15} aria-hidden="true" />{scoreWord(score)}{key ? ` · ${report.growthStage}` : ''}</p>
      <h1 className="plant-report-title">{report.diagnosis}</h1>
      <p className="plant-report-chips"><span className="plant-report-urgency">{urgency}</span><span>{Math.round(Number(report.confidence) || 0)}% sure</span></p>
      {report.evidence && <p className="example-why" data-testid="report-evidence"><strong>What we saw</strong>{report.evidence}</p>}

      {prior && <div className={`plan-compare ${change < -2 ? 'is-down' : ''}`} data-testid="plan-compare">
        <p className="plan-compare-label">SINCE YOUR LAST CHECK-IN</p>
        <p className="plan-compare-scores"><span>{Math.round(prior.score)}</span><ArrowRight size={18} aria-hidden="true" /><strong>{score}</strong><em>{change > 0 ? '+' : ''}{change}</em></p>
        <p className="plan-compare-note">{new Date(prior.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}: {prior.diagnosis || 'last report'}. Today: {report.diagnosis}.</p>
      </div>}

      {children}

      {report.topAction && <div className="plant-report-first"><p><Zap size={15} aria-hidden="true" />Do this first</p><strong>{report.topAction}</strong></div>}

      {steps.length > 0 && <>
        <h2>What to do next</h2>
        <ol className="example-steps">{steps.map((step, index) => <li key={step}><span aria-hidden="true">{index + 1}</span>{step}</li>)}</ol>
        {onAddSteps && <button type="button" className="plant-report-add" disabled={adding === 'busy' || adding === 'done'} onClick={() => void addSteps()}>
          {adding === 'done' ? <><Check size={17} aria-hidden="true" />Added to your tasks</> : <><ListPlus size={17} aria-hidden="true" />{adding === 'busy' ? 'Adding…' : 'Add these steps to my tasks'}</>}
        </button>}
        {adding === 'failed' && <p role="alert" className="plant-report-error">The steps could not be added. Please try again.</p>}
      </>}

      {report.goodSign && <div className="plant-report-note is-good"><h2><Sparkles size={16} aria-hidden="true" />{healthy ? 'What to see next' : 'How you’ll know it’s working'}</h2><p>{report.goodSign}</p></div>}
      {report.alsoCheck && <div className="plant-report-note" data-testid="report-also"><h2><Search size={16} aria-hidden="true" />{healthy ? 'Keep an eye out for' : 'It could also be'}: {report.alsoCheck.cause}</h2><p>{report.alsoCheck.how}</p></div>}

      {facts.length > 0 && <>
        <h2>{targets ? `Targets for the ${targets.name.toLowerCase()} stage` : 'What to expect'}</h2>
        <dl className="example-facts">{facts.map(({ icon: Icon, label, value, wide }) => <div key={label} className={wide ? 'is-wide' : ''}><dt><Icon size={14} aria-hidden="true" />{label}</dt><dd>{value}</dd></div>)}</dl>
      </>}
      {key && onOpenGuide && <button type="button" className="plant-report-guide" onClick={() => onOpenGuide(key)}><BookOpen size={18} aria-hidden="true" /><span>What to do in the {targets!.name.toLowerCase()} stage</span><ArrowRight size={17} aria-hidden="true" /></button>}

      {tips.length > 0 && <><h2>{healthy ? 'Keep it healthy' : 'Stop it coming back'}</h2><ul className="plant-report-tips">{tips.map(tip => <li key={tip}><Check size={16} aria-hidden="true" />{tip}</li>)}</ul></>}
      <p className="plant-report-legal">AI reads visible signs in one photo and can be wrong. Check your plant in person before you treat it.</p>
    </div>
  </section>;
}
