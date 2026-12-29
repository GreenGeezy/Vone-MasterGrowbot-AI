import { supabase } from './supabaseClient';
import { DiagnosisResult, UserProfile } from '../types';
import { CONFIG } from './config';
import { fitPhoto } from './photoSize';

// --- Types ---

export interface ExtendedDiagnosisResult extends DiagnosisResult {
  yieldEstimate?: string;
  harvestWindow?: string;
  nutrientTargets?: { ec?: string; ph?: string; };
  environmentTargets?: { vpd?: string; temp?: string; rh?: string; };
  riskScore?: number;
  preventionTips?: string[];
  /** What the AI could see in the photo, in one sentence. */
  evidence?: string;
  /** The next most likely cause and one simple check that tells the two apart. */
  alsoCheck?: { cause: string; how: string };
  /** What the grower should see on the plant if the steps are working. */
  goodSign?: string;
  /** When a new photo is worth taking. */
  recheckDays?: number;
  /** Where this plant grows, kept with the report so it reads the same in the journal. */
  growMethod?: 'Indoor' | 'Outdoor' | 'Greenhouse';
}

// --- Helpers ---

const cleanBase64 = (data: string) =>
  data.includes('base64,') ? data.split('base64,')[1] : data;

// --- Core Functions ---

/**
 * AI Plant Diagnosis (Vision + Logic)
 * Uses 'gemini-3.1-pro-preview' via Gateway
 */
