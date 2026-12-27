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
    Analyze this plant image strictly.
    Analyze the image for abiotic environmental stress. Determine the PRIORITY issue among:
    1. Lighting (Bleaching/Stretching)
    2. Temperature (Heat Stress/Tacoing)
    3. Humidity (Mold/Droop)
    If no stress is visible, the priority is 'Optimal'.

    REQUIRED OUTPUT (JSON ONLY):
    {
      "diagnosis": "Precise identification of the main issue (or 'Healthy')",
      "severity": "low" | "medium" | "high",
      "healthScore": 0-100,
      "healthLabel": "Struggling" | "Poor" | "Suboptimal" | "Average" | "Good" | "Great" | "Thriving",
      "growthStage": "Seedling" | "Vegetative" | "Early Flower" | "Late Flower" | "Harvest",
      "confidence": 0-100,
      "topAction": "The single most important immediate action",
      "fixSteps": ["Step 1", "Step 2", "Step 3"],
      "preventionTips": ["Proactive tip 1", "Proactive tip 2"],
      "yieldEstimate": "Estimate dry weight or 'N/A' if veg",
      "harvestWindow": "Predicted time to harvest (e.g. '3-4 Weeks') or 'N/A'",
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

    const { evidence, ...report } = result;
    return {
      ...report,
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
