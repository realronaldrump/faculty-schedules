import { useState } from "react";
import { ArrowLeft, ArrowRight, Eye, EyeOff, Loader2, MailCheck } from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { isAddress, normalizeEmail } from "../utils/access";
import AccessLayout from "./AccessLayout";

const messages = {
  "auth/invalid-email": "Check your email address and try again.",
  "auth/user-disabled": "Account disabled.",
  "auth/email-already-in-use": "Account already exists. Sign in or reset your password.",
  "auth/weak-password": "8 characters minimum",
  "auth/password-does-not-meet-requirements": "Password doesn’t meet the requirements.",
  "auth/too-many-requests": "Too many attempts. Wait a few minutes and try again.",
  "auth/network-request-failed": "Check your connection and try again.",
};
const credentialsError = "Incorrect email or password.";
const titles = {
  signin: "Sign in",
  signup: "Request access",
  reset: "Reset your password",
  sent: "Check your inbox",
};

export default function Login() {
  const { signIn, signUp, resetPassword } = useAuth();
  const [mode, setMode] = useState(() =>
    new URLSearchParams(window.location.search).get("access") === "request" ? "signup" : "signin",
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const signingIn = mode === "signin";
  const signingUp = mode === "signup";
  const change = (next) => {
    setError("");
    setPassword("");
    setVisible(false);
    setMode(next);
  };
  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    if (signingUp && !isAddress(normalizeEmail(email))) {
      setError(messages["auth/invalid-email"]);
      return;
    }
    setError("");
    setBusy(true);
    try {
      if (signingIn) await signIn(email, password);
      else if (signingUp) await signUp(email, password, name.trim());
      else {
        await resetPassword(email);
        change("sent");
      }
    } catch (e) {
      setError(messages[e.code] || (signingIn ? credentialsError : "Please try again."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <AccessLayout title={titles[mode]} description={signingUp ? "Use your Baylor email address." : null}>
      {mode === "sent" ? (
        <div role="status" className="mt-4 text-gray-700 space-y-3">
          <MailCheck className="text-baylor-green" />
          <p className="break-words">
            If <strong>{email}</strong> has an account, a reset link is on its way.
          </p>
          <button type="button" className="btn-secondary w-full" onClick={() => change("reset")}>
            Try another email
          </button>
        </div>
      ) : (
        <form className="space-y-4" onSubmit={submit} onChange={() => setError("")}>
          {signingUp && (
            <div>
              <label className="form-label" htmlFor="name">
                Full name
              </label>
              <input
                id="name"
                name="name"
                className="form-input"
                autoComplete="name"
                maxLength={90}
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>
          )}
          <div>
            <label className="form-label" htmlFor="email">
              Email address
            </label>
            <input
              id="email"
              type="email"
              name="email"
              className="form-input"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          {(signingIn || signingUp) && (
            <div>
              <div className="flex items-baseline justify-between gap-2">
                <label className="form-label" htmlFor="password">
                  Dashboard password
                </label>
                {signingIn && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => change("reset")}
                    className="text-baylor-green hover:underline font-semibold text-sm"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <div className="relative">
                <input
                  id="password"
                  type={visible ? "text" : "password"}
                  className="form-input pr-12"
                  name="password"
                  required
                  autoComplete={signingIn ? "current-password" : "new-password"}
                  minLength={signingUp ? 8 : undefined}
                  aria-describedby={signingUp ? "password-help" : undefined}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  type="button"
                  className="btn-icon-secondary absolute right-1 top-1/2 -translate-y-1/2"
                  aria-label={visible ? "Hide password" : "Show password"}
                  onClick={() => setVisible(!visible)}
                >
                  {visible ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
              {signingUp && (
                <p id="password-help" className="text-sm text-gray-600 mt-2">
                  8 characters minimum
                </p>
              )}
            </div>
          )}
          {error && (
            <p role="alert" className="text-sm text-red-800 rounded-lg bg-red-50 p-3">
              {error}
            </p>
          )}
          <button
            className="btn-primary w-full"
            type="submit"
            disabled={busy || (signingUp && !name.trim())}
          >
            {signingIn ? "Sign in" : signingUp ? "Create account" : "Send reset link"}
            {busy ? <Loader2 className="animate-spin" size={17} /> : <ArrowRight size={17} />}
          </button>
        </form>
      )}
      <div className="mt-6 pt-5 border-t border-gray-100 text-center text-sm text-gray-600">
        {signingIn ? (
          <button
            type="button"
            className="text-baylor-green font-bold underline underline-offset-4"
            disabled={busy}
            onClick={() => change("signup")}
          >
            Request access
          </button>
        ) : (
          <button
            type="button"
            className="text-baylor-green font-bold inline-flex items-center gap-2"
            disabled={busy}
            onClick={() => change("signin")}
          >
            <ArrowLeft size={15} />
            Back to sign in
          </button>
        )}
      </div>
    </AccessLayout>
  );
}
