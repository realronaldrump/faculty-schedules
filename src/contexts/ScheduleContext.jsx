/**
 * ScheduleContext - Specialized context for Schedule data management
 *
 * Responsibilities:
 * - Loading and caching schedules (per term)
 * - CRUD operations for schedules
 * - Managing available semesters
 */

import { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from "react";
import { db } from "../firebase";
import { doc, getDoc } from "firebase/firestore";
import { useLocation } from "react-router-dom";
import { fetchSchedulesByTerm } from "../utils/dataImportUtils";
import { fetchTermOptions } from "../utils/termDataUtils";
import { normalizeTermLabel, parseTermDate } from "../utils/termUtils";

import { readPreference, savePreference } from "../utils/preferences";

const timetableRoutes = new Set([
  "/live-view",
  "/people/directory",
  "/people/email-lists",
  "/workflows/paf",
  "/courses/browse",
  "/courses/manage",
  "/scheduling/faculty",
  "/scheduling/rooms",
  "/analytics/department-insights",
  "/analytics/enrollment-capacity",
  "/facilities/spaces",
  "/tools/outlook-export",
]);
const ScheduleContext = createContext(null);

export const ScheduleProvider = ({ children, uid }) => {
  const { pathname } = useLocation();
  const needsSchedules = timetableRoutes.has(pathname);
  const [snapshot, setSnapshot] = useState({ term: "", rows: [], lastRefreshedAt: null });
  const [termsReady, setTermsReady] = useState(false);
  const [defaultReady, setDefaultReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  // Semester state
  const [selectedSemester, setSelectedSemester] = useState(() => {
    return readPreference("selectedSemester", uid) || "";
  });
  const [adminDefaultTerm, setAdminDefaultTerm] = useState("");
  const [includeArchived, setIncludeArchived] = useState(false);
  const [termOptions, setTermOptions] = useState([]);

  // Persist selected semester
  useEffect(() => {
    if (!selectedSemester) return;
    const normalized = normalizeTermLabel(selectedSemester);
    savePreference("selectedSemester", normalized || selectedSemester, uid);
    if (normalized && normalized !== selectedSemester) {
      setSelectedSemester(normalized);
    }
  }, [selectedSemester]);

  // Load admin default term
  useEffect(() => {
    const loadDefault = async () => {
      try {
        const settingsRef = doc(db, "settings", "app");
        const settingsSnap = await getDoc(settingsRef);
        if (settingsSnap.exists()) {
          const defaultTerm = settingsSnap.data()?.defaultTerm || "";
          setAdminDefaultTerm(normalizeTermLabel(defaultTerm));
        }
      } catch (e) {
        console.warn("Failed to load default term", e.code);
      } finally {
        setDefaultReady(true);
      }
    };
    loadDefault();
  }, []); // Run once on mount

  const refreshTerms = useCallback(async () => {
    try {
      const terms = await fetchTermOptions({ includeArchived: true });
      setTermOptions(terms);
      return terms;
    } catch (e) {
      console.error("Failed to load terms", e);
      return [];
    } finally {
      setTermsReady(true);
    }
  }, []);

  // Load terms on mount
  useEffect(() => {
    refreshTerms();
  }, [refreshTerms]);

  const visibleTerms = useMemo(() => {
    if (includeArchived) return termOptions;
    return termOptions.filter((term) => term.status !== "archived");
  }, [includeArchived, termOptions]);

  const activeTermByDate = useMemo(() => {
    if (!visibleTerms || visibleTerms.length === 0) return "";
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const matches = visibleTerms
      .map((term) => {
        const start = parseTermDate(term.startDate);
        const end = parseTermDate(term.endDate);
        if (!start || !end) return null;
        if (today < start || today > end) return null;
        return { term: term.term, start };
      })
      .filter(Boolean)
      .sort((a, b) => b.start - a.start);
    return matches[0]?.term || "";
  }, [visibleTerms]);

  const availableSemesters = useMemo(
    () => visibleTerms.map((term) => term.term).filter(Boolean),
    [visibleTerms],
  );

  const getTermByLabel = useCallback(
    (label) => {
      if (!label) return null;
      const normalized = normalizeTermLabel(label) || label;
      return (
        termOptions.find((term) => term.term === normalized || term.termCode === normalized) || null
      );
    },
    [termOptions],
  );

  const selectedTermMeta = useMemo(
    () => getTermByLabel(selectedSemester),
    [getTermByLabel, selectedSemester],
  );

  // Ensure selection stays valid when terms change
  useEffect(() => {
    if (!defaultReady || availableSemesters.length === 0) return;
    const normalizedSelected = normalizeTermLabel(selectedSemester) || selectedSemester;
    if (normalizedSelected && availableSemesters.includes(normalizedSelected)) {
      if (normalizedSelected !== selectedSemester) {
        setSelectedSemester(normalizedSelected);
      }
      return;
    }
    const normalizedDefault = normalizeTermLabel(adminDefaultTerm);
    const fallback =
      normalizedDefault && availableSemesters.includes(normalizedDefault)
        ? normalizedDefault
        : activeTermByDate && availableSemesters.includes(activeTermByDate)
          ? activeTermByDate
          : availableSemesters[0];
    if (fallback && fallback !== selectedSemester) {
      setSelectedSemester(fallback);
    }
  }, [availableSemesters, activeTermByDate, adminDefaultTerm, selectedSemester, defaultReady]);
  const latestLoadRef = useRef(0);
  const lastRequest = useRef(null);
  const validSemester = availableSemesters.includes(selectedSemester);
  const code = selectedTermMeta?.termCode || "";
  const loadSchedules = useCallback(
    async ({ background = false } = {}) => {
      if (!selectedSemester || !validSemester) return false;
      const request = ++latestLoadRef.current;
      if (!background) setLoading(true);
      setError(null);
      try {
        const { schedules } = await fetchSchedulesByTerm({
          term: selectedSemester,
          termCode: code,
          rawOnly: true,
        });
        if (request !== latestLoadRef.current) return false;
        setSnapshot({ term: selectedSemester, rows: schedules, lastRefreshedAt: new Date() });
        return true;
      } catch (err) {
        if (request === latestLoadRef.current) setError(err.message || "Unable to load schedule");
        return false;
      } finally {
        if (request === latestLoadRef.current) setLoading(false);
      }
    },
    [selectedSemester, code, validSemester],
  );
  const refreshSchedules = useCallback(
    () => loadSchedules({ background: snapshot.term === selectedSemester }),
    [loadSchedules, snapshot.term, selectedSemester],
  );

  useEffect(() => {
    if (!needsSchedules || !defaultReady || !validSemester) return;
    const key = selectedSemester + "|" + code;
    if (lastRequest.current === key && snapshot.term === selectedSemester) return;
    lastRequest.current = key;
    void loadSchedules();
  }, [needsSchedules, defaultReady, validSemester, selectedSemester, code, loadSchedules]);

  const value = useMemo(
    () => ({
      rawScheduleData: snapshot.term === selectedSemester ? snapshot.rows : [],
      loading:
        needsSchedules &&
        (loading ||
          !defaultReady ||
          !termsReady ||
          (availableSemesters.length > 0 &&
            (!validSemester || (!error && snapshot.term !== selectedSemester)))),
      lastRefreshedAt: snapshot.term === selectedSemester ? snapshot.lastRefreshedAt : null,
      error,
      needsSchedules,
      selectedSemester,
      setSelectedSemester,
      availableSemesters,
      termOptions,
      includeArchived,
      setIncludeArchived,
      selectedTermMeta,
      getTermByLabel,
      refreshSchedules,
      refreshTerms,
    }),
    [
      snapshot,
      selectedSemester,
      loading,
      needsSchedules,
      defaultReady,
      termsReady,
      availableSemesters,
      validSemester,
      error,
      termOptions,
      includeArchived,
      selectedTermMeta,
      getTermByLabel,
      refreshSchedules,
      refreshTerms,
    ],
  );

  return <ScheduleContext.Provider value={value}>{children}</ScheduleContext.Provider>;
};

export const useSchedules = () => {
  const context = useContext(ScheduleContext);
  if (!context) throw new Error("useSchedules must be used within a ScheduleProvider");
  return context;
};
