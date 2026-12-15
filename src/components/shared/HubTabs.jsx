/**
 * HubTabs - the single, shared in-page tab bar for hub components.
 *
 * Supports optional icons and tutorial targets. Tabs wrap on narrow screens.
 *
 * Renders nothing when there are fewer than two tabs (a lone tab is noise).
 *
 * @param {Object} props
 * @param {Array} props.tabs - `[{ id, label, icon? }]`
 * @param {string} props.activeTab - id of the active tab
 * @param {(id: string) => void} props.onChange
 * @param {string} [props.dataTutorialPrefix] - prefix for `data-tutorial={prefix + id}`
 * @param {string} [props.className] - extra classes for the wrapper
 */
const HubTabs = ({ tabs, activeTab, onChange, dataTutorialPrefix, className = "" }) => {
  if (!tabs || tabs.length <= 1) return null;

  return (
    <nav
      className={`flex flex-wrap gap-x-4 border-b border-sage-300 sm:gap-x-6 ${className}`}
      aria-label="Page views"
    >
      {tabs.map((tab) => {
        const Icon = tab.icon;
        const isActive = tab.id === activeTab;
        return (
          <button
            type="button"
            key={tab.id}
            aria-pressed={isActive}
            data-tutorial={
              dataTutorialPrefix ? `${dataTutorialPrefix}${tab.id}` : undefined
            }
            onClick={() => onChange(tab.id)}
            className={`inline-flex min-h-11 items-center gap-1.5 border-b-2 px-0.5 py-2 text-sm sm:text-[15px] transition-colors ${
              isActive
                ? "border-baylor-green font-bold text-baylor-green"
                : "border-transparent text-muted hover:border-sage-500 hover:text-baylor-green"
            }`}
          >
            {Icon && <Icon size={16} />}
            {tab.label}
          </button>
        );
      })}
    </nav>
  );
};

export default HubTabs;
