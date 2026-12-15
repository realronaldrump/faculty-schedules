import PeopleDataTable from './PeopleDataTable';
import DirectoryTable from './DirectoryTable';
import { DirectorySearchBar, DirectoryFiltersPanel, NameSortToggle } from './DirectoryFilters';

const UniversalDirectory = ({
  type = 'directory',
  countLabel,
  title,
  data = [],
  columns = [],
  sortConfig,
  onSort,
  nameSort,
  onNameSortChange,
  filterText,
  onFilterTextChange,
  showFilters,
  onToggleFilters,
  onClearFilters,
  filterOptions = {},
  filterContent,
  leadingActions,
  trailingActions,
  searchNode,
  searchPlaceholder = 'Search directory…',
  renderBody,
  bodyTop,
  bodyBottom,
  tableProps = {},
  useHtmlTable = false, // Use standard HTML table instead of virtualized PeopleDataTable
  children
}) => {
  const count = Array.isArray(data) ? data.length : 0;
  const showNameToggle = sortConfig && sortConfig.key === 'name' && onNameSortChange;
  const showSearch = typeof onFilterTextChange === 'function' && typeof onToggleFilters === 'function';

  const pluralCountLabel = countLabel !== undefined
    ? countLabel
    : (type === 'people' ? 'members' : 'records');
  const resolvedCountLabel = count === 1 ? pluralCountLabel.replace(/s$/, '') : pluralCountLabel;

  // A search or filter that matches nothing gets a one-click way back.
  const isNarrowed = Boolean(filterText) || Boolean(showFilters);
  const clearSearchAndFilters = () => {
    onFilterTextChange?.('');
    onClearFilters?.();
  };
  const emptyAction = count === 0 && isNarrowed && (onFilterTextChange || onClearFilters) ? (
    <button
      type="button"
      onClick={clearSearchAndFilters}
      className="text-sm font-medium text-baylor-green hover:underline"
    >
      Clear Search and Filters
    </button>
  ) : null;

  const TableComponent = useHtmlTable ? DirectoryTable : PeopleDataTable;

  return (
    <div className="space-y-6">
      <div className="min-w-0 rounded-lg border border-divider bg-white px-3 pt-4 sm:px-[18px]">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="mb-0 flex flex-wrap items-center gap-x-3 text-lg font-bold text-ink sm:text-[21px]">
            {title || `${type[0].toUpperCase()}${type.slice(1)} directory`}
            <span className="text-sm font-normal tracking-normal text-muted">
              {count}{resolvedCountLabel ? ` ${resolvedCountLabel}` : ''}
            </span>
          </h2>
          {trailingActions && (
            <div className="flex max-w-full flex-wrap items-center gap-2">
              {trailingActions}
            </div>
          )}
        </div>
        <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-muted">
          {searchNode || (showSearch && (
            <DirectorySearchBar
              filterText={filterText}
              onFilterTextChange={onFilterTextChange}
              showFilters={showFilters}
              onToggleFilters={onToggleFilters}
              placeholder={searchPlaceholder}
            />
          ))}
          {showNameToggle && (
            <NameSortToggle
              show={showNameToggle}
              nameSort={nameSort}
              onNameSortChange={onNameSortChange}
            />
          )}
          {leadingActions}
        </div>

        <DirectoryFiltersPanel isOpen={!!showFilters} onClearAll={onClearFilters}>
          {typeof filterContent === 'function' ? filterContent({ filterOptions }) : filterContent}
        </DirectoryFiltersPanel>

        {renderBody
          ? renderBody({ filterOptions })
          : (
            <>
              {bodyTop}
              <TableComponent
                data={data}
                columns={columns}
                sortConfig={sortConfig}
                onSort={onSort}
                emptyAction={emptyAction}
                {...tableProps}
              />
              {bodyBottom}
            </>
          )}

        {children}
      </div>
    </div>
  );
};

export default UniversalDirectory;

