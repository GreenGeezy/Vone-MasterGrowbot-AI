import React, { useState } from 'react';
import { Bell, BellRing } from 'lucide-react';
import { pendingRecheck, remindRecheck, remindersAvailable } from '../services/recheckReminder';

const when = (at: Date) => {
  const days = Math.round((new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime() - new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()).getTime()) / 86400000);
  const time = at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return days === 1 ? `tomorrow at ${time}` : `${at.toLocaleDateString(undefined, { weekday: 'long' })} at ${time}`;
};

/** The phone's permission question appears only after the grower taps the button. */
export default function RecheckCard({ plantName, days = 1, note }: { plantName: string; days?: number; note: string }) {
  const [at, setAt] = useState<Date | null>(null);
  const [state, setState] = useState<'idle' | 'busy' | 'off'>('idle');
  const [waiting] = useState(() => pendingRecheck());
  if (!remindersAvailable()) return null;
  const set = async () => {
    if (state === 'busy') return;
    setState('busy');
    const done = await remindRecheck(plantName, days).catch(() => null);
    setAt(done); setState(done ? 'idle' : 'off');
  };
  const shown = at || waiting;
  return <div className="recheck-card" data-testid="recheck-card">
    <div><p className="recheck-title">{days === 1 ? 'See what changed tomorrow.' : `See what changed in ${days} days.`}</p><p>{note}</p></div>
    {shown
      ? <p className="recheck-set" role="status"><BellRing size={17} aria-hidden="true" />Reminder set for {when(shown)}.</p>
      : <button type="button" disabled={state === 'busy'} onClick={() => void set()}><Bell size={17} aria-hidden="true" />{days === 1 ? 'Remind Me Tomorrow' : `Remind Me in ${days} Days`}</button>}
    {state === 'off' && <p role="status" className="recheck-off">Notifications are off for this app. You can turn them on in your phone’s Settings.</p>}
  </div>;
}
