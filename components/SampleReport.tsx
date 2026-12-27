import React, { useEffect, useState } from 'react';
import { CalendarDays, Droplets, Leaf, Thermometer, Wind } from 'lucide-react';
import sample from '../data/sampleReport.json';

const FACTS = [
  { icon: CalendarDays, label: 'Harvest in', value: sample.harvestWindow.toLowerCase() },
  { icon: Droplets, label: 'Humidity', value: sample.environmentTargets.rh.replace('-', '–') },
  { icon: Thermometer, label: 'Temperature', value: sample.environmentTargets.temp.replace('-', '–') },
  { icon: Wind, label: 'VPD', value: sample.environmentTargets.vpd.replace(' - ', '–') },
];

/** The complete example report. Every fact comes from data/sampleReport.json. */
export default function SampleReport() {
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    setPlaying(true);
    const done = setTimeout(() => setPlaying(false), 2800);
    return () => clearTimeout(done);
  }, []);
  return <section className={`example-report ${playing ? 'sample-playing' : ''}`} aria-label="Example plant health report">
    <div className="example-photo">
      <img src="/images/V5MasterGrowbotExamplePlant.jpg" alt="Flowering cannabis plant with yellowing fan leaves" />
      <span className="report-example-label">Example</span>
      {playing && <div className="sample-scan" aria-hidden="true" />}
      <span className="example-score" style={{ '--health-score': `${sample.healthScore}%` } as React.CSSProperties} aria-label={`AI health score ${sample.healthScore} out of 100`}><strong>{sample.healthScore}</strong><small>/100</small></span>
    </div>
    <div className="example-body">
      <p className="example-eyebrow"><Leaf size={15} aria-hidden="true" />{sample.healthLabel} · {sample.growthStage}</p>
      <h2>{sample.plain.title}</h2>
      <p className="example-why">{sample.plain.why}</p>
      <h3>What to do next</h3>
      <ol className="example-steps">{sample.plain.steps.map((step, index) => <li key={step}><span aria-hidden="true">{index + 1}</span>{step}</li>)}</ol>
      <dl className="example-facts">{FACTS.map(({ icon: Icon, label, value }) => <div key={label}><dt><Icon size={14} aria-hidden="true" />{label}</dt><dd>{value}</dd></div>)}</dl>
    </div>
  </section>;
}
