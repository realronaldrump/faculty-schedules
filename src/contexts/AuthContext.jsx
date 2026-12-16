import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { auth, db, usingEmulators } from "../firebase";
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut as firebaseSignOut,
  updateProfile,
  sendEmailVerification,
  sendPasswordResetEmail,
} from "firebase/auth";
import { doc, getDocFromServer, updateDoc, serverTimestamp, onSnapshot } from "firebase/firestore";
import { isOwnerUid } from "../utils/owner";
import { accessStage, dashboardOrigin, normalizeEmail } from "../utils/access";
import { claimPreferences } from "../utils/preferences";
import { accessAction } from "../utils/accessClient";

const AuthContext = createContext(null);

const USER_ACTIVITY_HEARTBEAT_INTERVAL_MS = 60 * 1000; // 60 seconds
const USER_ACTIVITY_MIN_UPDATE_INTERVAL_MS = 30 * 1000; // 30 seconds
const USER_ACTIVITY_IDLE_TIMEOUT_MS = 10 * 60 * 1000; // 10 minutes

// Firestore errors that, immediately after a fresh sign-in, indicate the auth
// token has not yet propagated to the Firestore SDK rather than a real denial.
const TRANSIENT_AUTH_ERROR_CODES = new Set(["permission-denied", "unauthenticated"]);

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Read the signed-in user's own profile doc, retrying through the brief window
 * after a fresh sign-in where the auth token has not yet reached the Firestore
 * SDK (the read is denied until it does). Self-reads are gated only on
 * `request.auth.uid == userId`, so a `permission-denied` here can only mean the
 * token isn't attached yet — making this read a reliable "auth is ready" probe.
 *
 * Awaiting this before attaching the profile/access listeners and downstream
 * data loads closes the race that otherwise left freshly-signed-in users with
 * no data until a full page refresh.
 */
const readOwnProfileWhenAuthReady = async (userRef, { attempts = 6, baseDelayMs = 250 } = {}) => {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await getDocFromServer(userRef);
    } catch (error) {
      const isTransient = TRANSIENT_AUTH_ERROR_CODES.has(error?.code);
      if (!isTransient || attempt >= attempts - 1) {
        throw error;
      }
      await wait(baseDelayMs * (attempt + 1));
    }
  }
};

function stopUserActivityTracking(tracker) {
  if (tracker.intervalId) {
    clearInterval(tracker.intervalId);
  }
  if (tracker.visibilityListener) {
    document.removeEventListener("visibilitychange", tracker.visibilityListener);
  }
  if (tracker.pageHideListener) {
    window.removeEventListener("pagehide", tracker.pageHideListener);
  }
  if (Array.isArray(tracker.events)) {
    tracker.events.forEach(({ type, handler }) => window.removeEventListener(type, handler));
  }
}

function startUserActivityTracking(uid) {
  if (!uid || typeof window === "undefined" || typeof document === "undefined") return;

  const userRef = doc(db, "users", uid);
  const tracked = { events: [] };
  let lastUpdateMs = Date.now();
  let lastInteractionMs = Date.now();

  const refreshLastActive = async ({ force = false, includeHidden = false } = {}) => {
    if (!includeHidden && document.hidden) return;

    const nowMs = Date.now();
    const isIdle = nowMs - lastInteractionMs > USER_ACTIVITY_IDLE_TIMEOUT_MS;
    if (!force && isIdle) return;
    if (!force && nowMs - lastUpdateMs < USER_ACTIVITY_MIN_UPDATE_INTERVAL_MS) return;

    lastUpdateMs = nowMs;
    try {
      await updateDoc(userRef, { lastActiveAt: serverTimestamp() });
    } catch (error) {
      console.warn(error);
    }
  };

  const markActivity = () => {
    lastInteractionMs = Date.now();
    void refreshLastActive();
  };

  const onVisibilityChange = () => {
    if (document.hidden) {
      // Persist the final "last seen" moment when the app is backgrounded.
      void refreshLastActive({ force: true, includeHidden: true });
      return;
    }
    lastInteractionMs = Date.now();
    void refreshLastActive({ force: true });
  };

  const onPageHide = () => {
    lastInteractionMs = Date.now();
    void refreshLastActive({ force: true, includeHidden: true });
  };

  const activityEvents = ["pointerdown", "touchstart", "keydown", "scroll"];
  activityEvents.forEach((eventType) => {
    window.addEventListener(eventType, markActivity, { passive: true });
    tracked.events.push({ type: eventType, handler: markActivity });
  });

  document.addEventListener("visibilitychange", onVisibilityChange);
  tracked.visibilityListener = onVisibilityChange;
  window.addEventListener("pagehide", onPageHide);
  tracked.pageHideListener = onPageHide;
  tracked.intervalId = setInterval(() => {
    void refreshLastActive();
  }, USER_ACTIVITY_HEARTBEAT_INTERVAL_MS);

  return () => stopUserActivityTracking(tracked);
}

