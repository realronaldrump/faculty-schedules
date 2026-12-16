import { useEffect, useState } from "react";
import { Check, Clock3, Mail, RefreshCw } from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import AccessLayout from "./AccessLayout";

export function VerificationActions() {
  const { stage, mail, sendVerification, checkVerification } = useAuth();
  const [checking, setChecking] = useState(false);
  const [status, setStatus] = useState("");
  const [cooldown, setCooldown] = useState(0);
  useEffect(() => {
    if (!mail?.sentAt) return;
    const update = () => setCooldown(Math.max(0, 30 - Math.floor((Date.now() - mail.sentAt) / 1000)));
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [mail?.sentAt]);
  async function check() {
    setChecking(true);
    try {
      if (!(await checkVerification())) setStatus("Open the latest verification email first.");
    } catch {
      setStatus("Couldn’t verify. Try again.");
    } finally {
      setChecking(false);
    }
  }
  if (mail?.syncFailed) {
    return (
      <div className="space-y-3">
        <p role="alert">Email verified. Couldn’t update the dashboard.</p>
        <button type="button" className="btn-primary" disabled={checking} onClick={check}>
          {checking ? "Checking…" : "Try again"}
        </button>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      {mail?.sentAt && (
        <p role="status" className="text-sm text-gray-700">
          Email sent.
        </p>
      )}
      {mail?.error && (
        <p role="alert" className="text-sm text-red-700">
          {mail.error}
        </p>
      )}
      {status && (
        <p role="status" className="text-sm text-gray-700">
          {status}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="btn-primary"
          disabled={mail?.sending || cooldown > 0}
          onClick={() => {
            setStatus("");
            sendVerification();
          }}
        >
          <Mail size={16} />
          {mail?.sending
            ? "Sending…"
            : cooldown
              ? "Resend in " + cooldown + "s"
              : mail?.sentAt
                ? "Resend email"
                : "Send verification email"}
        </button>
        {(mail?.sentAt || stage === "verify") && (
          <button type="button" className="btn-secondary" disabled={checking} onClick={check}>
            {checking && <RefreshCw size={16} className="animate-spin" />}I’ve verified
          </button>
        )}
      </div>
    </div>
  );
}

const explanations = {
  verify: ["Verify your email", null],
  pending: ["Pending admin approval", null],
  disabled: ["Account disabled", null],
  declined: ["Request declined", null],
  error: ["Couldn’t check access", "Check your connection and try again."],
};

export default function AccountStatusScreen() {
  const { user, stage, signOut, retryProfile, mail } = useAuth();
  const [title, description] = explanations[stage] || explanations.error;
  return (
    <AccessLayout title={stage === "verify" && mail?.syncFailed ? "Dashboard access" : title} description={description}>
      <p className="text-gray-700 break-words">
        {stage === "verify" && mail?.sentAt && "Open the link sent to "}
        <strong>{user.email}</strong>
      </p>
      {stage === "verify" && !mail?.syncFailed && (
        <ol className="my-5 rounded-xl bg-gray-50 p-4 space-y-3">
          {["Account created", "Email verification", "Department approval"].map((name, index) => (
            <li
              key={name}
              className="flex items-center gap-3 text-sm"
              aria-current={index === 1 ? "step" : undefined}
            >
              {index === 0 ? (
                <Check className="text-baylor-green" size={18} />
              ) : (
                <Clock3 size={18} className={index === 1 ? "text-amber-700" : "text-gray-400"} />
              )}
              <span className="flex-1">{name}</span>
              <span className="text-gray-600">
                {index === 0 ? "Complete" : index === 1 ? "Pending" : "Next"}
              </span>
            </li>
          ))}
        </ol>
      )}
      {stage === "verify" && <VerificationActions />}
      {stage === "error" && (
        <button type="button" className="btn-primary mt-4" onClick={retryProfile}>
          Try again
        </button>
      )}
      <div className="mt-5 border-t border-gray-100 pt-4 flex flex-wrap items-center justify-between">
        <button type="button" className="btn-ghost" onClick={signOut}>
          Sign out
        </button>
        {stage === "verify" && (
          <button
            type="button"
            className="text-baylor-green underline text-sm"
            onClick={async () => {
              await signOut();
              window.location.replace("/?access=request");
            }}
          >
            Use a different email
          </button>
        )}
      </div>
    </AccessLayout>
  );
}
