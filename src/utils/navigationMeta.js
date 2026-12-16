import { navigationItems } from "./navigationConfig";

const FALLBACK_SECTION_LABEL = "Other";

const buildNavigationMetaLookup = () => {
  const lookup = new Map();

  const registerPage = (pageId, sectionLabel, pageLabel) => {
    if (!pageId || lookup.has(pageId)) return;
    lookup.set(pageId, {
      pageId,
      sectionLabel: sectionLabel || FALLBACK_SECTION_LABEL,
      pageLabel: pageLabel || "Unknown Page",
    });
  };

  navigationItems.forEach((section) => {
    const sectionLabel = section?.label || FALLBACK_SECTION_LABEL;
    (section?.children || []).forEach((child) => {
      const pageLabel = child?.label || child?.path;
      registerPage(child?.path, sectionLabel, pageLabel);
      registerPage(child?.canonicalId, sectionLabel, pageLabel);
      for (const tab of child.sidebarChildren || []) {
        if (tab.defaultForParent || !tab.path?.includes("?tab=")) continue;
        const id = tab.activityId || tab.path;
        registerPage(id, sectionLabel, tab.label);
        lookup.set(tab.path, lookup.get(id));
      }
    });
  });

  return lookup;
};

const NAVIGATION_META_LOOKUP = buildNavigationMetaLookup();

// Only registered tabs can change the reporting ID. Never record parameters
// such as a person's name, a filter, or an email action code.
export const activityPageId = (route, search = "") => {
  const [path, query] = String(route || "").split("?");
  const tab = new URLSearchParams(search || query).get("tab");
  return (tab && NAVIGATION_META_LOOKUP.get(path + "?tab=" + tab)?.pageId) || path;
};

const humanizePageId = (pageId) =>
  String(pageId || "")
    .split("/")
    .filter(Boolean)
    .map((part) =>
      part
        .split("-")
        .filter(Boolean)
        .map((word) =>
          word.length ? `${word[0].toUpperCase()}${word.slice(1)}` : "",
        )
        .join(" "),
    )
    .join(" / ") || "Unknown Page";

export const getNavigationMeta = (pageId) => {
  const normalizedPageId = String(pageId || "dashboard");
  const match = NAVIGATION_META_LOOKUP.get(normalizedPageId);
  if (match) return match;

  return {
    pageId: normalizedPageId,
    sectionLabel: FALLBACK_SECTION_LABEL,
    pageLabel: humanizePageId(normalizedPageId),
  };
};