const emailSettings = () => ({
  url: (usingEmulators ? window.location.origin : dashboardOrigin) + "/dashboard",
});
const initialSession = { user: null, userProfile: null, verified: false, loading: true };
const signOut = () => firebaseSignOut(auth);
const signIn = (email, password) => signInWithEmailAndPassword(auth, normalizeEmail(email), password);
async function resetPassword(email) {
  try {
    await sendPasswordResetEmail(auth, normalizeEmail(email), emailSettings());
  } catch (error) {
    if (error.code !== "auth/user-not-found") throw error;
  }
}

export const AuthProvider = ({ children }) => {
  const [session, setSession] = useState(initialSession);
  const [retry, setRetry] = useState(0);
  const [verification, setVerification] = useState({});
  const registering = useRef(null);
  const checking = useRef(null);
  const { user, userProfile, loading, verified, error } = session;
  const isOwner = isOwnerUid(user?.uid);
  const stage = error ? "error" : accessStage(userProfile, verified);
  const isApproved = !loading && !error && (isOwner || stage === "active");
  const delegated = isApproved && Boolean(userProfile?.approverGrant);
  const canApprove = isOwner || (delegated && verified);

  useEffect(() => {
    let generation = 0;
    let stopProfile;
    const unsubscribe = onAuthStateChanged(auth, async (current) => {
      const sequence = ++generation;
      stopProfile?.();
      const valid = () => sequence === generation && current === auth.currentUser;
      setSession({ ...initialSession, user: current, loading: Boolean(current) });
      if (!current) return;
      const candidate = registering.current;
      const ref = doc(db, "users", current.uid);
      const fail = () => {
        if (valid()) setSession({ ...initialSession, user: current, loading: false, error: true });
      };
      try {
        const snapshot = await readOwnProfileWhenAuthReady(ref);
        if (!valid()) return;
        const before = snapshot.data();
        if (before && before.email !== normalizeEmail(current.email)) return fail();
        const verified = current.emailVerified === true;
        if (
          !before ||
          (verified && ["unverified", "review"].includes(before.status)) ||
          (verified && before.status === "pending" && !before.requestId)
        ) {
          if (verified) await current.getIdToken(true);
          await accessAction(
            "sync",
            candidate?.email === current.email ? { displayName: candidate.displayName } : {},
            current,
          );
        }
        // Reconcile a verification completed in another tab, including an earlier
        // sync outage. An existing active account can still open the dashboard.
        if (verified && before?.status === "active" && !before.disabled && !before.verifiedAt) {
          current.getIdToken(true).then(() => {
            if (valid()) return accessAction("sync", {}, current);
          }).catch(() => console.warn("Could not record email verification."));
        }
        if (!valid()) return;
        stopProfile = onSnapshot(
          ref,
          { includeMetadataChanges: true },
          (snap) => {
            if (!valid() || snap.metadata.fromCache) return;
            const profile = snap.data();
            if (!profile || profile.email !== normalizeEmail(current.email)) return fail();
            if (profile.status === "active" && !profile.needsVerification) claimPreferences(current.uid);
            setSession((previous) => ({
              user: current,
              userProfile: profile,
              loading: false,
              verified: previous.user === current ? previous.verified || verified : verified,
            }));
          },
          fail,
        );
      } catch {
        fail();
      }
    });
    return () => {
      ++generation;
      stopProfile?.();
      unsubscribe();
    };
  }, [retry]);

  useEffect(() => {
    if (!isApproved || !user) return;
    const ref = doc(db, "users", user.uid);
    updateDoc(ref, { lastLoginAt: serverTimestamp(), lastActiveAt: serverTimestamp() }).catch(() =>
      console.warn("Could not record sign-in."),
    );
    return startUserActivityTracking(user.uid);
  }, [user, isApproved]);

  const sendVerification = useCallback(async (current = auth.currentUser) => {
    if (!current || current !== auth.currentUser) return;
    setVerification({ uid: current.uid, sending: true });
    try {
      await sendEmailVerification(current, emailSettings());
      setVerification({ uid: current.uid, sentAt: Date.now() });
    } catch (error) {
      setVerification({
        uid: current.uid,
        error:
          error.code === "auth/too-many-requests"
            ? "Try again in a few minutes."
            : "Couldn’t send the email.",
      });
    }
  }, []);

  const signUp = useCallback(
    async (address, password, displayName) => {
      const email = normalizeEmail(address);
      registering.current = { email, displayName };
      try {
        const { user } = await createUserWithEmailAndPassword(auth, email, password);
        await updateProfile(user, { displayName }).catch(() => {});
        await sendVerification(user);
      } finally {
        registering.current = null;
      }
    },
    [sendVerification],
  );

  const checkVerification = useCallback(async () => {
    if (!user || user !== auth.currentUser || verified) return verified;
    if (checking.current?.user === user) return checking.current.promise;
    const promise = (async () => {
      await user.reload();
      if (!user.emailVerified || user !== auth.currentUser) return false;
      try {
        await user.getIdToken(true);
        await accessAction("sync", {}, user);
      } catch (error) {
        if (user === auth.currentUser) setVerification({ uid: user.uid, syncFailed: true });
        throw error;
      }
      if (user !== auth.currentUser) return false;
      setVerification({});
      setSession((previous) => (previous.user === user ? { ...previous, verified: true } : previous));
      return true;
    })();
    checking.current = { user, promise };
    try {
      return await promise;
    } finally {
      if (checking.current?.promise === promise) checking.current = null;
    }
  }, [user, verified]);

  const mail = verification.uid === user?.uid ? verification : null;
  useEffect(() => {
    if (!user || verified || loading || error || mail?.syncFailed || (stage !== "verify" && !isApproved)) return;
    const check = () => {
      if (!document.hidden) checkVerification().catch(() => {});
    };
    check();
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    const timer = stage === "verify" || mail?.sentAt ? setInterval(check, 12000) : null;
    return () => {
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
      clearInterval(timer);
    };
  }, [user, stage, verified, isApproved, loading, error, mail?.sentAt, mail?.syncFailed, checkVerification]);

  const value = useMemo(
    () => ({
      user,
      userProfile,
      loading,
      stage,
      isApproved,
      isOwner,
      verified,
      delegated,
      canApprove,
      signIn,
      signUp,
      signOut,
      resetPassword,
      sendVerification,
      checkVerification,
      mail,
      retryProfile: () => setRetry((n) => n + 1),
      finishWelcome: () => updateDoc(doc(db, "users", user.uid), { welcome: false }),
    }),
    [
      user,
      userProfile,
      loading,
      stage,
      isApproved,
      isOwner,
      verified,
      delegated,
      canApprove,
      signUp,
      sendVerification,
      checkVerification,
      mail,
    ],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => useContext(AuthContext);
