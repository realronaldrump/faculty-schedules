import { useState, useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import StudentDirectory from "../StudentDirectory";
import PersonDirectory from "./PersonDirectory";
import {
  adjunctDirectoryConfig,
  facultyDirectoryConfig,
  staffDirectoryConfig,
} from "../person-directory-configs/configs-core";
import {
  GraduationCap,
  UserCheck,
  UserPlus,
  User,
} from "lucide-react";
import PeoplePageHeader from "./PeoplePageHeader";
import { usePeople } from "../../contexts/PeopleContext";
import { useData } from "../../contexts/DataContext";
import { useTutorial } from "../../contexts/TutorialContext";
import { usePeopleOperations } from "../../hooks";

// Local tab definitions to switch between directory views
const tabs = [
  {
    id: "faculty",
    label: "Faculty",
    icon: GraduationCap,
  },
  {
    id: "staff",
    label: "Staff",
    icon: UserCheck,
  },
  {
    id: "adjunct",
    label: "Adjunct",
    icon: UserPlus,
  },
  {
    id: "student",
    label: "Student Workers",
    icon: User,
  },
];

const PeopleDirectory = ({ hubTabs, initialTab = "faculty" }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const { loadPeople } = usePeople();
  const { loadPrograms, directoryData, scheduleData, programs } = useData();
  const { startTutorial } = useTutorial();
  const {
    handleFacultyUpdate,
    handleStaffUpdate,
    handleFacultyDelete,
    handleStaffDelete,
  } = usePeopleOperations();

  // Get tab from URL parameter or use initialTab
  const getInitialTab = () => {
    const urlParams = new URLSearchParams(location.search);
    const tabParam = urlParams.get("tab");
    return tabs.find((tab) => tab.id === tabParam) ? tabParam : initialTab;
  };

  const [activeTab, setActiveTab] = useState(getInitialTab);

  useEffect(() => {
    loadPeople();
    loadPrograms();
  }, [loadPeople, loadPrograms]);

  // Update URL when tab changes
  const handleTabChange = (tabId) => {
    setActiveTab(tabId);
    const urlParams = new URLSearchParams(location.search);
    urlParams.set("tab", tabId);
    navigate(`${location.pathname}?${urlParams.toString()}`, { replace: true });
  };

  // Update tab if URL parameter changes
  useEffect(() => {
    const urlParams = new URLSearchParams(location.search);
    const tabParam = urlParams.get("tab");
    if (tabParam && tabs.find((tab) => tab.id === tabParam)) {
      setActiveTab(tabParam);
    }
  }, [location.search]);

  return (
    <div className="space-y-[18px]">
      <PeoplePageHeader
        title="People Directory"
        tabs={hubTabs}
        onTutorial={() => {
          handleTabChange("faculty");
          startTutorial("people-directory");
        }}
      />

      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4" data-tutorial="category-cards">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              type="button"
              key={tab.id}
              onClick={() => handleTabChange(tab.id)}
              aria-pressed={activeTab === tab.id}
              className="flex min-h-[54px] min-w-0 items-center gap-2 rounded-lg border border-divider bg-white px-2 py-2 text-left text-sm text-[#2d4238] transition-colors hover:border-sage-500 aria-pressed:border-sage-500 aria-pressed:bg-sage-100 aria-pressed:font-bold aria-pressed:text-ink sm:gap-2.5 sm:px-4 sm:text-[15px]"
              data-tutorial={tab.id === "student" ? "student-workers-card" : undefined}
            >
              <Icon className="h-[19px] w-[19px] shrink-0 text-baylor-green" strokeWidth={1.65} />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Main Directory Content */}
      <div data-tutorial="directory-content">
        {activeTab === "faculty" && (
          <PersonDirectory
            config={facultyDirectoryConfig}
            data={directoryData}
            scheduleData={scheduleData}
            programs={programs}
            onUpdate={handleFacultyUpdate}
            onRelatedUpdate={handleStaffUpdate}
            onDelete={handleFacultyDelete}
          />
        )}
        {activeTab === "staff" && (
          <PersonDirectory
            config={staffDirectoryConfig}
            data={directoryData}
            programs={programs}
            onUpdate={handleStaffUpdate}
            onRelatedUpdate={handleFacultyUpdate}
            onDelete={handleStaffDelete}
          />
        )}
        {activeTab === "adjunct" && (
          <PersonDirectory
            config={adjunctDirectoryConfig}
            data={directoryData}
            scheduleData={scheduleData}
            programs={programs}
            onUpdate={handleFacultyUpdate}
            onRelatedUpdate={handleStaffUpdate}
            onDelete={handleFacultyDelete}
          />
        )}
        {activeTab === "student" && <StudentDirectory />}
      </div>
    </div>
  );
};

export default PeopleDirectory;
