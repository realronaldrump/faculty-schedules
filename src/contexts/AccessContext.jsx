import { createContext, useContext, useEffect, useState } from "react";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { db } from "../firebase";
import { useAuth } from "./AuthContext";

// Only minimal pending rows are shared. The full profile never leaves Accounts.
const AccessContext = createContext({ rows: [], count: 0 });
export const useRequests = () => useContext(AccessContext);

export function useAccessCollection(name, enabled, filterKey = null, value = null) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(null);
  const key = JSON.stringify([name, enabled, filterKey, value, attempt]);
  useEffect(() => {
    if (!enabled) {
      setResult(null);
      return;
    }
    const ref = collection(db, name);
    const source = filterKey ? query(ref, where(filterKey, "==", value)) : ref;
    return onSnapshot(
      source,
      { includeMetadataChanges: true },
      (snapshot) => {
        if (!snapshot.metadata.fromCache)
          setResult({ key, rows: snapshot.docs.map((doc) => ({ ...doc.data(), id: doc.id })) });
      },
      () => setResult({ key, error: true, rows: [] }),
    );
  }, [key, name, enabled, filterKey, value]);
  const current = enabled && key === result?.key ? result : null;
  return {
    rows: current?.rows || [],
    loading: enabled && !current,
    error: current?.error,
    retry: () => setAttempt((n) => n + 1),
  };
}

export function AccessProvider({ children }) {
  const { canApprove, isOwner } = useAuth();
  const requests = useAccessCollection(
    "accessRequests",
    canApprove,
    isOwner ? null : "scope",
    "department",
  );
  return (
    <AccessContext.Provider value={{ ...requests, count: requests.rows.length }}>
      {children}
    </AccessContext.Provider>
  );
}