export async function diagnosePlant(
  base64Image: string,
  context: {
    strain?: string;
    growMethod?: 'Indoor' | 'Outdoor' | 'Greenhouse';
    stage?: string;
    userProfile?: UserProfile;
  }
): Promise<ExtendedDiagnosisResult> {

  // Preserve the data URL: PNG/WebP bytes must not be declared as JPEG.
  const cleanImage = await fitPhoto(base64Image);
  const experienceLevel = context.userProfile?.experience || 'Novice';
  const method = context.growMethod || 'Indoor';
  const strain = context.strain || 'Unknown';

  let systemContext = `
    You are an expert AI Botanist specializing in Cannabis Cultivation.
    CONTEXT:
    - Strain: ${strain} (Tailor diagnosis to this specific genetic profile).
    - Method: ${method}.
    
    CRITICAL INSTRUCTIONS FOR METHOD:
    1. IF INDOOR: Focus on precise environment control (Lights, VPD, Nutrition).
    2. IF OUTDOOR: Do NOT provide 'vpdTarget' or 'nutrientTargets' for control. Instead, use 'environmentTargets.vpd' to output a 1-10 "Env. Risk" score (1=Safe, 10=Extreme Weather Risk). Use 'nutrientTargets.ec' to output a 1-10 "Watering Urgency" score (1=Fine, 10=Emergency Water/Drainage). Top Action must be weather/pest related.
    3. IF GREENHOUSE: Focus on "Heat Stress" & "Humidity/Mold". If healthy, output ideal VPD. If at risk (mold/wilt), output "Emergency VPD" text in the 'vpd' field to dry it out.
    
    - Grower Level: ${experienceLevel}. (Expert=Technical, Novice=Simple terms).
  `;

  // Strict JSON Prompt
  const prompt = `
    Analyze this plant image strictly and RIGOROUSLY. Accuracy matters more than confidence.

    STEP 1 — GROWTH STAGE DETERMINATION (choose exactly one based on VISIBLE evidence):
    - "Seedling": cotyledons visible or fewer than 3 sets of true leaves, no branching.
    - "Vegetative": actively producing fan leaves and nodes, NO pistils/hairs, NO bud sites forming.
    - "Early Flower": white pistils emerging at nodes, calyxes just starting to form, little to no visible trichomes, buds small and wispy.
    - "Late Flower": dense buds formed, majority of pistils still white or just starting to turn orange/brown (under 50%), trichomes present but mostly clear to milky.
    - "Harvest": clear harvest indicators present — ≥70% pistils darkened/curled in, calyxes swollen, trichomes cloudy/milky (some amber), fan leaves often yellowing (senescence).

    STEP 2 — HARVEST WINDOW (must be consistent with Step 1):
    Base the estimate on VISIBLE indicators, not generic strain timelines:
    - Pistil color: mostly white = far (6+ weeks). 30–50% darkened = mid (3–5 weeks). 50–70% darkened = close (1–3 weeks). 70%+ darkened with curl-in = NOW (0–7 days).
    - Trichome color (if visible): all clear = not ready. Mostly cloudy/milky = peak THC window. Amber appearing = harvest now for couchlock, past peak for head-high.
    - Calyx swelling + fan leaf yellowing = harvest imminent.
    Output format examples: "Harvest Now (0–7 days)", "1–2 Weeks", "3–5 Weeks", "6–8 Weeks", or "N/A" if stage is Seedling/Vegetative.
    If the image does not clearly show buds/pistils/trichomes, output "Insufficient detail — retake close-up of top cola" instead of guessing.

    STEP 3 — PRIORITY ISSUE (abiotic environmental stress):
    1. Lighting (Bleaching/Stretching)
    2. Temperature (Heat Stress/Tacoing)
    3. Humidity (Mold/Droop)
    4. Nutrient deficiency/toxicity (if visible leaf symptoms)
    If no stress is visible, diagnosis is 'Healthy' and priority is 'Optimal'.
    Tell look-alikes apart before you decide:
    - Phosphorus or potassium: potassium burns a narrow, even yellow-then-brown rim while the rest of the leaf stays clean. Phosphorus also has dark olive, grey-brown or bronze patches spreading across the leaf itself, often next to older leaves that have already dried up.
    - Magnesium or nitrogen: with nitrogen the veins fade along with the leaf. If any green is left along the veins or midrib of a yellow older leaf, it is magnesium.
    - Magnesium or iron: magnesium starts on older, lower leaves. Iron starts on the newest leaves at the growing tip.
    - Overfeeding or potassium: overfeeding burns only the very tips of otherwise dark green leaves.

    STEP 4 — CONFIDENCE: Lower your confidence score if the image is blurry, poorly lit, too far away, or shows only leaves without buds when assessing harvest.

    STEP 5 — WORDING: Write for a home grower. Each fix step is one action in one or two short sentences: what to do, how much or how often, and what to look for. Never tell the grower to buy a branded product.
    "alsoCheck": if the plant is healthy, use the most likely problem to watch for at this stage. "recheckDays": 1 or 2 when severity is high, 2 or 3 when medium, 3 to 7 when low.

    REQUIRED OUTPUT (JSON ONLY, no prose, no markdown fences):
    {
      "diagnosis": "Precise identification of the main issue (or 'Healthy')",
      "severity": "low" | "medium" | "high",
      "healthScore": 0-100,
      "healthLabel": "Struggling" | "Poor" | "Suboptimal" | "Average" | "Good" | "Great" | "Thriving",
      "growthStage": "Seedling" | "Vegetative" | "Early Flower" | "Late Flower" | "Harvest",
      "confidence": 0-100,
      "topAction": "The single most important thing to do today. One plain sentence under 20 words, starting with a verb",
      "fixSteps": ["Step 1", "Step 2", "Step 3"],
      "alsoCheck": { "cause": "The next most likely cause, 2 to 5 words", "how": "One simple check the grower can do at home that tells it apart from the diagnosis, under 25 words" },
      "goodSign": "What the grower should see on the plant if this is working, and roughly when, under 25 words",
      "recheckDays": 1-7,
      "preventionTips": ["Proactive tip 1", "Proactive tip 2"],
      "yieldEstimate": "Estimate dry weight or 'N/A' if veg",
      "harvestWindow": "Evidence-based window per Step 2 rules, or 'N/A' for veg/seedling, or 'Insufficient detail' if image lacks harvest indicators",
      "nutrientTargets": { "ec": "1.8", "ph": "6.0" },
      "environmentTargets": { "vpd": "1.2", "temp": "75F", "rh": "45%" },
      "environmentSummary": "Light Stress (Adjust Intensity) | Heat Risk (Check Venting) | High Humidity (Risk) | Optimal Climate",
      "riskScore": 0-100
    }
  `;

  // Quick retries cover a cold start or a network blip. A timed-out check is never
  // repeated: the first one may still be running, and each run is billed.
  const MAX_RETRIES = 3;
  let timedOut = false;
  let attempt = 0;
  let delay = 2000;
  let data, error;

  while (attempt < MAX_RETRIES) {
    attempt++;
    // --- STRICT USER REQUIREMENT: GEMINI 3 V3 FUNCTION ---
    // --- STRICT USER REQUIREMENT: GEMINI 3 V3 FUNCTION ---
    // One deadline per check, matching the iPhone app.
    const invokePromise = supabase.functions.invoke('gemini-v3', {
      body: {
        model: CONFIG.MODELS.DIAGNOSIS,
        mode: 'diagnosis',
        image: cleanImage,
        prompt: systemContext + prompt
      }
    });

    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => { timedOut = true; reject(new Error("The check took too long. Please try again.")); }, 110000)
    );

    try {
      const response = await Promise.race([invokePromise, timeoutPromise]) as any;
      data = response.data;
      error = response.error;
    } catch (e: any) {
      error = e;
    }

    if (!error) break; // Success!



    console.warn(`[Gemini Diagnosis] Attempt ${attempt} failed:`, error);
    // If 404/500 from V3, it implies model issue or crash.
    // But we retry just in case of network blip.

    if (timedOut || attempt === MAX_RETRIES) break;

    await new Promise(resolve => setTimeout(resolve, delay));
    delay *= 2;
  }

  if (error) {
    const errorDetails = error.message || error.details || JSON.stringify(error);
    console.error("Gemini Connection Error:", errorDetails);
    throw new Error(`AI Doctor Connection Failed: ${errorDetails}`);
  }

  try {
    const rawText = data.result || "";
    // Sanitize and Parse JSON
    const jsonString = rawText.replace(/```json|```/g, '').trim();
    const result: ExtendedDiagnosisResult = JSON.parse(jsonString);

    const { evidence, alsoCheck, goodSign, recheckDays, ...report } = result;
    const line = (value: unknown, max: number) => typeof value === 'string' ? value.trim().slice(0, max) : '';
    const cause = line(alsoCheck?.cause, 80), how = line(alsoCheck?.how, 260);
    const days = Math.round(Number(recheckDays));
    return {
      ...report,
      ...(cause && how ? { alsoCheck: { cause, how } } : {}),
      ...(line(goodSign, 260) ? { goodSign: line(goodSign, 260) } : {}),
      ...(days >= 1 && days <= 14 ? { recheckDays: days } : {}),
      ...(typeof evidence === 'string' && evidence.trim() ? { evidence: evidence.trim().slice(0, 300) } : {}),
      severity: result.severity || 'low',
      healthScore: result.healthScore ?? 80,
    };

  } catch (e) {
    console.error("AI Parsing Failed:", e);
    // Fallback logic if JSON fails
    return {
      diagnosis: "Analysis Inconclusive",
      severity: "low",
      confidence: 0,
      topAction: "Retake photo with better lighting",
      fixSteps: ["Ensure clear focus", "Check internet connection"],
      healthScore: 0,
      growthStage: "Unknown",
      healthLabel: "Struggling",
      yieldTips: [],
      qualityTips: [],
    } as ExtendedDiagnosisResult;
  }
}

