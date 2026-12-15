/**
 * ScheduleContext - Specialized context for Schedule data management
 * 
 * Responsibilities:
 * - Loading and caching schedules (per term)
 * - CRUD operations for schedules
 * - Managing available semesters
 */

import { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { db } from '../firebase';
import { doc, getDoc } from 'firebase/firestore';
import { fetchSchedulesByTerm } from '../utils/dataImportUtils';
import { fetchTermOptions } from '../utils/termDataUtils';
import { normalizeTermLabel, parseTermDate } from '../utils/termUtils';

import { readPreference, savePreference } from "../utils/preferences";

const ScheduleContext = createContext(null);

export const ScheduleProvider = ({ children, uid }) => {
    const [rawScheduleData, setRawScheduleData] = useState([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);

    // Semester state
    const [selectedSemester, setSelectedSemester] = useState(() => {
        return readPreference('selectedSemester', uid) || '';
    });
    const [adminDefaultTerm, setAdminDefaultTerm] = useState('');
    const [includeArchived, setIncludeArchived] = useState(false);
    const [termOptions, setTermOptions] = useState([]);

    // Persist selected semester
    useEffect(() => {
        if (!selectedSemester) return;
        const normalized = normalizeTermLabel(selectedSemester);
        savePreference('selectedSemester', normalized || selectedSemester, uid);
        if (normalized && normalized !== selectedSemester) {
            setSelectedSemester(normalized);
        }
    }, [selectedSemester]);

    // Load admin default term
    useEffect(() => {
        const loadDefault = async () => {
            try {
                const settingsRef = doc(db, 'settings', 'app');
                const settingsSnap = await getDoc(settingsRef);
                if (settingsSnap.exists()) {
                    const defaultTerm = settingsSnap.data()?.defaultTerm || '';
                    setAdminDefaultTerm(normalizeTermLabel(defaultTerm));
                }
            } catch (e) {
                console.error('Failed to load default term', e);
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
            console.error('Failed to load terms', e);
            setTermOptions([]);
            return [];
        }
    }, []);

    // Load terms on mount
    useEffect(() => {
        refreshTerms();
    }, [refreshTerms]);

    const visibleTerms = useMemo(() => {
        if (includeArchived) return termOptions;
        return termOptions.filter(term => term.status !== 'archived');
    }, [includeArchived, termOptions]);

    const activeTermByDate = useMemo(() => {
        if (!visibleTerms || visibleTerms.length === 0) return '';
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
        return matches[0]?.term || '';
    }, [visibleTerms]);

    const availableSemesters = useMemo(() => (
        visibleTerms.map(term => term.term).filter(Boolean)
    ), [visibleTerms]);

    const getTermByLabel = useCallback((label) => {
        if (!label) return null;
        const normalized = normalizeTermLabel(label) || label;
        return termOptions.find(term =>
            term.term === normalized || term.termCode === normalized
        ) || null;
    }, [termOptions]);

    const selectedTermMeta = useMemo(() => (
        getTermByLabel(selectedSemester)
    ), [getTermByLabel, selectedSemester]);

    // Ensure selection stays valid when terms change
    useEffect(() => {
        if (availableSemesters.length === 0) return;
        const normalizedSelected = normalizeTermLabel(selectedSemester) || selectedSemester;
        if (normalizedSelected && availableSemesters.includes(normalizedSelected)) {
            if (normalizedSelected !== selectedSemester) {
                setSelectedSemester(normalizedSelected);
            }
            return;
        }
        const normalizedDefault = normalizeTermLabel(adminDefaultTerm);
        const fallback = normalizedDefault && availableSemesters.includes(normalizedDefault)
            ? normalizedDefault
            : (activeTermByDate && availableSemesters.includes(activeTermByDate)
                ? activeTermByDate
                : availableSemesters[0]);
        if (fallback && fallback !== selectedSemester) {
            setSelectedSemester(fallback);
        }
    }, [availableSemesters, activeTermByDate, adminDefaultTerm, selectedSemester]);
    const latestLoadRef = useRef(0);

    // Load schedules when selectedSemester changes. A background reload (after a
    // save or import) keeps the current page on screen instead of swapping it for
    // the full-page loader, which would unmount it and lose its state.
    const loadSchedules = useCallback(async (termLabel, { background = false } = {}) => {
        if (!termLabel) {
            setRawScheduleData([]);
            return;
        }
        const loadId = ++latestLoadRef.current;
        if (!background) setLoading(true);
        setError(null);
        try {
            const termMeta = getTermByLabel(termLabel);
            const { schedules } = await fetchSchedulesByTerm({
                term: termLabel,
                termCode: termMeta?.termCode || ''
            });
            if (loadId === latestLoadRef.current) setRawScheduleData(schedules);
        } catch (err) {
            console.error('❌ Error loading schedules:', err);
            if (loadId === latestLoadRef.current) {
                if (!background) setRawScheduleData([]);
                setError(err.message);
            }
        } finally {
            if (loadId === latestLoadRef.current) setLoading(false);
        }
    }, [getTermByLabel]);

    // Only a semester switch shows the full-page loader. When term metadata
    // refreshes (which recreates loadSchedules) the reload runs in the background.
    const loadedSemesterRef = useRef(null);
    useEffect(() => {
        if (!selectedSemester) return;
        const isNewSemester = loadedSemesterRef.current !== selectedSemester;
        loadedSemesterRef.current = selectedSemester;
        loadSchedules(selectedSemester, { background: !isNewSemester });
    }, [selectedSemester, loadSchedules]);


    const value = useMemo(() => ({
        rawScheduleData,
        loading,
        error,
        selectedSemester,
        setSelectedSemester,
        availableSemesters,
        termOptions,
        includeArchived,
        setIncludeArchived,
        selectedTermMeta,
        getTermByLabel,
        refreshSchedules: () => loadSchedules(selectedSemester, { background: true }),
        refreshTerms
    }), [
        rawScheduleData,
        loading,
        error,
        selectedSemester,
        availableSemesters,
        termOptions,
        includeArchived,
        selectedTermMeta,
        getTermByLabel,
        loadSchedules,
        refreshTerms
    ]);

    return (
        <ScheduleContext.Provider value={value}>
            {children}
        </ScheduleContext.Provider>
    );
};

export const useSchedules = () => {
    const context = useContext(ScheduleContext);
    if (!context) throw new Error('useSchedules must be used within a ScheduleProvider');
    return context;
};
