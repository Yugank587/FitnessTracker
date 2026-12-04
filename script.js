"use strict";

document.addEventListener("DOMContentLoaded", async () => {
  // -------------------------------------------------------
  // SUPABASE CONFIGURATION — keep your existing project
  // -------------------------------------------------------
  const SUPABASE_URL = "https://qlcbbgiylkqglutikrkh.supabase.co";
  const SUPABASE_PUBLISHABLE_KEY =
    "sb_publishable_5Y-HrZKmk5fxHUV-n_FdAg_cjL1eTGs";

  const $ = (id) => document.getElementById(id);

  const STORAGE_KEY = "fitnessTrackerData";
  const THEME_STORAGE_KEY = "fittrack_theme";
  const RING_CIRCUMFERENCE = 2 * Math.PI * 22; // r=22 -> ~138.23

  let supabaseClient = null;
  let currentUser = null;
  let localMode = false;
  let saveQueue = Promise.resolve();
  let saveTimer = null;
  let toastTimer = null;
  let midnightTimer = null;
  let deferredInstallPrompt = null;
  let activeDayKey = localDateString();
  let weeklyChartMetric = "steps";
  let analyticsRange = "daily";
  let analyticsMetric = "steps";
  let analyticsHistoryFilter = "active";
  let analyticsHistoryExpanded = false;
  let achievementFilter = "all";
  let undoStack = [];
  let workoutTimer = null;
  let workoutStartedAt = 0;
  let workoutSeconds = 0;
  let workoutSessionActive = false;
  let workoutPaused = false;
  let activeWorkoutDetails = { name: "Timer workout", type: "General", notes: "Recorded using the workout timer.", plannerId: null };
  let plannerFilter = "all";
  let activePage = "overview";
  let profileIcon = "initial";
  let themeMode = readSavedTheme();
  let customAccent = "#c6f36b";

  // Never access .auth until the Supabase SDK and client are ready.
  function requireSupabaseClient() {
    if (!supabaseClient || !supabaseClient.auth) {
      throw new Error("Supabase is not initialized. Check your internet connection and confirm the Supabase script loads before script.js, then refresh the page.");
    }
    return supabaseClient;
  }

  const defaultHabits = [
    { id: "move", title: "Move your body", icon: "move" },
    { id: "water", title: "Drink enough water", icon: "water" },
    { id: "sleep", title: "Get enough rest", icon: "sleep" },
    { id: "stretch", title: "Stretch or do mobility", icon: "stretch" },
    { id: "mindful", title: "Take a mindful break", icon: "mindful" }
  ];

  let history = {};
  let goals = { steps: 8000, water: 2500, calories: 500 };
  let workouts = [];
  let activities = {};
  let weight = null;
  let planner = [];
  let customHabits = [];
  let habitLog = {};
  let weightHistory = [];
  let heightCm = null;
  let waterReminderSettings = { enabled: false, intervalMinutes: 60 };
  let waterReminderTimer = null;
  let nextWaterReminderAt = 0;
  let reminderBannerVisible = false;

  function emptyDayRecord() {
    return {
      steps: 0,
      water: 0,
      calories: 0,
      calorieLogs: [],
      heartRate: null,
      heartRateReadings: []
    };
  }

  let data = emptyDayRecord();

  function readSavedTheme() {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === "dark" || saved === "light" || saved === "custom") return saved;
      if (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) {
        return "dark";
      }
    } catch (error) {
      console.warn("Could not read theme preference:", error);
    }
    return "light";
  }

  // -------------------------------------------------------
  // UTILITIES
  // -------------------------------------------------------
  function localDateString(date = new Date()) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  function today() {
    return localDateString();
  }

  function dateOffset(offset, base = new Date()) {
    const date = new Date(base);
    date.setDate(date.getDate() + offset);
    return localDateString(date);
  }

  function parseLocalDate(value) {
    const parts = String(value || "").split("-").map(Number);
    if (parts.length !== 3 || parts.some((part) => !part)) return new Date();
    return new Date(parts[0], parts[1] - 1, parts[2]);
  }

  function formatDate(value, options = { day: "numeric", month: "short" }) {
    if (!value) return "No date";
    return parseLocalDate(value).toLocaleDateString(undefined, options);
  }

  function shortDay(value) {
    return parseLocalDate(value).toLocaleDateString(undefined, { weekday: "short" });
  }

  function formatNumber(value) {
    return Number(value || 0).toLocaleString();
  }

  function safeNumber(value, fallback = 0) {
    const result = Number(value);
    return Number.isFinite(result) ? result : fallback;
  }

  function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, (character) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    })[character]);
  }

  function makeId() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }
    return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }

  function message(id, text, isError = false) {
    const element = $(id);
    if (!element) return;
    element.textContent = text || "";
    element.classList.toggle("error", Boolean(isError));
  }

  function showFieldError(id, text) {
    const element = $(id);
    if (!element) return;
    element.textContent = text || "";
    element.hidden = !text;
  }

  function clearFieldErrors() {
    ["stepsError", "waterError", "habitWaterError", "caloriesError", "heartError"].forEach((id) => {
      showFieldError(id, "");
    });
  }

  function formatClockTime(date = new Date()) {
    return date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  }

  function showConfirmModal({ title = "Are you sure?", messageText = "", okLabel = "Confirm", isDanger = true } = {}) {
    const modal = $("confirmModal");
    const okBtn = $("confirmOkBtn");
    const cancelBtn = $("confirmCancelBtn");
    const closeBtn = $("confirmCloseBtn");
    if (!modal || !okBtn || !cancelBtn) return Promise.resolve(false);

    $("confirmTitle").textContent = title;
    $("confirmMessage").textContent = messageText;
    okBtn.textContent = okLabel;
    okBtn.classList.toggle("button-danger", isDanger);
    okBtn.classList.toggle("button-primary", !isDanger);
    modal.hidden = false;
    okBtn.focus();

    return new Promise((resolve) => {
      const cleanup = (result) => {
        modal.hidden = true;
        okBtn.removeEventListener("click", onOk);
        cancelBtn.removeEventListener("click", onCancel);
        closeBtn?.removeEventListener("click", onCancel);
        modal.removeEventListener("click", onBackdrop);
        document.removeEventListener("keydown", onKey);
        resolve(result);
      };
      const onOk = () => cleanup(true);
      const onCancel = () => cleanup(false);
      const onBackdrop = (event) => { if (event.target === modal) cleanup(false); };
      const onKey = (event) => { if (event.key === "Escape") cleanup(false); };

      okBtn.addEventListener("click", onOk);
      cancelBtn.addEventListener("click", onCancel);
      closeBtn?.addEventListener("click", onCancel);
      modal.addEventListener("click", onBackdrop);
      document.addEventListener("keydown", onKey);
    });
  }

  function toast(text, isError = false) {
    const element = $("toast");
    if (!element) return;

    element.textContent = text;
    element.classList.toggle("toast-error", Boolean(isError));
    element.classList.add("show");

    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => element.classList.remove("show"), 3200);
  }

  function setSyncStatus(state, text) {
    const element = $("syncStatus");
    if (!element) return;

    element.classList.remove("saving", "error");
    if (state === "saving") element.classList.add("saving");
    if (state === "error") element.classList.add("error");

    element.innerHTML =
      `<span class="sync-dot"></span>${escapeHTML(text)}`;

    const footer = $("footerSaveStatus");
    if (footer) {
      footer.textContent =
        state === "saving" ? "Saving your changes…" :
        state === "error" ? "Cloud save needs attention." :
        "Your changes are synced.";
    }
  }

  function readLocal(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch (error) {
      console.warn("Could not read local data:", key, error);
      return fallback;
    }
  }

  function writeLocal(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (error) {
      console.warn("Could not cache local data:", error);
    }
  }

  function legacyKey(prefix, email) {
    return `${prefix}_${String(email || "").toLowerCase()}`;
  }

  // -------------------------------------------------------
  // DATA NORMALIZATION / BACKWARD COMPATIBILITY
  // -------------------------------------------------------
  function normalizeDayRecord(raw) {
    const safe = raw && typeof raw === "object" ? raw : {};
    const calorieLogs = Array.isArray(safe.calorieLogs)
      ? safe.calorieLogs
          .filter((entry) => entry && Number(entry.calories) > 0)
          .map((entry) => ({
            id: String(entry.id || makeId()),
            activity: String(entry.activity || "Workout"),
            duration: safeNumber(entry.duration, 0) > 0 ? Math.round(safeNumber(entry.duration)) : null,
            calories: Math.max(1, Math.round(safeNumber(entry.calories))),
            time: String(entry.time || "")
          }))
      : [];

    const heartRateReadings = Array.isArray(safe.heartRateReadings)
      ? safe.heartRateReadings
          .filter((entry) => entry && Number(entry.bpm) >= 25 && Number(entry.bpm) <= 250)
          .map((entry) => {
            const bpm = Math.round(safeNumber(entry.bpm));
            return {
              id: String(entry.id || makeId()),
              bpm,
              zone: String(entry.zone || heartRateZone(bpm).label),
              time: String(entry.time || "")
            };
          })
      : [];

    const loggedCalories = calorieLogs.reduce((sum, entry) => sum + entry.calories, 0);
    const totalCalories = calorieLogs.length ? loggedCalories : Math.max(0, safeNumber(safe.calories));
    const latestHr = heartRateReadings.length
      ? heartRateReadings[0].bpm
      : (safeNumber(safe.heartRate, 0) > 0 ? Math.round(safeNumber(safe.heartRate)) : null);

    return {
      steps: Math.max(0, Math.round(safeNumber(safe.steps))),
      water: Math.max(0, Math.round(safeNumber(safe.water))),
      calories: totalCalories,
      calorieLogs,
      heartRate: latestHr,
      heartRateReadings
    };
  }

  function cloneDayRecord(record) {
    const norm = normalizeDayRecord(record);
    return {
      ...norm,
      calorieLogs: norm.calorieLogs.map((item) => ({ ...item })),
      heartRateReadings: norm.heartRateReadings.map((item) => ({ ...item }))
    };
  }

  function normalizePayload(payload) {
    let safe = payload && typeof payload === "object" ? payload : {};

    // Migrate a flat legacy fitnessTrackerData object ({ steps, water, calories, heartRate })
    if (!safe.history && ("steps" in safe || "water" in safe || "calories" in safe || "heartRate" in safe)) {
      safe = {
        history: {
          [today()]: normalizeDayRecord(safe)
        }
      };
    }

    const safeGoals = safe.goals && typeof safe.goals === "object" ? safe.goals : {};
    const rawHistory = safe.history && typeof safe.history === "object" ? safe.history : {};
    const safeHistory = {};
    Object.entries(rawHistory).forEach(([dateKey, record]) => {
      if (/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
        safeHistory[dateKey] = normalizeDayRecord(record);
      }
    });

    const safeActivities = safe.activities && typeof safe.activities === "object"
      ? safe.activities : {};

    const safePlanner = Array.isArray(safe.planner) ? safe.planner : [];
    const safeCustomHabits = Array.isArray(safe.customHabits)
      ? safe.customHabits : [];
    const safeHabitLog = safe.habitLog && typeof safe.habitLog === "object"
      ? safe.habitLog : {};
    const safeWeightHistory = Array.isArray(safe.weightHistory)
      ? safe.weightHistory : [];

    return {
      history: safeHistory,
      goals: {
        steps: Math.max(1, safeNumber(safeGoals.steps, 8000)),
        water: Math.max(1, safeNumber(safeGoals.water, 2500)),
        calories: Math.max(1, safeNumber(safeGoals.calories, 500))
      },
      workouts: Array.isArray(safe.workouts) ? safe.workouts : [],
      activities: safeActivities,
      weight: safeNumber(safe.weight, 0) > 0 ? safeNumber(safe.weight) : null,
      planner: safePlanner.map((item) => ({
        ...item,
        id: String(item.id || makeId()),
        name: String(item.name || "Workout"),
        type: String(item.type || "Strength"),
        date: String(item.date || today()),
        duration: Math.max(1, safeNumber(item.duration, 30)),
        notes: String(item.notes || ""),
        completed: Boolean(item.completed),
        completedAt: item.completedAt || null
      })),
      customHabits: safeCustomHabits.map((item) => ({
        id: String(item.id || makeId()),
        title: String(item.title || "New habit"),
        icon: String(item.icon || "star")
      })),
      habitLog: safeHabitLog,
      heightCm: safeNumber(safe.heightCm, 0) >= 80 && safeNumber(safe.heightCm, 0) <= 250
        ? safeNumber(safe.heightCm) : null,
      waterReminderSettings: {
        enabled: Boolean(safe.waterReminderSettings?.enabled),
        intervalMinutes: Math.min(1440, Math.max(5, Math.round(safeNumber(safe.waterReminderSettings?.intervalMinutes, 60))))
      },
      weightHistory: safeWeightHistory
        .filter((entry) => entry && Number(entry.weight) > 0 && entry.date)
        .map((entry) => ({
          date: String(entry.date),
          weight: safeNumber(entry.weight)
        }))
        .sort((a, b) => b.date.localeCompare(a.date))
    };
  }

  function readLegacyData(email) {
    const legacyHistory = readLocal(legacyKey("fitnessTrackerDaily", email), {});
    const legacyGoals = readLocal(legacyKey("fitnessTrackerExtraGoals", email), {});
    const legacyWorkouts = readLocal(legacyKey("fitnessTrackerWorkouts", email), []);
    const legacyActivities = readLocal(legacyKey("fitnessTrackerActivities", email), {});
    const legacyWeight = readLocal(legacyKey("fitnessTrackerWeight", email), null);

    const hasLegacyData = [
      "fitnessTrackerDaily",
      "fitnessTrackerExtraGoals",
      "fitnessTrackerWorkouts",
      "fitnessTrackerActivities",
      "fitnessTrackerWeight"
    ].some((prefix) => localStorage.getItem(legacyKey(prefix, email)) !== null);

    return {
      hasLegacyData,
      payload: normalizePayload({
        history: legacyHistory,
        goals: legacyGoals,
        workouts: legacyWorkouts,
        activities: legacyActivities,
        weight: legacyWeight
      })
    };
  }

  function applyPayload(payload) {
    const normalized = normalizePayload(payload);
    history = normalized.history;
    goals = normalized.goals;
    workouts = normalized.workouts;
    activities = normalized.activities;
    weight = normalized.weight;
    planner = normalized.planner;
    customHabits = normalized.customHabits;
    habitLog = normalized.habitLog;
    weightHistory = normalized.weightHistory;
    heightCm = normalized.heightCm;
    waterReminderSettings = normalized.waterReminderSettings;
    profileIcon = String(payload?.profileIcon || payload?.profileEmoji || "initial");
    const savedLocalTheme = readSavedTheme();
    if (localStorage.getItem(THEME_STORAGE_KEY)) {
      themeMode = savedLocalTheme;
    } else {
      themeMode = ["light", "dark", "custom"].includes(payload?.themeMode) ? payload.themeMode : savedLocalTheme;
    }
    customAccent = /^#[0-9a-f]{6}$/i.test(payload?.customAccent || "") ? payload.customAccent : "#c6f36b";
    applyTheme();

    activeDayKey = today();
    data = normalizeDayRecord(history[activeDayKey]);
    undoStack = [];

    if (weight && !weightHistory.some((entry) => entry.date === activeDayKey)) {
      weightHistory.unshift({ date: activeDayKey, weight });
    }
  }

  function buildPayload() {
    history[activeDayKey] = cloneDayRecord(data);

    return {
      history,
      goals,
      workouts,
      activities,
      weight,
      planner,
      customHabits,
      habitLog,
      weightHistory,
      heightCm,
      waterReminderSettings,
      profileIcon,
      themeMode,
      customAccent
    };
  }

  function cacheLegacyFormat() {
    const snapshot = buildPayload();
    writeLocal(STORAGE_KEY, snapshot);

    if (!currentUser || currentUser.isLocal) return;
    const email = currentUser.email;

    writeLocal(legacyKey("fitnessTrackerDaily", email), history);
    writeLocal(legacyKey("fitnessTrackerExtraGoals", email), goals);
    writeLocal(legacyKey("fitnessTrackerWorkouts", email), workouts);
    writeLocal(legacyKey("fitnessTrackerActivities", email), activities);
    writeLocal(legacyKey("fitnessTrackerWeight", email), weight);
  }

  function ensureCurrentDay() {
    const currentDate = today();
    if (currentDate === activeDayKey) return false;

    history[activeDayKey] = cloneDayRecord(data);
    activeDayKey = currentDate;
    data = normalizeDayRecord(history[activeDayKey]);
    undoStack = [];
    clearFieldErrors();
    cacheLegacyFormat();

    if ($("todayLabel")) {
      $("todayLabel").textContent = new Date().toLocaleDateString(undefined, {
        weekday: "short", day: "numeric", month: "short"
      });
    }
    if ($("habitsDate")) {
      $("habitsDate").textContent = formatDate(activeDayKey, {
        weekday: "long", day: "numeric", month: "short"
      });
    }
    if ($("plannerDate")) $("plannerDate").value = activeDayKey;

    renderAll();
    updateUndoButton();
    toast("New day started — yesterday's logs were saved to history.");
    return true;
  }

  // -------------------------------------------------------
  // CLOUD & LOCAL SAVE / LOAD
  // -------------------------------------------------------
  function saveCloud() {
    const snapshot = buildPayload();
    cacheLegacyFormat();

    if (localMode || !supabaseClient || !currentUser || currentUser.isLocal) {
      setSyncStatus("ready", "Saved locally");
      return Promise.resolve(true);
    }

    const userId = currentUser.id;
    setSyncStatus("saving", "Saving…");

    saveQueue = saveQueue
      .catch(() => false)
      .then(async () => {
        const { error } = await supabaseClient
          .from("fitness_tracker_data")
          .upsert({
            user_id: userId,
            payload: snapshot,
            updated_at: new Date().toISOString()
          }, { onConflict: "user_id" });

        if (error) {
          console.error("Cloud save failed:", error);
          if (currentUser && currentUser.id === userId) {
            setSyncStatus("error", "Offline / local saved");
          }
          return false;
        }

        if (currentUser && currentUser.id === userId) {
          setSyncStatus("ready", "Cloud synced");
        }
        return true;
      });

    return saveQueue;
  }

  function scheduleSave() {
    cacheLegacyFormat();
    if (localMode || !currentUser || currentUser.isLocal) {
      setSyncStatus("ready", "Saved locally");
      return;
    }
    clearTimeout(saveTimer);
    setSyncStatus("saving", "Saving…");
    saveTimer = setTimeout(() => {
      saveCloud().then((saved) => {
        if (!saved && navigator.onLine) {
          message("habitMessage", "Cloud save failed. Changes are saved locally.", true);
        }
      });
    }, 250);
  }

  async function loadCloudData() {
    if (localMode || !currentUser || currentUser.isLocal) {
      const localData = readLocal(STORAGE_KEY, null);
      applyPayload(localData || {});
      return;
    }

    const userId = currentUser.id;

    try {
      const { data: row, error } = await supabaseClient
        .from("fitness_tracker_data")
        .select("payload")
        .eq("user_id", userId)
        .maybeSingle();

      if (error) throw error;

      if (row && row.payload) {
        applyPayload(row.payload);
        cacheLegacyFormat();
        return;
      }

      const legacy = readLegacyData(currentUser.email);
      applyPayload(legacy.payload);

      if (legacy.hasLegacyData) {
        const saved = await saveCloud();
        if (saved) {
          toast("Your existing fitness records were moved to the cloud.");
        } else {
          toast("Your records loaded, but cloud migration needs attention.", true);
        }
      } else {
        await saveCloud();
      }
    } catch (error) {
      const cached = readLocal(STORAGE_KEY, null);
      if (cached) {
        applyPayload(cached);
        toast("Loaded offline cached data.", false);
        setSyncStatus("error", "Offline cache");
        return;
      }
      throw error;
    }
  }

  function renderAvatarBadge(name = "Athlete") {
    const avatar = $("userAvatar");
    if (!avatar) return;
    const svgs = {
      bolt: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" width="16" height="16"><polygon points="13 3 5 14 12 14 11 21 19 10 12 10 13 3"/></svg>',
      star: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16"><polygon points="12 3 15 9 21 9 16 14 18 20 12 16 6 20 8 14 3 9 9 9 12 3"/></svg>',
      pulse: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" width="16" height="16"><polyline points="3 12 7 12 10 5 14 19 17 12 21 12"/></svg>',
      target: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/></svg>'
    };
    if (svgs[profileIcon]) {
      avatar.innerHTML = svgs[profileIcon];
    } else {
      avatar.textContent = (name || "A").charAt(0).toUpperCase();
    }
  }

  // -------------------------------------------------------
  // AUTHENTICATION
  // -------------------------------------------------------
  function showAuth(mode = "login") {
    $("authSection").hidden = false;
    $("dashboardSection").hidden = true;
    $("loginForm").hidden = mode !== "login";
    $("signupForm").hidden = mode !== "signup";
    $("loginTab").classList.toggle("active", mode === "login");
    $("signupTab").classList.toggle("active", mode === "signup");
  }

  function validateConfig() {
    if (!SUPABASE_URL.startsWith("https://") ||
        !SUPABASE_PUBLISHABLE_KEY ||
        SUPABASE_PUBLISHABLE_KEY.includes("PASTE_YOUR")) {
      message("loginMessage", "Supabase configuration is missing. Check script.js.", true);
      return false;
    }

    if (!window.supabase || typeof window.supabase.createClient !== "function") {
      message("loginMessage", "Supabase did not load. Check your internet connection and reload.", true);
      return false;
    }

    supabaseClient = window.supabase.createClient(
      SUPABASE_URL,
      SUPABASE_PUBLISHABLE_KEY
    );
    return true;
  }

  async function login(event) {
    event.preventDefault();
    message("loginMessage", "");

    const email = $("loginEmail").value.trim().toLowerCase();
    const password = $("loginPassword").value;

    try {
      const { data: result, error } = await requireSupabaseClient().auth.signInWithPassword({
        email,
        password
      });

      if (error) throw error;
      if (!result.user) throw new Error("No user was returned. Please try again.");

      currentUser = {
        id: result.user.id,
        email: result.user.email,
        name: result.user.user_metadata?.name || result.user.email
      };

      $("loginForm").reset();
      await openDashboard();
    } catch (error) {
      console.error("Login failed:", error);
      message("loginMessage", error.message || "Login failed. Check your email and password.", true);
    }
  }

  async function signup(event) {
    event.preventDefault();
    message("signupMessage", "");

    const name = $("signupName").value.trim();
    const email = $("signupEmail").value.trim().toLowerCase();
    const password = $("signupPassword").value;
    const confirmation = $("confirmPassword").value;

    if (name.length < 3) {
      message("signupMessage", "Your name must contain at least 3 characters.", true);
      return;
    }
    if (password.length < 8) {
      message("signupMessage", "Password must contain at least 8 characters.", true);
      return;
    }
    if (password !== confirmation) {
      message("signupMessage", "The passwords do not match.", true);
      return;
    }

    try {
      const { data: result, error } = await requireSupabaseClient().auth.signUp({
        email,
        password,
        options: { data: { name } }
      });

      if (error) throw error;

      if (!result.user) {
        throw new Error("Supabase did not return a user. Please try again.");
      }

      if (!result.session) {
        message("signupMessage",
          "Account created. If email confirmation is enabled, confirm your email before signing in.");
        return;
      }

      currentUser = {
        id: result.user.id,
        email: result.user.email,
        name: result.user.user_metadata?.name || name
      };

      $("signupForm").reset();
      await openDashboard();
    } catch (error) {
      console.error("Signup failed:", error);
      message("signupMessage", error.message || "Could not create account.", true);
    }
  }

  async function logout() {
    if (waterReminderTimer) clearInterval(waterReminderTimer);
    waterReminderTimer = null;
    nextWaterReminderAt = 0;
    clearInterval(workoutTimer);
    workoutTimer = null;
    workoutStartedAt = 0;
    workoutSeconds = 0;
    workoutSessionActive = false;
    workoutPaused = false;

    await saveQueue.catch(() => false);

    const { error } = await requireSupabaseClient().auth.signOut();
    if (error) console.error("Logout error:", error);

    localMode = false;
    try { localStorage.removeItem("fittrack_local_mode"); } catch (e) {}
    currentUser = null;
    undoStack = [];
    showAuth("login");
  }

  async function startLocalMode() {
    localMode = true;
    try { localStorage.setItem("fittrack_local_mode", "1"); } catch (e) {}
    currentUser = {
      id: "local",
      email: "Saved on this device",
      name: "Athlete",
      isLocal: true
    };
    await openDashboard();
    toast("Running in offline local mode.");
  }

  async function openDashboard() {
    $("authSection").hidden = true;
    $("dashboardSection").hidden = false;

    const name = currentUser.name || currentUser.email || "Athlete";
    $("sidebarUserName").textContent = name;
    $("sidebarUserEmail").textContent = currentUser.email || "";
    renderAvatarBadge(name);
    if ($("profileNameInput")) $("profileNameInput").value = name;
    if ($("profileEmailDisplay")) $("profileEmailDisplay").value = currentUser.email || "";
    if ($("themeModeSelect")) $("themeModeSelect").value = themeMode;
    if ($("accentColorInput")) $("accentColorInput").value = customAccent;
    if ($("accentColorLabel")) $("accentColorLabel").hidden = themeMode !== "custom";
    $("todayLabel").textContent = new Date().toLocaleDateString(undefined, {
      weekday: "short", day: "numeric", month: "short"
    });
    $("habitsDate").textContent = formatDate(today(), {
      weekday: "long", day: "numeric", month: "short"
    });
    $("plannerDate").value = today();

    try {
      await loadCloudData();
      renderAvatarBadge(currentUser.name || name);
      renderAll();
      renderBMI();
      renderWaterReminderSettings();
      startWaterReminderScheduler();
      updateUndoButton();
      setSyncStatus("ready", localMode ? "Local mode" : "Cloud synced");
    } catch (error) {
      console.error("Could not load cloud data:", error);
      toast("Could not load cloud data. Check your connection.", true);
      setSyncStatus("error", "Load error");
    }

    showPage(activePage);
  }

  // -------------------------------------------------------
  // DAILY DATA, UNDO, RESET & METRIC HELPERS
  // -------------------------------------------------------
  function heartRateZone(bpm) {
    const val = Number(bpm);
    if (!Number.isFinite(val) || val <= 0) {
      return { label: "No reading", cls: "zone-idle", note: "Log a BPM reading to see your zone." };
    }
    if (val < 70) {
      return { label: "Resting", cls: "zone-resting", note: "Calm resting zone (< 70 bpm)" };
    }
    if (val < 120) {
      return { label: "Moderate", cls: "zone-moderate", note: "Light to moderate zone (70–119 bpm)" };
    }
    if (val < 155) {
      return { label: "Cardio", cls: "zone-cardio", note: "Aerobic cardio zone (120–154 bpm)" };
    }
    return { label: "Peak", cls: "zone-peak", note: "High-intensity peak zone (155+ bpm)" };
  }

  function estimateDistance(steps) {
    const strideMeters = heightCm ? (heightCm * 0.415) / 100 : 0.762;
    const km = (Math.max(0, safeNumber(steps)) * strideMeters) / 1000;
    const mi = km * 0.621371;
    return { km, mi };
  }

  function isDailyGoalMet(record) {
    if (!record || typeof record !== "object") return false;
    return (
      safeNumber(record.steps) >= safeNumber(goals.steps, 8000) ||
      safeNumber(record.water) >= safeNumber(goals.water, 2500) ||
      safeNumber(record.calories) >= safeNumber(goals.calories, 500)
    );
  }

  function dailyGoalStreak() {
    history[activeDayKey] = cloneDayRecord(data);
    let streak = 0;
    let cursor = today();

    if (!isDailyGoalMet(history[cursor])) {
      cursor = dateOffset(-1);
    }

    while (isDailyGoalMet(history[cursor]) && streak < 3650) {
      streak += 1;
      cursor = dateOffset(-1, parseLocalDate(cursor));
    }

    return streak;
  }

  function updateUndoButton() {
    const btn = $("undoTodayBtn");
    if (!btn) return;
    btn.disabled = undoStack.length === 0;
    const top = undoStack[undoStack.length - 1];
    btn.title = top ? `Undo: ${top.label}` : "Nothing to undo";
  }

  function pushUndo(label) {
    undoStack.push({ label, snapshot: cloneDayRecord(data) });
    if (undoStack.length > 25) undoStack.shift();
    updateUndoButton();
  }

  function undoLastAction() {
    ensureCurrentDay();
    if (!undoStack.length) {
      toast("Nothing to undo.", true);
      return;
    }
    const entry = undoStack.pop();
    data = normalizeDayRecord(entry.snapshot);
    updateUndoButton();
    clearFieldErrors();
    refreshData();
    renderHabits();
    renderAchievements();
    renderOverviewAchievements();
    toast(`Undid: ${entry.label}`);
  }

  async function resetTodayStats() {
    ensureCurrentDay();
    const confirmed = await showConfirmModal({
      title: "Reset today's stats?",
      messageText: "This clears today's steps, water intake, logged calorie activities, and heart rate readings. Past days' history will stay intact.",
      okLabel: "Reset today",
      isDanger: true
    });
    if (!confirmed) return;

    pushUndo("Reset today");
    data = emptyDayRecord();
    clearFieldErrors();
    refreshData();
    renderHabits();
    renderAchievements();
    renderOverviewAchievements();
    toast("Today's stats reset. Past history preserved.");
  }

  function setProgressRing(circleId, textId, ratio) {
    const circle = $(circleId);
    const label = $(textId);
    const clamped = Math.max(0, Math.min(100, ratio));
    if (circle) {
      const offset = RING_CIRCUMFERENCE * (1 - clamped / 100);
      circle.style.strokeDasharray = RING_CIRCUMFERENCE.toFixed(2);
      circle.style.strokeDashoffset = offset.toFixed(2);
    }
    if (label) {
      label.textContent = `${Math.round(clamped)}%`;
    }
  }

  function renderCalorieLogs() {
    const listEl = $("caloriesLogList");
    const countEl = $("caloriesLogCount");
    const summaryEl = $("caloriesLogSummary");
    if (!listEl) return;

    const logs = Array.isArray(data.calorieLogs) ? data.calorieLogs : [];
    if (countEl) countEl.textContent = String(logs.length);
    if (summaryEl) {
      summaryEl.textContent = logs.length
        ? `${logs.length} activit${logs.length === 1 ? "y" : "ies"} logged today`
        : "0 workouts logged today";
    }

    if (!logs.length) {
      listEl.innerHTML = `<li class="log-empty">No activities logged yet today.</li>`;
      return;
    }

    listEl.innerHTML = logs.map((entry) => `
      <li class="log-item">
        <div class="log-item-main">
          <strong>${escapeHTML(entry.activity)}</strong>
          <span>${entry.duration ? `${formatNumber(entry.duration)} min · ` : ""}${escapeHTML(entry.time || "Today")}</span>
        </div>
        <span class="log-item-val">+${formatNumber(entry.calories)} kcal</span>
        <button type="button" class="log-item-del" data-delete-cal-id="${escapeHTML(entry.id)}" aria-label="Remove ${escapeHTML(entry.activity)}">×</button>
      </li>`).join("");
  }

  function renderHeartReadings() {
    const listEl = $("heartReadingsList");
    const badge = $("heartZoneBadge");
    const noteEl = $("heartZoneNote");
    const zone = heartRateZone(data.heartRate);

    if (badge) {
      badge.textContent = zone.label;
      badge.className = `zone-badge ${zone.cls}`;
    }
    if (noteEl) noteEl.textContent = zone.note;
    if (!listEl) return;

    const readings = Array.isArray(data.heartRateReadings) ? data.heartRateReadings : [];
    if (!readings.length) {
      listEl.innerHTML = "";
      return;
    }

    listEl.innerHTML = readings.slice(0, 5).map((entry) => {
      const entryZone = heartRateZone(entry.bpm);
      return `
        <li class="log-item">
          <div class="log-item-main">
            <strong>${formatNumber(entry.bpm)} bpm</strong>
            <span>${escapeHTML(entry.time || "Today")}</span>
          </div>
          <span class="zone-pill ${entryZone.cls}">${escapeHTML(entry.zone || entryZone.label)}</span>
          <button type="button" class="log-item-del" data-delete-hr-id="${escapeHTML(entry.id)}" aria-label="Remove reading ${entry.bpm} bpm">×</button>
        </li>`;
    }).join("");
  }

  function renderStats() {
    $("stepsCount").textContent = formatNumber(data.steps);
    $("waterCount").textContent = formatNumber(data.water);
    $("caloriesCount").textContent = formatNumber(data.calories);
    $("heartRate").textContent = data.heartRate || "—";

    const dist = estimateDistance(data.steps);
    if ($("stepsDistance")) {
      $("stepsDistance").textContent = `${dist.km.toFixed(2)} km · ${dist.mi.toFixed(2)} mi`;
    }
    if ($("stepsGoalValue")) $("stepsGoalValue").textContent = formatNumber(goals.steps);
    if ($("waterGoalChip")) $("waterGoalChip").textContent = formatNumber(goals.water);
    if ($("caloriesGoalValue")) $("caloriesGoalValue").textContent = formatNumber(goals.calories);
    if ($("waterRemaining")) {
      const remaining = Math.max(0, safeNumber(goals.water) - safeNumber(data.water));
      $("waterRemaining").textContent = remaining > 0 ? `${formatNumber(remaining)} ml left` : "Daily goal reached";
    }

    const targets = [
      { key: "steps", goal: goals.steps, bar: "stepsMiniBar", progress: "stepProgress", percent: "stepsGoalPercent", ring: "stepsRingCircle", ringText: "stepsRingText" },
      { key: "water", goal: goals.water, bar: "waterMiniBar", progress: "waterProgress", percent: "waterGoalPercent", ring: "waterRingCircle", ringText: "waterRingText" },
      { key: "calories", goal: goals.calories, bar: "caloriesMiniBar", progress: "caloriesProgress", percent: "caloriesGoalPercent", ring: "caloriesRingCircle", ringText: "caloriesRingText" }
    ];

    targets.forEach(({ key, goal, bar, progress, percent, ring, ringText }) => {
      const current = Math.max(0, safeNumber(data[key]));
      const target = Math.max(1, safeNumber(goal, 1));
      const ratio = Math.min(100, Math.round(current / target * 100));
      if ($(bar)) $(bar).style.width = `${ratio}%`;
      if ($(percent)) $(percent).textContent = `${ratio}%`;
      if ($(progress)) {
        $(progress).setAttribute("aria-valuenow", String(current));
        $(progress).setAttribute("aria-valuemax", String(target));
      }
      setProgressRing(ring, ringText, ratio);
    });

    if ($("streakBadgeCount")) {
      $("streakBadgeCount").textContent = formatNumber(dailyGoalStreak());
    }
    if ($("heroGoalPill")) {
      const avgPct = Math.round(
        targets.reduce((acc, { key, goal }) => acc + Math.min(100, Math.round(Math.max(0, safeNumber(data[key])) / Math.max(1, safeNumber(goal, 1)) * 100)), 0) / targets.length
      );
      $("heroGoalPill").textContent = `${avgPct}% daily goals`;
    }

    renderCalorieLogs();
    renderHeartReadings();

    $("goalSteps").value = goals.steps;
    $("goalWater").value = goals.water;
    $("goalCalories").value = goals.calories;
  }

  function refreshData() {
    history[activeDayKey] = cloneDayRecord(data);
    renderStats();
    renderGoalProgress();
    renderCharts();
    renderAnalytics();
    renderHabitWater();
    scheduleSave();
  }

  function addSteps(amount) {
    ensureCurrentDay();
    pushUndo(`+${formatNumber(amount)} steps`);
    data.steps = Math.min(200000, Math.max(0, safeNumber(data.steps) + amount));
    showFieldError("stepsError", "");
    refreshData();
    renderAchievements();
    renderOverviewAchievements();
    toast(`+${formatNumber(amount)} steps added.`);
  }

  function saveManualSteps(event) {
    if (event) event.preventDefault();
    ensureCurrentDay();
    const input = $("manualSteps");
    const value = Number(input.value);

    if (input.value.trim() === "" || !Number.isInteger(value) ||
        value < 0 || value > 200000) {
      showFieldError("stepsError", "Enter a whole number between 0 and 200,000.");
      input.focus();
      return;
    }

    showFieldError("stepsError", "");
    pushUndo("Set steps");
    data.steps = value;
    input.value = "";
    refreshData();
    renderAchievements();
    renderOverviewAchievements();
    toast("Steps updated.");
  }

  function saveGoals(event) {
    event.preventDefault();

    const steps = Number($("goalSteps").value);
    const water = Number($("goalWater").value);
    const calories = Number($("goalCalories").value);

    if (![steps, water, calories].every((value) =>
      Number.isFinite(value) && value > 0)) {
      message("goalsMessage", "All goals must be positive numbers.", true);
      return;
    }

    goals = { steps, water, calories };
    renderStats();
    renderGoalProgress();
    renderCharts();
    renderHabitWater();
    scheduleSave();
    message("goalsMessage", "Your goals have been saved.");
    toast("Fitness goals updated.");
  }

  function saveInlineWaterGoal(event) {
    event.preventDefault();
    const input = $("waterGoalQuickInput");
    const value = Number(input.value);
    if (!Number.isFinite(value) || value < 250 || value > 10000) {
      showFieldError("waterError", "Water goal must be between 250 and 10,000 ml.");
      input.focus();
      return;
    }
    showFieldError("waterError", "");
    goals.water = Math.round(value);
    $("waterGoalInlineForm").hidden = true;
    renderStats();
    renderGoalProgress();
    renderCharts();
    renderHabitWater();
    scheduleSave();
    toast(`Daily water goal set to ${formatNumber(goals.water)} ml.`);
  }

  function saveHeartRate(event) {
    if (event) event.preventDefault();
    ensureCurrentDay();
    const input = $("heartInput");
    const value = Number(input.value);

    if (input.value.trim() === "" || !Number.isInteger(value) ||
        value < 25 || value > 250) {
      showFieldError("heartError", "Enter a heart rate between 25 and 250 bpm.");
      input.focus();
      return;
    }

    showFieldError("heartError", "");
    pushUndo("Log heart rate");
    const zone = heartRateZone(value);
    data.heartRate = value;
    if (!Array.isArray(data.heartRateReadings)) data.heartRateReadings = [];
    data.heartRateReadings.unshift({
      id: makeId(),
      bpm: value,
      zone: zone.label,
      time: formatClockTime()
    });
    input.value = "";
    refreshData();
    toast(`Heart rate logged: ${value} bpm (${zone.label}).`);
  }

  function deleteHeartRateReading(id) {
    ensureCurrentDay();
    const readings = data.heartRateReadings || [];
    const target = readings.find((item) => item.id === id);
    if (!target) return;

    pushUndo("Remove heart rate reading");
    data.heartRateReadings = readings.filter((item) => item.id !== id);
    data.heartRate = data.heartRateReadings.length ? data.heartRateReadings[0].bpm : null;
    refreshData();
    toast("Heart rate reading removed.");
  }

  function saveCalories(event) {
    if (event) event.preventDefault();
    ensureCurrentDay();
    const calInput = $("calorieInput");
    const activityInput = $("calorieActivityInput");
    const durationInput = $("calorieDurationInput");

    const kcal = Number(calInput.value);
    const rawDuration = durationInput?.value.trim() || "";
    const duration = rawDuration ? Number(rawDuration) : null;
    const activity = (activityInput?.value || "").trim() || "Workout";

    if (calInput.value.trim() === "" || !Number.isFinite(kcal) ||
        kcal < 1 || kcal > 20000) {
      showFieldError("caloriesError", "Enter calories burned between 1 and 20,000 kcal.");
      calInput.focus();
      return;
    }
    if (rawDuration && (!Number.isFinite(duration) || duration < 1 || duration > 1440)) {
      showFieldError("caloriesError", "Duration must be between 1 and 1,440 minutes.");
      durationInput.focus();
      return;
    }

    showFieldError("caloriesError", "");
    pushUndo(`Log ${activity}`);
    const roundedKcal = Math.round(kcal);
    if (!Array.isArray(data.calorieLogs)) data.calorieLogs = [];
    data.calorieLogs.unshift({
      id: makeId(),
      activity,
      duration: duration ? Math.round(duration) : null,
      calories: roundedKcal,
      time: formatClockTime()
    });
    data.calories = Math.max(0, safeNumber(data.calories)) + roundedKcal;

    calInput.value = "";
    if (activityInput) activityInput.value = "";
    if (durationInput) durationInput.value = "";
    refreshData();
    toast(`Logged ${activity}: +${formatNumber(roundedKcal)} kcal.`);
  }

  function deleteCalorieLog(id) {
    ensureCurrentDay();
    const logs = data.calorieLogs || [];
    const entry = logs.find((item) => item.id === id);
    if (!entry) return;

    pushUndo(`Remove ${entry.activity}`);
    data.calorieLogs = logs.filter((item) => item.id !== id);
    data.calories = Math.max(0, safeNumber(data.calories) - safeNumber(entry.calories));
    refreshData();
    toast("Activity entry removed.");
  }

  // -------------------------------------------------------
  // NAVIGATION
  // -------------------------------------------------------
  const pageInfo = {
    overview: ["YOUR PERSONAL FITNESS SPACE", "Overview"],
    analytics: ["PERFORMANCE INSIGHTS", "Analytics"],
    planner: ["MAKE TIME FOR YOURSELF", "Workout planner"],
    habits: ["SMALL ACTIONS ADD UP", "Daily habits"],
    achievements: ["MILESTONES & BADGES", "Achievements"],
    about: ["OUR MOTTO & INTENTION", "About FitTrack"]
  };

  function showPage(page) {
    if (!pageInfo[page]) page = "overview";
    activePage = page;

    document.querySelectorAll(".page").forEach((element) => {
      const isActive = element.id === `page-${page}`;
      element.hidden = !isActive;
      element.classList.toggle("active", isActive);
    });

    document.querySelectorAll(".nav-link").forEach((button) => {
      button.classList.toggle("active", button.dataset.page === page);
    });

    $("pageEyebrow").textContent = pageInfo[page][0];
    $("pageTitle").textContent = pageInfo[page][1];
    $("sidebar").classList.remove("mobile-open");

    if (page === "analytics") renderAnalytics();
    if (page === "planner") renderPlanner();
    if (page === "habits") renderHabits();
    if (page === "achievements") renderAchievements();
  }

  // -------------------------------------------------------
  // CHARTS
  // -------------------------------------------------------
  function getDateSeries(count) {
    const dates = [];
    for (let i = count - 1; i >= 0; i--) dates.push(dateOffset(-i));
    return dates;
  }

  function getDailyRecord(date) {
    return history[date] && typeof history[date] === "object"
      ? history[date] : {};
  }

  function renderBarChart(elementId, values, options = {}) {
    const container = $(elementId);
    if (!container) return;

    if (!values.length) {
      container.innerHTML = '<div class="empty-state">Your chart will appear as you record activity.</div>';
      return;
    }

    const maxValue = Math.max(1, ...values.map((item) => safeNumber(item.value)));
    const showValues = options.showValues !== false;

    container.innerHTML = values.map((item) => {
      const value = Math.max(0, safeNumber(item.value));
      const height = value > 0 ? Math.max(4, value / maxValue * 100) : 2;
      const isToday = item.date === today();

      return `
        <div class="bar-item ${isToday ? "today" : ""}" title="${escapeHTML(item.title || item.label)}: ${formatNumber(value)}">
          ${showValues ? `<span class="bar-value">${escapeHTML(options.formatValue ? options.formatValue(value) : (value ? formatNumber(value) : "—"))}</span>` : ""}
          <div class="bar-track">
            <div class="bar-fill" style="height:${height}%"></div>
          </div>
          <span class="bar-label">${escapeHTML(item.label)}</span>
        </div>`;
    }).join("");
  }

  function renderCharts() {
    const dates = getDateSeries(7);
    const metricMeta = {
      steps: { title: "Weekly steps", legend: "Daily steps (last 7 days)", unit: "steps", cls: "chart-steps" },
      water: { title: "Weekly water intake", legend: "Daily water in ml (last 7 days)", unit: "ml", cls: "chart-water" },
      calories: { title: "Weekly calories burned", legend: "Daily kcal burned (last 7 days)", unit: "kcal", cls: "chart-calories" }
    };
    const meta = metricMeta[weeklyChartMetric] || metricMeta.steps;
    const weeklyValues = dates.map((date) => ({
      date,
      label: shortDay(date),
      value: safeNumber(getDailyRecord(date)[weeklyChartMetric]),
      title: `${formatDate(date, { month: "short", day: "numeric" })} (${meta.unit})`
    }));

    if ($("weeklyTrendTitle")) $("weeklyTrendTitle").textContent = meta.title;
    if ($("weeklyTrendLegend")) $("weeklyTrendLegend").textContent = meta.legend;
    const chartEl = $("overviewWeeklyChart");
    if (chartEl) {
      chartEl.classList.remove("chart-steps", "chart-water", "chart-calories");
      chartEl.classList.add(meta.cls);
    }
    const dot = $("weeklyTrendDot");
    if (dot) {
      dot.classList.remove("dot-steps", "dot-water", "dot-calories");
      dot.classList.add(`dot-${weeklyChartMetric}`);
    }

    renderBarChart("overviewWeeklyChart", weeklyValues, { showValues: true });

    const habitValues = dates.map((date) => {
      const list = getHabitList();
      const log = habitLog[date] || {};
      const done = list.filter((habit) => Boolean(log[habit.id])).length;
      return {
        date,
        label: shortDay(date),
        value: list.length ? done / list.length * 100 : 0,
        title: `${done} of ${list.length} habits`
      };
    });

    renderBarChart("habitWeekChart", habitValues, {
      showValues: false,
      formatValue: (value) => `${Math.round(value)}%`
    });
  }

  function renderGoalProgress() {
    const entries = [
      { label: "Daily steps", key: "steps", goal: goals.steps, color: "" },
      { label: "Water intake", key: "water", goal: goals.water, color: "goal-blue" },
      { label: "Calories burned", key: "calories", goal: goals.calories, color: "goal-orange" }
    ];

    $("goalProgressList").innerHTML = entries.map((entry) => {
      const current = safeNumber(data[entry.key]);
      const goal = Math.max(1, safeNumber(entry.goal, 1));
      const percent = Math.min(100, Math.round(current / goal * 100));
      const unit = entry.key === "steps" ? "steps" : entry.key === "water" ? "ml" : "kcal";

      return `
        <div class="${entry.color}">
          <div class="goal-progress-head">
            <span>${escapeHTML(entry.label)}</span>
            <span>${formatNumber(current)} / ${formatNumber(goal)} ${unit}</span>
          </div>
          <div class="wide-progress"><span style="width:${percent}%"></span></div>
        </div>`;
    }).join("");
  }

  function completedWorkoutsInRange(dates) {
    const set = new Set(dates);
    return workouts.filter((workout) => {
      const date = workout.date || workout.completedAt?.slice(0, 10);
      return date && set.has(date) &&
        (workout.completed !== false || workout.completedAt);
    });
  }

  function durationMinutes(workout) {
    return Math.max(0, safeNumber(workout.duration ?? workout.minutes));
  }

  function getAnalyticsBuckets(mode) {
    const now = new Date();
    const buckets = [];
    const makeDate = (year, month, day) => new Date(year, month, day);
    const dateKey = (date) => localDateString(date);
    const addDays = (date, days) => {
      const result = new Date(date);
      result.setDate(result.getDate() + days);
      return result;
    };

    if (mode === "daily") {
      for (let i = 29; i >= 0; i--) {
        const date = addDays(now, -i);
        const key = dateKey(date);
        buckets.push({ key, label: formatDate(key, { month: "short", day: "numeric" }), start: key, end: key });
      }
    } else if (mode === "weekly") {
      const currentMonday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const dayFromMonday = (currentMonday.getDay() + 6) % 7;
      currentMonday.setDate(currentMonday.getDate() - dayFromMonday);
      for (let i = 11; i >= 0; i--) {
        const startDate = addDays(currentMonday, -7 * i);
        const endDate = addDays(startDate, 6);
        const start = dateKey(startDate);
        const end = dateKey(endDate);
        buckets.push({ key: start, label: `${formatDate(start, { month: "short", day: "numeric" })} – ${formatDate(end, { month: "short", day: "numeric" })}`, start, end });
      }
    } else if (mode === "monthly") {
      for (let i = 11; i >= 0; i--) {
        const date = makeDate(now.getFullYear(), now.getMonth() - i, 1);
        const startDate = makeDate(date.getFullYear(), date.getMonth(), 1);
        const endDate = makeDate(date.getFullYear(), date.getMonth() + 1, 0);
        const start = dateKey(startDate);
        const end = dateKey(endDate);
        buckets.push({ key: start, label: date.toLocaleDateString(undefined, { month: "short", year: "2-digit" }), start, end });
      }
    } else {
      for (let i = 11; i >= 0; i--) {
        const date = makeDate(now.getFullYear(), now.getMonth() - i, 1);
        const start = dateKey(makeDate(date.getFullYear(), date.getMonth(), 1));
        const end = dateKey(makeDate(date.getFullYear(), date.getMonth() + 1, 0));
        buckets.push({ key: start, label: date.toLocaleDateString(undefined, { month: "short", year: "2-digit" }), start, end });
      }
    }
    return buckets;
  }

  function dateIsWithin(date, start, end) {
    return Boolean(date && date >= start && date <= end);
  }

  function renderAnalytics() {
    if (!$("analyticsStepsChart")) return;

    const mode = ["daily", "weekly", "monthly"].includes(analyticsRange) ? analyticsRange : "daily";
    const metric = ["steps", "water", "calories"].includes(analyticsMetric) ? analyticsMetric : "steps";
    const chartElement = $("analyticsStepsChart");
    const chartEmpty = $("analyticsChartEmpty");

    const buckets = getAnalyticsBuckets(mode);
    const allDates = Object.keys(history).filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date));
    const chartLabel = (bucket) => mode === "daily" ? shortDay(bucket.start) : bucket.label;
    const completed = workouts.filter((workout) => {
      const date = workout.date || workout.completedAt?.slice(0, 10);
      return date && (workout.completed !== false || workout.completedAt);
    });

    const unitMap = { steps: "steps", water: "ml", calories: "kcal" };
    const graphValues = buckets.map((bucket) => {
      let value = 0;
      if (mode === "daily") {
        value = safeNumber(getDailyRecord(bucket.start)[metric]);
      } else {
        value = allDates
          .filter((date) => dateIsWithin(date, bucket.start, bucket.end))
          .reduce((sum, date) => sum + safeNumber(getDailyRecord(date)[metric]), 0);
      }
      return { date: bucket.start, label: chartLabel(bucket), value, title: `${bucket.label} (${unitMap[metric]})` };
    });

    const hasRecordedMetric = graphValues.some((item) => safeNumber(item.value) > 0);
    if (chartElement) {
      chartElement.hidden = !hasRecordedMetric;
      chartElement.classList.remove("chart-steps", "chart-water", "chart-calories");
      chartElement.classList.add(`chart-${metric}`);
    }
    if (chartEmpty) chartEmpty.hidden = hasRecordedMetric;
    if (hasRecordedMetric) {
      renderBarChart("analyticsStepsChart", graphValues, { showValues: false });
    } else if (chartElement) {
      chartElement.innerHTML = "";
    }

    const peakVal = Math.max(0, ...graphValues.map((item) => safeNumber(item.value)));
    const nonZeroVals = graphValues.filter((item) => safeNumber(item.value) > 0);
    const avgVal = nonZeroVals.length
      ? Math.round(nonZeroVals.reduce((sum, item) => sum + safeNumber(item.value), 0) / nonZeroVals.length)
      : 0;
    if ($("analyticsPeakValue")) $("analyticsPeakValue").textContent = `${formatNumber(peakVal)} ${unitMap[metric]}`;
    if ($("analyticsAvgValue")) $("analyticsAvgValue").textContent = `${formatNumber(avgVal)} ${unitMap[metric]}`;

    const chartTitles = {
      daily: {
        steps: ["Daily steps (30d)", "Your recorded steps for each day."],
        water: ["Daily hydration (30d)", "Millilitres logged each day."],
        calories: ["Daily calories burned (30d)", "Calories burned across daily activities."]
      },
      weekly: {
        steps: ["Weekly steps (12w)", "Total recorded steps per week."],
        water: ["Weekly hydration (12w)", "Total water intake per week."],
        calories: ["Weekly calories burned (12w)", "Total calories burned per week."]
      },
      monthly: {
        steps: ["Monthly steps (12m)", "Total recorded steps per month."],
        water: ["Monthly hydration (12m)", "Total water intake per month."],
        calories: ["Monthly calories burned (12m)", "Total calories burned per month."]
      }
    };
    if ($("analyticsChartTitle")) $("analyticsChartTitle").textContent = chartTitles[mode][metric][0];
    if ($("analyticsChartSubtitle")) $("analyticsChartSubtitle").textContent = chartTitles[mode][metric][1];

    const selectedDates = allDates.filter((date) => buckets.some((bucket) => dateIsWithin(date, bucket.start, bucket.end)));
    const activeDayCount = selectedDates.filter((date) => {
      const rec = getDailyRecord(date);
      return safeNumber(rec.steps) > 0 || safeNumber(rec.water) > 0 || safeNumber(rec.calories) > 0;
    }).length;
    if ($("analyticsActiveDays")) $("analyticsActiveDays").textContent = String(activeDayCount);

    const totalSteps = selectedDates.reduce((sum, date) => sum + safeNumber(getDailyRecord(date).steps), 0);
    const totalWater = selectedDates.reduce((sum, date) => sum + safeNumber(getDailyRecord(date).water), 0);
    const totalCalories = selectedDates.reduce((sum, date) => sum + safeNumber(getDailyRecord(date).calories), 0);
    const totalDist = estimateDistance(totalSteps);
    const totalMinutes = completed.filter((workout) => {
      const date = workout.date || workout.completedAt?.slice(0, 10);
      return buckets.some((bucket) => dateIsWithin(date, bucket.start, bucket.end));
    }).reduce((sum, workout) => sum + durationMinutes(workout), 0);
    const totalWorkoutCount = completed.filter((workout) => {
      const date = workout.date || workout.completedAt?.slice(0, 10);
      return buckets.some((bucket) => dateIsWithin(date, bucket.start, bucket.end));
    }).length;

    let habitSlots = 0;
    let habitDone = 0;
    const habitList = getHabitList();
    selectedDates.forEach((date) => {
      const log = habitLog[date] || {};
      habitSlots += habitList.length;
      habitDone += habitList.filter((habit) => Boolean(log[habit.id])).length;
    });

    if ($("analyticsSteps")) $("analyticsSteps").textContent = formatNumber(totalSteps);
    if ($("analyticsDistanceSub")) $("analyticsDistanceSub").textContent = `${totalDist.km.toFixed(1)} km · ${totalDist.mi.toFixed(1)} mi`;
    if ($("analyticsWaterTotal")) $("analyticsWaterTotal").innerHTML = `${formatNumber(totalWater)} <small>ml</small>`;
    if ($("analyticsWaterAvg")) {
      const avgWater = activeDayCount ? Math.round(totalWater / activeDayCount) : 0;
      $("analyticsWaterAvg").textContent = `Avg ${formatNumber(avgWater)} ml / active day`;
    }
    if ($("analyticsCaloriesTotal")) $("analyticsCaloriesTotal").innerHTML = `${formatNumber(totalCalories)} <small>kcal</small>`;
    if ($("analyticsWorkoutsSub")) $("analyticsWorkoutsSub").textContent = `${formatNumber(totalWorkoutCount)} workout${totalWorkoutCount === 1 ? "" : "s"} · ${formatNumber(totalMinutes)} min`;
    if ($("analyticsWorkouts")) $("analyticsWorkouts").textContent = formatNumber(totalWorkoutCount);
    if ($("analyticsMinutes")) $("analyticsMinutes").textContent = `${formatNumber(totalMinutes)} min`;
    if ($("analyticsHabitRate")) $("analyticsHabitRate").textContent = `${habitSlots ? Math.round(habitDone / habitSlots * 100) : 0}%`;

    if ($("analyticsGoalBreakdown")) {
      const denom = Math.max(1, selectedDates.length);
      const stepHits = selectedDates.filter((d) => safeNumber(getDailyRecord(d).steps) >= safeNumber(goals.steps, 8000)).length;
      const waterHits = selectedDates.filter((d) => safeNumber(getDailyRecord(d).water) >= safeNumber(goals.water, 2500)).length;
      const calHits = selectedDates.filter((d) => safeNumber(getDailyRecord(d).calories) >= safeNumber(goals.calories, 500)).length;
      const breakdown = [
        { label: "Step goal hit", hits: stepHits, cls: "" },
        { label: "Water goal hit", hits: waterHits, cls: "goal-blue" },
        { label: "Calorie goal hit", hits: calHits, cls: "goal-orange" }
      ];
      $("analyticsGoalBreakdown").innerHTML = breakdown.map((row) => {
        const pct = selectedDates.length ? Math.round((row.hits / denom) * 100) : 0;
        return `
          <div class="${row.cls}">
            <div class="goal-progress-head">
              <span>${escapeHTML(row.label)}</span>
              <span>${row.hits} / ${selectedDates.length} day${selectedDates.length === 1 ? "" : "s"} (${pct}%)</span>
            </div>
            <div class="wide-progress"><span style="width:${pct}%"></span></div>
          </div>`;
      }).join("");
    }

    const titles = {
      daily: "Recorded history (last 30 days)",
      weekly: "Weekly summary (last 12 weeks)",
      monthly: "Monthly summary (last 12 months)"
    };
    if ($("analyticsHistoryTitle")) $("analyticsHistoryTitle").textContent = titles[mode] || titles.daily;

    const allRows = buckets.slice().reverse().map((bucket) => {
      const dates = allDates.filter((date) => dateIsWithin(date, bucket.start, bucket.end));
      const sums = dates.reduce((result, date) => {
        const record = getDailyRecord(date);
        result.steps += safeNumber(record.steps);
        result.water += safeNumber(record.water);
        result.calories += safeNumber(record.calories);
        return result;
      }, { steps: 0, water: 0, calories: 0 });
      const sessionCount = completed.filter((workout) => {
        const date = workout.date || workout.completedAt?.slice(0, 10);
        return dateIsWithin(date, bucket.start, bucket.end);
      }).length;
      const label = mode === "daily"
        ? formatDate(bucket.start, { weekday: "short", day: "numeric", month: "short" })
        : bucket.label;
      const goalsHit = (mode === "daily")
        ? [
            sums.steps >= safeNumber(goals.steps, 8000),
            sums.water >= safeNumber(goals.water, 2500),
            sums.calories >= safeNumber(goals.calories, 500)
          ].filter(Boolean).length
        : null;
      const hasActivity = sums.steps > 0 || sums.water > 0 || sums.calories > 0 || sessionCount > 0;
      return { label, sums, sessionCount, goalsHit, hasActivity };
    });

    const filteredRows = analyticsHistoryFilter === "active"
      ? allRows.filter((row) => row.hasActivity)
      : allRows;

    const visibleRows = (!analyticsHistoryExpanded && filteredRows.length > 7)
      ? filteredRows.slice(0, 7)
      : filteredRows;

    if ($("analyticsHistorySubtitle")) {
      $("analyticsHistorySubtitle").textContent = analyticsHistoryFilter === "active"
        ? `${filteredRows.length} active period${filteredRows.length === 1 ? "" : "s"} with logged activity`
        : `Showing ${visibleRows.length} of ${filteredRows.length} periods`;
    }

    const toggleBtn = $("analyticsHistoryToggleBtn");
    if (toggleBtn) {
      toggleBtn.hidden = filteredRows.length <= 7;
      toggleBtn.textContent = analyticsHistoryExpanded ? "Show latest 7" : `Show all (${filteredRows.length})`;
    }

    if (!visibleRows.length) {
      $("analyticsHistory").innerHTML = `<tr><td colspan="6" class="history-empty-cell">No recorded activity in this range yet. Log steps, water, calories, or a workout to see it here.</td></tr>`;
      return;
    }

    $("analyticsHistory").innerHTML = visibleRows.map((row) => `
      <tr>
        <td class="history-date-cell">${escapeHTML(row.label)}</td>
        <td>${row.sums.steps ? formatNumber(row.sums.steps) : "—"}</td>
        <td>${row.sums.water ? `${formatNumber(row.sums.water)} ml` : "—"}</td>
        <td>${row.sums.calories ? `${formatNumber(row.sums.calories)} kcal` : "—"}</td>
        <td>${row.sessionCount ? `<span class="table-badge">${row.sessionCount}</span>` : "—"}</td>
        <td>${row.goalsHit !== null ? `<span class="goal-count-pill ${row.goalsHit === 3 ? "all-hit" : row.goalsHit > 0 ? "some-hit" : ""}">${row.goalsHit}/3</span>` : "—"}</td>
      </tr>`).join("");
  }

  // -------------------------------------------------------
  // WORKOUT TIMER AND WORKOUT RECORDS
  // -------------------------------------------------------
  function formatTime(seconds) {
    const safe = Math.max(0, Math.floor(seconds));
    const hours = Math.floor(safe / 3600);
    const minutes = Math.floor((safe % 3600) / 60);
    const secs = safe % 60;
    return [hours, minutes, secs].map((n) => String(n).padStart(2, "0")).join(":");
  }

  function updateWorkoutTimerButtons() {
    $("startWorkout").disabled = workoutSessionActive && !workoutPaused;
    $("pauseWorkout").disabled = !workoutSessionActive;
    $("pauseWorkout").textContent = workoutPaused ? "Resume" : "Pause";
    $("stopWorkout").disabled = !workoutSessionActive;
  }

  function startWorkout() {
    if (workoutSessionActive && !workoutPaused) return;
    workoutSessionActive = true;
    workoutPaused = false;
    workoutStartedAt = Date.now() - workoutSeconds * 1000;
    if (workoutTimer) clearInterval(workoutTimer);
    workoutTimer = setInterval(() => {
      workoutSeconds = Math.floor((Date.now() - workoutStartedAt) / 1000);
      $("timerDisplay").textContent = formatTime(workoutSeconds);
    }, 250);
    updateWorkoutTimerButtons();
    message("workoutMessage", "Timer running. Pause whenever you need a break, or stop and save when finished.");
  }

  function pauseWorkout() {
    if (!workoutSessionActive) return;
    if (!workoutPaused) {
      workoutSeconds = Math.floor((Date.now() - workoutStartedAt) / 1000);
      clearInterval(workoutTimer);
      workoutTimer = null;
      workoutPaused = true;
      $("timerDisplay").textContent = formatTime(workoutSeconds);
      message("workoutMessage", "Timer paused. Resume when you're ready, or stop and save.");
    } else {
      startWorkout();
      return;
    }
    updateWorkoutTimerButtons();
  }

  async function finishWorkout() {
    if (!workoutSessionActive) return;
    if (workoutTimer) clearInterval(workoutTimer);
    workoutTimer = null;
    if (!workoutPaused && workoutStartedAt) {
      workoutSeconds = Math.floor((Date.now() - workoutStartedAt) / 1000);
    }

    const secondsRecorded = workoutSeconds;
    const minutes = Math.max(1, Math.round(secondsRecorded / 60));
    const record = {
      id: makeId(),
      name: activeWorkoutDetails.name || "Timer workout",
      type: activeWorkoutDetails.type || "General",
      date: today(),
      duration: minutes,
      minutes,
      completed: true,
      completedAt: new Date().toISOString(),
      notes: activeWorkoutDetails.notes || "Recorded using the workout timer.",
      ...(activeWorkoutDetails.plannerId ? { plannerId: activeWorkoutDetails.plannerId } : {})
    };

    workouts.push(record);
    if (activeWorkoutDetails.plannerId) {
      const plannedItem = planner.find((item) => item.id === activeWorkoutDetails.plannerId);
      if (plannedItem) {
        plannedItem.completed = true;
        plannedItem.completedAt = record.completedAt;
      }
    }
    workoutSeconds = 0;
    workoutStartedAt = 0;
    workoutSessionActive = false;
    workoutPaused = false;
    activeWorkoutDetails = { name: "Timer workout", type: "General", notes: "Recorded using the workout timer.", plannerId: null };

    $("timerDisplay").textContent = "00:00:00";
    updateWorkoutTimerButtons();

    renderAll();
    const saved = await saveCloud();
    message("workoutMessage",
      saved ? `Workout stopped and saved — ${minutes} minute${minutes === 1 ? "" : "s"}.` :
        "Workout recorded, but cloud saving failed. Please check your connection.",
      !saved);
    toast(saved ? "Workout stopped and saved!" : "Workout saved locally; cloud sync failed.", !saved);
  }

  // -------------------------------------------------------
  // PLANNER
  // -------------------------------------------------------
  function showPlannerForm(item = null) {
    $("plannerFormPanel").hidden = false;
    $("plannerFormTitle").textContent = item ? "Edit workout" : "Plan a workout";
    $("plannerEditId").value = item?.id || "";
    $("plannerName").value = item?.name || "";
    $("plannerType").value = item?.type || "Strength";
    $("plannerDate").value = item?.date || today();
    $("plannerDuration").value = item?.duration || 30;
    $("plannerNotes").value = item?.notes || "";
    $("plannerFormPanel").scrollIntoView({ behavior: "smooth", block: "start" });
    $("plannerName").focus();
  }

  function closePlannerForm() {
    $("plannerFormPanel").hidden = true;
    $("plannerForm").reset();
    $("plannerEditId").value = "";
    $("plannerDate").value = today();
    $("plannerDuration").value = 30;
  }

  function savePlannerItem(event) {
    event.preventDefault();

    const id = $("plannerEditId").value;
    const name = $("plannerName").value.trim();
    const type = $("plannerType").value;
    const date = $("plannerDate").value;
    const duration = Number($("plannerDuration").value);
    const notes = $("plannerNotes").value.trim();

    if (!name || !date || !Number.isFinite(duration) ||
        duration < 1 || duration > 600) {
      toast("Enter a workout name, date, and duration from 1 to 600 minutes.", true);
      return;
    }

    const existing = planner.find((item) => item.id === id);
    const record = {
      id: id || makeId(),
      name,
      type,
      date,
      duration,
      notes,
      completed: existing ? existing.completed : false,
      completedAt: existing ? existing.completedAt : null
    };

    if (existing) {
      planner = planner.map((item) => item.id === id ? record : item);
    } else {
      planner.push(record);
    }

    closePlannerForm();
    renderAll();
    scheduleSave();
    toast(existing ? "Workout plan updated." : "Workout added to your plan.");
  }

  const weekDayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

  function formatDateInput(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  function renderWeekPlannerDays() {
    const startValue = $("weekStartDate").value || today();
    const start = parseLocalDate(startValue);
    const dayTypes = ["Strength", "Cardio", "Walking", "Running", "Cycling", "Yoga", "Mobility", "Other"];
    $("weekPlannerDays").innerHTML = Array.from({ length: 7 }, (_, index) => {
      const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index);
      const weekdayLabel = date.toLocaleDateString(undefined, { weekday: "long" });
      const dateLabel = date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
      return `<div class="week-day-row">
        <div class="week-day-date"><span class="week-day-number">DAY ${index + 1}</span><strong>${escapeHTML(weekdayLabel)}</strong><span class="week-day-date-label">${escapeHTML(dateLabel)}</span></div>
        <label>Workout name<input type="text" maxlength="80" data-week-name="${index}" placeholder="${index === 0 ? "e.g. Full body strength" : "Rest day (leave blank)"}"></label>
        <label>Type<select data-week-type="${index}">${dayTypes.map((type) => `<option${type === "Strength" ? " selected" : ""}>${escapeHTML(type)}</option>`).join("")}</select></label>
        <label>Minutes<input type="number" data-week-duration="${index}" min="1" max="600" value="30"></label>
        <label class="week-notes-label">Exercises / notes<input type="text" data-week-notes="${index}" maxlength="500" placeholder="Optional"></label>
      </div>`;
    }).join("");
  }

  function showWeekPlanner() {
    closePlannerForm();
    $("weekPlannerPanel").hidden = false;
    $("weekStartDate").value = today();
    renderWeekPlannerDays();
    $("weekPlannerPanel").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function closeWeekPlanner() {
    $("weekPlannerPanel").hidden = true;
    $("weekPlannerForm").reset();
    $("weekPlannerDays").innerHTML = "";
  }

  function saveWeekPlanner(event) {
    event.preventDefault();
    const startValue = $("weekStartDate").value;
    if (!startValue) {
      toast("Choose the first date of your week.", true);
      return;
    }
    const start = parseLocalDate(startValue);
    const entries = [];
    for (let index = 0; index < 7; index += 1) {
      const name = $(`weekPlannerDays`).querySelector(`[data-week-name="${index}"]`).value.trim();
      if (!name) continue;
      const duration = Number($("weekPlannerDays").querySelector(`[data-week-duration="${index}"]`).value);
      if (!Number.isFinite(duration) || duration < 1 || duration > 600) {
        toast(`Enter a duration from 1 to 600 minutes for day ${index + 1}.`, true);
        return;
      }
      const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index);
      entries.push({
        id: makeId(), name,
        type: $(`weekPlannerDays`).querySelector(`[data-week-type="${index}"]`).value,
        date: formatDateInput(date), duration,
        notes: $(`weekPlannerDays`).querySelector(`[data-week-notes="${index}"]`).value.trim(),
        completed: false, completedAt: null
      });
    }
    if (!entries.length) {
      toast("Add at least one workout. Leave rest days blank.", true);
      return;
    }
    planner.push(...entries);
    closeWeekPlanner();
    renderAll();
    saveCloud().then((saved) => {
      toast(saved ? `${entries.length} weekly workout${entries.length === 1 ? "" : "s"} saved.` : "Weekly plan saved locally, but cloud sync failed.", !saved);
    });
  }

  function completePlannerItem(id) {
    const item = planner.find((entry) => entry.id === id);
    if (!item || item.completed) return;

    item.completed = true;
    item.completedAt = new Date().toISOString();

    workouts.push({
      id: makeId(),
      plannerId: item.id,
      name: item.name,
      type: item.type,
      date: item.date,
      duration: item.duration,
      minutes: item.duration,
      notes: item.notes,
      completed: true,
      completedAt: item.completedAt
    });

    renderAll();
    saveCloud().then((saved) => {
      toast(saved ? "Workout completed. Great work!" : "Completed, but cloud sync failed.", !saved);
    });
  }

  function startPlannerWorkout(id) {
    const item = planner.find((entry) => entry.id === id);
    if (!item || item.completed) return;
    if (workoutSessionActive) {
      toast("Stop or save the current timer before starting another workout.", true);
      return;
    }
    activeWorkoutDetails = { name: item.name, type: item.type, notes: item.notes || `Started from workout planner: ${item.name}`, plannerId: item.id };
    workoutSeconds = 0;
    workoutStartedAt = 0;
    $("timerDisplay").textContent = "00:00:00";
    startWorkout();
    $("workoutMessage").scrollIntoView({ behavior: "smooth", block: "center" });
    toast(`Started: ${item.name}`);
  }

  async function deletePlannerItem(id) {
    const item = planner.find((entry) => entry.id === id);
    if (!item) return;

    const ok = await showConfirmModal({
      title: "Delete workout?",
      messageText: `Remove "${item.name}" from your workout planner?`,
      okLabel: "Delete",
      isDanger: true
    });
    if (!ok) return;

    planner = planner.filter((entry) => entry.id !== id);
    renderAll();
    scheduleSave();
    toast("Workout removed from planner.");
  }

  function editPlannerItem(id) {
    const item = planner.find((entry) => entry.id === id);
    if (item) showPlannerForm(item);
  }

  function renderPlanner() {
    const upcoming = planner.filter((item) => !item.completed && item.date >= today());
    const completedPlanner = planner.filter((item) => item.completed);
    const totalMinutes = workouts.reduce((sum, item) => sum + durationMinutes(item), 0);

    $("plannedCount").textContent = upcoming.length;
    $("completedCount").textContent = completedPlanner.length;
    $("plannerMinutes").textContent = formatNumber(totalMinutes);

    let visible = [...planner];
    if (plannerFilter === "upcoming") {
      visible = visible.filter((item) => !item.completed && item.date >= today());
    } else if (plannerFilter === "completed") {
      visible = visible.filter((item) => item.completed);
    }

    visible.sort((a, b) => a.date.localeCompare(b.date));

    if (!visible.length) {
      $("plannerList").innerHTML =
        `<div class="empty-state">No workouts here yet.<br>Plan a session and it will appear in your schedule.</div>`;
      return;
    }

    $("plannerList").innerHTML = visible.map((item) => {
      const date = parseLocalDate(item.date);
      const dayNumber = date.getDate();
      const month = date.toLocaleDateString(undefined, { month: "short" });
      const stateLabel = item.completed ? "Completed" :
        item.date < today() ? "Past due" : "Planned";

      return `
        <article class="planner-card ${item.completed ? "completed" : ""}">
          <div class="planner-date-block">
            <strong>${dayNumber}</strong><span>${escapeHTML(month)}</span>
          </div>
          <div class="planner-details">
            <h4>${escapeHTML(item.name)}</h4>
            ${item.notes ? `<p>${escapeHTML(item.notes)}</p>` : ""}
            <div class="planner-meta">
              <span>${escapeHTML(item.type)}</span>
              <span>${formatNumber(item.duration)} min</span>
              <span>${escapeHTML(stateLabel)}</span>
            </div>
          </div>
          <div class="planner-actions">
            ${!item.completed ? `<button type="button" data-plan-action="start" data-id="${escapeHTML(item.id)}">Start</button><button type="button" data-plan-action="complete" data-id="${escapeHTML(item.id)}">Complete</button>` : ""}
            <button type="button" data-plan-action="edit" data-id="${escapeHTML(item.id)}">Edit</button>
            <button type="button" class="danger-action" data-plan-action="delete" data-id="${escapeHTML(item.id)}" aria-label="Delete workout">Delete</button>
          </div>
        </article>`;
    }).join("");
  }

  function renderUpcoming() {
    const list = planner
      .filter((item) => !item.completed && item.date >= today())
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, 3);

    $("overviewUpcoming").innerHTML = list.length ? list.map((item) => `
      <div class="stack-item">
        <div class="stack-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
        </div>
        <div class="stack-copy">
          <strong>${escapeHTML(item.name)}</strong>
          <span>${escapeHTML(item.type)} · ${formatNumber(item.duration)} min</span>
        </div>
        <span class="stack-date">${escapeHTML(formatDate(item.date))}</span>
      </div>`).join("") :
      `<div class="empty-state">Your schedule is clear.<br>Plan a workout to get started.</div>`;
  }

  // -------------------------------------------------------
  // HABITS, WATER, BODY WEIGHT
  // -------------------------------------------------------
  function getHabitList() {
    return [...defaultHabits, ...customHabits];
  }

  function currentHabitLog() {
    if (!habitLog[today()] || typeof habitLog[today()] !== "object") {
      habitLog[today()] = {};
    }
    return habitLog[today()];
  }

  function renderHabitWater() {
    if (!$("habitWaterCount")) return;

    const current = safeNumber(data.water);
    const target = Math.max(1, safeNumber(goals.water, 2500));
    const percent = Math.min(100, Math.round(current / target * 100));

    $("habitWaterCount").textContent = `${formatNumber(current)} ml`;
    $("habitWaterGoal").textContent = `${formatNumber(target)} ml`;
    $("habitWaterBar").style.width = `${percent}%`;
    if ($("habitWaterProgress")) {
      $("habitWaterProgress").setAttribute("aria-valuenow", String(current));
      $("habitWaterProgress").setAttribute("aria-valuemax", String(target));
    }
    if ($("habitWaterFillVisual")) {
      $("habitWaterFillVisual").style.height = `${percent}%`;
    }
    if ($("habitWaterPercentBadge")) {
      $("habitWaterPercentBadge").textContent = `${percent}%`;
    }
    if ($("habitWaterStatusPill")) {
      $("habitWaterStatusPill").textContent =
        percent >= 100 ? "Goal reached!" :
        percent >= 75 ? "Almost there" :
        percent >= 40 ? "On track" : "Getting started";
    }
  }

  function addWater(amount) {
    ensureCurrentDay();
    pushUndo(amount > 0 ? `+${amount} ml water` : `${amount} ml water`);
    data.water = Math.max(0, safeNumber(data.water) + amount);
    showFieldError("waterError", "");
    showFieldError("habitWaterError", "");
    refreshData();
    renderHabits();
    renderAchievements();
    renderOverviewAchievements();
    toast(amount > 0 ? `+${formatNumber(amount)} ml water added.` : `${formatNumber(Math.abs(amount))} ml water removed.`);
  }

  function addCustomWater(inputId, direction, errorId = "waterError") {
    ensureCurrentDay();
    const input = $(inputId);
    if (!input) return;

    const rawValue = input.value.trim();
    const amount = Number(rawValue);
    if (!rawValue || !Number.isInteger(amount) || amount < 1 || amount > 100000) {
      showFieldError(errorId, "Enter a whole-number amount from 1 to 100,000 ml.");
      input.focus();
      return;
    }

    showFieldError(errorId, "");
    addWater(amount * direction);
    input.value = "";
  }

  function renderHabits() {
    renderHabitWater();

    const list = getHabitList();
    const log = currentHabitLog();
    const done = list.filter((habit) => Boolean(log[habit.id])).length;

    $("habitCompletion").textContent = `${done} / ${list.length}`;
    if ($("heroHabitPill")) $("heroHabitPill").textContent = `${done} / ${list.length} habits done`;

    $("habitChecklist").innerHTML = list.map((habit) => {
      const checked = Boolean(log[habit.id]);
      const isCustom = customHabits.some((item) => item.id === habit.id);

      return `
        <div class="habit-row">
          <button class="habit-check ${checked ? "checked" : ""}" type="button"
                  data-habit-toggle="${escapeHTML(habit.id)}"
                  aria-label="${checked ? "Uncheck" : "Check"} ${escapeHTML(habit.title)}"
                  aria-pressed="${checked}">${checked ? "✓" : ""}</button>
          <span class="habit-row-copy ${checked ? "done" : ""}">${escapeHTML(habit.title)}</span>
          ${isCustom ? `<button class="habit-delete" type="button" data-habit-delete="${escapeHTML(habit.id)}" aria-label="Delete habit">×</button>` : ""}
        </div>`;
    }).join("");

    renderWeightHistory();
    renderCharts();
  }

  function toggleHabit(id) {
    const log = currentHabitLog();
    log[id] = !Boolean(log[id]);
    renderHabits();
    renderAchievements();
    renderOverviewAchievements();
    renderAnalytics();
    scheduleSave();
  }

  function addCustomHabit(event) {
    if (event) event.preventDefault();
    const input = $("newHabitInput");
    const title = input.value.trim();

    if (title.length < 2) {
      message("habitMessage", "Enter a habit with at least 2 characters.", true);
      input.focus();
      return;
    }
    if (getHabitList().some((habit) => habit.title.toLowerCase() === title.toLowerCase())) {
      message("habitMessage", "That habit already exists.", true);
      input.focus();
      return;
    }

    message("habitMessage", "");
    customHabits.push({ id: makeId(), title, icon: "star" });
    input.value = "";
    renderHabits();
    scheduleSave();
    toast("New habit added.");
  }

  async function deleteCustomHabit(id) {
    if (!customHabits.some((habit) => habit.id === id)) return;
    const ok = await showConfirmModal({
      title: "Remove custom habit?",
      messageText: "Past daily habit check-offs will be preserved in your history.",
      okLabel: "Remove",
      isDanger: true
    });
    if (!ok) return;

    customHabits = customHabits.filter((habit) => habit.id !== id);
    renderHabits();
    renderAchievements();
    scheduleSave();
    toast("Habit removed.");
  }

  // -------------------------------------------------------
  // BMI CALCULATOR AND WATER REMINDERS
  // -------------------------------------------------------
  function bmiCategory(value) {
    if (value < 18.5) return "Below the usual adult range";
    if (value < 25) return "Within the usual adult range";
    if (value < 30) return "Above the usual adult range";
    return "High BMI range";
  }

  function renderBMI() {
    if ($("bmiHeight") && heightCm) $("bmiHeight").value = heightCm;
    if ($("bmiWeight") && weight) $("bmiWeight").value = weight;
    if (heightCm && weight && $("bmiValue")) {
      const bmi = weight / ((heightCm / 100) ** 2);
      $("bmiValue").textContent = bmi.toFixed(1);
      $("bmiCategory").textContent = bmiCategory(bmi);
      $("bmiNote").textContent = "Adult BMI categories are approximate and do not diagnose health conditions.";
      if ($("bmiScaleMarker")) {
        const pct = Math.max(2, Math.min(98, ((bmi - 15) / 20) * 100));
        $("bmiScaleMarker").style.left = `${pct}%`;
        $("bmiScaleMarker").hidden = false;
      }
    }
  }

  function calculateBMI(event) {
    event.preventDefault();
    const height = Number($("bmiHeight").value);
    const bodyMass = Number($("bmiWeight").value);
    if (!Number.isFinite(height) || height < 80 || height > 250) {
      message("bmiMessage", "Enter a height between 80 and 250 cm.", true);
      return;
    }
    if (!Number.isFinite(bodyMass) || bodyMass < 20 || bodyMass > 300) {
      message("bmiMessage", "Enter a weight between 20 and 300 kg.", true);
      return;
    }
    heightCm = Math.round(height * 10) / 10;
    weight = Math.round(bodyMass * 10) / 10;
    const existingIndex = weightHistory.findIndex((entry) => entry.date === today());
    if (existingIndex >= 0) weightHistory[existingIndex].weight = weight;
    else weightHistory.unshift({ date: today(), weight });
    weightHistory.sort((a, b) => b.date.localeCompare(a.date));
    renderBMI();
    renderWeightHistory();
    renderAchievements();
    scheduleSave();
    message("bmiMessage", "BMI calculated. Your height and weight have been saved.");
  }

  function renderWaterReminderSettings() {
    if (!$("waterReminderInterval")) return;
    $("waterReminderInterval").value = waterReminderSettings.intervalMinutes;
    $("waterReminderEnabled").checked = waterReminderSettings.enabled;
    if ($("enableBrowserNotifications")) {
      const supported = "Notification" in window;
      $("enableBrowserNotifications").disabled = !supported || Notification.permission === "granted";
      $("enableBrowserNotifications").textContent = !supported ? "Browser notifications unavailable" :
        Notification.permission === "granted" ? "Browser notifications allowed" : "Allow browser notifications";
    }
  }

  function showWaterReminder() {
    if (!currentUser || !waterReminderSettings.enabled) return;
    reminderBannerVisible = true;
    const banner = $("waterReminderBanner");
    if (banner) banner.hidden = false;
    message("waterReminderText", "Take a moment to drink some water.");
    toast("Water break: take a moment to hydrate.");
    if ("Notification" in window && Notification.permission === "granted") {
      try {
        new Notification("FitTrack · Water break", {
          body: "Take a moment to drink some water.",
          tag: "fittrack-water-reminder"
        });
      } catch (error) {
        console.warn("Browser notification could not be shown:", error);
      }
    }
  }

  function startWaterReminderScheduler(resetCountdown = true) {
    if (waterReminderTimer) clearInterval(waterReminderTimer);
    waterReminderTimer = null;
    if (!currentUser || !waterReminderSettings.enabled) return;
    const intervalMs = waterReminderSettings.intervalMinutes * 60 * 1000;
    if (resetCountdown || !nextWaterReminderAt) nextWaterReminderAt = Date.now() + intervalMs;
    waterReminderTimer = setInterval(() => {
      if (!currentUser || !waterReminderSettings.enabled) return;
      if (Date.now() >= nextWaterReminderAt) {
        showWaterReminder();
        nextWaterReminderAt = Date.now() + waterReminderSettings.intervalMinutes * 60 * 1000;
      }
    }, 15000);
  }

  async function saveWaterReminderSettings(event) {
    event.preventDefault();
    const intervalMinutes = Number($("waterReminderInterval").value);
    if (!Number.isInteger(intervalMinutes) || intervalMinutes < 5 || intervalMinutes > 1440) {
      message("waterReminderMessage", "Choose an interval from 5 to 1,440 minutes.", true);
      return;
    }
    waterReminderSettings = {
      enabled: $("waterReminderEnabled").checked,
      intervalMinutes
    };
    if (waterReminderSettings.enabled && "Notification" in window && Notification.permission === "default") {
      message("waterReminderMessage", "Settings saved. Use “Allow browser notifications” if you also want system notifications.");
    } else {
      message("waterReminderMessage", waterReminderSettings.enabled
        ? `Water reminders enabled every ${intervalMinutes} minutes while FitTrack is open.`
        : "Water reminders are turned off.");
    }
    if ($("waterReminderBanner")) $("waterReminderBanner").hidden = true;
    reminderBannerVisible = false;
    startWaterReminderScheduler(true);
    const saved = await saveCloud();
    if (!saved && currentUser) message("waterReminderMessage", "Settings applied here, but cloud sync failed. Check your connection.", true);
  }

  async function requestBrowserNotifications() {
    if (!("Notification" in window)) {
      message("waterReminderMessage", "This browser does not support notifications. On-page reminders can still work.", true);
      return;
    }
    try {
      const permission = await Notification.requestPermission();
      renderWaterReminderSettings();
      message("waterReminderMessage", permission === "granted"
        ? "Browser notifications are enabled. Keep FitTrack open for scheduled reminders."
        : "Notifications were not allowed. On-page reminders can still work.", permission !== "granted");
    } catch (error) {
      message("waterReminderMessage", "Could not request notification permission in this browser.", true);
    }
  }

  function saveBodyWeight(event) {
    event.preventDefault();

    const value = Number($("bodyWeight").value);
    if (!Number.isFinite(value) || value < 20 || value > 300) {
      message("weightMessage", "Enter a weight between 20 and 300 kg.", true);
      return;
    }

    weight = Math.round(value * 10) / 10;
    const existingIndex = weightHistory.findIndex((entry) => entry.date === today());

    if (existingIndex >= 0) {
      weightHistory[existingIndex].weight = weight;
    } else {
      weightHistory.unshift({ date: today(), weight });
    }

    weightHistory.sort((a, b) => b.date.localeCompare(a.date));
    message("weightMessage", `Weight saved: ${weight.toFixed(1)} kg.`);
    renderWeightHistory();
    renderBMI();
    renderAchievements();
    scheduleSave();
    toast("Body weight saved.");
  }

  function renderWeightHistory() {
    if (!$("weightHistory")) return;

    const entries = [...weightHistory]
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 5);

    $("weightHistory").innerHTML = entries.length ? entries.map((entry) => `
      <div class="weight-history-row">
        <span>${escapeHTML(formatDate(entry.date, { day: "numeric", month: "short", year: "numeric" }))}</span>
        <strong>${safeNumber(entry.weight).toFixed(1)} kg</strong>
      </div>`).join("") :
      `<p class="muted small-copy">Your saved weight entries will appear here.</p>`;
  }

  // -------------------------------------------------------
  // ACHIEVEMENTS
  // -------------------------------------------------------
  function currentStreak() {
    let streak = 0;
    let cursor = today();

    // A day counts if the user completed a habit or recorded a workout.
    const activeDates = new Set();

    Object.entries(habitLog).forEach(([date, log]) => {
      if (log && Object.values(log).some(Boolean)) activeDates.add(date);
    });

    workouts.forEach((workout) => {
      if (workout.completed !== false || workout.completedAt) {
        const date = workout.date || workout.completedAt?.slice(0, 10);
        if (date) activeDates.add(date);
      }
    });

    // Allow a streak to continue if today has not yet been logged.
    if (!activeDates.has(cursor)) cursor = dateOffset(-1);

    while (activeDates.has(cursor) && streak < 3650) {
      streak++;
      cursor = dateOffset(-1, parseLocalDate(cursor));
    }

    return streak;
  }

  function badgeSvg(key) {
    const map = {
      steps: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="22" height="22"><circle cx="9" cy="7" r="3"/><circle cx="15" cy="17" r="3"/><path d="M9 10v4"/><path d="M15 10v4"/></svg>',
      bolt: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="22" height="22"><polygon points="13 3 5 14 12 14 11 21 19 10 12 10 13 3"/></svg>',
      trophy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="22" height="22"><path d="M6 4h12v6a6 6 0 0 1-12 0V4z"/><path d="M9 20h6"/><path d="M12 16v4"/></svg>',
      star: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="22" height="22"><polygon points="12 3 15 9 21 9 16 14 18 20 12 16 6 20 8 14 3 9 9 9 12 3"/></svg>',
      check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" width="22" height="22"><polyline points="5 13 10 17 19 7"/></svg>',
      flame: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="22" height="22"><path d="M12 3c3 4 6 6 6 10a6 6 0 1 1-12 0c0-3 2-5 3-7 1 2 2 2 3-3z"/></svg>',
      water: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="22" height="22"><path d="M12 3l6 7a7.5 7.5 0 1 1-12 0z"/></svg>',
      scale: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="22" height="22"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 10h8"/><path d="M12 10v5"/></svg>',
      calendar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="22" height="22"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="3" y1="10" x2="21" y2="10"/></svg>'
    };
    return map[key] || map.star;
  }

  function getAchievementDefinitions() {
    const completedCount = workouts.filter((item) =>
      item.completed !== false || item.completedAt).length;
    const allRecords = Object.values(history);
    const totalSteps = allRecords.reduce((sum, record) => sum + safeNumber(record?.steps), 0);
    const maxDailySteps = Math.max(0, ...allRecords.map((record) => safeNumber(record?.steps)));
    const maxDailyWater = Math.max(0, ...allRecords.map((record) => safeNumber(record?.water)));
    const waterGoal = Math.max(1, safeNumber(goals.water, 2500));
    const totalHabitDays = Object.values(habitLog).filter((log) =>
      log && Object.values(log).some(Boolean)).length;
    const streak = currentStreak();

    return [
      { id: "first-workout", category: "workouts", icon: "bolt", name: "First Step", description: "Complete your first workout.", current: completedCount, target: 1, unlocked: completedCount >= 1 },
      { id: "five-workouts", category: "workouts", icon: "star", name: "Finding Rhythm", description: "Complete 5 workouts.", current: completedCount, target: 5, unlocked: completedCount >= 5 },
      { id: "ten-workouts", category: "workouts", icon: "trophy", name: "Committed", description: "Complete 10 workouts.", current: completedCount, target: 10, unlocked: completedCount >= 10 },
      { id: "twenty-workouts", category: "workouts", icon: "trophy", name: "Workout Regular", description: "Complete 20 workouts.", current: completedCount, target: 20, unlocked: completedCount >= 20 },
      { id: "fifty-workouts", category: "workouts", icon: "trophy", name: "Fitness Veteran", description: "Complete 50 workouts.", current: completedCount, target: 50, unlocked: completedCount >= 50 },
      { id: "steps-5k", category: "steps", icon: "steps", name: "On the Move", description: "Record 5,000 steps in a day.", current: maxDailySteps, target: 5000, unlocked: maxDailySteps >= 5000 },
      { id: "steps-10k", category: "steps", icon: "bolt", name: "Ten Thousand", description: "Record 10,000 steps in a day.", current: maxDailySteps, target: 10000, unlocked: maxDailySteps >= 10000 },
      { id: "steps-20k", category: "steps", icon: "bolt", name: "Extra Mile", description: "Record 20,000 steps in a day.", current: maxDailySteps, target: 20000, unlocked: maxDailySteps >= 20000 },
      { id: "steps-100k", category: "steps", icon: "steps", name: "Long Haul", description: "Accumulate 100,000 recorded steps.", current: totalSteps, target: 100000, unlocked: totalSteps >= 100000 },
      { id: "steps-500k", category: "steps", icon: "steps", name: "Half-Million Mover", description: "Accumulate 500,000 recorded steps.", current: totalSteps, target: 500000, unlocked: totalSteps >= 500000 },
      { id: "habit-first", category: "habits", icon: "check", name: "Habit Builder", description: "Check off a habit on a day.", current: totalHabitDays, target: 1, unlocked: totalHabitDays >= 1 },
      { id: "habit-seven", category: "habits", icon: "check", name: "Showing Up", description: "Log habits on 7 different days.", current: totalHabitDays, target: 7, unlocked: totalHabitDays >= 7 },
      { id: "habit-thirty", category: "habits", icon: "calendar", name: "Habit Hero", description: "Log habits on 30 different days.", current: totalHabitDays, target: 30, unlocked: totalHabitDays >= 30 },
      { id: "streak-three", category: "streaks", icon: "flame", name: "Three-Day Streak", description: "Build a 3-day active streak.", current: streak, target: 3, unlocked: streak >= 3 },
      { id: "streak-seven", category: "streaks", icon: "flame", name: "One Week Strong", description: "Build a 7-day active streak.", current: streak, target: 7, unlocked: streak >= 7 },
      { id: "streak-fourteen", category: "streaks", icon: "flame", name: "Two-Week Momentum", description: "Build a 14-day active streak.", current: streak, target: 14, unlocked: streak >= 14 },
      { id: "streak-thirty", category: "streaks", icon: "trophy", name: "Unstoppable", description: "Build a 30-day active streak.", current: streak, target: 30, unlocked: streak >= 30 },
      { id: "weight", category: "habits", icon: "scale", name: "Know Your Numbers", description: "Record your body weight.", current: weightHistory.length, target: 1, unlocked: weightHistory.length > 0 },
      { id: "weight-five", category: "habits", icon: "scale", name: "Progress Tracker", description: "Record body weight 5 times.", current: weightHistory.length, target: 5, unlocked: weightHistory.length >= 5 },
      { id: "planner", category: "workouts", icon: "calendar", name: "Planner Pro", description: "Plan your first workout.", current: planner.length, target: 1, unlocked: planner.length >= 1 },
      { id: "hydration-first", category: "hydration", icon: "water", name: "First Sip", description: "Log water intake for a day.", current: maxDailyWater, target: 1, unlocked: maxDailyWater > 0 },
      { id: "hydration-one-litre", category: "hydration", icon: "water", name: "Hydration Starter", description: "Drink 1,000 ml in a day.", current: maxDailyWater, target: 1000, unlocked: maxDailyWater >= 1000 },
      { id: "hydration-goal", category: "hydration", icon: "water", name: "Hydration Hero", description: "Reach your daily water goal.", current: maxDailyWater, target: waterGoal, unlocked: maxDailyWater >= waterGoal },
      { id: "hydration-two-litres", category: "hydration", icon: "water", name: "Two-Litre Tide", description: "Log 2,000 ml of water in a day.", current: maxDailyWater, target: 2000, unlocked: maxDailyWater >= 2000 }
    ];
  }

  function renderAchievements() {
    const definitions = getAchievementDefinitions();
    const unlocked = definitions.filter((item) => item.unlocked).length;
    const completedCount = workouts.filter((item) =>
      item.completed !== false || item.completedAt).length;

    $("badgesEarned").textContent = unlocked;
    $("achievementStreak").textContent = currentStreak();
    $("totalWorkoutWins").textContent = completedCount;

    if ($("achievementMasterLabel")) {
      $("achievementMasterLabel").textContent = `${unlocked} / ${definitions.length} unlocked`;
    }
    if ($("achievementMasterBar")) {
      const masterPct = definitions.length ? Math.round((unlocked / definitions.length) * 100) : 0;
      $("achievementMasterBar").style.width = `${masterPct}%`;
    }

    const filtered = definitions.filter((item) => {
      if (achievementFilter === "all") return true;
      if (achievementFilter === "unlocked") return item.unlocked;
      return item.category === achievementFilter;
    });

    if (!filtered.length) {
      $("achievementsGrid").innerHTML = `<div class="empty-state" style="grid-column:1/-1">No badges match this filter yet. Keep logging to unlock more!</div>`;
      return;
    }

    $("achievementsGrid").innerHTML = filtered.map((item) => {
      const pct = Math.min(100, Math.round((Math.min(item.current, item.target) / Math.max(1, item.target)) * 100));
      return `
      <article class="achievement-card cat-${escapeHTML(item.category)} ${item.unlocked ? "unlocked" : "locked"}">
        <div class="achievement-card-top">
          <span class="achievement-cat-tag">${escapeHTML(item.category)}</span>
          <span class="badge-status">${item.unlocked ? "Unlocked" : `${pct}%`}</span>
        </div>
        <div class="badge-art" aria-hidden="true">${badgeSvg(item.icon)}</div>
        <h3>${escapeHTML(item.name)}</h3>
        <p>${escapeHTML(item.description)}</p>
        <div class="badge-progress-wrap">
          <div class="badge-progress-track"><span style="width:${pct}%"></span></div>
          <span class="badge-progress-meta">${formatNumber(Math.min(item.current, item.target))} / ${formatNumber(item.target)}</span>
        </div>
      </article>`;
    }).join("");
  }

  function renderOverviewAchievements() {
    const definitions = getAchievementDefinitions();
    const selected = definitions.filter((item) => item.unlocked).slice(-3);

    $("overviewAchievements").innerHTML = selected.length ? selected.map((item) => `
      <div class="achievement-mini cat-${escapeHTML(item.category)}">
        <div class="badge-symbol" aria-hidden="true">${badgeSvg(item.icon)}</div>
        <strong>${escapeHTML(item.name)}</strong>
        <span>Badge earned</span>
      </div>`).join("") :
      `<div class="empty-state">Your first badge is waiting.<br>Complete a workout to get started.</div>`;
  }

  // -------------------------------------------------------
  // OVERVIEW AND FULL RENDER
  // -------------------------------------------------------
  function renderOverviewGreeting() {
    const hour = new Date().getHours();
    const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
    const name = (currentUser?.name || "").trim().split(/\s+/)[0];

    $("greetingTitle").textContent =
      name ? `${greeting}, ${name}.` : "Let's make today count.";
  }

  function renderAnalyticsIfVisible() {
    if (activePage === "analytics") renderAnalytics();
  }

  function renderAll() {
    renderOverviewGreeting();
    renderStats();
    renderGoalProgress();
    renderCharts();
    renderUpcoming();
    renderPlanner();
    renderHabitWater();
    renderHabits();
    renderWeightHistory();
    renderAchievements();
    renderOverviewAchievements();
    renderAnalytics();
    renderBMI();
    renderWaterReminderSettings();
    if (weight) $("bodyWeight").value = weight;
  }

  // -------------------------------------------------------
  // EXPORT & IMPORT BACKUP
  // -------------------------------------------------------
  function triggerFileDownload(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportJsonBackup() {
    const payload = {
      app: "FitTrack",
      version: 2,
      exportedAt: new Date().toISOString(),
      ...buildPayload()
    };
    const filename = `fittrack-backup-${today()}.json`;
    triggerFileDownload(filename, JSON.stringify(payload, null, 2), "application/json");
    message("backupMessage", `Exported ${filename}.`);
    toast("JSON backup downloaded.");
  }

  function csvCell(value) {
    const str = String(value ?? "");
    return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
  }

  function exportCsvHistory() {
    const payload = buildPayload();
    const dates = new Set([
      ...Object.keys(payload.history || {}),
      ...Object.keys(payload.habitLog || {})
    ]);
    const sorted = Array.from(dates)
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
      .sort((a, b) => b.localeCompare(a));

    const header = ["date", "steps", "water_ml", "calories_kcal", "heart_rate_bpm", "calorie_activities", "hr_readings", "habits_completed"];
    const rows = sorted.map((date) => {
      const rec = normalizeDayRecord(payload.history[date]);
      const habits = payload.habitLog[date] || {};
      const habitsDone = Object.values(habits).filter(Boolean).length;
      return [
        date,
        rec.steps,
        rec.water,
        rec.calories,
        rec.heartRate ?? "",
        rec.calorieLogs.length,
        rec.heartRateReadings.length,
        habitsDone
      ].map(csvCell).join(",");
    });

    const csv = [header.join(","), ...rows].join("\n");
    const filename = `fittrack-history-${today()}.csv`;
    triggerFileDownload(filename, csv, "text/csv;charset=utf-8");
    message("backupMessage", `Exported ${sorted.length} day(s) to ${filename}.`);
    toast("CSV history downloaded.");
  }

  async function importJsonBackup(event) {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) return;

    try {
      const rawText = await file.text();
      const parsed = JSON.parse(rawText);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("Backup file must be a JSON object.");
      }

      // Support either full payload ({ history, goals, ... }) or raw date-keyed history ({ "2026-12-04": {...} })
      const looksLikeDateMap = !parsed.history && Object.keys(parsed).some((k) => /^\d{4}-\d{2}-\d{2}$/.test(k));
      const candidate = looksLikeDateMap ? { history: parsed } : parsed;

      const normalized = normalizePayload(candidate);
      const dayCount = Object.keys(normalized.history).length;
      const ok = await showConfirmModal({
        title: "Import backup?",
        messageText: `Restore backup from "${file.name}" (${dayCount} day(s) of logs)? This replaces your current dashboard state.`,
        okLabel: "Restore backup",
        isDanger: false
      });
      if (!ok) {
        input.value = "";
        return;
      }

      applyPayload(candidate);
      renderAll();
      await saveCloud();
      message("backupMessage", `Restored backup (${dayCount} day(s) of history).`);
      toast("Backup restored successfully.");
    } catch (error) {
      console.error("Import failed:", error);
      message("backupMessage", error.message || "Could not import backup file.", true);
      toast("Invalid backup file.", true);
    } finally {
      input.value = "";
    }
  }

  // -------------------------------------------------------
  // EVENT LISTENERS
  // -------------------------------------------------------
  function applyTheme() {
    const isDark = themeMode === "dark";
    document.documentElement.dataset.theme = isDark ? "dark" : "light";
    document.documentElement.style.setProperty("--lime", themeMode === "custom" ? customAccent : "#c6f36b");
    document.documentElement.style.setProperty("--lime-dark", themeMode === "custom" ? customAccent : "#a9df4b");
    try {
      localStorage.setItem(THEME_STORAGE_KEY, themeMode);
    } catch (error) {
      console.warn("Could not save theme:", error);
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute("content", isDark ? "#0c120e" : "#17221d");
    if ($("themeModeSelect")) $("themeModeSelect").value = themeMode;
    if ($("accentColorLabel")) $("accentColorLabel").hidden = themeMode !== "custom";
    if ($("accentColorInput")) $("accentColorInput").value = customAccent;
  }

  function toggleQuickTheme() {
    themeMode = themeMode === "dark" ? "light" : "dark";
    applyTheme();
    scheduleSave();
    toast(themeMode === "dark" ? "Dark mode enabled." : "Light mode enabled.");
  }

  function openProfileSettings() {
    if (!currentUser) return;
    $("profileNameInput").value = currentUser.name || "";
    $("profileEmailDisplay").value = currentUser.email || "";
    $("themeModeSelect").value = themeMode;
    $("accentColorInput").value = customAccent;
    $("accentColorLabel").hidden = themeMode !== "custom";
    document.querySelectorAll("[data-profile-icon]").forEach((button) => {
      button.classList.toggle("selected", button.dataset.profileIcon === profileIcon);
    });
    message("profileSettingsMessage", "");
    $("profileSettingsModal").hidden = false;
  }

  function closeProfileSettings() { $("profileSettingsModal").hidden = true; }

  async function saveProfileSettings(event) {
    event.preventDefault();
    const name = $("profileNameInput").value.trim();
    if (name.length < 3) return message("profileSettingsMessage", "Name must contain at least 3 characters.", true);
    themeMode = $("themeModeSelect").value;
    customAccent = $("accentColorInput").value || "#c6f36b";
    applyTheme();
    profileIcon = document.querySelector("[data-profile-icon].selected")?.dataset.profileIcon || profileIcon;
    currentUser.name = name;
    $("sidebarUserName").textContent = currentUser.name;
    renderAvatarBadge(currentUser.name);

    if (localMode || currentUser.isLocal) {
      await saveCloud();
      message("profileSettingsMessage", "Profile and appearance saved locally.");
      toast("Profile settings saved.");
      return;
    }

    try {
      const { data: result, error } = await requireSupabaseClient().auth.updateUser({ data: { name } });
      if (error) throw error;
      currentUser.name = result.user?.user_metadata?.name || name;
      $("sidebarUserName").textContent = currentUser.name;
      renderAvatarBadge(currentUser.name);
      await saveCloud();
      message("profileSettingsMessage", "Profile and appearance saved.");
      toast("Profile settings saved.");
    } catch (error) {
      console.error("Profile update failed:", error);
      message("profileSettingsMessage", error.message || "Could not save profile settings.", true);
    }
  }

  async function changePassword(event) {
    event.preventDefault();
    const password = $("newPasswordInput").value;
    const confirmation = $("confirmNewPasswordInput").value;
    if (password.length < 8) return message("profileSettingsMessage", "Password must be at least 8 characters.", true);
    if (password !== confirmation) return message("profileSettingsMessage", "Passwords do not match.", true);
    try {
      const { error } = await requireSupabaseClient().auth.updateUser({ password });
      if (error) throw error;
      $("changePasswordForm").reset();
      message("profileSettingsMessage", "Password changed successfully.");
      toast("Password updated.");
    } catch (error) {
      console.error("Password update failed:", error);
      message("profileSettingsMessage", error.message || "Could not change password.", true);
    }
  }

  function attachEvents() {
    $("loginTab").addEventListener("click", () => showAuth("login"));
    $("signupTab").addEventListener("click", () => showAuth("signup"));
    $("showSignup").addEventListener("click", () => showAuth("signup"));
    $("showLogin").addEventListener("click", () => showAuth("login"));
    $("loginForm").addEventListener("submit", login);
    $("signupForm").addEventListener("submit", signup);
    $("continueOfflineBtn")?.addEventListener("click", startLocalMode);
    $("logoutButton").addEventListener("click", logout);
    $("themeToggleBtn")?.addEventListener("click", toggleQuickTheme);
    $("installAppBtn")?.addEventListener("click", async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      $("installAppBtn").hidden = true;
    });
    $("openProfileSettings").addEventListener("click", openProfileSettings);
    $("openProfileSettingsName").addEventListener("click", openProfileSettings);
    $("closeProfileSettings").addEventListener("click", closeProfileSettings);
    $("profileSettingsModal").addEventListener("click", (event) => { if (event.target === $("profileSettingsModal")) closeProfileSettings(); });
    document.addEventListener("keydown", (event) => { if (event.key === "Escape" && !$("profileSettingsModal").hidden) closeProfileSettings(); });
    $("profileSettingsForm").addEventListener("submit", saveProfileSettings);
    $("changePasswordForm").addEventListener("submit", changePassword);
    $("themeModeSelect").addEventListener("change", () => { themeMode = $("themeModeSelect").value; applyTheme(); });
    $("accentColorInput").addEventListener("input", () => { customAccent = $("accentColorInput").value; applyTheme(); });
    $("profileEmojiPicker").addEventListener("click", (event) => {
      const button = event.target.closest("[data-profile-icon]");
      if (!button) return;
      document.querySelectorAll("[data-profile-icon]").forEach((item) => item.classList.toggle("selected", item === button));
      profileIcon = button.dataset.profileIcon;
      renderAvatarBadge(currentUser?.name || "Athlete");
    });

    document.querySelectorAll(".nav-link").forEach((button) => {
      button.addEventListener("click", () => showPage(button.dataset.page));
    });

    document.querySelectorAll("[data-go]").forEach((button) => {
      button.addEventListener("click", () => showPage(button.dataset.go));
    });

    $("mobileMenuButton").addEventListener("click", () => {
      $("sidebar").classList.toggle("mobile-open");
    });

    $("undoTodayBtn")?.addEventListener("click", undoLastAction);
    $("resetTodayBtn")?.addEventListener("click", resetTodayStats);

    document.querySelectorAll("[data-add-steps]").forEach((button) => {
      button.addEventListener("click", () => addSteps(Number(button.dataset.addSteps) || 100));
    });
    $("stepsForm").addEventListener("submit", saveManualSteps);

    $("toggleWaterGoalEdit")?.addEventListener("click", () => {
      const form = $("waterGoalInlineForm");
      if (!form) return;
      form.hidden = !form.hidden;
      if (!form.hidden) {
        $("waterGoalQuickInput").value = goals.water;
        $("waterGoalQuickInput").focus();
      }
    });
    $("waterGoalInlineForm")?.addEventListener("submit", saveInlineWaterGoal);
    $("addWater").addEventListener("click", () => addWater(250));
    $("addWater500")?.addEventListener("click", () => addWater(500));
    $("removeWater").addEventListener("click", () => addWater(-250));
    $("waterForm").addEventListener("submit", (event) => {
      event.preventDefault();
      addCustomWater("waterAmount", 1, "waterError");
    });
    $("removeCustomWater").addEventListener("click", () => addCustomWater("waterAmount", -1, "waterError"));

    $("caloriesForm").addEventListener("submit", saveCalories);
    $("caloriesLogList")?.addEventListener("click", (event) => {
      const btn = event.target.closest("[data-delete-cal-id]");
      if (btn) deleteCalorieLog(btn.dataset.deleteCalId);
    });

    $("heartRateForm").addEventListener("submit", saveHeartRate);
    $("heartReadingsList")?.addEventListener("click", (event) => {
      const btn = event.target.closest("[data-delete-hr-id]");
      if (btn) deleteHeartRateReading(btn.dataset.deleteHrId);
    });

    document.querySelectorAll("[data-weekly-metric]").forEach((button) => {
      button.addEventListener("click", () => {
        weeklyChartMetric = button.dataset.weeklyMetric;
        document.querySelectorAll("[data-weekly-metric]").forEach((tab) => {
          tab.classList.toggle("active", tab === button);
        });
        renderCharts();
      });
    });

    $("goalsForm").addEventListener("submit", saveGoals);
    $("exportJsonBtn")?.addEventListener("click", exportJsonBackup);
    $("exportCsvBtn")?.addEventListener("click", exportCsvHistory);
    $("importBackupInput")?.addEventListener("change", importJsonBackup);

    document.querySelectorAll("[data-analytics-range]").forEach((button) => {
      button.addEventListener("click", () => {
        analyticsRange = button.dataset.analyticsRange;
        document.querySelectorAll("[data-analytics-range]").forEach((tab) => {
          tab.classList.toggle("active", tab === button);
        });
        renderAnalytics();
      });
    });

    document.querySelectorAll("[data-analytics-metric]").forEach((button) => {
      button.addEventListener("click", () => {
        analyticsMetric = button.dataset.analyticsMetric;
        document.querySelectorAll("[data-analytics-metric]").forEach((tab) => {
          tab.classList.toggle("active", tab === button);
        });
        renderAnalytics();
      });
    });

    document.querySelectorAll("[data-history-filter]").forEach((button) => {
      button.addEventListener("click", () => {
        analyticsHistoryFilter = button.dataset.historyFilter;
        analyticsHistoryExpanded = false;
        document.querySelectorAll("[data-history-filter]").forEach((tab) => {
          tab.classList.toggle("active", tab === button);
        });
        renderAnalytics();
      });
    });

    $("analyticsHistoryToggleBtn")?.addEventListener("click", () => {
      analyticsHistoryExpanded = !analyticsHistoryExpanded;
      renderAnalytics();
    });

    document.querySelectorAll("[data-achievement-filter]").forEach((button) => {
      button.addEventListener("click", () => {
        achievementFilter = button.dataset.achievementFilter;
        document.querySelectorAll("[data-achievement-filter]").forEach((tab) => {
          tab.classList.toggle("active", tab === button);
        });
        renderAchievements();
      });
    });

    $("openPlannerForm").addEventListener("click", () => {
      closeWeekPlanner();
      showPlannerForm();
    });
    $("openWeekPlanner").addEventListener("click", showWeekPlanner);
    $("closeWeekPlanner").addEventListener("click", closeWeekPlanner);
    $("cancelWeekPlanner").addEventListener("click", closeWeekPlanner);
    $("weekPlannerForm").addEventListener("submit", saveWeekPlanner);
    $("weekStartDate").addEventListener("change", renderWeekPlannerDays);
    $("closePlannerForm").addEventListener("click", closePlannerForm);
    $("cancelPlannerForm").addEventListener("click", closePlannerForm);
    $("plannerForm").addEventListener("submit", savePlannerItem);

    document.querySelectorAll("[data-planner-filter]").forEach((button) => {
      button.addEventListener("click", () => {
        plannerFilter = button.dataset.plannerFilter;
        document.querySelectorAll("[data-planner-filter]").forEach((filterButton) => {
          filterButton.classList.toggle("active", filterButton === button);
        });
        renderPlanner();
      });
    });

    $("plannerList").addEventListener("click", (event) => {
      const button = event.target.closest("[data-plan-action]");
      if (!button) return;

      const { planAction, id } = button.dataset;
      if (planAction === "start") startPlannerWorkout(id);
      if (planAction === "complete") completePlannerItem(id);
      if (planAction === "edit") editPlannerItem(id);
      if (planAction === "delete") deletePlannerItem(id);
    });

    $("startWorkout").addEventListener("click", startWorkout);
    $("pauseWorkout").addEventListener("click", pauseWorkout);
    $("stopWorkout").addEventListener("click", finishWorkout);

    $("habitAddWater").addEventListener("click", () => addWater(250));
    $("habitAddWater500")?.addEventListener("click", () => addWater(500));
    $("habitRemoveWater").addEventListener("click", () => addWater(-250));
    $("habitWaterForm").addEventListener("submit", (event) => {
      event.preventDefault();
      addCustomWater("habitWaterAmount", 1, "habitWaterError");
    });
    $("habitRemoveCustomWater").addEventListener("click", () => addCustomWater("habitWaterAmount", -1, "habitWaterError"));
    $("habitAddForm").addEventListener("submit", addCustomHabit);

    $("habitChecklist").addEventListener("click", (event) => {
      const toggle = event.target.closest("[data-habit-toggle]");
      const remove = event.target.closest("[data-habit-delete]");

      if (toggle) toggleHabit(toggle.dataset.habitToggle);
      if (remove) deleteCustomHabit(remove.dataset.habitDelete);
    });

    $("weightForm").addEventListener("submit", saveBodyWeight);
    $("bmiForm").addEventListener("submit", calculateBMI);
    $("waterReminderForm").addEventListener("submit", saveWaterReminderSettings);
    $("enableBrowserNotifications").addEventListener("click", requestBrowserNotifications);
    $("dismissWaterReminder").addEventListener("click", () => {
      reminderBannerVisible = false;
      $("waterReminderBanner").hidden = true;
    });

    window.addEventListener("resize", () => {
      if (currentUser && activePage === "analytics") renderAnalytics();
    });

    window.addEventListener("beforeunload", () => {
      if (saveTimer) clearTimeout(saveTimer);
    });
  }

  // -------------------------------------------------------
  // STARTUP & PWA
  // -------------------------------------------------------
  applyTheme();

  if ("serviceWorker" in navigator && /^https?:$/i.test(window.location.protocol)) {
    navigator.serviceWorker.register("./sw.js").catch((err) => {
      console.warn("Service worker registration skipped:", err);
    });
  }

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    if ($("installAppBtn")) $("installAppBtn").hidden = false;
  });

  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    if ($("installAppBtn")) $("installAppBtn").hidden = true;
    toast("FitTrack installed.");
  });

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && currentUser) ensureCurrentDay();
  });
  window.addEventListener("focus", () => {
    if (currentUser) ensureCurrentDay();
  });
  midnightTimer = setInterval(() => {
    if (currentUser) ensureCurrentDay();
  }, 30000);

  attachEvents();

  if (localMode || localStorage.getItem("fittrack_local_mode") === "1") {
    await startLocalMode();
    return;
  }

  if (!validateConfig()) {
    showAuth("login");
    return;
  }

  try {
    const { data: result, error } = await requireSupabaseClient().auth.getSession();
    if (error) throw error;

    const user = result.session?.user;
    if (user) {
      currentUser = {
        id: user.id,
        email: user.email,
        name: user.user_metadata?.name || user.email
      };
      await openDashboard();
    } else {
      showAuth("login");
    }
  } catch (error) {
    console.error("Startup failed:", error);
    showAuth("login");
    message("loginMessage", "Could not connect to Supabase. You can use offline local mode below.", true);
  }

  requireSupabaseClient().auth.onAuthStateChange((event) => {
    if (event === "SIGNED_OUT" && !localMode) {
      currentUser = null;
      showAuth("login");
    }
  });
});