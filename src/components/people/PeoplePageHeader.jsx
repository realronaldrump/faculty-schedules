import { Play } from "lucide-react";
import PageHeader from "../shared/PageHeader";

// A page owns its tutorial because starting it can reset the page's filters.
export default function PeoplePageHeader({ title, tabs, onTutorial }) {
  return (
    <div className="space-y-4">
      <PageHeader
        title={tabs ? "People" : title}
        className="!mb-0"
        actions={onTutorial && (
          <button
            type="button"
            onClick={onTutorial}
            className="flex min-h-11 items-center gap-1.5 rounded-md px-1 text-sm text-baylor-green transition-colors hover:bg-sage-100"
            title={`Learn how to use ${title}`}
          >
            <Play size={15} />
            Tutorial
          </button>
        )}
      />
      {tabs}
    </div>
  );
}
