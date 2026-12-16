import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";

export default function DashboardPassword({ label, creating, children, value, onChange }) {
  const [visible, setVisible] = useState(false);
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <label className="form-label" htmlFor="password">{label}</label>
        {children}
      </div>
      <div className="relative">
        <input
          id="password"
          name="password"
          className="form-input pr-12"
          type={visible ? "text" : "password"}
          autoComplete={creating ? "new-password" : "current-password"}
          minLength={creating ? 8 : undefined}
          aria-describedby={creating ? "password-help" : undefined}
          required
          value={value}
          onChange={onChange}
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
      {creating && <p id="password-help" className="mt-2 text-sm text-muted">8 characters minimum</p>}
    </div>
  );
}