/**
 * Messaging Utility
 */
export async function sendMessage(
  message: string,
  history: { role: string; content: string }[] = [],
  attachment?: { data: string; type: string; mimeType: string }
) {
  const body: any = {
    model: CONFIG.MODELS.INSIGHTS,
    mode: 'chat',
    prompt: message,
    // Filter out artificial messages and sanitize for alternation logic
    history: sanitizeHistory(history)
  };

  if (attachment) {
    body.fileData = attachment.data; // Base64 or Text
    body.mimeType = attachment.mimeType || (attachment.type === 'image' ? 'image/jpeg' : 'text/plain');
    if (body.mimeType.startsWith('image/')) {
      const fitted = await fitPhoto(`data:${body.mimeType};base64,${cleanBase64(attachment.data)}`);
      body.mimeType = fitted.slice(5, fitted.indexOf(';'));
      body.fileData = cleanBase64(fitted);
    }
  }

  // Retry Logic for Cold Starts (Edge Function Wake-up)
  const MAX_RETRIES = 5;
  let attempt = 0;
  let delay = 2000; // Start with 2s delay

  while (attempt < MAX_RETRIES) {
    attempt++;
    console.log(`[Gemini] Sending message (Attempt ${attempt}/${MAX_RETRIES})...`);

    const { data, error } = await supabase.functions.invoke('gemini-v3', { body });

    if (!error) {
      return data?.result || "I didn't catch that.";
    }

    // Capture precise error info
    // Supabase invoke error is often: { message: "...", context: Response }
    // If we have a backend generated error response, it might be in `error.message` depending on how Supabase client parses the 500 response.
    // But often for 500s, `invoke` gives a generic error.
    // Let's rely on the fact that my backend sends JSON { error: "..." }.
    // If Supabase client parses that, we might see it.

    // Check if it's a "Permanent" error (Client side issue / Invalid Model / Rate Limit)
    // If the valid session cannot be established, waiting won't help.
    const errorString = JSON.stringify(error || {});
    const isPermanent =
      errorString.includes("400") ||
      errorString.includes("404") ||
      errorString.includes("invalid") ||
      errorString.includes("not found") ||
      errorString.includes("Daily limit") || // NEW: Stop immediately if limit reached
      errorString.includes("429");

    console.warn(`[Gemini] Attempt ${attempt} failed:`, error);

    if (isPermanent) {
      console.error("Permanent error detected. Stopping retries.");
      return `Error: ${error.message || "Request Failed"}.`;
    }

    if (attempt === MAX_RETRIES) {
      console.error("All retries failed.");
      return `Connection failed after ${MAX_RETRIES} attempts. Server said: ${error.message || "Network Error"}`;
    }

    await new Promise(resolve => setTimeout(resolve, delay));
    delay *= 2;
  }

  return "I'm having trouble connecting to the network right now.";
}

