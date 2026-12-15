/**
 * TutorialContext - Centralized tutorial and help system management
 *
 * This context handles:
 * - Active tutorial state (which tutorial is running)
 * - Tutorial step progression
 * - Tooltip visibility preferences
 * - Tutorial completion tracking
 */

import {
  createContext,
  useContext,
  useState,
  useCallback,
  useEffect,
  useMemo,
  useRef,
} from "react";
import { readPreference, savePreference } from "../utils/preferences";
import { useAuth } from "./AuthContext.jsx";
import {
  buildActivityActor,
  logUserActivityEvent,
} from "../utils/activityTracking";
import {
  markTutorialCompleted,
  markTutorialStarted,
  resetTutorialProgress,
  subscribeTutorialProgress,
  updateTutorialStep,
} from "../utils/tutorialProgress";

const TutorialContext = createContext(null);

// Tutorial definitions - each tutorial has steps with targets and content
export const TUTORIALS = {
  "email-lists": {
    id: "email-lists",
    title: "Email Lists Tutorial",
    description:
      "Learn how to filter, select, and export email lists for faculty and staff.",
    estimatedTime: "5 min",
    category: "People Management",
    targetPage: "people/email-lists?tab=email-lists",
    steps: [
      {
        id: "welcome",
        title: "Welcome to Email Lists",
        content:
          "This tool helps you create customized email lists for faculty, staff, and student workers. You can filter by program, job title, building, role, and more.",
        target: null, // No specific element - intro step
        position: "center",
        action: null,
      },
      {
        id: "tabs",
        title: "Choose Your Audience",
        content:
          "Use these tabs to switch between Faculty & Staff or Student Workers. Each tab has its own filters and selection. Stay on Faculty & Staff for this tutorial.",
        target: '[data-tutorial="audience-tabs"]',
        position: "bottom",
        action: null,
      },
      {
        id: "search",
        title: "Search for People",
        content:
          "Use the search bar to quickly find specific people by name, email, job title, or office location.",
        target: '[data-tutorial="search-input"]',
        position: "bottom",
        action: "Try typing a name in the search box",
        actionType: "type",
      },
      {
        id: "presets",
        title: "Use Saved Presets",
        content:
          "Load previously saved email lists from the preset dropdown. This is perfect for recurring communications to the same group.",
        target: '[data-tutorial="preset-dropdown"]',
        position: "bottom",
        action: null,
      },
      {
        id: "adjunct-filter",
        title: "Quick Adjunct Filter",
        content:
          "By default, adjunct faculty are hidden. Use this checkbox to quickly include or exclude them from your list.",
        target: '[data-tutorial="adjunct-checkbox"]',
        position: "bottom",
        action: null,
      },
      {
        id: "advanced-filters",
        title: "Open Filters",
        content:
          'Click "Filters" to open more options: Programs, Job Titles, Buildings, Role Type, Adjunct Status, Tenure Status, Director Role, and Remote Status.',
        target: '[data-tutorial="advanced-filters-btn"]',
        position: "bottom",
        action: 'Click "Filters" to expand the filter panel',
        actionType: "click",
        completionTarget: '[data-tutorial="program-filters"]',
      },
      {
        id: "filter-programs",
        title: "Filter by Program, Title, or Building",
        content:
          "Pick one or more programs to show only people in those programs (leave it empty to show everyone). Job Titles and Buildings work the same way.",
        target: '[data-tutorial="program-filters"]',
        position: "bottom",
        action: null,
      },
      {
        id: "select-people",
        title: "Select People",
        content:
          'Use "Select All" to select everyone in the filtered list. After the tutorial you can also tick the checkbox beside individual people.',
        target: '[data-tutorial="select-all-checkbox"]',
        position: "top",
        action: 'Click "Select All"',
        actionType: "click",
      },
      {
        id: "export-options",
        title: "Export Your List",
        content:
          "Once you have selected people, use these buttons to copy emails to clipboard or download a CSV file with all contact details.",
        target: '[data-tutorial="export-buttons"]',
        position: "top",
        action: null,
      },
      {
        id: "outlook-version",
        title: "Outlook Compatibility",
        content:
          'Choose between "New" (comma-separated) or "Old" (semicolon-separated) Outlook format depending on your email client version.',
        target: '[data-tutorial="outlook-version"]',
        position: "left",
        action: null,
      },
      {
        id: "save-preset",
        title: "Save for Later",
        content:
          'After the tutorial, select people and click "Save Preset" to save the list for future use. Give it a memorable name like "All Faculty" or "Remote Staff".',
        target: '[data-tutorial="save-preset-btn"]',
        position: "bottom",
        action: null,
      },
      {
        id: "complete",
        title: "You're All Set!",
        content:
          "You now know how to create and manage email lists. Remember: filter first, then select, then export. Happy emailing!",
        target: null,
        position: "center",
        action: null,
      },
    ],
  },
  "room-schedules": {
    id: "room-schedules",
    title: "Room Schedules Tutorial",
    description:
      "Learn how to view room schedules, utilization, and availability.",
    estimatedTime: "3 min",
    category: "Scheduling",
    targetPage: "scheduling/rooms?tab=browse",
    steps: [
      {
        id: "welcome",
        title: "Welcome to Room Schedules",
        content:
          "This tool helps you visualize classroom usage across the department. You can see which rooms are occupied, find available spaces, and analyze utilization patterns.",
        target: null,
        position: "center",
        action: null,
      },
      {
        id: "day-selector",
        title: "Pick a Date",
        content:
          "Use the date picker to choose which day to view. The schedule and stats update for that date, and a notice appears if the date is outside the semester.",
        target: '[data-tutorial="day-selector"]',
        position: "bottom",
        action: "Pick a different date",
        actionType: "input",
      },
      {
        id: "building-filter",
        title: "Filter by Building",
        content:
          "Use this dropdown to show only rooms in a specific building. Great for focusing on classrooms in your area.",
        target: '[data-tutorial="building-filter"]',
        position: "bottom",
        action: null,
      },
      {
        id: "room-selector",
        title: "Select a Specific Room",
        content:
          "Choose a single room to view its complete schedule. This isolates one room for detailed viewing.",
        target: '[data-tutorial="room-selector"]',
        position: "bottom",
        action: null,
      },
      {
        id: "stats-cards",
        title: "Utilization Statistics",
        content:
          "These cards show key metrics: total rooms displayed, number of class sessions, total teaching hours, and average utilization (based on a 9-hour day from 8AM-5PM).",
        target: '[data-tutorial="stats-cards"]',
        position: "top",
        action: null,
      },
      {
        id: "view-mode",
        title: "Choose Your View",
        content:
          "Switch views: Timeline shows a Gantt-style chart of every room for the day, List shows a card per room with its classes, Week shows all rooms across Monday–Friday, and Calendar shows one room's Monday–Friday calendar (pick a room first).",
        target: '[data-tutorial="view-mode-toggle"]',
        position: "bottom",
        action: "Try switching to a different view mode",
        actionType: "click",
      },
      {
        id: "only-in-use",
        title: "Filter Active Rooms",
        content:
          "Toggle this on to hide rooms with no scheduled classes. This helps you focus on rooms that are actively being used for classes.",
        target: '[data-tutorial="only-in-use-toggle"]',
        position: "top",
        action: null,
      },
      {
        id: "density",
        title: "Adjust Display Density",
        content:
          "Switch between Comfortable (more spacing) and Compact (more rooms visible) layouts depending on your preference.",
        target: '[data-tutorial="density-toggle"]',
        position: "top",
        action: null,
      },
      {
        id: "sort-by",
        title: "Sort Rooms",
        content:
          "Sort rooms alphabetically by name, by number of sessions, or by utilization percentage to find the most or least used classrooms.",
        target: '[data-tutorial="sort-by"]',
        position: "top",
        action: null,
      },
      {
        id: "schedule-display",
        title: "Explore the Schedule",
        content:
          "After the tutorial, click any class block to see course details including the instructor, meeting pattern, and room information. You can also click instructor names to view their contact card.",
        target: '[data-tutorial="schedule-display"]',
        position: "top",
        action: null,
      },
      {
        id: "complete",
        title: "You're Ready!",
        content:
          "You now know how to navigate Room Schedules. Use this tool to check room availability, analyze classroom usage, and find the best spaces for your needs.",
        target: null,
        position: "center",
        action: null,
      },
    ],
  },
  "people-directory": {
    id: "people-directory",
    title: "People Directory Tutorial",
    description:
      "Learn how to browse, search, and manage faculty, staff, and student workers in the directory.",
    estimatedTime: "3 min",
    category: "People Management",
    targetPage: "people/directory",
    steps: [
      {
        id: "welcome",
        title: "Welcome to People Directory",
        content:
          "This is your central hub for viewing and managing information about faculty, staff, adjuncts, and student workers in the department.",
        target: null,
        position: "center",
        action: null,
      },
      {
        id: "category-cards",
        title: "Directory Categories",
        content:
          "Choose a category to view faculty, staff, adjuncts, or student workers. The active category is highlighted with a green border.",
        target: '[data-tutorial="category-cards"]',
        position: "bottom",
        action: "Try selecting a different category",
        actionType: "click",
      },
      {
        id: "directory-content",
        title: "Directory Table",
        content:
          "This table displays all people in the selected category. Each row shows key information like name, email, phone, office, and job title. Click column headers to sort.",
        target: '[data-tutorial="directory-content"]',
        position: "top",
        action: null,
      },
      {
        id: "row-click",
        title: "View Contact Details",
        content:
          "After the tutorial, click any row to open a detailed contact card. Faculty and adjunct cards list the courses they teach by semester, and student worker cards show their weekly work schedule.",
        target: '[data-tutorial="directory-content"]',
        position: "top",
        action: null,
      },
      {
        id: "complete",
        title: "You're All Set!",
        content:
          "You now know how to navigate the People Directory. Use the category cards to switch between Faculty, Staff, Adjunct, and Student Workers, and click any person to see their full details.",
        target: null,
        position: "center",
        action: null,
      },
    ],
  },
  "temperature-monitoring": {
    id: "temperature-monitoring",
    title: "Temperature Monitoring Tutorial",
    description:
      "Learn how to view temperature data, import sensor readings, and configure temperature settings for buildings.",
    estimatedTime: "4 min",
    category: "Facilities",
    targetPage: "facilities/temperature",
    steps: [
      {
        id: "welcome",
        title: "Welcome to Temperature Monitoring",
        content:
          "This tool helps you track room temperatures across buildings using Govee sensor data. You can view daily snapshots, analyze trends, import sensor readings, and configure ideal temperature ranges.",
        target: null,
        position: "center",
        action: null,
      },
      {
        id: "building-selector",
        title: "Select a Building",
        content:
          "Use the building selector to choose which building's temperature data you want to view. The selected building determines which rooms and sensors are displayed.",
        target: '[data-tutorial="building-selector"]',
        position: "bottom",
        action: null,
      },
      {
        id: "date-selector",
        title: "Choose a Date",
        content:
          "Select a date to view temperature snapshots for that day. The system captures readings at configured snapshot times (typically morning and afternoon).",
        target: '[data-tutorial="date-selector"]',
        position: "bottom",
        action: null,
      },
      {
        id: "snapshot-time",
        title: "Snapshot Time",
        content:
          "Choose which snapshot time to view. Buildings typically have two snapshot times: 8:30 AM and 4:30 PM. You can configure these in Settings.",
        target: '[data-tutorial="snapshot-time-selector"]',
        position: "bottom",
        action: null,
      },
      {
        id: "quick-stats",
        title: "Quick Stats Overview",
        content:
          "These cards show at-a-glance metrics: total rooms in the building, rooms with temperature data, coverage percentage, and the building's timezone.",
        target: '[data-tutorial="quick-stats"]',
        position: "bottom",
        action: null,
      },
      {
        id: "data-views",
        title: "Data View Modes",
        content:
          "These four tabs change how the data is shown: Floorplan maps temperatures onto the building, Daily lists every room in a table, Historical tracks readings over time, and Trends charts the analytics.",
        target: '[data-tutorial="data-view-tabs"]',
        position: "bottom",
        action: null,
      },
      {
        id: "open-daily",
        title: "Open the Daily Table",
        content:
          "Let's look at the table view. Click the 'Daily' tab to see every room's readings side by side.",
        target: '[data-tutorial="view-tab-daily"]',
        position: "bottom",
        action: "Click the Daily tab",
        actionType: "click",
      },
      {
        id: "daily-table",
        title: "Daily Snapshot Table",
        content:
          "This table shows each room's temperature at the configured snapshot times. Color coding flags the status at a glance: green for the ideal range, blue for too cold, and red for too hot.",
        target: '[data-tutorial="daily-table"]',
        position: "top",
        action: null,
      },
      {
        id: "temperature-colors",
        title: "Temperature Color Coding",
        content:
          "Readings are color-coded: Green = within the building's ideal range, Blue = below it (too cold), Red = above it (too hot), Gray = no data. Ideal ranges are set per building in Settings; until a range is set, every reading shows green.",
        target: null,
        position: "center",
        action: null,
      },
      {
        id: "action-tabs",
        title: "Import, Export & Settings",
        content:
          "These buttons open the data tools: Import to upload sensor data, Export to download records, and Settings to configure ranges and snapshot times. Let's open a couple.",
        target: '[data-tutorial="action-tabs"]',
        position: "bottom",
        action: null,
      },
      {
        id: "open-import",
        title: "Open the Import Panel",
        content:
          "Click 'Import' to see how new sensor data gets into the system.",
        target: '[data-tutorial="action-tab-import"]',
        position: "bottom",
        action: "Click the Import button",
        actionType: "click",
      },
      {
        id: "import-section",
        title: "Importing Data",
        content:
          "Upload Govee CSV exports here: drag files in or click to browse. The system auto-maps each device to a room from its label, and you can correct any mapping before the import is applied.",
        target: '[data-tutorial="import-section"]',
        position: "top",
        action: null,
      },
      {
        id: "open-settings",
        title: "Open Settings",
        content:
          "Finally, click 'Settings' to see the per-building configuration.",
        target: '[data-tutorial="action-tab-settings"]',
        position: "bottom",
        action: "Click the Settings button",
        actionType: "click",
      },
      {
        id: "settings-section",
        title: "Temperature Settings",
        content:
          "Here you set the building timezone, the ideal temperature range (with optional overrides by space type), snapshot times, and whether the building is hidden. You can also recompute snapshots for a date range.",
        target: '[data-tutorial="settings-section"]',
        position: "top",
        action: null,
      },
      {
        id: "complete",
        title: "You're Ready!",
        content:
          "You now know how to use Temperature Monitoring. Start by selecting a building and date to view snapshots, use Import to add new sensor data, and configure ideal ranges in Settings.",
        target: null,
        position: "center",
        action: null,
      },
    ],
  },
  "add-student-worker": {
    id: "add-student-worker",
    title: "Add Student Worker Tutorial",
    description:
      "Hands-on tutorial: Create a test student worker (auto-deleted after).",
    estimatedTime: "5 min",
    category: "People Management",
    targetPage: "people/directory?tab=student",
    isInteractive: true, // Flag for interactive mode
    steps: [
      {
        id: "welcome",
        title: "Interactive Tutorial",
        content:
          "In this hands-on tutorial, you'll create a REAL test student worker to practice the workflow. Don't worry - the test data will be automatically deleted when the tutorial ends. Look for the [TUTORIAL] prefix to identify test records.",
        target: null,
        position: "center",
        action: null,
      },
      {
        id: "student-tab",
        title: "Student Workers Category",
        content:
          "Make sure the Student Workers card is selected. Click it now if it isn't already highlighted.",
        target: '[data-tutorial="student-workers-card"]',
        position: "bottom",
        action: "Click the Student Workers card",
        actionType: "click",
        completionTarget: '[data-tutorial="add-student-btn"]',
      },
      {
        id: "add-button",
        title: "Open the Add Student Wizard",
        content:
          "Click the 'Add Student' button to open the wizard. We'll create a test student named '[TUTORIAL] Test Student'.",
        target: '[data-tutorial="add-student-btn"]',
        position: "bottom",
        action: "Click to open the Add Student wizard",
        actionType: "click",
        completionTarget: '[data-tutorial="wizard-stepper"]',
      },
      {
        id: "wizard-overview",
        title: "The Student Worker Wizard",
        content:
          "You're now in the 4-step wizard. Notice the stepper at the top showing: Basic Info → Employment → Jobs → Review. The name field has been pre-filled with '[TUTORIAL] Test Student'.",
        target: '[data-tutorial="wizard-stepper"]',
        position: "bottom",
        action: null,
      },
      {
        id: "basic-info-enter",
        title: "Enter Basic Information",
        content:
          "The form is pre-filled for practice: Full Name '[TUTORIAL] Test Student', Email Address 'tutorial.test@example.edu', and 'No Phone' checked. Name and email are required; phone is required unless 'No Phone' is checked.",
        target: '[data-tutorial="basic-info-form"]',
        position: "right",
        action: "Check that name and email are filled in",
        actionType: "input",
        completionTarget: '[data-tutorial="basic-info-form"][data-tutorial-ready="true"]',
      },
      {
        id: "basic-info-next",
        title: "Continue to Employment",
        content:
          "Great! Now click the 'Next' button at the bottom to proceed to the Employment step.",
        target: '[data-tutorial="wizard-next-btn"]',
        position: "top",
        action: "Click Next to continue",
        actionType: "click",
        completionTarget: '[data-tutorial="employment-form"]',
      },
      {
        id: "employment-dates",
        title: "Set Employment Dates",
        content:
          "Set a Start Date (today is fine). The End Date is optional - leave it blank for ongoing employment. Make sure 'Active Student Worker' is checked.",
        target: '[data-tutorial="employment-form"]',
        position: "right",
        action: null,
      },
      {
        id: "employment-next",
        title: "Continue to Jobs",
        content:
          "Click 'Next' to proceed to the Job Assignments step. This is where you'll define what work the student does.",
        target: '[data-tutorial="wizard-next-btn"]',
        position: "top",
        action: "Click Next to continue",
        actionType: "click",
        completionTarget: '[data-tutorial="jobs-section"]',
      },
      {
        id: "jobs-intro",
        title: "Job Assignments",
        content:
          "Each student needs at least one job assignment. A job includes: title, supervisor, pay rate, schedule, and work locations. Let's add one now.",
        target: '[data-tutorial="jobs-section"]',
        position: "top",
        action: null,
      },
      {
        id: "add-job",
        title: "Add a Job Assignment",
        content:
          "Click the 'Add Job Assignment' button to create a new job entry for this student.",
        target: '[data-tutorial="add-job-btn"]',
        position: "top",
        action: "Click to add a job assignment",
        actionType: "click",
        completionTarget: '[data-tutorial="job-form"]',
      },
      {
        id: "job-title",
        title: "Enter Job Details",
        content:
          "Enter a job title like 'Tutorial Example Job' and an hourly rate (e.g., $12.50). Choosing a supervisor is optional.",
        target: '[data-tutorial="job-details"]',
        position: "left",
        action: "Fill in job title and rate",
        actionType: "input",
        completionTarget: '[data-tutorial="job-form"][data-tutorial-ready="true"]',
      },
      {
        id: "schedule-builder",
        title: "Set the Weekly Schedule",
        content:
          "Use the schedule grid to set work hours: click a cell (e.g., Mon 9 AM) to add a 1-hour block, and click it again to remove it. For exact times, use 'Precise time entry': pick a day, start and end time, then click 'Add time'. Add at least one shift.",
        target: '[data-tutorial="schedule-builder"]',
        position: "top",
        action: "Add at least one work shift",
        actionType: "click",
        completionTarget: '[data-tutorial="schedule-builder"][data-tutorial-ready="true"]',
      },
      {
        id: "save-job",
        title: "Save the Job Assignment",
        content:
          "Click 'Save Job' to save this job assignment.",
        target: '[data-tutorial="save-job-btn"]',
        position: "top",
        action: "Click Save Job",
        actionType: "click",
        completionTarget: '[data-tutorial="jobs-section"][data-tutorial-ready="true"]',
      },
      {
        id: "jobs-next",
        title: "Continue to Review",
        content:
          "Your job assignment has been added. Click 'Next' to review the test student before saving.",
        target: '[data-tutorial="wizard-next-btn"]',
        position: "top",
        action: "Click Next to continue",
        actionType: "click",
        completionTarget: '[data-tutorial="review-section"]',
      },
      {
        id: "review-step",
        title: "Review Your Entry",
        content:
          "Review all the information you entered. You'll see the student info, employment period, and job assignments summarized here. Make sure it shows '[TUTORIAL] Test Student'.",
        target: '[data-tutorial="review-section"]',
        position: "top",
        action: null,
      },
      {
        id: "save-student",
        title: "Save the Test Student",
        content:
          "Click 'Save Student' to create the test record. After saving, the tutorial will automatically delete this test student when you finish or exit.",
        target: '[data-tutorial="save-student-btn"]',
        position: "top",
        action: "Click Save Student to create the record",
        actionType: "click",
        completionTarget: '[data-tutorial="tutorial-student-saved"]',
      },
      {
        id: "complete",
        title: "Tutorial Complete! 🎉",
        content:
          "Excellent work! You've learned how to add a student worker. The test student '[TUTORIAL] Test Student' will be automatically deleted now. In real use, you would enter actual student information following these same steps.",
        target: null,
        position: "center",
        action: null,
      },
    ],
  },
  "getting-started": {
    id: "getting-started",
    title: "Getting Started: Your Dashboard Tour",
    description:
      "New here? Take a quick tour of the dashboard: search, shortcuts, and the fastest ways to get anywhere.",
    estimatedTime: "2 min",
    category: "Getting Started",
    targetPage: "dashboard",
    steps: [
      {
        id: "welcome",
        title: "Welcome to Your Dashboard",
        content:
          "This dashboard is your launchpad. In a couple of minutes you'll learn the three fastest ways to get anywhere in the app: search, pinned shortcuts, and the section browser.",
        target: null,
        position: "center",
        action: null,
      },
      {
        id: "help-button",
        title: "Help Is Always Here",
        content:
          "This Tutorials button sits in the top-right of the dashboard. It brings you back to the help center anytime you want to learn a new area.",
        target: '[data-tutorial="help-button"]',
        position: "bottom",
        action: null,
      },
      {
        id: "global-search",
        title: "Search to Jump Anywhere",
        content:
          "This is the fastest way to navigate. Search every page, tool, and report by name, description, or section. No need to remember where things live.",
        target: '[data-tutorial="global-search"]',
        position: "bottom",
        action: "Type part of a page name, like 'rooms' or 'email' (don't press Enter yet)",
        actionType: "input",
      },
      {
        id: "search-results",
        title: "Pick a Result",
        content:
          "Matches appear instantly as you type, searching page names, descriptions, and sections. After the tour, press Enter to jump to the top result or click any match.",
        target: '[data-tutorial="search-results"]',
        position: "bottom",
        action: null,
      },
      {
        id: "explore-sections",
        title: "Browse by Section",
        content:
          "Prefer to browse? These cards mirror the sidebar: every section of the app, grouped together. They start collapsed to keep the page tidy.",
        target: '[data-tutorial="explore-sections"]',
        position: "top",
        action: null,
      },
      {
        id: "expand-section",
        title: "Open a Section",
        content:
          "Click a section header to expand it and reveal the pages inside.",
        target: '[data-tutorial="section-card"]',
        position: "bottom",
        action: "Click the section to expand it",
        actionType: "click",
        completionTarget: '[data-tutorial="section-card"][data-tutorial-ready="true"]',
      },
      {
        id: "pin-shortcut",
        title: "Pin Your Favorites",
        content:
          "See the star beside each page? Click it to pin that page as a shortcut for one-click access later.",
        target: '[data-tutorial="pin-button"]',
        position: "left",
        action: "Click the star to pin this page",
        actionType: "click",
      },
      {
        id: "shortcuts",
        title: "Your Shortcuts",
        content:
          "Pinned pages collect here under 'Your shortcuts' for instant access from now on. Click a star again anytime to unpin.",
        target: '[data-tutorial="shortcuts"]',
        position: "bottom",
        action: null,
      },
      {
        id: "complete",
        title: "You're Ready to Explore",
        content:
          "That's the tour! Search to jump anywhere, pin the pages you use most, and remember the full sidebar on the left is always available. Try the other tutorials whenever you're ready.",
        target: null,
        position: "center",
        action: null,
      },
    ],
  },
  "today-live-view": {
    id: "today-live-view",
    title: "Today: The Live View",
    description:
      "Read the department's live snapshot: who's teaching, which rooms are busy, and where any faculty member is right now.",
    estimatedTime: "3 min",
    category: "Getting Started",
    targetPage: "live-view",
    steps: [
      {
        id: "welcome",
        title: "Welcome to Today",
        content:
          "'Today' is your live, at-a-glance view of the department right now: who's teaching, which rooms are in use, and where any faculty member is at this moment.",
        target: null,
        position: "center",
        action: null,
      },
      {
        id: "asof-control",
        title: "Rewind or Jump Ahead",
        content:
          "This shows the as-of time, with a gold pulse when it's live. Clicking it opens a date & time picker where you can set any moment, or press 'Now' to snap back to live. Perfect for previewing tomorrow at 9 AM.",
        target: '[data-tutorial="asof-control"]',
        position: "bottom",
        action: "Click the time to open the date & time picker",
        actionType: "click",
      },
      {
        id: "faculty-finder",
        title: "Find Anyone Instantly",
        content:
          "Looking for someone? Type a faculty name, then pick them from the suggestions (or press ↓ and Enter). You'll see whether they're Teaching, In Office, Free, or Not Available right now.",
        target: '[data-tutorial="faculty-finder"]',
        position: "bottom",
        action: "Type a name, then pick it from the suggestions",
        actionType: "input",
        completionTarget: '[data-tutorial="faculty-spotlight"]',
      },
      {
        id: "spotlight",
        title: "The Spotlight Card",
        content:
          "This card shows their current status and location, what they're teaching and until when, and where they're headed next. Close it with the X after the tour.",
        target: '[data-tutorial="faculty-spotlight"]',
        position: "bottom",
        action: null,
      },
      {
        id: "today-schedule",
        title: "Live Counters",
        content:
          "These counters show what's happening at the as-of time: Classes Now, Faculty Teaching, Rooms in Use, and Students On Duty. In live mode they refresh every minute. Use 'Filter by building' above them to narrow to your area.",
        target: '[data-tutorial="today-schedule"]',
        position: "top",
        action: null,
      },
      {
        id: "explore-button",
        title: "See the Full Picture",
        content:
          "Want everything at once? Expand the Explore panel to browse every faculty member or room, with Faculty/Rooms views and status filters.",
        target: '[data-tutorial="today-explorer"]',
        position: "top",
        action: "Click the Explore panel's header to expand it",
        actionType: "click",
      },
      {
        id: "complete",
        title: "You're All Set",
        content:
          "That's 'Today.' Keep it open as your daily heads-up display, and use the as-of control whenever you need to look ahead or back.",
        target: null,
        position: "center",
        action: null,
      },
    ],
  },
  "faculty-schedules": {
    id: "faculty-schedules",
    title: "Faculty Schedules",
    description:
      "Compare schedules side by side, find one person's open time, and pick a meeting slot that works for a whole group.",
    estimatedTime: "5 min",
    category: "Scheduling",
    targetPage: "scheduling/faculty?tab=compare",
    steps: [
      {
        id: "welcome",
        title: "Three Tools, One Place",
        content:
          "The Faculty area has three tools for working with instructor schedules: Compare Schedules, Availability, and Group Meetings. We'll touch all three. You're starting on Compare Schedules.",
        target: null,
        position: "center",
        action: null,
      },
      {
        id: "faculty-search",
        title: "Add Faculty to Compare",
        content:
          "On the Compare Schedules tab you build a side-by-side view. Click 'Add faculty member…' to search by name and pick someone, or use 'Select program…' beside it to add an entire program at once.",
        target: '[data-tutorial="faculty-search"]',
        position: "bottom",
        action: "Open the picker to add a faculty member",
        actionType: "click",
      },
      {
        id: "day-toggles",
        title: "Choose Your Days",
        content:
          "Pick which weekdays to display. Toggle off the days you don't care about to focus the comparison.",
        target: '[data-tutorial="day-toggles"]',
        position: "bottom",
        action: "Toggle the days you want to see",
        actionType: "click",
      },
      {
        id: "compare-grid",
        title: "Read the Comparison",
        content:
          "Each instructor you add lines up here, one timeline per selected day, so you can spot conflicts and overlaps at a glance. Until you add someone you'll see 'Select Faculty to Compare'. After the tour, click a class for details or a name for their contact card.",
        target: '[data-tutorial="compare-grid"]',
        position: "top",
        action: null,
      },
      {
        id: "to-availability",
        title: "Now Look at One Person",
        content:
          "Let's switch tools. Click the 'Availability' tab to dive into a single faculty member's week.",
        target: '[data-tutorial="faculty-tab-availability"]',
        position: "bottom",
        action: "Click the Availability tab",
        actionType: "click",
      },
      {
        id: "availability-search",
        title: "See One Week in Detail",
        content:
          "Pick a single faculty member here to see their full week split into busy periods and open slots, ideal for finding exactly when someone is free.",
        target: '[data-tutorial="availability-search"]',
        position: "bottom",
        action: null,
      },
      {
        id: "to-meetings",
        title: "Find a Time for a Group",
        content:
          "Last tool. Click the 'Group Meetings' tab to find a slot that fits several people at once.",
        target: '[data-tutorial="faculty-tab-meetings"]',
        position: "bottom",
        action: "Click the Group Meetings tab",
        actionType: "click",
      },
      {
        id: "meeting-professors",
        title: "Add the Attendees",
        content:
          "Search for attendees, then click the dot beside each name to add them (clicking the name itself opens their contact card). Each person you add narrows the available times.",
        target: '[data-tutorial="meeting-professors"]',
        position: "right",
        action: "Add at least one attendee",
        actionType: "click",
        completionTarget: '[data-tutorial="meeting-selected"]',
      },
      {
        id: "meeting-duration",
        title: "Set the Length",
        content:
          "Choose how long the meeting needs to be. The tool only suggests slots that are at least this long.",
        target: '[data-tutorial="meeting-duration"]',
        position: "top",
        action: null,
      },
      {
        id: "meeting-results",
        title: "Find Common Time",
        content:
          "Click 'Find Available Times' to see the slots when everyone is free, by weekday. After the tour, click a slot to find an open room.",
        target: '[data-tutorial="meeting-results"]',
        position: "top",
        action: "Click Find Available Times",
        actionType: "click",
        completionTarget: '[data-tutorial="meeting-results-view"]',
      },
      {
        id: "complete",
        title: "That's the Faculty Toolkit",
        content:
          "Compare for side-by-side schedules, Availability for one person's open time, and Group Meetings to find a slot that fits everyone.",
        target: null,
        position: "center",
        action: null,
      },
    ],
  },
  "import-clss-data": {
    id: "import-clss-data",
    title: "Importing CLSS Data",
    description:
      "Tour the four-stage Import Wizard that safely turns a CLSS export into live schedule data. (Read-only tour: nothing is changed.)",
    estimatedTime: "4 min",
    category: "Administration",
    targetPage: "admin-tools/import-wizard",
    steps: [
      {
        id: "welcome",
        title: "How Data Gets In",
        content:
          "The Import Wizard turns CLSS schedule exports into live data. This is a guided tour only (we won't upload or change anything). A real import writes to the live database, so the wizard makes you validate and preview before any changes are saved.",
        target: null,
        position: "center",
        action: null,
      },
      {
        id: "import-stepper",
        title: "Four Safe Stages",
        content:
          "Every import follows four stages: Upload → Validate → Preview → Results. This bar tracks where you are. Your live data isn't changed until you click 'Apply Selected Changes' at the end of the Preview stage.",
        target: '[data-tutorial="import-stepper"]',
        position: "bottom",
        action: null,
      },
      {
        id: "upload-dropzone",
        title: "Stage 1: Upload",
        content:
          "Click 'Select CSV File' to choose a CLSS export (.csv). The wizard reads the file in your browser; nothing is changed yet. (Don't pick a file during this tour.)",
        target: '[data-tutorial="upload-dropzone"]',
        position: "bottom",
        action: null,
      },
      {
        id: "validate",
        title: "Stage 2: Validate",
        content:
          "After upload, the wizard auto-detects whether the file is a CLSS schedule or a directory export, confirms all required columns are mapped, and shows the first 100 rows. Click 'Generate Preview' to continue.",
        target: null,
        position: "center",
        action: null,
      },
      {
        id: "preview",
        title: "Stage 3: Preview",
        content:
          "Next you'll see exactly what will change (new sections, edits, and removals) before anything is written. This is your last chance to review and back out.",
        target: null,
        position: "center",
        action: null,
      },
      {
        id: "results",
        title: "Stage 4: Results",
        content:
          "After you click 'Apply Selected Changes', the wizard writes the data and shows an Import Complete summary: how many changes were applied, plus record-matching and cleanup counts.",
        target: null,
        position: "center",
        action: null,
      },
      {
        id: "import-history",
        title: "History & Rollback",
        content:
          "Every commit is logged. The Import History button opens a record of past imports, where you can review them and roll one back if something looks wrong.",
        target: '[data-tutorial="import-history"]',
        position: "bottom",
        action: null,
      },
      {
        id: "complete",
        title: "Safe by Design",
        content:
          "That's the import flow: Upload, Validate, Preview, then apply, with full history and rollback if you ever need it. When you have a real CLSS export, start at Stage 1.",
        target: null,
        position: "center",
        action: null,
      },
    ],
  },
  "room-reservations": {
    id: "room-reservations",
    title: "Room Reservations Tutorial",
    description:
      "Book department rooms in the gaps around the class schedule, with automatic conflict checking.",
    estimatedTime: "3 min",
    category: "Scheduling",
    targetPage: "scheduling/rooms?tab=reservations",
    steps: [
      {
        id: "welcome",
        title: "Reserve a room",
        content:
          "This tool books department rooms for meetings and events. It checks the official class schedule and existing reservations for you, so you never double-book.",
        target: null,
        position: "center",
        action: null,
      },
      {
        id: "room",
        title: "Pick a room",
        content:
          "Choose a room to reserve. Only rooms Facilities has enabled for reservations are listed (with capacity), and labs or studios show a reminder to confirm swipe access.",
        target: '[data-tutorial="reservation-room"]',
        position: "bottom",
        action: "Select a room to continue",
        actionType: "click",
        completionTarget: '[data-tutorial="reservation-room"][data-tutorial-ready="true"]',
      },
      {
        id: "date",
        title: "Choose a date",
        content: "Pick the day for your event.",
        target: '[data-tutorial="reservation-date"]',
        position: "bottom",
        action: null,
      },
      {
        id: "times",
        title: "Set the time",
        content: "Enter a start and end time for the reservation.",
        target: '[data-tutorial="reservation-times"]',
        position: "bottom",
        action: null,
      },
      {
        id: "title",
        title: "Name the event",
        content:
          'Give the reservation an Event title (for example "CFS Retreat" or "faculty search lunch"). Below it you can add Requested by, an optional Headcount, and Notes.',
        target: '[data-tutorial="reservation-title"]',
        position: "bottom",
        action: null,
      },
      {
        id: "timeline",
        title: "Read the day at a glance",
        content:
          "This timeline shows the room's day from 7 AM to 9 PM: green blocks are classes from the official schedule, blue blocks are existing reservations, and your proposed slot is a dashed outline (green if free, red if it conflicts).",
        target: '[data-tutorial="reservation-timeline"]',
        position: "left",
        action: null,
      },
      {
        id: "book",
        title: "Book it (conflict-checked)",
        content:
          "'Book room' becomes clickable once you've picked a room, entered a title, and chosen a free time; a green 'Room is free at this time.' banner appears above it. If the slot overlaps a class or another reservation, a red banner lists exactly what conflicts and booking stays disabled.",
        target: '[data-tutorial="reservation-book"]',
        position: "top",
        action: null,
      },
      {
        id: "list",
        title: "Manage reservations",
        content:
          'Upcoming reservations (today and later) are listed here. Use "Outlook" to download a calendar invite (.ics), or "Cancel" to delete a reservation (it takes effect immediately).',
        target: '[data-tutorial="reservation-list"]',
        position: "top",
        action: null,
      },
      {
        id: "complete",
        title: "You're ready!",
        content:
          "That's room reservations. Use it for meetings, events, and visits. Trust the conflict check to keep the schedule clean.",
        target: null,
        position: "center",
        action: null,
      },
    ],
  },
  "enrollment-capacity": {
    id: "enrollment-capacity",
    title: "Enrollment & Capacity Tutorial",
    description:
      "Spot sections that need a bigger room, another section, or a second look.",
    estimatedTime: "3 min",
    category: "Analytics",
    targetPage: "analytics/enrollment-capacity",
    steps: [
      {
        id: "welcome",
        title: "Enrollment & Capacity",
        content:
          "This view turns the official schedule into action items: which sections are full, which are under-enrolled, and which are in the wrong-sized room.",
        target: null,
        position: "center",
        action: null,
      },
      {
        id: "term",
        title: "Pick a semester",
        content:
          "Choose which semester to analyze. Everything below updates for that semester.",
        target: '[data-tutorial="capacity-term"]',
        position: "bottom",
        action: null,
      },
      {
        id: "metrics",
        title: "The headline numbers",
        content:
          "At a glance: total sections, plus how many are over/near capacity, under-enrolled, or in a mis-sized room.",
        target: '[data-tutorial="capacity-metrics"]',
        position: "bottom",
        action: null,
      },
      {
        id: "thresholds",
        title: "Tune the thresholds",
        content:
          'Click "Adjust thresholds" to change what counts as near full ("Near-full at (%)", default 90), under-enrolled ("Under-enrolled at (%)", default 34), the "Min headcount" (default 6), and how oversized a room must be to flag ("Oversized room ×", default 2.5).',
        target: '[data-tutorial="capacity-thresholds"]',
        position: "bottom",
        action: null,
      },
      {
        id: "over",
        title: "Over / near capacity",
        content:
          "Sections at or above the fill threshold, or with a waitlist: candidates for a larger room or an extra section. After the tour, click any row to open full course details.",
        target: '[data-tutorial="capacity-over"]',
        position: "top",
        action: null,
      },
      {
        id: "under",
        title: "Under-enrolled",
        content:
          "Low or zero-enrollment sections: candidates for cancellation or consolidation.",
        target: '[data-tutorial="capacity-under"]',
        position: "top",
        action: null,
      },
      {
        id: "mismatch",
        title: "Room capacity mismatch",
        content:
          "Sections whose enrollment or cap doesn't fit the assigned room: the room is too small, or it's much larger than the cap (a room you could free up for events).",
        target: '[data-tutorial="capacity-mismatch"]',
        position: "top",
        action: null,
      },
      {
        id: "complete",
        title: "You're ready!",
        content:
          "Use this each semester to drive overrides, new sections, room moves, and cancellations, all from the numbers the registrar already gave you.",
        target: null,
        position: "center",
        action: null,
      },
    ],
  },
  "term-comparison": {
    id: "term-comparison",
    title: "Semester Comparison Tutorial",
    description: "See exactly what changed between two semesters of the schedule.",
    estimatedTime: "2 min",
    category: "Analytics",
    targetPage: "analytics/term-comparison",
    steps: [
      {
        id: "welcome",
        title: "Compare two semesters",
        content:
          "After each CLSS import, this shows what changed versus a previous semester. It's the fastest way to sanity-check a new schedule. (It needs at least two imported semesters.)",
        target: null,
        position: "center",
        action: null,
      },
      {
        id: "selectors",
        title: "Choose the semesters",
        content:
          'Pick the "from" and "to" semesters. It defaults to the two most recent.',
        target: '[data-tutorial="termcompare-selectors"]',
        position: "bottom",
        action: null,
      },
      {
        id: "metrics",
        title: "Added, dropped, changed",
        content:
          "A quick count of new sections, removed sections, and sections that changed.",
        target: '[data-tutorial="termcompare-metrics"]',
        position: "bottom",
        action: null,
      },
      {
        id: "added",
        title: "What's new (and what's gone)",
        content:
          "New sections appear here as green chips; dropped sections show just below in red.",
        target: '[data-tutorial="termcompare-added"]',
        position: "top",
        action: null,
      },
      {
        id: "changed",
        title: "What changed",
        content:
          "Sections that kept the same course and section number but changed instructor, room, time, or cap, shown as before → after. This is where most surprises hide after an import.",
        target: '[data-tutorial="termcompare-changed"]',
        position: "top",
        action: null,
      },
      {
        id: "search",
        title: "Filter to a course",
        content:
          'Type a subject or course (like "NUTR" or "ID 4433") to narrow every list at once.',
        target: '[data-tutorial="termcompare-search"]',
        position: "bottom",
        action: null,
      },
      {
        id: "complete",
        title: "You're ready!",
        content:
          "Run this right after importing a semester to catch instructor, room, and time changes before they become surprises.",
        target: null,
        position: "center",
        action: null,
      },
    ],
  },
};

