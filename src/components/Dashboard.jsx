import { useState, useMemo, useCallback, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { Search, Star, ChevronRight, HelpCircle } from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { useUI } from "../contexts/UIContext";
import { navigationItems } from "../utils/navigationConfig";
import { canViewPage } from "../utils/owner";
import WelcomePanel from "./WelcomePanel";
import { trackAction } from "../utils/activityTracking";

// Defined outside Dashboard so pinning (which re-renders Dashboard) never
// remounts the cards and collapses the sections a user has opened.
const SectionCard = ({ section, isOpen, onToggle, isFirst, isPinned, onNavigate, onPinToggle }) => {
  const SectionIcon = section.icon;
  const tutorialPinIndex = section.items.findIndex((item) => !isPinned(item.id));
  const tutorialPinTargetIndex =
    tutorialPinIndex >= 0 ? tutorialPinIndex : 0;

  return (
    <details
      className="group/card overflow-hidden rounded-lg border border-divider bg-white transition-colors hover:border-sage-500"
      open={isOpen}
      onToggle={(event) => onToggle(section.id, event.currentTarget.open)}
    >
      <summary
        data-tutorial={isFirst ? "section-card" : undefined}
        data-tutorial-ready={isFirst ? isOpen : undefined}
        className="cursor-pointer list-none transition-colors hover:bg-sage-50 focus-visible:outline-offset-[-3px] [&::-webkit-details-marker]:hidden"
      >
        <div className="flex min-h-[78px] items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-4">
            <SectionIcon className="h-5 w-5 shrink-0 text-baylor-green" strokeWidth={1.75} />
            <div>
              <h3 className="mb-0 text-base font-bold text-ink">{section.label}</h3>
              <p className="mt-0.5 text-[13px] leading-5 text-muted">{section.description}</p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 text-muted transition-transform group-open/card:rotate-90" />
        </div>
      </summary>
      <div className="border-t border-gray-50 divide-y divide-gray-50">
        {section.items.map((item, itemIndex) => {
          const ItemIcon = item.icon || section.icon;
          const pinned = isPinned(item.id);

          return (
            <div key={item.id} className="flex items-stretch group/item">
              <button
                onClick={() => onNavigate(item.path)}
                className="flex min-w-0 flex-1 items-start gap-3 px-4 py-3 text-left hover:bg-sage-50 transition-colors"
              >
                <ItemIcon className="mt-1 h-4 w-4 shrink-0 text-muted" />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-medium text-gray-700">
                      {item.label}
                    </span>
                  </div>
                  <p className="mt-0.5 text-sm text-muted">
                    {item.description}
                  </p>
                </div>
                <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-muted" />
              </button>
              <button
                data-tutorial={
                  isFirst && isOpen && itemIndex === tutorialPinTargetIndex
                    ? "pin-button"
                    : undefined
                }
                onClick={(event) => onPinToggle(event, item.id)}
                className="flex items-center px-4 text-muted hover:text-baylor-green hover:bg-sage-50 transition-colors"
                aria-pressed={pinned}
                title={pinned ? "Unpin" : "Pin for quick access"}
              >
                <Star
                  className={`h-4 w-4 ${pinned ? "text-baylor-gold fill-current" : ""}`}
                />
              </button>
            </div>
          );
        })}
      </div>
    </details>
  );
};

const Dashboard = () => {
  const navigate = useNavigate();
  const { user, userProfile, isOwner, delegated, verified } = useAuth();
  const { pinnedPages, togglePinPage, isPinned } = useUI();
  const [searchQuery, setSearchQuery] = useState("");
  const searchRef = useRef(null);

  useEffect(() => {
    const focusSearch = (event) => {
      if (
        event.key !== "/" || event.defaultPrevented || event.isComposing ||
        event.ctrlKey || event.metaKey || event.altKey || event.shiftKey ||
        event.target.isContentEditable ||
        event.target.closest?.('input, textarea, select, [role="textbox"], [role="combobox"], [role="menu"]') ||
        document.querySelector('dialog[open], [role="dialog"], [role="alertdialog"], [role="listbox"], [data-tutorial-active]')
      ) return;
      event.preventDefault();
      searchRef.current?.focus();
    };
    document.addEventListener("keydown", focusSearch);
    return () => document.removeEventListener("keydown", focusSearch);
  }, []);

  const [openSectionIds, setOpenSectionIds] = useState(() => new Set());
  const handleSectionToggle = useCallback((sectionId, open) => {
    setOpenSectionIds((current) => {
      if (current.has(sectionId) === open) return current;
      const next = new Set(current);
      if (open) next.add(sectionId);
      else next.delete(sectionId);
      return next;
    });
  }, []);

  const displayName =
    userProfile?.displayName ||
    user?.displayName ||
    (user?.email ? user.email.split("@")[0] : "");
  const firstName = displayName ? displayName.split(" ")[0] : "";

  const isItemVisible = useCallback(
    (item) =>
      Boolean(item?.path) && !item.hidden && canViewPage(item.path, { isOwner, delegated }),
    [isOwner, delegated],
  );

  const handleNavigate = useCallback(
    (path) => {
      if (!path) return;
      const normalized = path.startsWith("/") ? path : `/${path}`;
      navigate(normalized);
    },
    [navigate],
  );

  const navigationSections = useMemo(() => {
    return navigationItems
      .map((section) => {
        const items = (section.children || [])
          .filter((child) => isItemVisible(child) && !child.aliasOnly)
          .map((child) => ({
            ...child,
            icon: child.icon || section.icon,
            sectionLabel: section.label,
            sectionDescription: section.description,
          }));

        return {
          ...section,
          items,
        };
      })
      .filter((section) => section.items.length > 0);
  }, [isItemVisible]);

  const navigationLookup = useMemo(() => {
    const map = new Map();
    navigationItems.forEach((section) => {
      (section.children || []).forEach((child) => {
        for (const tab of child.sidebarChildren || []) {
          map.set(tab.id, {...tab, icon:tab.icon || child.icon, sectionLabel:child.label});
        }
        map.set(child.id, {
          ...child,
          icon: child.icon || section.icon,
          sectionLabel: section.label,
          sectionDescription: section.description,
        });
      });
    });
    return map;
  }, []);

  const pinnedItems = useMemo(() => {
    const items = pinnedPages
      .map((pageId) => navigationLookup.get(pageId))
      .filter(Boolean)
      .filter((item) => isItemVisible(item));

    return items.sort((a, b) => (a.label || "").localeCompare(b.label || ""));
  }, [isItemVisible, navigationLookup, pinnedPages]);

  const searchResults = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return [];

    const allItems = navigationSections.flatMap((section) =>
      section.items.flatMap(item => [
        item,
        ...(item.sidebarChildren || []).map(tab=>({
          ...tab, icon:tab.icon || item.icon, sectionLabel:item.label,
        })),
      ]),
    );

    return allItems
      .filter((item) => {
        const label = item.label?.toLowerCase() || "";
        const description = item.description?.toLowerCase() || "";
        const section = item.sectionLabel?.toLowerCase() || "";
        return (
          (item.keywords || "").toLowerCase().includes(query) ||
          label.includes(query) ||
          description.includes(query) ||
          section.includes(query)
        );
      })
      .sort((a,b)=>Number(b.label.toLowerCase()===query)-Number(a.label.toLowerCase()===query))
      .slice(0, 8);
  }, [navigationSections, searchQuery]);

  const handleSearchKeyDown = useCallback(
    (event) => {
      if (event.key === "Escape") {
        setSearchQuery("");
      }
      if (event.key === "Enter" && searchResults.length > 0) {
        trackAction("search_used", { target: searchResults[0].path });
        handleNavigate(searchResults[0].path);
        setSearchQuery("");
      }
    },
    [handleNavigate, searchResults],
  );

  const handlePinToggle = useCallback(
    (event, pageId) => {
      event.stopPropagation();
      togglePinPage(pageId);
    },
    [togglePinPage],
  );

  return (
    <div className="space-y-5">
      <header className="-mx-4 -mt-6 border-t-2 border-[#e7b23f] bg-baylor-green px-4 py-[18px] md:-mx-6 md:px-7">
        <div className="flex items-center justify-between gap-3">
          <h1 className="mb-0 min-w-0 break-words text-xl font-bold text-white sm:text-[26px]">
            {userProfile?.welcome ? "Welcome" : "Welcome back"}{firstName ? `, ${firstName}` : ""}
          </h1>
          <button
            data-tutorial="help-button"
            onClick={() => handleNavigate("/help/tutorials")}
            className="flex min-h-11 shrink-0 items-center gap-2 rounded-md border border-white/30 px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-white/10"
            title="View tutorials and help"
          >
            <HelpCircle className="h-5 w-5" />
            <span>Tutorials</span>
          </button>
        </div>
      </header>

      {user?.uid && (userProfile?.welcome || !verified) && <WelcomePanel />}
      <section aria-label="Search" className="space-y-3">
        <div className="relative">
          <label htmlFor="dashboard-search" className="sr-only">
            Search destinations
          </label>
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5 text-gray-400" />
          <input
            ref={searchRef}
            aria-keyshortcuts="/"
            id="dashboard-search"
            data-tutorial="global-search"
            type="text"
            placeholder="Search pages and tools…"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            onKeyDown={handleSearchKeyDown}
            className="peer h-[50px] w-full rounded-lg border border-sage-300 bg-white pl-12 pr-12 text-base text-ink placeholder:text-muted transition-colors focus:border-baylor-green focus:outline-none focus:ring-2 focus:ring-baylor-green/20"
          />
          {!searchQuery && (
            <kbd aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 hidden h-6 w-6 -translate-y-1/2 rounded border border-divider bg-canvas text-center font-sans text-sm leading-6 text-muted peer-focus:hidden [@media(hover:hover)_and_(pointer:fine)]:block">
              /
            </kbd>
          )}
        </div>

        {searchQuery.trim().length > 0 && (
          <div
            data-tutorial="search-results"
            className="overflow-hidden rounded-lg border border-divider bg-white"
          >
            <div className="px-5 py-3 text-sm font-semibold text-muted border-b border-divider bg-sage-50">
              Search results
            </div>
            <div className="divide-y divide-gray-50">
              {searchResults.length === 0 ? (
                <div className="px-5 py-8 text-sm text-gray-600 text-center">
                  No matches found.
                </div>
              ) : (
                searchResults.map((item) => {
                  const ItemIcon = item.icon;
                  const pinned = isPinned(item.id);
                  return (
                    <div key={item.id} className="flex items-stretch group">
                      <button
                        onClick={() => {
                          trackAction("search_used", { target: item.path });
                          handleNavigate(item.path);
                        }}
                        className="flex flex-1 items-start gap-3 px-5 py-4 text-left hover:bg-gray-50/80 transition-colors"
                      >
                        <ItemIcon className="mt-1 h-4 w-4 shrink-0 text-baylor-green" />
                        <div className="flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-gray-800">
                              {item.label}
                            </span>
                            <span className="text-xs text-gray-600">
                              {item.sectionLabel}
                            </span>
                          </div>
                          <p className="mt-1 text-sm text-gray-600">
                            {item.description}
                          </p>
                        </div>
                        <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-muted" />
                      </button>
                      <button
                        onClick={(event) => handlePinToggle(event, item.id)}
                        className="flex items-center px-4 text-muted hover:text-baylor-green hover:bg-sage-50 transition-colors"
                        aria-pressed={pinned}
                        title={pinned ? "Unpin" : "Pin"}
                      >
                        <Star
                          className={`h-4 w-4 ${pinned ? "text-baylor-gold fill-current" : ""}`}
                        />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </section>

      {pinnedItems.length > 0 && (
        <section
          data-tutorial="shortcuts"
          aria-label="Pinned destinations"
          className="space-y-2"
        >
          <h2 className="mb-0 text-lg font-bold leading-6 text-ink">Your shortcuts</h2>
          <div className="flex flex-wrap gap-2">
            {pinnedItems.map((item) => {
              const ItemIcon = item.icon;
              return (
                <div
                  key={item.id}
                  className="flex max-w-full items-stretch rounded-lg border border-divider bg-white transition-colors hover:border-sage-500 hover:bg-sage-50"
                >
                  <button
                    onClick={() => handleNavigate(item.path)}
                    className="flex min-h-11 items-center gap-2 pl-3 py-2 text-left text-sm text-baylor-green"
                  >
                    <ItemIcon className="h-4 w-4 shrink-0 text-muted" />
                    <span className="font-semibold">
                      {item.label}
                    </span>
                  </button>
                  <button
                    onClick={(event) => handlePinToggle(event, item.id)}
                    className="px-2.5 text-muted transition-colors hover:text-baylor-green [@media(pointer:coarse)]:min-w-11"
                    aria-pressed
                    title="Unpin"
                  >
                    <Star className="mx-auto h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <section aria-label="Browse by section" className="space-y-2">
        <h2 className="mb-0 text-lg font-bold leading-6 text-ink">All sections</h2>
        <div
          data-tutorial="explore-sections"
          className="grid grid-cols-1 items-start gap-x-3.5 gap-y-2.5 lg:grid-cols-2"
        >
          {navigationSections.map((section, sectionIndex) => (
            <SectionCard
              key={section.id}
              section={section}
              isOpen={openSectionIds.has(section.id)}
              onToggle={handleSectionToggle}
              isFirst={sectionIndex === 0}
              isPinned={isPinned}
              onNavigate={handleNavigate}
              onPinToggle={handlePinToggle}
            />
          ))}
        </div>
      </section>
    </div>
  );
};

export default Dashboard;
