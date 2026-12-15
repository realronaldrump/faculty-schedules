export const normalizeEmail = (value) => (typeof value === "string" ? value.trim().toLowerCase() : "");

export const isAddress = (value) =>
  typeof value === "string" &&
  value.length <= 254 &&
  /^[a-z0-9][a-z0-9._+'-]{0,63}@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(value);

export const isBaylor = (email) => isAddress(email) && email.endsWith("@baylor.edu");

export const isActive = (profile) => profile?.status === "active" && !profile.disabled;
export const isBlocked = (profile) =>
  profile?.disabled || ["disabled", "declined"].includes(profile?.status);
export const dashboardOrigin = "https://faculty-schedules.vercel.app";
export const requestPath = "/?access=request";

const notices = {
  invite: {
    subject: "You’re invited to the HSD Dashboard",
    text: "Use this email address to sign up for the HSD Dashboard.",
    path: requestPath,
  },
  approved: {
    subject: "Your HSD Dashboard access is ready",
    text: "Your HSD Dashboard access is approved.",
    path: "/dashboard",
  },
};

export function accessMessage(type, expiresAt) {
  const { subject, text, path } = notices[type];
  const expiry =
    type === "invite" && expiresAt
      ? " Your invitation expires " +
        new Intl.DateTimeFormat("en-US", {
          timeZone: "America/Chicago",
          dateStyle: "medium",
          timeStyle: "short",
        }).format(new Date(expiresAt)) +
        " Central."
      : "";
  return { subject, text: text + expiry + "\n\n" + dashboardOrigin + path };
}

export function draftLink(email, type, expiresAt) {
  const { subject, text } = accessMessage(type, expiresAt);
  return (
    "mailto:" +
    encodeURIComponent(email).replace("%40", "@") +
    "?subject=" +
    encodeURIComponent(subject) +
    "&body=" +
    encodeURIComponent(text)
  );
}

export function accessStage(profile, verified) {
  if (!profile) return "error";
  if (profile.disabled || profile.status === "disabled") return "disabled";
  if (profile.status === "declined") return "declined";
  if (isActive(profile) && (!profile.needsVerification || verified)) return "active";
  if (
    !verified &&
    (profile.needsVerification || ["review", "unverified", "pending"].includes(profile.status))
  )
    return "verify";
  if (profile.status === "pending" && profile.requestId) return "pending";
  return "error";
}

export const supportUrl = "https://hsd.robbins.baylor.edu/about-us/contact-us";
