/**
 * PeopleContext - Specialized context for Person/Directory data management
 *
 * Responsibilities:
 * - Loading and caching people/directory data
 * - Exposing the canonical people index to consumers
 *
 * Person CRUD lives in usePeopleOperations.
 */

import { createContext, useContext, useState, useMemo, useRef, useCallback } from "react";
import { db } from "../firebase";
import { collection, getDocs } from "firebase/firestore";
import { buildPeopleIndex } from "../utils/peopleUtils";

const PeopleContext = createContext(null);

export const mapPeopleSnapshotDocs = (docs = []) =>
  docs.map((doc) => {
    const data = doc.data() || {};
    return {
      ...data,
      // Firestore document id is the writable record id. Some legacy records
      // contain a stored `id` field that must not replace it in the UI.
      id: doc.id,
    };
  });

export const PeopleProvider = ({ children }) => {
  const [rawPeople, setRawPeople] = useState([]);
  const [loading, setLoading] = useState(false); // Start false, load on demand
  const [error, setError] = useState(null);
  const [loaded, setLoaded] = useState(false);

  const inFlight = useRef(null);
  const loadPeople = useCallback(
    async ({ force = false, throwOnError = false } = {}) => {
      if (loaded && !force) return true;
      if (!inFlight.current || force) {
        setLoading(true);
        setError(null);
        const request = getDocs(collection(db, "people"));
        inFlight.current = request;
        request
          .then(
            (snapshot) => {
              if (request !== inFlight.current) return;
              setRawPeople(mapPeopleSnapshotDocs(snapshot.docs));
              setLoaded(true);
            },
            (error) => {
              if (request === inFlight.current) setError(error.message);
            },
          )
          .finally(() => {
            if (request === inFlight.current) {
              inFlight.current = null;
              setLoading(false);
            }
          });
      }
      try {
        await inFlight.current;
        return true;
      } catch (err) {
        if (throwOnError) throw err;
        return false;
      }
    },
    [loaded],
  );

  const peopleIndex = useMemo(() => buildPeopleIndex(rawPeople), [rawPeople]);
  const canonicalPeople = useMemo(() => peopleIndex.canonicalPeople, [peopleIndex]);

  const value = useMemo(
    () => ({
      people: canonicalPeople,
      allPeople: rawPeople,
      peopleIndex,
      loading,
      error,
      loaded,
      loadPeople,
    }),
    [canonicalPeople, rawPeople, peopleIndex, loading, error, loaded, loadPeople],
  );

  return <PeopleContext.Provider value={value}>{children}</PeopleContext.Provider>;
};

export const usePeople = () => {
  const context = useContext(PeopleContext);
  if (!context) throw new Error("usePeople must be used within a PeopleProvider");
  return context;
};