/**
 * Ensures history alternates User -> Model -> User -> Model
 */
function sanitizeHistory(history: { role: string; content: string }[]): { role: string; content: string }[] {
  if (!history || history.length === 0) return [];

  const sanitized: { role: string; content: string }[] = [];

  // 1. Filter out artificial/system messages first
  const cleanRaw = history.filter(h =>
    !h.content.includes("Welcome, Grower!") &&
    !h.content.includes("Could not start chat") &&
    !h.content.includes("Connection error") &&
    !h.content.includes("Daily limit") // Filter limit messages too
  );

  // 2. Enforce: First Message MUST be User
  // Skip ANY messages at the start until we find a 'user' message
  let startIndex = 0;
  while (startIndex < cleanRaw.length && cleanRaw[startIndex].role !== 'user') {
    startIndex++;
  }

  // If no user messages found, return empty history (start fresh)
  if (startIndex >= cleanRaw.length) {
    return [];
  }

  const validStarts = cleanRaw.slice(startIndex);

  // 3. Enforce Alternation (User -> Model -> User)
  for (let i = 0; i < validStarts.length; i++) {
    const msg = validStarts[i];
    const role = msg.role === 'assistant' ? 'model' : 'user';

    // Logic: Look ahead.
    const nextMsg = validStarts[i + 1];
    const nextRole = nextMsg ? (nextMsg.role === 'assistant' ? 'model' : 'user') : null;

    if (role === 'user' && nextRole === 'user') {
      // Skip this message (it's a dangling user message from a failed previous turn)
      continue;
    }

    // Also, if this is the LAST message, it MUST be 'model' (because new prompt is 'user')
    if (i === validStarts.length - 1 && role === 'user') {
      continue;
    }

    sanitized.push(msg);
  }

  return sanitized;
}

