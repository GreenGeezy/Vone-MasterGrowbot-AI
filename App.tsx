import React, { useState, useEffect, useRef } from "react";
import { OnboardingStep, UserProfile, Plant, Task, AppScreen } from "./types";
import { completeOnboarding, readOnboarding, writeOnboarding, initialDestination, firstActionDetails, onboardingVariant } from "./services/onboardingState";
import { recordEvent } from "./services/premiumLibrary";
import { proFirstRelease } from "./services/releaseFeatures";
import Splash from "./screens/Splash";
import LaunchScreen from "./components/LaunchScreen";
import Onboarding from "./screens/Onboarding";
import LegacyOnboarding from "./screens/LegacyOnboarding";
import OnboardingSummary from "./screens/OnboardingSummary";
import FirstCheck from "./screens/FirstCheck";
import PlanReady from "./screens/PlanReady";
import { markFirstCheckOpened, readFirstCheck, type FirstCheck as FirstCheckReport } from "./services/firstCheck";
import Home from "./screens/Home";
import Diagnose from "./screens/Diagnose";
import StrainSearch from "./screens/StrainSearch";
import Journal from "./screens/Journal";
import Profile from "./screens/Profile";
import Paywall from "./screens/Paywall";
import PostPaymentAuth from "./screens/PostPaymentAuth";
import GetStartedTutorial, { TUTORIAL_VERSION } from "./screens/GetStartedTutorial";
import GrowGuide from "./screens/GrowGuide";
import { localDate } from "./services/taskRequest";
import { STARTER_PLANT } from "./services/starterPlant";
import { latestStage } from "./services/growPlan";
import { stageKey, type StageKey } from "./services/stageTargets";
import BottomNav from "./components/BottomNav";
import { Capacitor } from "@capacitor/core";
import { App as CapacitorApp } from "@capacitor/app";
import { SplashScreen } from "@capacitor/splash-screen";
import {
  getPendingTasksForToday,
  toggleTaskCompletion,
  addNewTask,
  updateTaskProperties,
  deleteTask,
  deleteJournalEntry,
  deletePlant,
  loadGrowData,
  createPlantRecord,
  saveAppJournalEntry,
  saveDiagnosisReport,
} from "./services/dbService";
import ErrorBoundary from "./components/ErrorBoundary";
import { wakeUpBackend } from "./services/geminiService";
import {
  initializeApp,
  initializeSubscriptions,
  withTimeout,
} from "./services/appInitializer";
import {
  cachedProfile,
  mergeProfilePreferences,
} from "./services/profilePreferences";

// --- LocalStorage Keys for State Persistence ---
const LS_ONBOARDING_STATUS = "mg_onboarding_status";
const LS_PROFILE = "mastergrowbot_profile";
const LS_LAST_VISIT = "mastergrowbot_last_visit";
const LS_STREAK = "mastergrowbot_streak";

