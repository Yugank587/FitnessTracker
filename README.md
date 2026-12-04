# FitTrack — Personal Fitness Tracker

A responsive, offline-capable personal fitness dashboard built with **HTML, CSS, and JavaScript** to help track daily activity, hydration, calorie-burning workouts, heart rate zones, habits, and long-term progress.

> **Motto:** *Progress over perfection. Small daily actions compound into lifelong strength.*

---

## Features

### Overview & Daily Metrics
- **Date-keyed history (`YYYY-MM-DD`) & midnight auto-reset:** Logs are stored by date so each day starts fresh while preserving previous days.
- **Steps tracking:** Quick-add chips (`+100`, `+500`, `+1,000`, `+2,500`), custom step input, SVG progress ring, and estimated distance (`km` / `mi`).
- **Hydration tracking:** Configurable daily water goal (`2,500 ml` default), inline goal editor, SVG progress ring, and `+250 ml`, `+500 ml`, `−250 ml`, and custom ml controls.
- **Additive calorie & workout logging:** Log individual activities (activity name, duration, calories burned) with a daily calorie goal and a collapsible **Today's log**.
- **Heart rate zones:** Automatic zone badge (`Resting`, `Moderate`, `Cardio`, `Peak`) with a timestamped list of today's BPM readings.
- **Undo & Reset Today:** Revert accidental changes with Undo or reset today's counters via a confirmation dialog without touching past history.
- **7-day trends & streak:** Switch between `Steps`, `Water`, and `Calories` over the last 7 days alongside a daily goal-streak badge.

### Analytics
- **Daily (30d)**, **Weekly (12w)**, and **Monthly (12m)** trend views across steps, hydration, and calories.
- Summary KPI cards, peak/average/active-day callouts, and daily goal attainment breakdown.
- Organized **Recorded history** table with `Active only` / `All periods` filtering and expandable rows.

### Workout Planner & Focus Timer
- Schedule single workouts or plan an entire 7-day week at once.
- Filter by `All`, `Upcoming`, or `Completed`, mark sessions complete, and track minutes trained.
- Built-in **Workout Timer** (`Start`, `Pause` / `Resume`, `Stop & save`) that records completed sessions.

### Daily Habits, Body Metrics & Reminders
- Visual **Hydration Tracker** with fill gauge and optional browser/on-page water reminders.
- Interactive **Daily Checklist** with default and custom habits plus a 7-day consistency chart.
- Dated **Body Weight** log and **BMI Calculator** with a visual range scale.

### Achievements & About
- **24 milestone badges** across `Hydration`, `Steps`, `Workouts`, `Streaks`, and `Habits` with category filters and per-badge progress bars.
- **About** tab detailing FitTrack's motto, core principles, and feature overview.

### Portability, Themes & Offline PWA
- **Light & Dark themes** (plus custom accent option in Profile Settings) persisted in `localStorage`.
- **Export / Import Backup:** Export your data as `.json` or `.csv`, or import a `.json` backup file.
- **Installable PWA:** Includes `manifest.json`, `favicon.svg`, app icons (`192×192`, `512×512`), and a service worker (`sw.js`).
- **Dual storage:** Works immediately offline in local mode (`fitnessTrackerData` in `localStorage`) and supports Supabase authentication and cloud sync.

---

## Technologies Used

- HTML5 (semantic landmarks, `aria-live="polite"`, `role="progressbar"`)
- CSS3 (custom properties, Bento grid, SVG progress rings, Light & Dark themes)
- Vanilla JavaScript (ES6+, Web Storage, Service Worker, File Export/Import)
- Supabase JS SDK (optional auth & cloud sync)

---

## Project Structure

```text
FitnessTracker/
├── index.html       # Application shell and all dashboard views
├── style.css        # Design system, themes, and responsive layout
├── script.js        # State management, charts, backup export/import, and sync
├── manifest.json    # Web app manifest for PWA installation
├── sw.js            # Service worker for offline caching
├── favicon.svg      # Vector app icon
├── icon-192.png     # 192x192 PWA icon
├── icon-512.png     # 512x512 PWA icon
├── .gitignore
└── README.md
```

---

## Getting Started

1. Clone or download this repository:
   ```bash
   git clone https://github.com/Yugank587/FitnessTracker.git
   cd FitnessTracker
   ```
2. Serve the folder over HTTP (required for service worker registration):
   ```bash
   python -m http.server 8080
   ```
3. Open `http://localhost:8080` in your browser.
4. Click **Continue offline (Local mode)** to start using the dashboard right away, or sign in with your Supabase account.

---

## Author

**Yugank Pawar**

GitHub: [@Yugank587](https://github.com/Yugank587)
