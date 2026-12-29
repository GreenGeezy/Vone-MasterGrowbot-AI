import { persistedTaskId, taskRequest } from './taskRequest';

import { supabase, ensureProfileExists } from './supabaseClient';
import { GrowTask, Plant, Strain } from '../types';
import { STRAIN_LIBRARY } from '../data/library';
import { STARTER_PLANT } from './starterPlant';
import { formatStrainValue } from '../utils/strainSearch';
import { fitPhoto } from './photoSize';

// --- Local Storage Helpers ---

const STORAGE_KEYS = {
  CHAT_SESSIONS: 'mg_local_chat_sessions',
  CHAT_MESSAGES: 'mg_local_chat_messages',
  TASKS: 'mg_local_tasks',
  JOURNAL: 'mg_local_journal',
  TICKETS: 'mg_local_tickets',
  FEEDBACK: 'mg_local_feedback',
  CUSTOM_STRAINS: 'mg_custom_strains',
  PLANTS: 'mg_local_plants'
};

const getLocal = (key: string) => {
  try { return JSON.parse(localStorage.getItem(key) || '[]'); } catch { return []; }
};

const setLocal = (key: string, data: any) => {
  localStorage.setItem(key, JSON.stringify(data));
};

/**
 * Helper to convert Base64 string to Blob for upload.
 */
const base64ToBlob = (base64: string, contentType: string = 'image/jpeg'): Blob => {
  const base64Data = base64.includes(',') ? base64.split(',')[1] : base64;
  const byteCharacters = atob(base64Data);
  const byteArrays = [];

  for (let offset = 0; offset < byteCharacters.length; offset += 512) {
    const slice = byteCharacters.slice(offset, offset + 512);
    const byteNumbers = new Array(slice.length);
    for (let i = 0; i < slice.length; i++) {
      byteNumbers[i] = slice.charCodeAt(i);
    }
    const byteArray = new Uint8Array(byteNumbers);
    byteArrays.push(byteArray);
  }

  return new Blob(byteArrays, { type: contentType });
};

/**
 * Uploads an image to Supabase Storage 'user_uploads' bucket.
 * For anonymous users, this returns null (local images handled via base64 in UI).
 */
export const uploadImage = async (base64: string, path: string): Promise<string | null> => {
  if (!supabase) return null;
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return null; // Should not trigger now due to anon auth

    if (base64.startsWith('data:')) base64 = await fitPhoto(base64);
    const contentType = base64.startsWith('data:')
      ? /^data:(image\/(?:jpeg|png|webp|gif|heic|heif));base64,/i.exec(base64)?.[1]?.toLowerCase()
      : 'image/jpeg'; // Legacy camera callers pass bare JPEG base64.
    if (!contentType) throw new Error('Unsupported image format');
    const blob = base64ToBlob(base64, contentType);
    const { error: uploadError } = await supabase.storage
      .from('user_uploads')
      .upload(path, blob, { contentType, upsert: false });

    if (uploadError) throw uploadError;

    const { data: { publicUrl } } = supabase.storage.from('user_uploads').getPublicUrl(path);
    return publicUrl;
  } catch (error) {
    console.error('Error uploading image:', error);
    return null;
  }
};

const defaultPlantImage = 'https://images.unsplash.com/photo-1603796846097-b36976ea2851';

const normalizeEntryType = (type?: string) => {
  if (type === 'Health Check' || type === 'diagnosis') return 'diagnosis';
  if (type === 'chat') return 'chat';
  return 'note';
};

const mapJournalRow = (row: any) => ({
  id: row.id,
  createdAt: row.created_at,
  date: row.created_at ? new Date(row.created_at).toLocaleDateString() : new Date().toLocaleDateString(),
  type: row.entry_type === 'diagnosis' ? 'Health Check' : row.entry_type || 'note',
  title: row.entry_type === 'diagnosis' ? 'Health Check' : 'Note',
  notes: row.content,
  imageUri: row.media_url,
  image: row.media_url,
  tags: row.tags || [],
  aiAnalysis: typeof row.ai_analysis === 'string' ? { summary: row.ai_analysis } : row.ai_analysis || undefined,
  shareSummary: row.ai_analysis?.shareSummary,
  diagnosisData: row.ai_analysis?.diagnosisData,
});

