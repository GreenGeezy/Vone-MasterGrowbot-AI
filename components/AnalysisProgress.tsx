import React, { useEffect, useState } from 'react';

const STAGES = [
  { at: 0, text: 'Sending your photo…' },
  { at: 2000, text: 'Looking at leaf color and shape…' },
  { at: 4500, text: 'Working out the most likely cause…' },
  { at: 7500, text: 'Writing your next steps…' },
  { at: 20000, text: 'Still working. A slow connection takes a little longer.' },
];

/** Says what is happening. The bar slows down near the end and never claims to be finished. */
export default function AnalysisProgress({ dark = false }: { dark?: boolean }) {
  const [stage, setStage] = useState(0);
  useEffect(() => {
    const timers = STAGES.slice(1).map(({ at }, index) => setTimeout(() => setStage(index + 1), at));
    return () => timers.forEach(clearTimeout);
  }, []);
  return <div className={`analysis-progress ${dark ? 'is-dark' : ''}`}>
    <p role="status">{STAGES[stage].text}</p>
    <div className="analysis-progress-track" aria-hidden="true"><span /></div>
  </div>;
}
