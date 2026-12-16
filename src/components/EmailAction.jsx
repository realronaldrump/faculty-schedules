import { useEffect, useRef, useState } from "react";
import {
  ActionCodeOperation,
  applyActionCode,
  checkActionCode,
  confirmPasswordReset,
  verifyPasswordResetCode,
} from "firebase/auth";
import { auth, usingEmulators } from "../firebase";
import DashboardPassword from "./DashboardPassword";
import AccessLayout from "./AccessLayout";

const expired = (error) =>
  ["auth/invalid-action-code", "auth/expired-action-code", "auth/user-disabled", "auth/user-not-found"].includes(error?.code);

async function openLink(mode, code) {
  if (!code) return "expired";
  if (mode === "resetPassword") {
    await verifyPasswordResetCode(auth, code);
    return "reset";
  }
  if (mode === "verifyEmail") {
    // A tampered mode must never consume a code for a different operation.
    const info = await checkActionCode(auth, code);
    if (info.operation !== ActionCodeOperation.VERIFY_EMAIL) return "expired";
    await applyActionCode(auth, code);
    return "verified";
  }

  // Firebase uses one handler for all templates. Keep its hosted flow for
  // recovery and other account actions, with a fixed destination and API key.
  if (!usingEmulators && ["recoverEmail", "verifyAndChangeEmail", "revertSecondFactorAddition", "signIn"].includes(mode)) {
    const { apiKey, authDomain } = auth.app.options;
    const url = new URL(`https://${authDomain}/__/auth/action`);
    url.search = new URLSearchParams({ mode, oobCode: code, apiKey, continueUrl: window.location.origin + "/dashboard" });
    window.location.replace(url.href);
    return "loading";
  }
  return "expired";
}

function ResetForm({ code, onChange }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save(event) {
    event.preventDefault();
    if (busy) return;
    const password = event.currentTarget.elements.password.value;
    setBusy(true);
    setError("");
    try {
      await confirmPasswordReset(auth, code, password);
      onChange("updated");
    } catch (failure) {
      if (expired(failure)) return onChange("expired");
      setError(
        ["auth/weak-password", "auth/password-does-not-meet-requirements"].includes(failure.code)
          ? "Choose a stronger password."
          : "Couldn’t save your password. Try again.",
      );
      setBusy(false);
    }
  }
  return (
    <AccessLayout title="Choose a new password">
      <form onSubmit={save} className="space-y-4">
        <DashboardPassword label="New password" creating />
        {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
        <button type="submit" className="btn-primary w-full" disabled={busy}>
          {busy ? "Saving…" : "Save password"}
        </button>
      </form>
    </AccessLayout>
  );
}

export default function EmailAction({ mode, code }) {
  const [stage, setStage] = useState("loading");
  const request = useRef(null);
  useEffect(() => {
    if (stage !== "loading") return;
    // Strict Mode can replay this effect. Redeem a one-time link only once.
    let active = true;
    request.current ??= openLink(mode, code).catch((error) => expired(error) ? "expired" : "retry");
    request.current.then((result) => {
      if (active) setStage(result);
    });
    return () => { active = false; };
  }, [stage, mode, code]);

  if (stage === "loading") return <AccessLayout title="Checking link…" />;
  if (stage === "reset") return <ResetForm code={code} onChange={setStage} />;
  if (stage === "retry")
    return (
      <AccessLayout title="Couldn’t check this link">
        <button type="button" className="btn-primary w-full" onClick={() => {
          request.current = null;
          setStage("loading");
        }}>Try again</button>
      </AccessLayout>
    );

  const resetAgain = stage === "expired" && mode === "resetPassword";
  const title = stage === "verified" ? "Email verified" :
    stage === "updated" ? "Password updated" : "Link expired or already used";
  return (
    <AccessLayout title={title}>
      <a
        href={resetAgain ? "/?access=reset" : "/dashboard"}
        className="btn-primary w-full hover:text-white"
      >
        {resetAgain ? "Request another link" : stage === "updated" ? "Sign in" : "Open dashboard"}
      </a>
    </AccessLayout>
  );
}
