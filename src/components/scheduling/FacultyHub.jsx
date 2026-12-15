import { useEffect, useMemo, useState } from "react";
import { useData } from "../../contexts/DataContext";
import { usePeople } from "../../contexts/PeopleContext";
import { buildFacultyWeek } from "./facultySchedule";
import { DAY_NAMES } from "../../utils/scheduleMeetings";
import { useHubTabs } from "../../hooks/useHubTabs";
import HubTabs from "../shared/HubTabs";
import PageHeader from "../shared/PageHeader";
import FacultySchedules from "./FacultySchedules";
import IndividualAvailability from "./IndividualAvailability";
import GroupMeetings from "./GroupMeetings";

const TAB_DEFINITIONS = [
  {
    id: "compare",
    label: "Compare Schedules",
    component: FacultySchedules,
  },
  {
    id: "availability",
    label: "Availability",
    component: IndividualAvailability,
  },
  {
    id: "meetings",
    label: "Group Meetings",
    component: GroupMeetings,
  },
];

const CANONICAL_PATH = "/scheduling/faculty";

const FacultyHub = ({ initialTab }) => {
  const { activeTab, handleTabChange } = useHubTabs({
    tabs: TAB_DEFINITIONS,
    initialTab,
    strategy: "query",
    canonicalPath: CANONICAL_PATH,
  });

  const { scheduleData = [], facultyData = [], allFacultyData, programsLoaded, loadPrograms } = useData();
  const { loadPeople } = usePeople();
  useEffect(() => { loadPeople(); }, [loadPeople]);
  useEffect(() => { if (!programsLoaded) loadPrograms(); }, [programsLoaded, loadPrograms]);

  const week = useMemo(
    () => buildFacultyWeek(scheduleData, allFacultyData?.length ? allFacultyData : facultyData),
    [scheduleData, allFacultyData, facultyData],
  );
  const [group, setGroup] = useState([]);
  const [individual, setIndividual] = useState("");
  const [showAdjuncts, setShowAdjuncts] = useState(true);
  const [selectedDays, setSelectedDays] = useState(null);
  const [meetingDuration, setMeetingDuration] = useState(60);
  const [bufferTime, setBufferTime] = useState(15);
  const ActiveComponent = TAB_DEFINITIONS.find((tab) => tab.id === activeTab).component;
  const selected = group.filter((id) => week.sessions.has(id));
  const candidates = week.instructors.filter((id) => showAdjuncts || !week.byId.get(id)?.isAdjunct);
  const uniquePrograms = [...new Set(candidates.map((id) => week.byId.get(id)?.program?.name).filter(Boolean))].sort();
  const dayNames = Object.fromEntries(week.days.map((day) => [day, DAY_NAMES[day]]));
  const selection = {
    week, dayNames, selected, setSelected: setGroup,
    selectedDays: selectedDays?.filter((day) => week.days.includes(day)) || week.days, setSelectedDays,
    meetingDuration, setMeetingDuration, bufferTime, setBufferTime,
    uniqueInstructors: candidates, uniquePrograms, programsLoaded,
    getFacultyByProgram: (name) => candidates.filter((id) => week.byId.get(id)?.program?.name === name),
    showAdjuncts,
    toggleAdjuncts() {
      if (showAdjuncts) setGroup(selected.filter((id) => !week.byId.get(id)?.isAdjunct));
      setShowAdjuncts(!showAdjuncts);
    },
    individual: week.sessions.has(individual) ? individual : (selected[0] || ""),
    selectIndividual(id) {
      setIndividual(id);
      if (selected.length === 0) {
        if (week.byId.get(id)?.isAdjunct) setShowAdjuncts(true);
        setGroup([id]);
      }
    },
    viewSchedule(id) {
      setIndividual(id);
      handleTabChange("availability");
    },
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Faculty"
        className="mb-0"
      />

      <HubTabs
        tabs={TAB_DEFINITIONS}
        activeTab={activeTab}
        onChange={handleTabChange}
        dataTutorialPrefix="faculty-tab-"
      />

      <ActiveComponent {...selection} />
    </div>
  );
};

export default FacultyHub;