/**
 * Daily Insight (Home Screen)
 * Restored function required by Home.tsx
 */
export async function getDailyInsight(userProfile?: UserProfile): Promise<string> {
  const experience = userProfile?.experience || 'General';
  const prompt = `Generate a single, short (under 15 words), motivating cannabis cultivation tip for a ${experience} grower. No hashtags.`;

  try {
    const response = await supabase.functions.invoke('gemini-v3', {
      body: { model: CONFIG.MODELS.INSIGHTS, mode: 'insight', prompt }
    });
    if (response.error) throw response.error;
    return (response.data?.result || '').replace(/"/g, '').trim() || "Check your pH and temperature daily for best results!";
  } catch (e) {
    console.warn('[DailyInsight] v3 call failed, using fallback:', e);
    return "Check your pH and temperature daily for best results!";
  }
}

/**
 * Grow Log Analysis (Journal)
 * Restored function required by Journal.tsx
 */
export async function analyzeGrowLog(notes: string, tags: string[] = []): Promise<string> {
  const prompt = `Analyze this grow journal note: "${notes}". Tags: ${tags.join(', ')}. Provide a 1-sentence observation on plant health.`;
  try {
    const response = await supabase.functions.invoke('gemini-v3', {
      body: { model: CONFIG.MODELS.INSIGHTS, mode: 'insight', prompt }
    });
    if (response.error) throw response.error;
    return (response.data?.result || '').trim() || 'Log saved. No specific observations detected.';
  } catch (e) {
    console.warn('[GrowLog] v3 call failed, using fallback:', e);
    return 'Log saved. No specific observations detected.';
  }
}

/**
 * Strain Intelligence (New Feature)
 * Analyzes a strain name (and optional desc) to give growing tips.
 */
export async function getStrainInsights(strainName: string, description?: string): Promise<string> {
  const prompt = `
    Analyze the cannabis strain "${strainName}" ${description ? `(User Notes: ${description})` : ''}.
    Provide a concise Grow Guide in this exact format:
    
    🧬 LINEAGE: [Indica/Sativa/Hybrid] - [Famous Parents if known]
    🏠 BEST ENVIRONMENT: [Indoor/Outdoor] because [Reason]
    ⚡ DIFFICULTY: [Easy/Moderate/Hard]
    🚀 PRO TIP: [One specific yield-maximizing technique]
    
    Keep it under 100 words total. Use emojis.
  `;

  // Use the Insights model (Flash)
  try {
    // --- STRICT USER REQUIREMENT: GEMINI 3 V3 FUNCTION ---
    // Custom 60s Timeout
    const invokePromise = supabase.functions.invoke('gemini-v3', {
      body: {
        model: CONFIG.MODELS.INSIGHTS,
        mode: 'insight',
        prompt: prompt
      }
    });

    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error("Strain Insight Request Timed Out (60s)")), 60000)
    );

    const response = await Promise.race([invokePromise, timeoutPromise]) as any;

    if (response.error) throw response.error;
    return response.data?.result || "Could not retrieve strain data.";
  } catch (e: any) {
    console.error("Strain Insight Error:", e);
    const errorMsg = e.message || JSON.stringify(e);
    return `Error: ${errorMsg}`;
  }
}

/**
 * Wake Up Backend (Cold Start Fix)
 * Pings the Edge Function on app launch to pre-warm the instance.
 */
let lastWakeUp = 0;
export async function wakeUpBackend() {
  // A sleeping server adds about three seconds. It stays awake for a minute or two, so one ping per minute is enough.
  if (Date.now() - lastWakeUp < 60000) return;
  lastWakeUp = Date.now();
  // This mode answers at once. It uses no AI and does not count toward anyone's limit.
  try { await supabase.functions.invoke('gemini-v3', { body: { mode: 'wakeup' } }); } catch { lastWakeUp = 0; }
}