const App: React.FC = () => {
  const [variant] = useState(() => onboardingVariant(import.meta.env.VITE_ONBOARDING_EXPERIMENT_ENABLED === "true"));
  const [browseSavedData,setBrowseSavedData] = useState(false);
  const [journalPlantId, setJournalPlantId] = useState<string | undefined>();
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyActions, setBusyActions] = useState<string[]>([]);
  const actionLocks = useRef(new Set<string>());
  useEffect(() => {
    const report = () =>
      setActionError(
        "An action could not finish. Your app is still available. Please retry the action."
      );
    window.addEventListener("app-operation-error", report);
    return () => window.removeEventListener("app-operation-error", report);
  }, []);
  const runAction = async (
    key: string,
    action: () => Promise<void>
  ): Promise<boolean> => {
    if (actionLocks.current.has(key)) return false;
    actionLocks.current.add(key);
    setBusyActions([...actionLocks.current]);
    setActionError(null);
    try {
      if(Capacitor.isNativePlatform() && browseSavedData)throw new Error('Renew Pro to save a new check-in. Your saved journal is available to read.');
      await action();
      return true;
    } catch (error) {
      console.warn("Task/journal action failed", error);
      setActionError(
        browseSavedData ? 'Your saved journal is available to read. Renew Pro to save new changes.' : 'Could not save this change. Check your connection and try again.'
      );
      return false;
    } finally {
      actionLocks.current.delete(key);
      setBusyActions([...actionLocks.current]);
    }
  };
  // --- Global App Gate ---
  const [isAppReady, setIsAppReady] = useState(false);
  const [isReturningSubscriber, setIsReturningSubscriber] = useState(false);
  const [hasVerifiedPaidAccess, setHasVerifiedPaidAccess] = useState(
    !Capacitor.isNativePlatform()
  );
  const [checkingSubscription, setCheckingSubscription] = useState(
    Capacitor.isNativePlatform()
  );

  // --- App State ---
  const [onboardingStatus, setOnboardingStatus] = useState(
    OnboardingStep.SPLASH
  );
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [currentTab, setCurrentTab] = useState<AppScreen>(AppScreen.HOME);
  const appContent = useRef<HTMLDivElement>(null);
  useEffect(() => { appContent.current?.scrollTo({top:0,left:0}); }, [currentTab]);
  const [plants, setPlants] = useState<Plant[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [onboardingEditStep, setOnboardingEditStep] = useState<number | undefined>();
  const [firstActionHint, setFirstActionHint] = useState(false);
  const [openVideoFromJournal, setOpenVideoFromJournal] = useState(false);
  const [videoEntry, setVideoEntry] = useState<'video' | 'start'>('video');
  const [showPaywall, setShowPaywall] = useState(false);
  const [paywallEntry, setPaywallEntry] = useState<'first_check' | 'example' | 'plan_growing' | 'plan_first_grow' | 'returning'>('returning');
  // A finished check of the grower's own plant reopens after a restart. Everyone else sees their plan.
  const [ownPlantCheck, setOwnPlantCheck] = useState(() => proFirstRelease && Boolean(readFirstCheck()));
  const [firstReport, setFirstReport] = useState<FirstCheckReport | null>(() => proFirstRelease ? readFirstCheck() : null);
  const [showAuth, setShowAuth] = useState(false);
  const [showTutorial, setShowTutorial] = useState(false);
  const isAuthProcessing = useRef(false);
  const hasLoadedUserData = useRef(false);
  /** The guide opens over the current screen, so an open report is still there afterwards. */
  const [guide, setGuide] = useState<{ stage: StageKey | null } | null>(null);
  const [checkRun, setCheckRun] = useState(0);
  const userDataLoad = useRef<Promise<Plant[]> | null>(null);

  // --- Initialization: Local-first startup, backend/subscription verification second ---
  useEffect(() => {
    let isMounted = true;
    let appUrlOpenHandle: any;

    const restoreLocalState = () => {
      const savedOnboardingStatus = localStorage.getItem(
        LS_ONBOARDING_STATUS
      ) as OnboardingStep | null;
      const savedProfile = localStorage.getItem(LS_PROFILE);
      let savedProfileData: any = null;

      if (savedProfile) {
        try {
          savedProfileData = JSON.parse(savedProfile);
          setUserProfile(savedProfileData);
        } catch {
          console.warn("[App] Ignoring unreadable cached profile");
        }
      }

      if (
        savedOnboardingStatus === OnboardingStep.SUMMARY &&
        !savedProfileData
      ) {
        console.warn(
          "[App] Cached onboarding summary is missing its profile; restarting onboarding safely"
        );
        localStorage.setItem(LS_ONBOARDING_STATUS, OnboardingStep.SPLASH);
        setOnboardingStatus(OnboardingStep.SPLASH);
        return {
          savedOnboardingStatus: OnboardingStep.SPLASH,
          savedProfileData,
        };
      }

      if (savedOnboardingStatus) {
        setOnboardingStatus(savedOnboardingStatus);
      }

      return { savedOnboardingStatus, savedProfileData };
    };

    const setupDeepLinks = () => {
      if (!Capacitor.isNativePlatform()) return;

      void withTimeout(
        CapacitorApp.getLaunchUrl(),
        2000,
        "[App] launch URL check"
      )
        .then((launchUrl) => {
          if (launchUrl?.url && !launchUrl.url.startsWith("mastergrowbot:") && launchUrl.url.includes("code=")) {
            handleAuthDeepLink(launchUrl.url);
          }
        })
        .catch((e) => console.warn("[App] Launch URL check skipped:", e));

      void CapacitorApp.addListener("appUrlOpen", async (data) => {
        if (!data.url.startsWith("mastergrowbot:") && data.url.includes("code=")) {
          handleAuthDeepLink(data.url);
        }
      })
        .then((handle) => {
          appUrlOpenHandle = handle;
        })
        .catch((e) =>
          console.warn("[App] Deep link listener setup failed:", e)
        );
    };

    const boot = () => {
      // Hide native splash screen immediately; do not hold UI on the native bridge.
      if (Capacitor.isNativePlatform()) {
        void SplashScreen.hide().catch((e) =>
          console.warn("[App] Native splash hide failed:", e)
        );
      }

      const { savedOnboardingStatus, savedProfileData } = restoreLocalState();
      setIsAppReady(true);
      setupDeepLinks();

      void initializeSubscriptions()
        .then((active) => {
          if (!isMounted) return;
          setHasVerifiedPaidAccess(active);
        })
        .finally(() => {
          if (isMounted) setCheckingSubscription(false);
        });

      if (
        !Capacitor.isNativePlatform() &&
        savedOnboardingStatus === OnboardingStep.COMPLETED
      ) {
        runLoadUserDataInBackground();
      }

      void initializeApp()
        .then((init) => {
          if (!isMounted) return;

          if (!init.isReady) {
            console.warn(
              "[App] Background initialization did not complete; safe UI remains available"
            );
            return;
          }

          if (init.session?.access_token) {
            void wakeUpBackend();
          }

          setIsReturningSubscriber(init.isReturningSubscriber);

          if (init.isReturningSubscriber) {
            setHasVerifiedPaidAccess(true);

            const profileSource = mergeProfilePreferences(
              init.profile,
              cachedProfile() || savedProfileData
            );
            const profileData = {
              ...profileSource,
              experience: profileSource.experience || "Novice",
              grow_mode: profileSource.grow_mode || "Indoor",
              goal: profileSource.goal || "Maximize Yield",
              space: profileSource.space || "Medium",
              isOnboarded: true,
              streak: profileSource.streak || 0,
              lastVisit: new Date().toISOString().split("T")[0],
            };
            setUserProfile(profileData);
            localStorage.setItem(LS_PROFILE, JSON.stringify(profileData));
            setOnboardingStatus(OnboardingStep.COMPLETED);
            localStorage.setItem(
              LS_ONBOARDING_STATUS,
              OnboardingStep.COMPLETED
            );
            runLoadUserDataInBackground();
          }
        })
        .catch((e) => {
          console.warn(
            "[App] Background initialization failed; continuing with local state:",
            e
          );
        });
    };

    boot();

    return () => {
      isMounted = false;
      if (appUrlOpenHandle) {
        void appUrlOpenHandle.remove();
      }
    };
  }, []);

  const handleAuthDeepLink = async (urlStr: string) => {
    const { supabase } = await import("./services/supabaseClient");
    if (isAuthProcessing.current) return;
    const code = new URL(urlStr).searchParams.get("code");
    if (!code) return;

    try {
      isAuthProcessing.current = true;
      const exchangePromise = supabase.auth.exchangeCodeForSession(code);
      const timeoutPromise = new Promise((_, reject) =>
        setTimeout(() => reject(new Error("Authentication timed out.")), 60000)
      );
      const { data: sessionData, error } = (await Promise.race([
        exchangePromise,
        timeoutPromise,
      ])) as any;
      if (error) throw error;
      if (sessionData?.session) {
        alert("Login Success!");
        handleAuthSuccess();
      }
    } catch (err: any) {
      console.error("Auth Exchange Failed:", err);
      if (err.message !== "Auth session missing!") {
        alert(`Login Failed: ${err.message || "Unknown error"}`);
      }
    } finally {
      isAuthProcessing.current = false;
    }
  };

  // --- User Data Loading ---
  const loadUserData = async () => {
    const today = new Date().toISOString().split("T")[0];
    const lastVisit = localStorage.getItem(LS_LAST_VISIT);
    let currentStreak = parseInt(localStorage.getItem(LS_STREAK) || "0");

    if (lastVisit !== today) {
      const yesterday = new Date(Date.now() - 86400000)
        .toISOString()
        .split("T")[0];
      if (lastVisit === yesterday) {
        currentStreak += 1;
      } else {
        currentStreak = 1;
      }
      localStorage.setItem(LS_LAST_VISIT, today);
      localStorage.setItem(LS_STREAK, currentStreak.toString());
      setUserProfile((prev) =>
        prev ? { ...prev, streak: currentStreak, lastVisit: today } : null
      );
    }

    const loadedPlants = await loadGrowData(currentStreak, !(cachedProfile() || userProfile)?.notStartedYet);
    setPlants(loadedPlants);

    const pendingTasks = await getPendingTasksForToday();
    if (pendingTasks) setTasks(pendingTasks);
    return loadedPlants;
  };

  const runLoadUserDataInBackground = () => {
    if (hasLoadedUserData.current) return;
    hasLoadedUserData.current = true;
    userDataLoad.current = loadUserData().catch((e) => {
      console.warn("[App] Background user data hydration failed:", e);
      hasLoadedUserData.current = false;
      return [];
    });
  };
  /** A report can be saved seconds after subscribing, before the starter plant has loaded. */
  const firstPlantId = async (): Promise<string | undefined> => {
    if (plants[0]) return plants[0].id;
    runLoadUserDataInBackground();
    const loaded = (await userDataLoad.current)?.[0]?.id;
    if (loaded) return loaded;
    // A first photo check can come before a first plant was chosen. It still needs a place in the journal.
    const plant = await createPlantRecord(STARTER_PLANT);
    if (plant) setPlants((prev) => prev.length ? prev : [plant]);
    return plant?.id;
  };

  // --- AUTH SUCCESS (after purchase) ---
  // CRITICAL: This is the ONLY path from paywall → tutorial → main app
  const handleAuthSuccess = async () => {
    // 1. Close auth screen
    setShowAuth(false);
    setShowPaywall(false);

    // 2. Mark onboarding as COMPLETED and persist
    setOnboardingStatus(OnboardingStep.COMPLETED);
    localStorage.setItem(LS_ONBOARDING_STATUS, OnboardingStep.COMPLETED);

    // 3. Mark profile as onboarded and persist
    if (userProfile) {
      const updated = { ...userProfile, isOnboarded: true };
      setUserProfile(updated);
      localStorage.setItem(LS_PROFILE, JSON.stringify(updated));
    }

    // 4. Show tutorial if not seen
    const hasSeenTutorial = userProfile?.hasSeenTutorial;
    if (proFirstRelease) {
      completeOnboarding();
      setShowTutorial(userProfile?.tutorialVersion !== TUTORIAL_VERSION);
      setFirstActionHint(false);
      setCurrentTab(initialDestination(userProfile));
    } else if (!hasSeenTutorial) { setShowTutorial(true); }

    // 5. Load user data
    runLoadUserDataInBackground();
  };

  /** stay: true saves without leaving the screen, for reports that save themselves. */
  const handleAddJournalEntry = async ({ stay = false, ...entry }: any, plantIdOverride?: string) =>
    runAction("new-entry", async () => {
      const targetPlantId = plantIdOverride || entry.plantId || await firstPlantId();
      if (!targetPlantId) throw new Error("Select a plant first");
      const newEntry = {
        ...entry,
        date: new Date().toLocaleDateString(),
        plantId: targetPlantId,
      };
      const savedEntry = await saveAppJournalEntry(targetPlantId, newEntry);
      setPlants((prev) =>
        prev.map((plant) =>
          plant.id === targetPlantId
            ? { ...plant, journal: [savedEntry, ...(plant.journal || [])] }
            : plant
        )
      );
      recordEvent('journal_saved','journal',{outcome:'persisted'});
      setJournalPlantId(targetPlantId);
      if (!stay) setCurrentTab(AppScreen.JOURNAL);
      // A secondary diagnosis record must not make an already-saved note look lost.
      try {
        await saveDiagnosisReport(targetPlantId, newEntry, savedEntry.imageUri || savedEntry.image);
      } catch (error) {
        console.warn("Diagnosis record sync failed", error);
      }
    });

  const handleUpdateProfile = (updates: Partial<UserProfile>) => {
    if (!userProfile) return;
    const updated = { ...userProfile, ...updates };
    localStorage.setItem(LS_PROFILE, JSON.stringify(updated));
    setUserProfile(updated);
  };

  const handleToggleTask = async (taskId: string) =>
    runAction(`task:${taskId}`, async () => {
      const task = tasks.find((t) => String(t.id) === String(taskId));
      if (!task) throw new Error("Task unavailable");
      const newStatus = !task.isCompleted;
      if (!(await toggleTaskCompletion(taskId, newStatus)))
        throw new Error("Task not saved");
      setTasks((prev) =>
        prev.map((t) =>
          t.id === task.id
            ? { ...t, isCompleted: newStatus, completed: newStatus }
            : t
        )
      );
    });

  const handleAddTask = async (
    title: string,
    date: string,
    source: "user" | "ai_diagnosis" = "user",
    options?: { recurrence?: string; notes?: string; plantId?: string }
  ) =>
    runAction("new-task", async () => {
      const savedTask = await withTimeout(
        addNewTask({
          title,
          dueDate: date,
          plantId: options?.plantId || plants[0]?.id,
          source,
          type: "other",
          recurrence:
            options?.recurrence === "daily" || options?.recurrence === "weekly"
              ? options.recurrence
              : undefined,
          notes: options?.notes,
        }),
        12000,
        "Task save"
      );
      if (!savedTask) throw new Error("Task not saved");
      setTasks((prev) => [...prev, savedTask]);
    });

  const handleUpdateTask = async (
    taskId: string,
    title: string,
    notes?: string,
    recurrence?: string,
    dueDate?: string
  ) =>
    runAction(`task:${taskId}`, async () => {
      const updates: any = {
        title,
        notes,
        recurrence,
        ...(dueDate ? { dueDate } : {}),
      };
      if (!(await updateTaskProperties(taskId, updates)))
        throw new Error("Task not saved");
      setTasks((prev) =>
        prev.map((t) =>
          String(t.id) === String(taskId) ? { ...t, ...updates } : t
        )
      );
    });

  const handleDeleteTask = async (taskId: string) =>
    runAction(`task:${taskId}`, async () => {
      if (!(await deleteTask(taskId))) throw new Error("Task not deleted");
      setTasks((prev) => prev.filter((t) => String(t.id) !== String(taskId)));
    });

  const handleDeleteEntry = async (entryId: string, plantId: string) =>
    runAction(`entry:${entryId}`, async () => {
      if (!(await deleteJournalEntry(entryId)))
        throw new Error("Note not deleted");
      setPlants((prev) =>
        prev.map((plant) =>
          plant.id === plantId
            ? {
                ...plant,
                journal: (plant.journal || []).filter(
                  (j: any) => j.id !== entryId
                ),
              }
            : plant
        )
      );
    });

  const handleDeletePlant = async (plantId: string) =>
    runAction(`plant:${plantId}`, async () => {
      if (!(await deletePlant(plantId))) throw new Error("Plant not deleted");
      setPlants((prev) => prev.filter((p) => p.id !== plantId));
      setTasks((prev) =>
        prev.filter(
          (t) => t.plantId !== plantId && (t as any).plant_id !== plantId
        )
      );
    });

  const handleAddPlant = async (strain: any) => runAction('add-plant', async () => {
    const newPlant = await createPlantRecord(strain);
    if (!newPlant) throw new Error('Plant could not be saved');
    setPlants((prev) => [...prev, newPlant]);
    handleAddTask(
      `Start journal for ${strain.name}`,
      localDate(),
      "user"
    );
  });

  const checkPhoto = () => { setGuide(null); setOpenVideoFromJournal(false); setCheckRun(run => run + 1); setCurrentTab(AppScreen.DIAGNOSE); };

  const completeTutorial = (next?: 'photo') => {
    setShowTutorial(false);
    // A first grow starts with choosing a strain. Everyone else goes straight to their first photo.
    const pickStrain = Boolean(userProfile?.notStartedYet && !userProfile?.hasSeenTutorial && !plants.length);
    setCurrentTab(pickStrain ? AppScreen.STRAINS : next === 'photo' ? AppScreen.DIAGNOSE : AppScreen.HOME);
    setFirstActionHint(pickStrain);
    handleUpdateProfile({ hasSeenTutorial: true, tutorialVersion: TUTORIAL_VERSION });
  };

  /** The one Premium card in the first tutorial. Closing the Premium page leaves the grower in Plant Health. */
  const openPremiumFromTutorial = () => {
    completeTutorial();
    setVideoEntry('start');
    setOpenVideoFromJournal(true);
    setCurrentTab(AppScreen.DIAGNOSE);
  };

  // --- ONBOARDING FLOW HANDLERS ---

  const handleGetStarted = () => {
    setOnboardingStatus(OnboardingStep.QUIZ_EXPERIENCE);
    localStorage.setItem(LS_ONBOARDING_STATUS, OnboardingStep.QUIZ_EXPERIENCE);
  };

  const handleOnboardingComplete = (profile: UserProfile) => {
    recordEvent("onboarding_complete","onboarding",{variant});
    setUserProfile(profile);
    localStorage.setItem(LS_PROFILE, JSON.stringify(profile));
    setOnboardingStatus(OnboardingStep.SUMMARY);
    localStorage.setItem(LS_ONBOARDING_STATUS, OnboardingStep.SUMMARY);
  };

  const handleSummaryContinue = () => {
    setShowPaywall(true);
  };
  const handleFirstCheckContinue = (from: 'first_check' | 'example') => {
    setPaywallEntry(from);
    setShowPaywall(true);
  };
  const handlePlanStart = () => {
    setPaywallEntry(userProfile?.notStartedYet ? 'plan_first_grow' : 'plan_growing');
    setShowPaywall(true);
  };
  const editAnswers = (step: number) => { setOnboardingEditStep(step); writeOnboarding({ ...readOnboarding(), step }); setOnboardingStatus(OnboardingStep.QUIZ_EXPERIENCE); localStorage.setItem(LS_ONBOARDING_STATUS, OnboardingStep.QUIZ_EXPERIENCE); };

  // CRITICAL FIX: After purchase, go directly to auth screen
  // Do NOT go back to summary
  const handlePaywallPurchase = () => {
    setBrowseSavedData(false);
    setHasVerifiedPaidAccess(true);
    setShowPaywall(false);
    if (proFirstRelease) {
      const profile = userProfile || { ...readOnboarding().profile, experience: 'Novice' };
      const updated = { ...profile, isOnboarded: true };
      setUserProfile(updated as UserProfile);
      localStorage.setItem(LS_PROFILE, JSON.stringify(updated));
      setOnboardingStatus(OnboardingStep.COMPLETED);
      localStorage.setItem(LS_ONBOARDING_STATUS, OnboardingStep.COMPLETED);
      completeOnboarding(); setFirstActionHint(false);
      const report = readFirstCheck();
      // A grower who just unlocked their own report sees that report first. The tutorial stays in Profile.
      setFirstReport(report);
      setShowTutorial(!report && profile.tutorialVersion !== TUTORIAL_VERSION);
      setCurrentTab(report ? AppScreen.DIAGNOSE : initialDestination(updated));
      runLoadUserDataInBackground();
    } else setShowAuth(true);
  };

  // Auth retry helper (for child components)
  const retryAuth = async () => {
    const init = await initializeApp();
    if (init.isReady) {
      setIsReturningSubscriber(init.isReturningSubscriber);
      if (init.isReturningSubscriber) {
        setHasVerifiedPaidAccess(true);
        const profileSource = mergeProfilePreferences(
          init.profile,
          cachedProfile() || userProfile
        );
        const profileData: UserProfile = {
          ...profileSource,
          experience: profileSource.experience || "Novice",
          grow_mode: profileSource.grow_mode || "Indoor",
          goal: profileSource.goal || "Maximize Yield",
          space: profileSource.space || "Medium",
          isOnboarded: true,
          streak: profileSource.streak || 0,
          lastVisit: new Date().toISOString().split("T")[0],
        };
        setUserProfile(profileData);
        localStorage.setItem(LS_PROFILE, JSON.stringify(profileData));
        setOnboardingStatus(OnboardingStep.COMPLETED);
        localStorage.setItem(LS_ONBOARDING_STATUS, OnboardingStep.COMPLETED);
        runLoadUserDataInBackground();
      }
    }
  };

  // --- RENDER ---
  // CRITICAL: Render order matters. Each condition is mutually exclusive.

  // 1. LOADING STATE (before initializeApp completes)
  if (!isAppReady) {
    return <LaunchScreen/>;
  }

  if (showPaywall && (onboardingStatus === OnboardingStep.SPLASH || onboardingStatus === OnboardingStep.QUIZ_EXPERIENCE)) {
    return <Paywall profile={userProfile} onClose={() => setShowPaywall(false)} onPurchase={handlePaywallPurchase} onSkip={() => setShowPaywall(false)} />;
  }
  // 2. SPLASH (new user, not yet started onboarding)
  if (onboardingStatus === OnboardingStep.SPLASH) {
    return (
      <ErrorBoundary>
        {proFirstRelease ? variant === 'control' ? <LegacyOnboarding onComplete={handleOnboardingComplete}/> : <Onboarding onComplete={handleOnboardingComplete} onRestore={() => setShowPaywall(true)} /> : <Splash onGetStarted={handleGetStarted} />}
      </ErrorBoundary>
    );
  }

  // Previously saved documents remain owner-accessible without a paid entitlement.

  // 3. ONBOARDING QUIZ
  if (onboardingStatus === OnboardingStep.QUIZ_EXPERIENCE) {
    if (!proFirstRelease || variant === "control") return <LegacyOnboarding onComplete={handleOnboardingComplete}/>;
    return <Onboarding initialStep={onboardingEditStep} onComplete={handleOnboardingComplete} onRestore={() => setShowPaywall(true)} />;
  }

  // 4. ONBOARDING SUMMARY → PAYWALL
  // CRITICAL: Only show summary/paywall if we're NOT in auth or tutorial
  if (
    onboardingStatus === OnboardingStep.SUMMARY &&
    !showAuth &&
    !showTutorial
  ) {
    if (!userProfile) return null;
    if (showPaywall) {
      return (
        <ErrorBoundary>
          <Paywall profile={userProfile}
            entryPoint={paywallEntry}
            firstCheck={paywallEntry === 'first_check' ? readFirstCheck() : null}
            onClose={() => setShowPaywall(false)}
            onPurchase={handlePaywallPurchase}
            onSkip={() => {}}
          />
        </ErrorBoundary>
      );
    }
    if (proFirstRelease && !ownPlantCheck) return (
      <ErrorBoundary>
        <PlanReady profile={userProfile} onStart={handlePlanStart} onOwnPhoto={() => setOwnPlantCheck(true)} onEdit={editAnswers} />
      </ErrorBoundary>
    );
    if (proFirstRelease) return (
      <ErrorBoundary>
        <FirstCheck profile={userProfile} onContinue={handleFirstCheckContinue} onBack={() => setOwnPlantCheck(false)} />
      </ErrorBoundary>
    );
    return (
      <ErrorBoundary>
        <OnboardingSummary
          profile={userProfile}
          onContinue={handleSummaryContinue}
          onEdit={editAnswers}
        />
      </ErrorBoundary>
    );
  }

  // 5. POST-PAYMENT AUTH SCREEN (after purchase)
  // This MUST come BEFORE the main app so it renders over everything
  if (showAuth) {
    return (
      <PostPaymentAuth
        onComplete={handleAuthSuccess}
        onSkip={handleAuthSuccess}
        userProfile={userProfile}
      />
    );
  }

  // 6. TUTORIAL (shown after auth success, before main app)
  // Only show tutorial if onboarding is completed but tutorial hasn't been seen
  if (showTutorial && onboardingStatus === OnboardingStep.COMPLETED) {
    return <GetStartedTutorial newGrower={Boolean(userProfile?.notStartedYet)} onComplete={completeTutorial} onPremium={proFirstRelease && Capacitor.getPlatform() === 'ios' && !userProfile?.notStartedYet && !userProfile?.hasSeenTutorial ? openPremiumFromTutorial : undefined} />;
  }

  // Native paid access is never trusted from local cache. If RevenueCat has not
  // confirmed active access yet, keep the user on a safe paywall/restore path.
  if (
    onboardingStatus === OnboardingStep.COMPLETED &&
    Capacitor.isNativePlatform() &&
    !hasVerifiedPaidAccess && !browseSavedData
  ) {
    if (checkingSubscription)
      return (
        <div
          className="h-screen bg-surface flex items-center justify-center"
          role="status"
          aria-live="polite"
        >
          <div className="text-center px-6">
            <div className="mx-auto mb-4 w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin" />
            <p className="font-semibold">Restoring your subscription</p>
            <p className="text-sm text-text-sub mt-2">
              Your saved data stays on this device.
            </p>
          </div>
        </div>
      );
    return (
      <ErrorBoundary>
        <Paywall profile={userProfile}
          onClose={() => {setBrowseSavedData(true);setCurrentTab(AppScreen.JOURNAL);runLoadUserDataInBackground();}}
          onPurchase={handlePaywallPurchase}
          onSkip={() => {}}
        />
      </ErrorBoundary>
    );
  }

  // 7. MAIN APP (onboarding completed, tutorial done or skipped)
  return (
    <div className="app-shell bg-surface">
      <ErrorBoundary>
        <div className="app-content" ref={appContent}>
          {currentTab === AppScreen.HOME && (
            <Home
              newGrower={Boolean(userProfile?.notStartedYet)}
              busyActions={busyActions}
              onOpenJournal={() => setCurrentTab(AppScreen.JOURNAL)}
              onCheckPhoto={checkPhoto}
              onOpenGuide={(stage: StageKey | null) => setGuide({ stage })}
              plants={plants}
              tasks={tasks}
              onToggleTask={handleToggleTask}
              onEditTask={handleUpdateTask}
              onDeleteTask={handleDeleteTask}
              onDeletePlant={handleDeletePlant}
              onAddPlant={() => setCurrentTab(AppScreen.STRAINS)}
              onNavigateToPlant={(id: string) => {
                setJournalPlantId(id);
                setCurrentTab(AppScreen.JOURNAL);
              }}
            />
          )}
          {currentTab === AppScreen.DIAGNOSE && (
            browseSavedData ? <Paywall profile={userProfile} onClose={()=>setCurrentTab(AppScreen.JOURNAL)} onPurchase={handlePaywallPurchase} onSkip={()=>setCurrentTab(AppScreen.JOURNAL)}/> : <Diagnose
              key={checkRun}
              plants={plants}
              onOpenGuide={(stage) => setGuide({ stage })}
              onDone={() => setCurrentTab(AppScreen.HOME)}
              initialVideo={openVideoFromJournal}
              initialVideoEntry={videoEntry}
              initialReport={firstReport}
              onInitialReportDone={() => { markFirstCheckOpened(); setFirstReport(null); }}
              onSaveToJournal={handleAddJournalEntry}
              onAddTask={handleAddTask}
              plant={plants[0]}
              defaultProfile={userProfile}
              onAddPlant={handleAddPlant}
            />
          )}
          {currentTab === AppScreen.STRAINS && (
            browseSavedData ? <Paywall profile={userProfile} onClose={()=>setCurrentTab(AppScreen.JOURNAL)} onPurchase={handlePaywallPurchase} onSkip={()=>setCurrentTab(AppScreen.JOURNAL)}/> : <StrainSearch onAddPlant={handleAddPlant} />
          )}
          {currentTab === AppScreen.JOURNAL && (
            <Journal
              initialPlantId={journalPlantId}
              onAddPlant={() => setCurrentTab(AppScreen.STRAINS)}
              busyActions={busyActions}
              onToggleTask={handleToggleTask}
              plants={plants}
              tasks={tasks}
              onAddEntry={handleAddJournalEntry}
              onAddTask={handleAddTask}
              onEditTask={handleUpdateTask}
              onDeleteTask={handleDeleteTask}
              onDeleteEntry={handleDeleteEntry}
              onUpdatePlant={(id: string, u: any) =>
                setPlants((p) =>
                  p.map((x) => (x.id === id ? { ...x, ...u } : x))
                )
              }
            />
          )}
          {currentTab === AppScreen.PROFILE && (
            <Profile
              userProfile={userProfile || {experience:'Novice'}}
              onUpdateProfile={handleUpdateProfile}
              onViewTutorial={() => setShowTutorial(true)}
              onSignOut={() => {
                localStorage.clear();
                window.location.reload();
              }}
            />
          )}
        </div>

        {guide && <div className="guide-overlay"><GrowGuide initialStage={guide.stage} currentStage={stageKey(latestStage(plants))} onBack={() => setGuide(null)} onCheckPhoto={browseSavedData ? undefined : checkPhoto} /></div>}
        {firstActionHint && <div className="fixed top-[max(1rem,env(safe-area-inset-top))] left-4 right-4 z-[75] rounded-2xl border border-emerald-200 bg-white p-4 shadow-lg flex items-center gap-3" role="status"><span className="flex-1 text-sm text-emerald-950">{firstActionDetails(userProfile).hint}</span><button className="min-h-11 px-3 font-bold text-emerald-800" onClick={() => setFirstActionHint(false)}>Got it</button></div>}
        {actionError && (
          <div
            role="alert"
            className="fixed bottom-24 left-4 right-4 z-[70] rounded-2xl bg-amber-50 border border-amber-200 p-4 shadow-lg text-sm text-amber-950 flex gap-3 items-center"
          >
            <span className="flex-1">{actionError}</span>
            <button
              className="min-h-11 px-2 font-bold"
              onClick={() => setActionError(null)}
            >
              Dismiss
            </button>
          </div>
        )}
        <BottomNav
          currentScreen={currentTab}
          onNavigate={(tab) => {setGuide(null);setOpenVideoFromJournal(false);setVideoEntry('video');setCurrentTab(tab);}}
        />
      </ErrorBoundary>
    </div>
  );
};

export default App;
