/**
 * App.jsx - Main Application Layout Component
 *
 * REFACTORED: This component now focuses solely on layout and routing.
 * All data management is handled by DataContext and UIContext.
 * All CRUD operations are handled by custom hooks.
 *
 * Previous size: ~2200 lines
 * Current size: ~600 lines (focused on layout, routing, and navigation)
 */

import { useEffect, useMemo } from "react";
import { useLocation, useNavigate, useNavigationType } from "react-router-dom";
import Sidebar from "./components/Sidebar";
import PageRouter from "./components/app/PageRouter.jsx";
import MaintenancePage from "./components/MaintenancePage";
import Notification from "./components/Notification";
import SelectDropdown from "./components/SelectDropdown";
import ConfirmDialog from "./components/shared/ConfirmDialog";
import TutorialOverlay from "./components/help/TutorialOverlay";
import { WhatsNewToast, WhatsNewModal } from "./components/WhatsNew";

import { useRequests } from "./contexts/AccessContext.jsx";
import { useAuth } from "./contexts/AuthContext.jsx";
import { useUI } from "./contexts/UIContext.jsx";
import { useSchedules } from "./contexts/ScheduleContext.jsx";
import useUserActivityTracker from "./hooks/useUserActivityTracker";
import { useWhatsNew } from "./hooks";
import { navigationItems } from "./utils/navigationConfig";

import { UserCheck, Calendar, GraduationCap, Menu, LogOut, Sparkles } from "lucide-react";

// ==================== MAINTENANCE MODE CONFIG ====================

const MAINTENANCE_MODE = false;
const MAINTENANCE_MESSAGE =
  "I accidentally broke my dashboard, but it will be fixed soon (hopefully!!)";
const MAINTENANCE_UNTIL = "2025-07-03T08:00:00";

// ==================== MAIN APP COMPONENT ====================

