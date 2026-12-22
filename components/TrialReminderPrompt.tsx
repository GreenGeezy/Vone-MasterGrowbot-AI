import React, { useEffect, useState } from 'react';
import { BellRing } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { activeTrial, noteReminderAsked, reminderAsked, trialReminderAt, turnOnReminders, type TrialInfo } from '../services/trialReminder';
import { recordEvent } from '../services/premiumLibrary';

/** Asked once, after a trial is confirmed. Declining keeps everything else the same. */
export default function TrialReminderPrompt({ preview }: { preview?: TrialInfo }) {
  const [trial, setTrial] = useState<TrialInfo | null>(preview || null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (preview || !Capacitor.isNativePlatform() || reminderAsked()) return;
    let live = true;
    void import('@revenuecat/purchases-capacitor').then(({ Purchases }) => Purchases.getCustomerInfo())
      .then(({ customerInfo }) => { const found = activeTrial(customerInfo); if (live && trialReminderAt(found)) setTrial(found); })
      .catch(() => { /* No verified trial, no question. */ });
    return () => { live = false; };
  }, [preview]);
  if (!trial) return null;
  const close = () => { noteReminderAsked(); setTrial(null); };
  const accept = async () => {
    setBusy(true);
    let on = false;
    try { on = preview ? true : await turnOnReminders(trial); } catch { /* The trial is unaffected. */ }
    recordEvent('checklist_step', 'home', { step: on ? 'reminder_on' : 'reminder_off' });
    setBusy(false); close();
  };
  const day = new Date(trial.endsAt).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
  return <div className="reminder-scrim" role="dialog" aria-modal="true" aria-labelledby="reminder-title" data-testid="trial-reminder"><div className="reminder-sheet">
    <span className="reminder-icon"><BellRing size={26} aria-hidden="true" /></span>
    <h2 id="reminder-title">Want a heads-up before your trial ends?</h2>
    <p>Your free trial ends {day}. We can remind you while there’s still time to cancel, and tomorrow when it’s time to re-check your plant.</p>
    <button type="button" className="journey-primary" disabled={busy} onClick={accept}>Remind me</button>
    <button type="button" className="journey-text-button" disabled={busy} onClick={() => { recordEvent('checklist_step', 'home', { step: 'reminder_declined' }); close(); }}>No thanks</button>
  </div></div>;
}
