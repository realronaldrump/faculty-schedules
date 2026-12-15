import { useHubTabs } from "../../hooks/useHubTabs";
import HubTabs from "../shared/HubTabs";
import PeoplePageHeader from "./PeoplePageHeader";
import PeopleDirectory from "./PeopleDirectory";
import EmailLists from "./EmailLists";
import BaylorIDManager from "./BaylorIDManager";
import ProgramManagement from "../analytics/ProgramManagement";
import BuildingDirectory from "../resources/BuildingDirectory";

const TAB_DEFINITIONS = [
  {
    id: "directory",
    label: "Directory",
    path: "people/directory",
    preserveQuery: true,
    component: PeopleDirectory,
    hasTutorial: true,
  },
  {
    id: "email-lists",
    label: "Email Lists",
    path: "people/email-lists",
    component: EmailLists,
    hasTutorial: true,
  },
  {
    id: "offices",
    label: "Offices",
    path: "people/offices",
    component: BuildingDirectory,
  },
  {
    id: "programs",
    label: "Programs & Directors",
    path: "people/programs",
    component: ProgramManagement,
  },
  {
    id: "baylor-ids",
    label: "Baylor IDs",
    path: "people/baylor-ids",
    component: BaylorIDManager,
  },
];

const PeopleHub = ({ initialTab }) => {
  const { activeTab, handleTabChange } = useHubTabs({
    tabs: TAB_DEFINITIONS,
    initialTab,
    strategy: "path",
  });

  const activeTabConfig = TAB_DEFINITIONS.find((tab) => tab.id === activeTab);
  const ActiveComponent = activeTabConfig?.component;

  const tabs = (
    <HubTabs
      tabs={TAB_DEFINITIONS}
      activeTab={activeTab}
      onChange={handleTabChange}
    />
  );

  if (activeTabConfig?.hasTutorial) {
    return <ActiveComponent hubTabs={tabs} />;
  }

  return (
    <div className="space-y-5">
      <PeoplePageHeader tabs={tabs} />
      <ActiveComponent embedded />
    </div>
  );
};

export default PeopleHub;