export const TutorialProvider = ({ children }) => {
  const { user, userProfile } = useAuth();

  // Activity actor used for progress persistence and completion telemetry.
  const actor = useMemo(
    () => buildActivityActor({ user, userProfile }),
    [
      user?.uid,
      user?.email,
      user?.displayName,
      userProfile?.email,
      userProfile?.displayName,
    ],
  );

  // Active tutorial state
  const [activeTutorial, setActiveTutorial] = useState(null);
  const [currentStepIndex, setCurrentStepIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [actionCompleted, setActionCompleted] = useState(false);
  const [isTutorialSaving, setIsTutorialSaving] = useState(false);
  const [isTutorialEnding, setIsTutorialEnding] = useState(false);
  const [tutorialError, setTutorialError] = useState("");

  // Tutorial-created data tracking (for cleanup)
  const [tutorialStudentId, setTutorialStudentId] = useState(null);
  const cleanupCallbackRef = useRef(null);
  const endingTutorialRef = useRef(false);
  const stepWriteTimerRef = useRef(null);

  // User preferences
  const [showTooltips, setShowTooltips] = useState(() => {
    try {
      const saved = readPreference("tutorialShowTooltips", user?.uid);
      return saved !== null ? JSON.parse(saved) : true;
    } catch {
      return true;
    }
  });

  // Tutorial progress (Firestore source of truth, keyed by tutorial id).
  // Hydrated from the signed-in user's own `tutorialProgress/{uid}` document so
  // completion is account-scoped and synced across devices and refreshes.
  const [tutorialProgressById, setTutorialProgressById] = useState({});

  const completedTutorials = useMemo(
    () =>
      Object.entries(tutorialProgressById)
        .filter(([, entry]) => entry?.status === "completed")
        .map(([tutorialId]) => tutorialId),
    [tutorialProgressById],
  );

  // Persist device-level UI preferences (not account data).
  useEffect(() => {
    savePreference("tutorialShowTooltips", JSON.stringify(showTooltips), user?.uid);
  }, [showTooltips]);

  // Subscribe to the signed-in user's progress document. Clears on sign-out so
  // progress never leaks between accounts sharing a browser.
  useEffect(() => {
    if (!user?.uid) {
      setTutorialProgressById({});
      return undefined;
    }
    const unsubscribe = subscribeTutorialProgress(
      user.uid,
      (tutorials) => setTutorialProgressById(tutorials || {}),
      (error) =>
        console.warn("Tutorial progress subscription failed:", error),
    );
    return unsubscribe;
  }, [user?.uid]);

  // Start (or resume) a tutorial at a given step.
  const startTutorial = useCallback(
    (tutorialId, startStepIndex = 0) => {
      const tutorial = TUTORIALS[tutorialId];
      if (!tutorial) return;

      const lastIndex = tutorial.steps.length - 1;
      const startIndex = Math.min(Math.max(0, startStepIndex), lastIndex);

      setActiveTutorial(tutorial);
      setTutorialError("");
      setCurrentStepIndex(startIndex);
      setIsPaused(false);
      setActionCompleted(false);

      if (!actor?.uid) return;

      const existing = tutorialProgressById[tutorialId];
      if (!existing) {
        // First-ever open: record the start with its timestamp.
        void markTutorialStarted(
          actor,
          tutorialId,
          tutorial.steps.length,
          startIndex,
        ).catch((error) =>
          console.warn("Failed to record tutorial start:", error),
        );
      } else if (existing.status !== "completed") {
        // Resuming an in-progress tutorial: advance the pointer, keep startedAt.
        void updateTutorialStep(
          actor,
          tutorialId,
          startIndex,
          tutorial.steps.length,
        ).catch((error) =>
          console.warn("Failed to record tutorial resume:", error),
        );
      }
      // A completed tutorial being reviewed is intentionally left untouched.
    },
    [actor, tutorialProgressById],
  );

  // Persist the current step (debounced) while a tutorial is running.
  // Skips writes when the stored step already matches to avoid a write loop on
  // snapshot echo, and never churns an already-completed tutorial.
  useEffect(() => {
    if (!activeTutorial || !actor?.uid) return undefined;

    const tutorialId = activeTutorial.id;
    const totalSteps = activeTutorial.steps.length;
    const persisted = tutorialProgressById[tutorialId];

    if (persisted?.status === "completed") return undefined;
    if (persisted && persisted.currentStepIndex === currentStepIndex) {
      return undefined;
    }

    if (stepWriteTimerRef.current) clearTimeout(stepWriteTimerRef.current);
    stepWriteTimerRef.current = setTimeout(() => {
      void updateTutorialStep(
        actor,
        tutorialId,
        currentStepIndex,
        totalSteps,
      ).catch((error) =>
        console.warn("Failed to record tutorial step:", error),
      );
    }, 600);

    return () => {
      if (stepWriteTimerRef.current) clearTimeout(stepWriteTimerRef.current);
    };
  }, [activeTutorial, currentStepIndex, actor, tutorialProgressById]);

  // End/exit tutorial
  const endTutorial = useCallback(
    async (markComplete = false) => {
      if (isTutorialSaving || endingTutorialRef.current) return;
      endingTutorialRef.current = true;
      setIsTutorialEnding(true);
      setTutorialError("");
      try {
        const finishedTutorial = activeTutorial;

        // Flush a pending debounced step write so exiting right after moving
        // to a step still records it (completion below supersedes it).
        if (stepWriteTimerRef.current) {
          clearTimeout(stepWriteTimerRef.current);
          stepWriteTimerRef.current = null;
          if (!markComplete && finishedTutorial && actor?.uid) {
            void updateTutorialStep(
              actor,
              finishedTutorial.id,
              currentStepIndex,
              finishedTutorial.steps.length,
            ).catch((error) =>
              console.warn("Failed to record tutorial step:", error),
            );
          }
        }

        // Run cleanup callback if registered (e.g., delete tutorial student)
        if (cleanupCallbackRef.current) {
          try {
            await cleanupCallbackRef.current(tutorialStudentId);
          } catch (error) {
            console.error("Tutorial cleanup failed:", error);
            if (markComplete) {
              setTutorialError("The test student could not be removed. Select Finish to retry, or exit the tutorial.");
              return;
            }
          }
        }

        if (markComplete && finishedTutorial && actor?.uid) {
          // Persist completion (source of truth for the progress ring + owner view).
          try {
            await markTutorialCompleted(
              actor,
              finishedTutorial.id,
              finishedTutorial.steps.length,
            );
          } catch (error) {
            console.warn("Failed to record tutorial completion:", error);
          }

          // Emit a semantic activity event so completions surface in the owner's
          // User Activity console (Top Actions + timeline) for free.
          try {
            await logUserActivityEvent({
              actor,
              currentPage: (finishedTutorial.targetPage || "help/tutorials").split(
                "?",
              )[0],
              eventType: "action",
              actionKey: "tutorial_completed",
              metadata: {
                tutorialId: finishedTutorial.id,
                tutorialTitle: finishedTutorial.title,
              },
            });
          } catch (error) {
            console.warn("Failed to log tutorial completion event:", error);
          }
        }

        setActiveTutorial(null);
        setCurrentStepIndex(0);
        setIsPaused(false);
        setActionCompleted(false);
        setTutorialStudentId(null);
        cleanupCallbackRef.current = null;
      } finally {
        endingTutorialRef.current = false;
        setIsTutorialEnding(false);
      }
    },
    [activeTutorial, currentStepIndex, tutorialStudentId, actor, isTutorialSaving],
  );

  // Navigate tutorial steps
  const nextStep = useCallback(() => {
    const currentStep = activeTutorial?.steps[currentStepIndex];
    // Block if action is required but not completed
    if (currentStep?.action && !actionCompleted) {
      return;
    }
    if (activeTutorial && currentStepIndex < activeTutorial.steps.length - 1) {
      setCurrentStepIndex((prev) => prev + 1);
      setActionCompleted(false); // Reset for next step
    } else if (activeTutorial) {
      endTutorial(true);
    }
  }, [activeTutorial, currentStepIndex, actionCompleted, endTutorial]);

  // Mark current action as completed
  const markActionCompleted = useCallback(() => {
    setActionCompleted(true);
  }, []);

  const prevStep = useCallback(() => {
    if (currentStepIndex > 0) {
      setCurrentStepIndex((prev) => prev - 1);
      setActionCompleted(false);
    }
  }, [currentStepIndex]);

  const goToStep = useCallback(
    (stepIndex) => {
      if (
        activeTutorial &&
        stepIndex >= 0 &&
        stepIndex < activeTutorial.steps.length
      ) {
        setCurrentStepIndex(stepIndex);
        setActionCompleted(false);
      }
    },
    [activeTutorial],
  );

  // Pause/resume tutorial
  const pauseTutorial = useCallback(() => {
    setIsPaused(true);
  }, []);

  const resumeTutorial = useCallback(() => {
    setIsPaused(false);
  }, []);

  // Check if tutorial is completed
  const isTutorialCompleted = useCallback(
    (tutorialId) => {
      return completedTutorials.includes(tutorialId);
    },
    [completedTutorials],
  );

  // Reset all progress
  const resetAllProgress = useCallback(async () => {
    await endTutorial(false);
    if (actor?.uid) {
      try {
        await resetTutorialProgress(actor);
      } catch (error) {
        console.warn("Failed to reset tutorial progress:", error);
      }
    }
  }, [endTutorial, actor]);

  // Register cleanup callback for tutorial-created data
  const registerCleanupCallback = useCallback((callback) => {
    cleanupCallbackRef.current = callback;
  }, []);

  // Check if currently in tutorial mode for add-student-worker tutorial
  const isTutorialMode = useMemo(() => {
    return activeTutorial?.id === "add-student-worker";
  }, [activeTutorial]);

  // Current step helper
  const currentStep = useMemo(() => {
    if (activeTutorial && activeTutorial.steps[currentStepIndex]) {
      return activeTutorial.steps[currentStepIndex];
    }
    return null;
  }, [activeTutorial, currentStepIndex]);

  // Progress percentage
  const progress = useMemo(() => {
    if (!activeTutorial) return 0;
    return ((currentStepIndex + 1) / activeTutorial.steps.length) * 100;
  }, [activeTutorial, currentStepIndex]);

  const value = useMemo(
    () => ({
      // Tutorial state
      activeTutorial,
      currentStepIndex,
      currentStep,
      isPaused,
      progress,
      actionCompleted,
      isTutorialSaving,
      setIsTutorialSaving,
      isTutorialEnding,
      tutorialError,

      // Tutorial actions
      startTutorial,
      endTutorial,
      nextStep,
      prevStep,
      goToStep,
      pauseTutorial,
      resumeTutorial,
      markActionCompleted,

      // Completion tracking
      completedTutorials,
      tutorialProgressById,
      isTutorialCompleted,

      // Tooltip preferences
      showTooltips,
      setShowTooltips,

      // Reset
      resetAllProgress,

      // Tutorial student management (for interactive tutorials)
      tutorialStudentId,
      setTutorialStudentId,
      registerCleanupCallback,
      isTutorialMode,

      // Static data
      tutorials: TUTORIALS,
    }),
    [
      activeTutorial,
      currentStepIndex,
      currentStep,
      isPaused,
      progress,
      actionCompleted,
      isTutorialSaving,
      isTutorialEnding,
      tutorialError,
      startTutorial,
      endTutorial,
      nextStep,
      prevStep,
      goToStep,
      pauseTutorial,
      resumeTutorial,
      markActionCompleted,
      completedTutorials,
      tutorialProgressById,
      isTutorialCompleted,
      showTooltips,
      resetAllProgress,
      tutorialStudentId,
      setTutorialStudentId,
      registerCleanupCallback,
      isTutorialMode,
    ],
  );

  return (
    <TutorialContext.Provider value={value}>
      {children}
    </TutorialContext.Provider>
  );
};

export const useTutorial = () => {
  const context = useContext(TutorialContext);
  if (!context) {
    throw new Error("useTutorial must be used within a TutorialProvider");
  }
  return context;
};