const mapTaskRow = (row: any): GrowTask => ({
  id: String(row.id),
  plantId: row.plant_id || undefined,
  title: row.title,
  isCompleted: Boolean(row.is_completed),
  completed: Boolean(row.is_completed),
  dueDate: row.due_date,
  source: row.source || 'user',
  createdAt: row.created_at,
  type: row.type || 'other',
  recurrence: row.recurrence || undefined,
  notes: row.notes || undefined,
});

const mapPlantRow = (row: any, journal: any[], tasks: GrowTask[], streak: number): Plant => {
  const strainDetails = row.strain_details || STRAIN_LIBRARY.find(s => s.name === row.strain);
  return {
    id: row.id,
    name: row.name || `My ${row.strain || 'Plant'}`,
    strain: row.strain || 'Generic',
    strainDetails,
    stage: row.stage || 'Seedling',
    healthScore: row.health_score ?? 100,
    daysInStage: row.days_in_stage ?? 1,
    imageUri: row.image_url || defaultPlantImage,
    totalDays: row.total_days ?? 1,
    journal,
    tasks,
    streak,
    weeklySummaries: [],
  };
};

export const ensureDefaultGrow = async (): Promise<string | null> => {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.user?.id) return null;
  const profile = await ensureProfileExists();
  if (profile.error) return null;

  const { data: existing, error: existingError } = await supabase
    .from('grows')
    .select('id')
    .eq('user_id', session.user.id)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();

  if (existingError) {
    console.warn('ensureDefaultGrow lookup failed:', existingError);
    return null;
  }
  if (existing?.id) return existing.id;

  const { data, error } = await supabase
    .from('grows')
    .insert({ user_id: session.user.id, name: 'My Grow', status: 'active' })
    .select('id')
    .maybeSingle();

  if (error) {
    console.warn('ensureDefaultGrow insert failed:', error);
    return null;
  }
  return data?.id || null;
};

export const createPlantRecord = async (strain: any): Promise<Plant | null> => {
  const { data: { session } } = await supabase.auth.getSession();
  const localPlant: Plant = {
    id: `local_plant_${Date.now()}`,
    name: `My ${strain.name || 'Plant'}`,
    strain: strain.strain || strain.name || 'Generic',
    strainDetails: strain,
    stage: 'Seedling',
    healthScore: 100,
    daysInStage: 1,
    imageUri: strain.image || strain.imageUri || defaultPlantImage,
    totalDays: 1,
    journal: [],
    tasks: [],
    streak: 0,
    weeklySummaries: [],
  };

  if (!session?.user?.id) {
    const plants = getLocal(STORAGE_KEYS.PLANTS);
    plants.push(localPlant);
    setLocal(STORAGE_KEYS.PLANTS, plants);
    return localPlant;
  }

  const growId = await ensureDefaultGrow();
  if (!growId) {
    const plants = getLocal(STORAGE_KEYS.PLANTS);
    plants.push(localPlant);
    setLocal(STORAGE_KEYS.PLANTS, plants);
    return localPlant;
  }
  let storedImage = localPlant.imageUri;
  if (typeof storedImage === 'string' && /^data:image\//i.test(storedImage)) {
    const extension = /^data:image\/(png|webp);/i.exec(storedImage)?.[1]?.toLowerCase() || 'jpg';
    storedImage = await uploadImage(storedImage, `${session.user.id}/plants/${Date.now()}-${crypto.randomUUID()}.${extension}`) || '';
    if (!storedImage) throw new Error('Plant photo upload failed. Your custom strain is still available; retry when connected.');
  }
  const savedStrain = { ...strain, imageUri: storedImage, image: storedImage };
  const { data, error } = await supabase
    .from('plants')
    .insert({
      user_id: session.user.id,
      grow_id: growId,
      name: localPlant.name,
      strain: localPlant.strain,
      strain_details: savedStrain,
      stage: localPlant.stage,
      image_url: storedImage,
      health_score: localPlant.healthScore,
      days_in_stage: localPlant.daysInStage,
      total_days: localPlant.totalDays,
    })
    .select()
    .maybeSingle();

  if (error || !data) {
    console.warn('createPlantRecord failed, keeping local plant:', error);
    return localPlant;
  }

  return mapPlantRow(data, [], [], 0);
};

