import { useState } from "react";
import { MailCheck, Play } from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { useTutorial } from "../contexts/TutorialContext";
import { useUI } from "../contexts/UIContext";
import { VerificationActions } from "./AccountStatusScreen";

export default function WelcomePanel() {
  const { user, userProfile, delegated, verified, finishWelcome, mail } = useAuth();
  const { startTutorial } = useTutorial();
  const { showNotification } = useUI();
  const key = "verification-later:" + user.uid;
  const [later, setLater] = useState(() => {
    try {
      return sessionStorage.getItem(key) === "1";
    } catch {
      return false;
    }
  });
  function dismiss() {
    finishWelcome().catch(() =>
      showNotification("error", "Welcome", "Couldn’t save your preference. Please try again."),
    );
  }
  if (userProfile?.welcome)
    return (
      <section className="rounded-xl bg-white border border-gray-200 p-5 sm:p-6 space-y-4">
        <h2 className="text-xl mb-0">Getting started</h2>
        <div className="flex flex-wrap items-center gap-2">
          <button
            className="btn-primary"
            onClick={() => {
              dismiss();
              startTutorial("getting-started");
            }}
          >
            <Play size={16} />
            Take a 2-minute tour
          </button>
          <button className="btn-ghost" onClick={dismiss}>
            Skip tour
          </button>
        </div>
      </section>
    );
  if (verified || later) return null;
  return (
    <section className="rounded-xl bg-white border border-gray-200 p-4 sm:p-5 flex flex-wrap gap-3 items-start">
      <MailCheck className="mt-1 text-baylor-green" size={20} />
      <div className="min-w-0 flex-1 space-y-3">
        {!mail?.syncFailed && (
          <p className="text-gray-700 break-words">
            Verify <strong>{user.email}</strong>
            {delegated ? " to approve access requests." : "."}
          </p>
        )}
        <VerificationActions />
      </div>
      <button
        className="btn-ghost"
        onClick={() => {
          setLater(true);
          try {
            sessionStorage.setItem(key, "1");
          } catch {
            /* Session only */
          }
        }}
      >
        Later
      </button>
    </section>
  );
}
