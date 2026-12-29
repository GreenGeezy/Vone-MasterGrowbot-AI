import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, ChevronDown, Eye, ScanLine } from 'lucide-react';
import { GROW_GUIDE, type GuideStage } from '../data/growGuide';

const OPENED_KEY = 'mg_guide_stage_v1';
type Props = { initialStage?: GuideStage['id'] | null; currentStage?: GuideStage['id'] | null; onBack: () => void; onCheckPhoto?: () => void };

/** Seed to harvest in eight short stages. The grower's own stage opens first when a report has named it. */
export default function GrowGuide({ initialStage, currentStage, onBack, onCheckPhoto }: Props) {
  const [open, setOpen] = useState<string>(() => {
    if (initialStage || currentStage) return (initialStage || currentStage)!;
    try { const last = localStorage.getItem(OPENED_KEY); if (GROW_GUIDE.some(stage => stage.id === last)) return last!; } catch { /* Start at the beginning. */ }
    return GROW_GUIDE[0].id;
  });
  const list = useRef<HTMLDivElement>(null);
  const show = (id: string) => {
    const nextOpen = open === id ? '' : id;
    setOpen(nextOpen);
    if (nextOpen) {
      try { localStorage.setItem(OPENED_KEY, nextOpen); } catch { /* Not remembered. */ }
      requestAnimationFrame(() => list.current?.querySelector(`[data-stage="${nextOpen}"]`)?.scrollIntoView({ block: 'start' }));
    }
  };
  useEffect(() => { if (initialStage || currentStage) list.current?.querySelector(`[data-stage="${open}"]`)?.scrollIntoView({ block: 'start' }); }, []);
  return <div className="grow-guide" data-testid="grow-guide">
    <div className="grow-guide-top"><button type="button" data-back className="grow-guide-back" onClick={onBack}>Back</button></div>
    <h1>Seed to harvest.</h1>
    <p className="grow-guide-intro">What to do, what to watch for, and when to move on. One stage at a time.</p>
    <div ref={list}>
      {GROW_GUIDE.map((stage, index) => {
        const isOpen = open === stage.id;
        return <section key={stage.id} data-stage={stage.id} className={`guide-stage ${isOpen ? 'is-open' : ''}`}>
          <h2><button type="button" aria-expanded={isOpen} onClick={() => show(stage.id)}>
            <span className="guide-number" aria-hidden="true">{index + 1}</span>
            <span className="guide-name">{stage.name}{currentStage === stage.id && <em>Your plant</em>}<small>{stage.length}</small></span>
            <ChevronDown size={20} aria-hidden="true" />
          </button></h2>
          {isOpen && <div className="guide-body">
            <p className="guide-goal">{stage.goal}</p>
            <dl>{stage.facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
            <h3>What to do</h3>
            <ol>{stage.steps.map((step, i) => <li key={step}><span aria-hidden="true">{i + 1}</span>{step}</li>)}</ol>
            <h3>Watch for</h3>
            <ul>{stage.watch.map(item => <li key={item}><Eye size={16} aria-hidden="true" />{item}</li>)}</ul>
            <p className="guide-next"><Check size={17} aria-hidden="true" /><span><strong>Move on when</strong>{stage.next}</span></p>
            {onCheckPhoto && !['setup', 'seed', 'dry-cure'].includes(stage.id) && <button type="button" className="guide-check" onClick={onCheckPhoto}><ScanLine size={18} aria-hidden="true" />Check my plant now<ArrowRight size={17} aria-hidden="true" /></button>}
          </div>}
        </section>;
      })}
    </div>
    <p className="guide-legal">For adults growing where it is legal. Every strain and room is different, so use these ranges as a starting point.</p>
  </div>;
}