/** Someone who has not started growing chooses their first plant, so no starter plant is made for them. */
export const loadGrowData = async (streak: number, withStarterPlant = true): Promise<Plant[]> => {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.user?.id) {
    const localPlants = getLocal(STORAGE_KEYS.PLANTS);
    return localPlants.length ? localPlants : [];
  }

  let { data: plantRows, error: plantError } = await supabase
    .from('plants')
    .select('*')
    .eq('user_id', session.user.id)
    .order('created_at', { ascending: true });

  if (plantError) {
    console.warn('loadGrowData plants failed:', plantError);
    throw plantError; // Keep the current UI/cache; a failed read is not an empty journal.
  }

  if ((!plantRows || plantRows.length === 0) && withStarterPlant) {
    const created = await createPlantRecord(STARTER_PLANT);
    plantRows = created && !created.id.startsWith('local_') ? [{
      id: created.id,
      name: created.name,
      strain: created.strain,
      strain_details: created.strainDetails,
      stage: created.stage,
      image_url: created.imageUri,
      health_score: created.healthScore,
      days_in_stage: created.daysInStage,
      total_days: created.totalDays,
    }] : [];
    if (created?.id.startsWith('local_')) return [created];
  }

  const [{ data: journalRows, error: journalError }, { data: taskRows, error: taskError }] = await Promise.all([
    supabase.from('journal_logs').select('*').eq('user_id', session.user.id).order('created_at', { ascending: false }),
    supabase.from('tasks').select('*').eq('user_id', session.user.id).order('created_at', { ascending: false }),
  ]);
  if (journalError || taskError) throw journalError || taskError;

  return (plantRows || []).map((plant: any) => {
    const plantJournal = (journalRows || []).filter((row: any) => row.plant_id === plant.id).map(mapJournalRow);
    const plantTasks = (taskRows || []).filter((row: any) => row.plant_id === plant.id).map(mapTaskRow);
    return mapPlantRow(plant, plantJournal, plantTasks, streak);
  });
};

/**
 * Saves a new entry to the journal_logs table (or Local Storage).
 */
export const saveJournalEntry = async (entry: {
  draft_id?: string;
  plant_id: string;
  entry_type: 'text' | 'photo' | 'draw' | 'diagnosis' | 'chat';
  content: string;
  media_url?: string;
  tags: string[];
  ai_analysis?: any;
}) => {
  const { data: { session } } = await supabase.auth.getSession();

  const newEntry = {
    id: `local_${Date.now()}`,
    user_id: session?.user.id || 'anon',
    plant_id: entry.plant_id && !entry.plant_id.startsWith('local_') ? entry.plant_id : null,
    entry_type: entry.entry_type,
    content: entry.content,
    media_url: entry.media_url,
    tags: entry.tags,
    ai_analysis: entry.ai_analysis,
    created_at: new Date().toISOString()
  };

  if (!session) {
    if(entry.draft_id) throw new Error('Reconnect before saving a note with files. Your draft is still available.');
    const entries = getLocal(STORAGE_KEYS.JOURNAL);
    entries.push(newEntry);
    setLocal(STORAGE_KEYS.JOURNAL, entries);
    return newEntry;
  }

  const { data, error } = await supabase
    .from('journal_logs')
    .insert({ ...newEntry, id: entry.draft_id || undefined })
    .select()
    .maybeSingle();

  if (error?.code === '23505' && entry.draft_id) {
    const prior = await supabase.from('journal_logs').select('*').eq('id',entry.draft_id).eq('user_id',session.user.id).single();
    if (prior.error) throw prior.error;
    return prior.data;
  }
  if (error) throw error;
  return data;
};

