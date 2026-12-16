import React, { useEffect } from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App.jsx";
import Login from "./components/Login.jsx";
import EmailAction from "./components/EmailAction.jsx";
import AccountStatusScreen from "./components/AccountStatusScreen.jsx";
import "./index.css";
import { AuthProvider, useAuth } from "./contexts/AuthContext.jsx";
import { AppConfigProvider } from "./contexts/AppConfigContext.jsx";
import { DataProvider } from "./contexts/DataContext.jsx";
import { UIProvider } from "./contexts/UIContext.jsx";
import { TutorialProvider } from "./contexts/TutorialContext.jsx";

import { AccessProvider } from "./contexts/AccessContext.jsx";
import { PeopleProvider } from "./contexts/PeopleContext.jsx";
import { ScheduleProvider } from "./contexts/ScheduleContext.jsx";

const STALE_ASSET_RELOAD_KEY = "faculty-schedules:stale-asset-reload-at";
const STALE_ASSET_RELOAD_INTERVAL_MS = 30 * 1000;

const getLastStaleAssetReloadAt = () => {
  try {
    return Number(window.sessionStorage.getItem(STALE_ASSET_RELOAD_KEY) || 0);
  } catch {
    return 0;
  }
};

const markStaleAssetReload = () => {
  try {
    window.sessionStorage.setItem(STALE_ASSET_RELOAD_KEY, String(Date.now()));
  } catch {
    // If sessionStorage is unavailable, still reload once for the fresh assets.
  }
};

const clearStaleAssetReload = () => {
  try {
    window.sessionStorage.removeItem(STALE_ASSET_RELOAD_KEY);
  } catch {
    // Ignore storage failures.
  }
};

window.addEventListener("vite:preloadError", (event) => {
  event.preventDefault();

  const lastReloadAt = getLastStaleAssetReloadAt();
  if (
    !Number.isFinite(lastReloadAt) ||
    Date.now() - lastReloadAt > STALE_ASSET_RELOAD_INTERVAL_MS
  ) {
    markStaleAssetReload();
    window.location.reload();
    return;
  }

  console.error("Failed to load updated application assets.", event.payload);
});

window.addEventListener("load", clearStaleAssetReload, { once: true });

const AuthenticatedApp = () => {
  const { user, loading, isApproved } = useAuth();

  // The branded splash in index.html covers the page until we know who is
  // signed in, then fades out.
  useEffect(() => {
    if (!loading) {
      document.body.classList.add("app-loaded");
    }
  }, [loading]);

  if (loading) {
    return null;
  }

  if (!user) {
    return <Login />;
  }

  if (!isApproved) {
    return <AccountStatusScreen />;
  }

  return (
    <AppConfigProvider key={user.uid}>
      <UIProvider uid={user.uid}>
        <TutorialProvider>
          <PeopleProvider>
            <ScheduleProvider uid={user.uid}>
              <DataProvider>
                <AccessProvider>
                  <App />
                </AccessProvider>
              </DataProvider>
            </ScheduleProvider>
          </PeopleProvider>
        </TutorialProvider>
      </UIProvider>
    </AppConfigProvider>
  );
};

// Email links must work while signed out, signed in or awaiting approval.
// Keep the one-time code in memory only and never use an emailed redirect.
const isEmailAction = /^\/account\/action\/?$/.test(window.location.pathname);
const action = isEmailAction ? new URLSearchParams(window.location.search) : null;
if (action) {
  window.history.replaceState(null, "", "/account/action");
  document.body.classList.add("app-loaded");
}

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    {action ? (
      <EmailAction mode={action.get("mode")} code={action.get("oobCode")} />
    ) : (
      <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <AuthProvider>
          <AuthenticatedApp />
        </AuthProvider>
      </BrowserRouter>
    )}
  </React.StrictMode>,
);