function App() {
  // Context hooks
  const { user, userProfile, signOut } = useAuth();
  const { count: pendingCount } = useRequests();
  const {
    selectedSemester,
    setSelectedSemester,
    availableSemesters,
    termOptions,
    includeArchived,
    setIncludeArchived,
    selectedTermMeta,
    loading: scheduleLoading,
    error: scheduleError, needsSchedules, refreshSchedules,
  } = useSchedules();

  const {
    notification,
    hideNotification,
    sidebarCollapsed,
    setSidebarCollapsed,
    mobileSidebarOpen,
    setMobileSidebarOpen,
    pinnedPages,
    togglePinPage,
    showLogoutConfirm,
    setShowLogoutConfirm,
  } = useUI();

  const whatsNew = useWhatsNew(user.uid, userProfile?.welcome);

  // Router hooks
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();

  // Current page from URL
  const currentPage = useMemo(() => {
    const path = (location.pathname || "/").replace(/^\//, "");
    return path === "" ? "dashboard" : path;
  }, [location.pathname]);

  const activeSection = useMemo(() => {
    if (!currentPage) return null;
    return (
      navigationItems.find((item) => {
        if (item.path && item.path === currentPage) return true;
        if (item.children) {
          return item.children.some((child) => child.path === currentPage);
        }
        return false;
      }) || null
    );
  }, [currentPage]);

  // Browser tab title: the page, then where it lives ("Browse · Rooms").
  const pageTitle = useMemo(() => {
    if (!activeSection || currentPage === "dashboard") return null;
    const page = activeSection.children?.find(
      (child) => child.path === currentPage,
    );
    if (!page) return activeSection.label;
    const tabs = page.sidebarChildren || [];
    const tabParam = new URLSearchParams(location.search).get("tab");
    const tab =
      tabs.find(
        (candidate) =>
          new URLSearchParams(candidate.path.split("?")[1] || "").get(
            "tab",
          ) === tabParam,
      ) || (!tabParam ? tabs.find((candidate) => candidate.defaultForParent) : null);
    return tab
      ? `${tab.label} · ${page.label}`
      : `${page.label} · ${activeSection.label}`;
  }, [activeSection, currentPage, location.search]);

  useEffect(() => {
    document.title = pageTitle
      ? `${pageTitle} | HSD Dashboard`
      : "HSD Dashboard | Baylor University";
  }, [pageTitle]);

  // A new page opens at the top; Back and Forward keep the browser's position.
  useEffect(() => {
    if (navigationType !== "POP") {
      window.scrollTo(0, 0);
    }
  }, [location.pathname, navigationType]);

  useEffect(() => {
    if (!mobileSidebarOpen) return undefined;
    const closeOnEscape = (event) => {
      if (event.key === "Escape") setMobileSidebarOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [mobileSidebarOpen, setMobileSidebarOpen]);

  const termMetaByLabel = useMemo(() => {
    const map = new Map();
    (termOptions || []).forEach((term) => {
      if (term?.term) {
        map.set(term.term, term);
      }
      if (term?.termCode) {
        map.set(term.termCode, term);
      }
    });
    return map;
  }, [termOptions]);

  // Navigation handler
  const handleNavigate = (path) => {
    const normalized = path.startsWith("/") ? path : `/${path}`;
    const currentTarget = `${location.pathname}${location.search || ""}`;
    if (normalized !== currentTarget) {
      navigate(normalized);
    }
  };

  useUserActivityTracker({
    currentPage,
    search: location.search,
    isAuthenticated: Boolean(user),
  });

  // Logout handlers
  const handleLogout = () => setShowLogoutConfirm(true);

  const confirmLogout = async () => {
    await signOut();
    setShowLogoutConfirm(false);
    navigate("/dashboard");
  };

  // Breadcrumb generation
  const getCurrentBreadcrumb = () => {
    const crumbs = [];
    const homeCrumb = { label: "Home", path: "dashboard" };
    crumbs.push(homeCrumb);

    if (!activeSection || currentPage === "dashboard") return crumbs;

    const sectionCrumb = {
      label: activeSection.label,
      path:
        activeSection.children && activeSection.children.length > 0
          ? activeSection.children[0].path
          : activeSection.path || null,
    };
    crumbs.push(sectionCrumb);

    const subsection = activeSection.children?.find(
      (child) => child.path === currentPage,
    );
    if (subsection && subsection.label !== activeSection.label) {
      crumbs.push({ label: subsection.label, path: null });
    }

    return crumbs;
  };

  // ==================== RENDER ====================

  // Maintenance mode
  if (MAINTENANCE_MODE) {
    return (
      <MaintenancePage
        message={MAINTENANCE_MESSAGE}
        until={MAINTENANCE_UNTIL}
      />
    );
  }

  return (
    <div className="min-h-screen bg-canvas flex">
      {/* Desktop Sidebar */}
      <div className="hidden md:block">
        <Sidebar
          navigationItems={navigationItems}
          currentPage={currentPage}
          onNavigate={handleNavigate}
          collapsed={sidebarCollapsed}
          onToggleCollapse={() => setSidebarCollapsed(!sidebarCollapsed)}
          selectedSemester={selectedSemester}
          pinnedPages={pinnedPages}
          togglePinPage={togglePinPage}
        />
      </div>

      {/* Mobile Sidebar Drawer */}
      {mobileSidebarOpen && (
        <div
          className="fixed inset-0 z-50 md:hidden"
          role="dialog"
          aria-modal="true"
        >
          <div
            className="absolute inset-0 bg-black/50"
            onClick={() => setMobileSidebarOpen(false)}
          ></div>
          <div className="absolute inset-y-0 left-0 w-72 max-w-[80%] bg-white shadow-xl">
            <Sidebar
              navigationItems={navigationItems}
              currentPage={currentPage}
              onNavigate={(path) => {
                setMobileSidebarOpen(false);
                handleNavigate(path);
              }}
              collapsed={false}
              onClose={() => setMobileSidebarOpen(false)}
              selectedSemester={selectedSemester}
              pinnedPages={pinnedPages}
              togglePinPage={togglePinPage}
            />
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* Header */}
        <header className="border-b border-divider bg-white">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 md:px-6 md:py-4">
            {/* Left: Mobile menu + Breadcrumb */}
            <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
              <button
                className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md hover:bg-gray-100 md:hidden"
                aria-label="Open menu"
                onClick={() => setMobileSidebarOpen(true)}
              >
                <Menu className="w-5 h-5 text-gray-700" />
              </button>
              <div className="flex min-w-0 items-center gap-2">
                <GraduationCap className="hidden h-5 w-5 shrink-0 text-baylor-green sm:block" />
                <nav
                  className="flex min-w-0 items-center gap-2 overflow-hidden text-sm"
                  aria-label="Breadcrumb"
                >
                  {getCurrentBreadcrumb().map((crumb, index, arr) => (
                    <span
                      key={`${crumb.label}-${index}`}
                      className={`min-w-0 items-center gap-2 ${
                        index === arr.length - 1 ? "flex" : "hidden sm:flex"
                      }`}
                    >
                      {index > 0 && (
                        <span
                          className={`shrink-0 text-gray-400 ${
                            index === arr.length - 1 ? "hidden sm:inline" : ""
                          }`}
                        >
                          /
                        </span>
                      )}
                      {crumb.path ? (
                        <button
                          className="min-h-11 truncate text-gray-600 hover:text-baylor-green sm:min-h-0"
                          onClick={() => handleNavigate(crumb.path)}
                        >
                          {crumb.label}
                        </button>
                      ) : (
                        <span
                          className={`truncate ${
                            index === arr.length - 1
                              ? "font-medium text-baylor-green"
                              : "text-gray-600"
                          }`}
                        >
                          {crumb.label}
                        </span>
                      )}
                    </span>
                  ))}
                </nav>
              </div>
            </div>

            {/* Right: Actions */}
            <div className="flex w-full items-center justify-end gap-2 lg:w-auto lg:gap-4">
              {/* Semester Selector */}
              <SelectDropdown
                value={selectedSemester}
                onChange={(event) => setSelectedSemester(event.target.value)}
                placeholder="Select Semester"
                leadingIcon={<Calendar className="h-4 w-4 text-gray-500" />}
                selectedAdornment={
                  selectedTermMeta?.status === "archived" ? (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800">
                      Archived
                    </span>
                  ) : null
                }
                beforeOptions={
                  termOptions?.some((term) => term.status === "archived") ? (
                    <div className="app-dropdown-section">
                      <label className="flex items-center space-x-2 text-xs text-gray-600">
                        <input
                          type="checkbox"
                          className="rounded border-gray-300"
                          checked={includeArchived}
                          onChange={(event) =>
                            setIncludeArchived(event.target.checked)
                          }
                        />
                        <span>Show archived semesters</span>
                      </label>
                    </div>
                  ) : null
                }
                emptyMessage="No semesters available"
                menuMinWidth={192}
                renderOption={(option) => {
                  const termMeta = termMetaByLabel.get(option.value);
                  return (
                    <span className="flex items-center justify-between gap-3">
                      <span>{option.label}</span>
                      {termMeta?.status === "archived" && (
                        <span className="text-xs text-amber-700">Archived</span>
                      )}
                    </span>
                  );
                }}
              >
                {availableSemesters.map((semester) => (
                  <option key={semester} value={semester}>
                    {semester}
                  </option>
                ))}
              </SelectDropdown>

              {pendingCount > 0 && (
                <button type="button" className="btn-icon-secondary relative flex-shrink-0" title="Review access requests"
                  aria-label={"Access requests, " + pendingCount + " pending"}
                  onClick={() => handleNavigate("/admin/access-requests")}>
                  <UserCheck size={19}/>
                  <span className="absolute -top-0.5 right-0 text-xs rounded-full px-1.5 font-bold bg-baylor-gold text-baylor-green">{pendingCount}</span>
                </button>
              )}
              {/* What's New */}
              <button
                onClick={whatsNew.openWhatsNew}
                className="btn-icon-secondary relative"
                title="What's New"
                aria-label="What's New"
              >
                <Sparkles className="w-4 h-4" />
                {whatsNew.hasUnseen && (
                  <span
                    className="absolute top-1 right-1 h-2 w-2 rounded-full bg-baylor-gold ring-2 ring-white"
                    aria-hidden="true"
                  />
                )}
              </button>

              {/* Sign Out Button */}
              <button
                onClick={handleLogout}
                className="btn-ghost min-w-11"
                title="Sign out"
                aria-label="Sign out"
              >
                <LogOut className="w-4 h-4" />
                <span className="hidden sm:inline">Sign Out</span>
              </button>
            </div>
          </div>

        </header>

        {/* Main Content */}
        <main className="flex-1 overflow-y-auto">
          <div className="mx-auto max-w-7xl px-4 md:px-6 py-6">
            {currentPage !== "live-view" && needsSchedules && scheduleError && <div className="mb-4 rounded-lg bg-amber-50 p-3 text-amber-900" role="alert">
              Schedule data couldn’t be refreshed. <button className="underline" onClick={()=>refreshSchedules()}>Try again</button>
            </div>}
            <PageRouter
              currentPage={currentPage}
              loading={scheduleLoading}
            />
          </div>
        </main>
      </div>

      <ConfirmDialog
        isOpen={showLogoutConfirm}
        title="Sign Out"
        message="Are you sure you want to sign out? Any unsaved changes will be lost."
        confirmText="Sign Out"
        icon={LogOut}
        onConfirm={confirmLogout}
        onCancel={() => setShowLogoutConfirm(false)}
      />

      {/* What's New release notes: one-time toast + full history modal */}
      {whatsNew.showToast && (
        <WhatsNewToast
          release={whatsNew.latestRelease}
          onOpen={whatsNew.openWhatsNew}
          onDismiss={whatsNew.dismissToast}
        />
      )}
      <WhatsNewModal
        isOpen={whatsNew.isModalOpen}
        releases={whatsNew.releases}
        onClose={whatsNew.closeWhatsNew}
      />

      {/* Notification */}
      <Notification
        key={notification.id}
        show={notification.show}
        type={notification.type}
        title={notification.title}
        message={notification.message}
        onClose={hideNotification}
      />

      {/* Tutorial Overlay - renders on top of everything when a tutorial is active */}
      <TutorialOverlay />
    </div>
  );
}

export default App;