export const saveAppJournalEntry = async (plantId: string | undefined, entry: any) => {
  const imageData = entry.image || entry.imageUri;
  let mediaUrl = imageData;
  const { data: { session } } = await supabase.auth.getSession();

  if (session?.user?.id && imageData?.startsWith?.('data:image')) {
    const path = `${session.user.id}/journal/${crypto.randomUUID()}`;
    mediaUrl = await uploadImage(imageData, path);
    if (!mediaUrl) throw new Error('Photo upload failed. Your entry has not been saved. Please retry.');
  }

  const analysisMetadata = typeof entry.aiAnalysis === 'string' ? { summary: entry.aiAnalysis } : entry.aiAnalysis || {};
  const reportMetadata = { ...analysisMetadata, ...(entry.diagnosisData ? { diagnosisData: entry.diagnosisData } : {}), ...(entry.shareSummary ? { shareSummary: entry.shareSummary } : {}) };
  const saved = await saveJournalEntry({
    draft_id: entry.draftId,
    plant_id: plantId || entry.plant_id || entry.plantId || '',
    entry_type: normalizeEntryType(entry.type) as any,
    content: entry.notes || entry.content || '',
    media_url: mediaUrl || undefined,
    tags: entry.tags || [],
    ai_analysis: Object.keys(reportMetadata).length ? reportMetadata : undefined,
  });

  return mapJournalRow(saved || {
    id: `local_${Date.now()}`,
    created_at: new Date().toISOString(),
    entry_type: normalizeEntryType(entry.type),
    content: entry.notes || entry.content || '',
    media_url: mediaUrl,
    tags: entry.tags || [],
    ai_analysis: Object.keys(reportMetadata).length ? reportMetadata : undefined,
  });
};

export const saveDiagnosisReport = async (plantId: string | undefined, entry: any, savedImageUrl?: string) => {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.user?.id || !entry?.diagnosisData) return null;

  // The journal upload is the single durable copy of a photo. Older records
  // may still contain data URLs, but never add another embedded copy here.
  const imageUrl = savedImageUrl || entry.imageUri || entry.image;
  if (typeof imageUrl === 'string' && imageUrl.startsWith('data:')) {
    console.warn('Skipping diagnosis record until its photo has a stored URL');
    return false;
  }

  const { error } = await supabase.from('diagnosis_reports').insert({
    user_id: session.user.id,
    plant_id: plantId && !plantId.startsWith('local_') ? plantId : null,
    image_url: imageUrl || null,
    diagnosis_json: entry.diagnosisData,
    confidence_score: entry.diagnosisData.confidence ?? null,
  });

  if (error) console.warn('saveDiagnosisReport failed:', error);
  return !error;
};

// --- Task Management System ---

export const getPendingTasksForToday = async (): Promise<GrowTask[] | null> => {
  // FIX (Step 2): Always read the freshest session. If anon sign-in has not
  // yet resolved, bail out quietly rather than sending a request without a
  // user_id filter (which would 400 or leak rows under permissive RLS).
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.user?.id) return [];
  const { data, error } = await taskRequest(signal => supabase
    .from('tasks').select('*').eq('user_id', session.user.id)
    .order('due_date', { ascending: true }).abortSignal(signal));
  if (error) throw error;
  return (data || []).map(mapTaskRow);
};

export const addNewTask = async (task: Omit<GrowTask, 'id' | 'completed' | 'isCompleted' | 'createdAt'>): Promise<GrowTask | null> => {
  // FIX (Step 3): Without a session.user.id, Postgres rejects the NOT NULL
  // user_id constraint with a 400. Guard first — callers already handle null.
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.user?.id) {
    console.warn('addNewTask: no authenticated session, skipping DB insert');
    return null;
  }

  // FIX (Step 3): Normalize due_date to a YYYY-MM-DD string. Postgres `date`
  // columns reject ISO datetimes with 'T' in them under strict configurations.
  const normalizedDueDate = typeof task.dueDate === 'string' && task.dueDate.includes('T')
    ? task.dueDate.split('T')[0]
    : task.dueDate;

  const newTaskObj = {
    user_id: session.user.id,
    plant_id: task.plantId ?? null,
    title: task.title,
    is_completed: false,
    due_date: normalizedDueDate,
    source: task.source,
    type: task.type || 'other',
    recurrence: task.recurrence || null,
    notes: task.notes || null,
    created_at: new Date().toISOString()
  };

  const { data, error } = await supabase
    .from('tasks')
    .insert(newTaskObj)
    .select()
    .maybeSingle();

  if (error || !data) {
    if (error) console.error('addNewTask insert error:', error);
    return null;
  }

  return mapTaskRow(data);
};

export const toggleTaskCompletion = async (taskId: string, isCompleted: boolean): Promise<boolean> => {
  const id = persistedTaskId(taskId);
  if (!id) return false;
  const { data, error } = await taskRequest(signal => supabase.from('tasks')
    .update({ is_completed: Boolean(isCompleted) }).eq('id', id).select('id').abortSignal(signal));
  if (error) throw error;
  return Boolean(data?.length);
};

export const updateTaskProperties = async (taskId: string, updates: any): Promise<boolean> => {
  const id = persistedTaskId(taskId);
  if (!id) return false;
  const payload: any = { title: updates.title, notes: updates.notes || null, recurrence: updates.recurrence === 'once' ? null : updates.recurrence || null };
  if (updates.dueDate) payload.due_date = updates.dueDate;
  const { data, error } = await taskRequest(signal => supabase.from('tasks').update(payload).eq('id', id).select('id').abortSignal(signal));
  if (error) throw error;
  return Boolean(data?.length);
};

export const deleteTask = async (taskId: string): Promise<boolean> => {
  const id = persistedTaskId(taskId);
  if (!id) return false;
  const { data, error } = await taskRequest(signal => supabase.from('tasks').delete().eq('id', id).select('id').abortSignal(signal));
  if (error) throw error;
  return Boolean(data?.length);
};

export const deleteJournalEntry = async (entryId: string): Promise<boolean> => {
  const id = String(entryId);
  if (id.startsWith('local_')) {
    const entries = getLocal(STORAGE_KEYS.JOURNAL);
    setLocal(STORAGE_KEYS.JOURNAL, entries.filter((entry: any) => String(entry.id) !== id));
    return true;
  }
  const { data, error } = await taskRequest(signal => supabase.from('journal_logs').delete().eq('id', id).select('id').abortSignal(signal));
  if (error) throw error;
  return Boolean(data?.length);
};

export const deletePlant = async (plantId: string): Promise<boolean> => {
  // A Plant deletion conceptually would delete its tasks and logs too in a real relational setup.
  // Given the current mixed local/cloud structure, we provide the hook for the DB, but App.tsx handles the cascading local state.
  if (plantId.startsWith('local_') || plantId.length < 5) {
    // Local IDs or numeric indices like '1' used temporarily
    return true;
  }

  try {
    const { error } = await supabase.from('plants').delete().eq('id', plantId);
    if (error) return false;
  } catch (e) {
    console.warn("Plant deletion network error:", e); return false;
  }
  return true; // We always return true here to ensure UI clears it regardless of cloud sync status for this specific MVP architecture.
};

// --- Support & Feedback ---

export const createSupportTicket = async (ticket: { name: string, email: string, issue: string, message: string }) => {
  const { data: { session } } = await supabase.auth.getSession();

  // Submit to DB if possible (RLS might allow anon insert, check policy)
  // If strict RLS, we fallback to just returning success since Email is the primary channel.
  try {
  const { data, error } = await supabase
    .from('support_tickets')
    .insert({
      user_id: session?.user.id || null,
      name: ticket.name,
      email: ticket.email,
      issue: ticket.issue,
      message: ticket.message,
      status: 'open',
      created_at: new Date().toISOString()
    })
    .select()
    .maybeSingle();
    if (!error) return data;
  } catch (e) { console.warn("Support DB insert failed (anon)", e); }

  // Fallback: Store locally just for record
  const tickets = getLocal(STORAGE_KEYS.TICKETS);
  tickets.push({ ...ticket, id: `local_${Date.now()}`, created_at: new Date().toISOString() });
  setLocal(STORAGE_KEYS.TICKETS, tickets);
  return { id: 'local-ticket' };
};

export const submitUserFeedback = async (feedback: { rating: number, message: string }) => {
  const { data: { session } } = await supabase.auth.getSession();
  try {
  const { data, error } = await supabase
    .from('user_feedback')
    .insert({
      user_id: session?.user.id || null,
      rating: feedback.rating,
      message: feedback.message,
      created_at: new Date().toISOString()
    })
    .select()
    .maybeSingle();
    if (!error) return data;
  } catch (e) { console.warn("Feedback DB insert failed (anon)", e); }
  return { id: 'local-feedback' };
};

export const submitAppRating = async (rating: number) => {
  const { data: { session } } = await supabase.auth.getSession();
  try {
    await supabase.from('app_ratings').insert({
      user_id: session?.user.id || null,
      rating: rating,
      created_at: new Date().toISOString()
    });
  } catch (e) { /* ignore */ }
  return { id: 'local-rating' };
};

// --- Chat History System (Mixed Mode) ---

export interface ChatSession {
  id: string;
  title: string;
  is_pinned: boolean;
  created_at: string;
}

export interface StoredMessage {
  id: string;
  session_id: string;
  role: 'user' | 'assistant';
  content: string;
  attachment_url?: string;
  attachment_type?: string;
  created_at: string;
}

export const createChatSession = async (title: string = "New Conversation"): Promise<ChatSession | null> => {
  const { data: { session } } = await supabase.auth.getSession();

  if (!session) {
    return createLocalSession(title);
  }

  const { data, error } = await supabase
    .from('chat_sessions')
    .insert({ user_id: session.user.id, title })
    .select()
    .maybeSingle();

  if (error) {
    console.error("Create Session Error (Cloud):", error);
    // FALLBACK: If cloud fails, create local session instead of blocking the user
    return createLocalSession(title);
  }
  return data;
};

const createLocalSession = (title: string): ChatSession => {
  const newSession = {
    id: `local_session_${Date.now()}`,
    title,
    is_pinned: false,
    created_at: new Date().toISOString()
  };
  const sessions = getLocal(STORAGE_KEYS.CHAT_SESSIONS);
  sessions.unshift(newSession);
  setLocal(STORAGE_KEYS.CHAT_SESSIONS, sessions);
  return newSession;
};

// --- Custom Strains System ---

const normalizeCustomStrain = (
  strain: Partial<Strain> & Record<string, any>,
  fallbackId = `custom_${Date.now()}`,
): Strain => ({
  ...strain,
  id: strain.id || fallbackId,
  name: strain.name?.trim() || 'Unnamed strain',
  type: ['Indica', 'Sativa', 'Hybrid'].includes(strain.type || '') ? strain.type as Strain['type'] : 'Hybrid',
  thc_level: formatStrainValue(strain.thc_level),
  cbd_level: formatStrainValue(strain.cbd_level),
  most_common_terpene: formatStrainValue(strain.most_common_terpene),
  description: formatStrainValue(strain.description),
  userCreated: true,
});

export const getCustomStrains = (): Strain[] => {
  return getLocal(STORAGE_KEYS.CUSTOM_STRAINS).map((strain: Partial<Strain>, index: number) => {
    const normalizedName = strain.name?.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_') || 'unnamed';
    return normalizeCustomStrain(strain, `custom_legacy_${index}_${normalizedName}`);
  });
};

export const saveCustomStrain = (strain: Partial<Strain>): Strain => {
  const strains = getLocal(STORAGE_KEYS.CUSTOM_STRAINS);
  const newStrain = normalizeCustomStrain({ ...strain, id: `custom_${Date.now()}` });
  strains.unshift(newStrain); // Add to top
  setLocal(STORAGE_KEYS.CUSTOM_STRAINS, strains);
  return newStrain;
};

export const deleteCustomStrain = (id: string) => {
  const strains = getLocal(STORAGE_KEYS.CUSTOM_STRAINS);
  const updated = strains.filter((s: any) => s.id !== id);
  setLocal(STORAGE_KEYS.CUSTOM_STRAINS, updated);
};


export const getChatSessions = async (): Promise<ChatSession[]> => {
  const { data: { session } } = await supabase.auth.getSession();
  let sessions: ChatSession[] = [];

  // 1. Load Local
  const localSessions = getLocal(STORAGE_KEYS.CHAT_SESSIONS);
  sessions = [...localSessions];

  // 2. Load Cloud (if logged in)
  if (session) {
    const { data } = await supabase
      .from('chat_sessions')
      .select('*')
      .order('is_pinned', { ascending: false })
      .order('created_at', { ascending: false });
    if (data) sessions = [...sessions, ...data];
  }

  // Sort combined
  return sessions.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
};

export const deleteChatSession = async (sessionId: string) => {
  if (sessionId.startsWith('local_')) {
    const sessions = getLocal(STORAGE_KEYS.CHAT_SESSIONS);
    setLocal(STORAGE_KEYS.CHAT_SESSIONS, sessions.filter((s: any) => s.id !== sessionId));
    return;
  }
  await supabase.from('chat_sessions').delete().eq('id', sessionId);
};

export const pinChatSession = async (sessionId: string, isPinned: boolean) => {
  if (sessionId.startsWith('local_')) {
    const sessions = getLocal(STORAGE_KEYS.CHAT_SESSIONS);
    const updated = sessions.map((s: any) => s.id === sessionId ? { ...s, is_pinned: isPinned } : s);
    setLocal(STORAGE_KEYS.CHAT_SESSIONS, updated);
    return;
  }
  await supabase.from('chat_sessions').update({ is_pinned: isPinned }).eq('id', sessionId);
};

export const saveChatMessage = async (
  sessionId: string,
  role: 'user' | 'assistant',
  content: string,
  attachmentUrl?: string,
  attachmentType?: string
): Promise<StoredMessage | null> => {
  const { data, error } = await supabase
    .from('chat_messages')
    .insert({
      session_id: sessionId,
      role,
      content,
      attachment_url: attachmentUrl,
      attachment_type: attachmentType
    })
    .select()
    .maybeSingle();

  if (error) { console.error("Save Message Error:", error); return null; }
  return data;
};

export const getChatMessages = async (sessionId: string): Promise<StoredMessage[]> => {
  const { data, error } = await supabase
    .from('chat_messages')
    .select('*')
    .eq('session_id', sessionId)
    .order('created_at', { ascending: true });

  if (error) return [];
  return data;
};

// --- Account Deletion ---

export const deleteUserData = async (): Promise<boolean> => {
  const { deleteAccountWithConfirmation } = await import('./accountDeletion');
  const { CONFIG } = await import('./config');
  const { initializeSupabaseSession } = await import('./supabaseClient');
  return deleteAccountWithConfirmation({
    remove: async () => {
      const session = await initializeSupabaseSession();
      const result = await taskRequest(signal => fetch(`${CONFIG.SUPABASE_URL}/functions/v1/delete-account`, {
        method: 'POST', signal,
        headers: { 'Content-Type': 'application/json', apikey: CONFIG.SUPABASE_ANON_KEY, Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ confirm: 'DELETE' }),
      }), 60000);
      const payload = await result.json().catch(() => null);
      if (!result.ok) throw new Error(payload?.error || 'Account deletion could not finish. Please retry.');
      return payload;
    },
    clear: async () => {
      await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
      const { Preferences } = await import('@capacitor/preferences');
      for (const key of ['mg_rc_stable_id','mg_rc_pending_previous_id','mg_rc_pending_premium_purchase','mg_rc_pending_pro_purchase']) await Preferences.remove({ key });
      localStorage.clear();
    },
  });
};
