import { useState, useMemo, useEffect } from "react";
import { Search, Filter, X, ChevronDown, Loader2, Users, GraduationCap, Settings, Wifi, Save, Edit2, Trash2, FolderOpen, Play } from "lucide-react";
import RecipientPanel from "./email-lists/RecipientPanel";
import { getStudentStatusForSemester } from "../../utils/studentWorkers";
import { withTeachingAssignments } from "../../utils/teachingAssignments";
import MultiSelectDropdown from "../MultiSelectDropdown";
import FacultyContactCard from "../FacultyContactCard";
import ConfirmDialog from "../shared/ConfirmDialog";
import SortableHeader from "../shared/SortableHeader";
import Modal from "../shared/Modal";
import { useData } from "../../contexts/DataContext";
import { useUI } from "../../contexts/UIContext";
import { usePeople } from "../../contexts/PeopleContext";
import useEmailListPresets from "../../hooks/useEmailListPresets";
import { useTutorial } from "../../contexts/TutorialContext";
import { HelpTooltip } from "../help/Tooltip";
import { resolveOfficeDetails } from "../../utils/directoryUtils";
import {
  createDefaultDirectoryFilters,
  createDefaultStudentFilters,
} from "./email-lists/filters";
import {
  buildDirectoryCsv,
  buildGmailEmailFormat,
  getRecipientSelection,
  buildStudentWorkersCsv,
} from "./email-lists/export-utils";
import {
  DIRECTOR_FILTER_OPTIONS,
  matchesDirectorFilter,
} from "../../utils/directorAssignments";
import DirectorRoleBadge from "../shared/DirectorRoleBadge";
import { downloadTextFile } from "../../utils/csvUtils";
import { pluralize } from "../../utils/pluralize";

import SelectDropdown from "../SelectDropdown";
import { toLocalISODate } from "../../utils/timeUtils";
import { getUserFacingErrorMessage } from "../../utils/errorMessages";

const EmailLists = ({ embedded = false }) => {
  const {
    facultyData = [],
    staffData = [],
    directoryData,
    studentData = [],
    scheduleData = [],
    selectedSemester,
    selectedSemesterMeta,
    spacesByKey,
    loadPrograms,
  } = useData();
  const { showNotification } = useUI();
  const { loadPeople } = usePeople();
  const {
    presets,
    loading: presetsLoading,
    createPreset,
    updatePreset,
    deletePreset,
  } = useEmailListPresets();
  const { startTutorial } = useTutorial();

  const [searchTerm, setSearchTerm] = useState("");
  const [selectedPeople, setSelectedPeople] = useState([]);
  const [selectedFacultyForCard, setSelectedFacultyForCard] = useState(null);
  const [sortConfig, setSortConfig] = useState({
    key: "name",
    direction: "ascending",
  });
  const [nameSort, setNameSort] = useState("firstName");
  const [filters, setFilters] = useState(createDefaultDirectoryFilters);
  const [showFilters, setShowFilters] = useState(false);
  const [showOnlyWithCourses, setShowOnlyWithCourses] = useState(false);
  const [outlookVersion, setOutlookVersion] = useState("new"); // 'new' uses commas, 'old' uses semicolons

  // Preset management state
  const [showPresetModal, setShowPresetModal] = useState(false);
  const [editingPreset, setEditingPreset] = useState(null); // null for create, preset object for edit
  const [presetName, setPresetName] = useState("");
  const [presetMembers, setPresetMembers] = useState([]);
  const [presetSaving, setPresetSaving] = useState(false);
  const [selectedPresetId, setSelectedPresetId] = useState(""); // tracks which preset is loaded
  const [deletePresetConfirm, setDeletePresetConfirm] = useState({
    isOpen: false,
    preset: null,
  });
  const [presetDeleting, setPresetDeleting] = useState(false);

  // Student Worker State
  const [activeTab, setActiveTab] = useState("faculty-staff"); // 'faculty-staff' | 'student-workers'
  const [selectedStudents, setSelectedStudents] = useState([]);
  const [includeInactive, setIncludeInactive] = useState(false);
  const [studentSearchTerm, setStudentSearchTerm] = useState("");
  const [studentFilters, setStudentFilters] = useState(createDefaultStudentFilters);
  const [studentSortConfig, setStudentSortConfig] = useState({
    key: "name",
    direction: "ascending",
  });

  useEffect(() => {
    loadPeople();
    loadPrograms();
  }, [loadPeople, loadPrograms]);

  // Reset page to expected state when starting tutorial
  const resetForTutorial = () => {
    // Switch to Faculty & Staff tab
    setActiveTab("faculty-staff");
    // Collapse advanced filters
    setShowFilters(false);
    // Clear search
    setSearchTerm("");
    // Reset filters to defaults
    setFilters(createDefaultDirectoryFilters());
    // Clear selections
    setSelectedPeople([]);
    setSelectedPresetId("");
    // Reset student filters too
    setStudentSearchTerm("");
    setSelectedStudents([]);
    setIncludeInactive(false);
    setStudentFilters(createDefaultStudentFilters());
    // Reset other options
    setShowOnlyWithCourses(false);
  };

  // Handle starting tutorial with page reset
  const handleStartTutorial = () => {
    resetForTutorial();
    startTutorial("email-lists");
  };

  // Combine faculty and staff data, removing duplicates and calculating course counts
  const combinedDirectoryData = useMemo(() => {
    const allPeople = withTeachingAssignments(
      facultyData, scheduleData, selectedSemester, directoryData,
    ).map((person) => ({
      ...person, role: "Faculty", roleType: "faculty",
    }));

    // Add staff data with role indicator
    if (staffData && Array.isArray(staffData)) {
      staffData.forEach((person) => {
        allPeople.push({
          ...person,
          role: "Staff",
          roleType: "staff",
          courseCount: 0, // Staff don't teach courses
          courses: [],
        });
      });
    }

    // Remove duplicates (people who are both faculty and staff)
    const uniqueMap = new Map();

    allPeople.forEach((person) => {
      const key = person.id;

      if (!uniqueMap.has(key)) {
        uniqueMap.set(key, person);
      } else {
        const existing = uniqueMap.get(key);
        // If person exists in both datasets, combine roles
        if (existing.roleType !== person.roleType) {
          uniqueMap.set(key, {
            ...existing,
            role: "Faculty & Staff",
            roleType: "both",
            isAlsoStaff: true,
            isAlsoFaculty: true,
            courseCount: Math.max(
              existing.courseCount || 0,
              person.courseCount || 0,
            ),
            courses: [...(existing.courses || []), ...(person.courses || [])],
          });
        } else {
          // Keep the one with more complete data
          const existingFields = Object.values(existing).filter(
            (v) => v && v !== "",
          ).length;
          const newFields = Object.values(person).filter(
            (v) => v && v !== "",
          ).length;

          if (newFields > existingFields) {
            uniqueMap.set(key, person);
          }
        }
      }
    });

    return Array.from(uniqueMap.values());
  }, [facultyData, staffData, scheduleData, selectedSemester, directoryData]);

  // Process Student Data
  const processedStudentData = useMemo(() => {
    return studentData.map((student) => {
      // Extract buildings from primaryBuildings and jobs
      const buildings = new Set();

      if (Array.isArray(student.primaryBuildings)) {
        student.primaryBuildings.forEach((b) => {
          if (b) buildings.add(b);
        });
      } else if (student.primaryBuilding) {
        buildings.add(student.primaryBuilding);
      }

      if (Array.isArray(student.jobs)) {
        student.jobs.forEach((job) => {
          if (Array.isArray(job.location)) {
            job.location.forEach((l) => {
              if (l) buildings.add(l);
            });
          } else if (job.location) {
            buildings.add(job.location);
          }
        });
      }

      // Extract Job Titles
      const jobTitles = new Set();
      if (Array.isArray(student.jobs)) {
        student.jobs.forEach((job) => {
          if (job.jobTitle) jobTitles.add(job.jobTitle);
        });
      }

      return {
        ...student,
        employment: getStudentStatusForSemester(student, selectedSemesterMeta),
        buildings: Array.from(buildings),
        allJobTitles: Array.from(jobTitles),
      };
    });
  }, [studentData, selectedSemesterMeta]);

  const eligibleStudents = useMemo(() =>
    processedStudentData.filter((student) => includeInactive || student.employment.isActive),
  [processedStudentData, includeInactive]);

  // Student Filter Options
  const studentFilterOptions = useMemo(() => {
    const buildings = new Set();
    const jobTitles = new Set();

    eligibleStudents.forEach((student) => {
      student.buildings.forEach((b) => buildings.add(b));
      student.allJobTitles.forEach((t) => jobTitles.add(t));
    });

    return {
      buildings: Array.from(buildings).sort(),
      jobTitles: Array.from(jobTitles).sort(),
    };
  }, [eligibleStudents]);

  // Filtered Student Data
  const filteredStudentData = useMemo(() => {
    let filtered = [...eligibleStudents];

    // Search
    if (studentSearchTerm) {
      const term = studentSearchTerm.toLowerCase().trim();
      filtered = filtered.filter(
        (s) =>
          s.name?.toLowerCase().includes(term) ||
          s.email?.toLowerCase().includes(term) ||
          s.allJobTitles.some((t) => t.toLowerCase().includes(term)) ||
          s.buildings.some((b) => b.toLowerCase().includes(term)),
      );
    }

    // Building Filter
    if (studentFilters.buildings.length > 0) {
      filtered = filtered.filter((s) =>
        s.buildings.some((b) => studentFilters.buildings.includes(b)),
      );
    }

    // Job Title Filter
    if (studentFilters.jobTitles.length > 0) {
      filtered = filtered.filter((s) =>
        s.allJobTitles.some((t) => studentFilters.jobTitles.includes(t)),
      );
    }

    // Sort
    filtered.sort((a, b) => {
      const { key, direction } = studentSortConfig;
      let valA = "",
        valB = "";

      switch (key) {
        case "name":
          valA = (a.firstName || a.name?.split(" ")[0] || "").toLowerCase();
          valB = (b.firstName || b.name?.split(" ")[0] || "").toLowerCase();
          break; // Simple sorting for now
        case "email":
          valA = (a.email || "").toLowerCase();
          valB = (b.email || "").toLowerCase();
          break;
        case "buildings":
          valA = (a.buildings[0] || "").toLowerCase();
          valB = (b.buildings[0] || "").toLowerCase();
          break;
        default:
          valA = (a[key] || "").toString().toLowerCase();
          valB = (b[key] || "").toString().toLowerCase();
      }

      if (valA < valB) return direction === "ascending" ? -1 : 1;
      if (valA > valB) return direction === "ascending" ? 1 : -1;
      return 0;
    });

    return filtered;
  }, [
    eligibleStudents,
    studentSearchTerm,
    studentFilters,
    studentSortConfig,
  ]);

  const handleStudentSort = (key) => {
    setStudentSortConfig((prev) => ({
      key,
      direction:
        prev.key === key && prev.direction === "ascending"
          ? "descending"
          : "ascending",
    }));
  };

  const clearStudentFilters = () => {
    setStudentFilters(createDefaultStudentFilters());
    setIncludeInactive(false);
    setStudentSearchTerm("");
    setSelectedStudents([]);
  };

  // Extract unique values for filter options
  const filterOptions = useMemo(() => {
    const programs = new Set();
    const jobTitles = new Set();
    const buildings = new Set();

    combinedDirectoryData.forEach((person) => {
      // Extract program from faculty program field or fallback to jobTitle parsing
      if (person.program && person.program.name) {
        programs.add(person.program.name);
      } else if (person.jobTitle) {
        const parts = person.jobTitle.split(" - ");
        if (parts.length > 1) {
          programs.add(parts[0].trim());
        }
      }

      if (person.jobTitle) {
        jobTitles.add(person.jobTitle);
      }

      // Extract building name from office location
      const { buildingName } = resolveOfficeDetails(person, spacesByKey);
      buildings.add(buildingName || "No Building");
    });

    return {
      programs: Array.from(programs).sort(),
      jobTitles: Array.from(jobTitles).sort(),
      buildings: Array.from(buildings).sort(),
    };
  }, [combinedDirectoryData, spacesByKey]);

  // Sorting helper
  const sortedData = useMemo(() => {
    const data = [...combinedDirectoryData];
    data.sort((a, b) => {
      const { key, direction } = sortConfig;
      let valA;
      let valB;
      switch (key) {
        case "name":
          if (nameSort === "firstName") {
            valA = (
              a.firstName ||
              (a.name || "").split(" ")[0] ||
              ""
            ).toLowerCase();
            valB = (
              b.firstName ||
              (b.name || "").split(" ")[0] ||
              ""
            ).toLowerCase();
          } else {
            const aNameParts = (a.lastName || a.name || "").split(" ");
            const bNameParts = (b.lastName || b.name || "").split(" ");
            valA = (
              a.lastName ||
              aNameParts[aNameParts.length - 1] ||
              ""
            ).toLowerCase();
            valB = (
              b.lastName ||
              bNameParts[bNameParts.length - 1] ||
              ""
            ).toLowerCase();
          }
          break;
        case "email":
          valA = (a.email || "").toLowerCase();
          valB = (b.email || "").toLowerCase();
          break;
        case "role":
          valA = (a.role || "").toLowerCase();
          valB = (b.role || "").toLowerCase();
          break;
        case "jobTitle":
          valA = (a.jobTitle || "").toLowerCase();
          valB = (b.jobTitle || "").toLowerCase();
          break;
        case "program":
          valA = (
            a.program && a.program.name ? a.program.name : ""
          ).toLowerCase();
          valB = (
            b.program && b.program.name ? b.program.name : ""
          ).toLowerCase();
          break;
        case "status":
          // status combines chips: roleType/badges. Approximate with tuple
          valA = `${a.roleType || ""}-${(a.directorAssignments || []).length}-${(a.courseCount || 0) > 0 ? 1 : 0}`;
          valB = `${b.roleType || ""}-${(b.directorAssignments || []).length}-${(b.courseCount || 0) > 0 ? 1 : 0}`;
          break;
        default:
          valA = a[key];
          valB = b[key];
      }
      if (valA < valB) return direction === "ascending" ? -1 : 1;
      if (valA > valB) return direction === "ascending" ? 1 : -1;
      return 0;
    });
    return data;
  }, [combinedDirectoryData, sortConfig, nameSort]);

  // Apply filters to data
  const filteredData = useMemo(() => {
    let filtered = sortedData;

    // Search term filter
    if (searchTerm) {
      const term = searchTerm.toLowerCase().trim();
      filtered = filtered.filter(
        (person) =>
          person.name?.toLowerCase().includes(term) ||
          person.email?.toLowerCase().includes(term) ||
          person.jobTitle?.toLowerCase().includes(term) ||
          person.office?.toLowerCase().includes(term) ||
          person.role?.toLowerCase().includes(term),
      );
    }

    // Program filter
    if (filters.programs.length > 0) {
      filtered = filtered.filter((person) => {
        let programName = "";

        // Check faculty program field first
        if (person.program && person.program.name) {
          programName = person.program.name;
        } else if (person.jobTitle) {
          // Fallback to jobTitle parsing for staff or faculty without program data
          const parts = person.jobTitle.split(" - ");
          programName = parts.length > 1 ? parts[0].trim() : "";
        }

        return filters.programs.includes(programName);
      });
    }

    // Job title filter
    if (filters.jobTitles.length > 0) {
      filtered = filtered.filter((person) => {
        const jobTitle = person.jobTitle || "";
        return filters.jobTitles.includes(jobTitle);
      });
    }

    // Building filter
    if (filters.buildings.length > 0) {
      filtered = filtered.filter((person) => {
        const { buildingName } = resolveOfficeDetails(person, spacesByKey);
        const resolvedBuilding = buildingName || "No Building";

        return filters.buildings.includes(resolvedBuilding);
      });
    }

    // Role filter
    if (filters.roleFilter !== "all") {
      filtered = filtered.filter((person) => {
        switch (filters.roleFilter) {
          case "faculty":
            return person.roleType === "faculty" || person.roleType === "both";
          case "staff":
            return person.roleType === "staff" || person.roleType === "both";
          case "both":
            return person.roleType === "both";
          default:
            return true;
        }
      });
    }

    // Adjunct filter
    if (filters.adjunct !== "all") {
      filtered = filtered.filter((person) => {
        if (filters.adjunct === "include") {
          return person.isAdjunct;
        } else if (filters.adjunct === "exclude") {
          return !person.isAdjunct;
        }
        return true;
      });
    }

    // Tenured filter
    if (filters.tenured !== "all") {
      filtered = filtered.filter((person) => {
        if (filters.tenured === "include") {
          return (
            person.isTenured &&
            (person.roleType === "faculty" || person.roleType === "both")
          );
        } else if (filters.tenured === "exclude") {
          return (
            !person.isTenured ||
            (person.roleType !== "faculty" && person.roleType !== "both")
          );
        }
        return true;
      });
    }

    // Director role filter
    if (filters.director !== "all") {
      filtered = filtered.filter((person) =>
        matchesDirectorFilter(person.directorAssignments, filters.director),
      );
    }

    // Remote filter
    if (filters.isRemote !== "all") {
      filtered = filtered.filter((person) => {
        if (filters.isRemote === "include") {
          return person.isRemote;
        } else if (filters.isRemote === "exclude") {
          return !person.isRemote;
        }
        return true;
      });
    }

    // Remove the automatic exclusion. Instead, use the filter state:
    if (showOnlyWithCourses) {
      filtered = filtered.filter((person) => {
        if (person.roleType === "faculty" || person.roleType === "both") {
          return person.courseCount > 0;
        }
        return true; // Keep staff members
      });
    }

    return filtered;
  }, [sortedData, searchTerm, filters, showOnlyWithCourses, spacesByKey]);

  const handleSort = (key) => {
    setSortConfig((prev) => ({
      key,
      direction:
        prev.key === key && prev.direction === "ascending"
          ? "descending"
          : "ascending",
    }));
  };

  const isStudentList = activeTab === "student-workers";
  const selection = isStudentList
    ? getRecipientSelection(eligibleStudents, filteredStudentData, selectedStudents)
    : getRecipientSelection(combinedDirectoryData, filteredData, selectedPeople);
  const setSelection = (ids) => {
    if (isStudentList) setSelectedStudents(ids);
    else {
      setSelectedPresetId("");
      setSelectedPeople(ids);
    }
  };
  const handleSelectAll = () => setSelection(selection.toggled);
  const handleSelectPerson = (id) => setSelection((previous) =>
    previous.includes(id) ? previous.filter((value) => value !== id) : [...previous, id],
  );

  const generateEmailList = async (contacts) => {
    const emailString = buildGmailEmailFormat(contacts, outlookVersion);
    if (emailString && await copyToClipboard(emailString)) {
      showNotification(
        "success",
        "Email List Copied",
        "Copied " + pluralize(contacts.length, "address", "addresses") + " to the clipboard.",
      );
    }
  };

  const copyToClipboard = async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (err) {
      console.error("Failed to copy to clipboard:", err);
      showNotification(
        "error",
        "Copy Failed",
        "Couldn't copy to the clipboard. Please try again.",
      );
      return false;
    }
  };

  const downloadCSV = (peopleToExport) => {
    if (peopleToExport.length === 0) {
      showNotification(
        "warning",
        "Select People First",
        "Select at least one person to download a CSV.",
      );
      return;
    }

    if (activeTab === "student-workers") {
      const csvContent = buildStudentWorkersCsv(peopleToExport);
      downloadTextFile(
        csvContent,
        `student-workers-list-${toLocalISODate()}.csv`,
        "text/csv;charset=utf-8;",
      );
      showNotification(
        "success",
        "CSV Downloaded",
        `Included ${pluralize(peopleToExport.length, "student")}.`,
      );
      return;
    }

    const csvContent = buildDirectoryCsv(peopleToExport, (person) =>
      resolveOfficeDetails(person, spacesByKey).buildingName,
    );

    downloadTextFile(
      csvContent,
      `directory-email-list-${toLocalISODate()}.csv`,
      "text/csv;charset=utf-8;",
    );

    showNotification(
      "success",
      "CSV Downloaded",
      `Included ${pluralize(peopleToExport.length, "contact")}.`,
    );
  };

  const clearFilters = () => {
    setShowOnlyWithCourses(false);
    setFilters(createDefaultDirectoryFilters());
    setSearchTerm("");
    setSelectedPeople([]);
    setSelectedPresetId("");
  };

  // Preset management handlers
  const handleOpenCreatePreset = (rows) => {
    setEditingPreset(null);
    setPresetName("");
    setPresetMembers(rows.map((person) => person.id));
    setShowPresetModal(true);
  };

  const handleOpenEditPreset = (preset) => {
    setEditingPreset(preset);
    setPresetName(preset.name);
    setPresetMembers(preset.personIds || []);
    setShowPresetModal(true);
  };

  const handleSavePreset = async () => {
    if (presetSaving) return;
    if (!presetName.trim()) {
      showNotification("warning", "Name Required", "Enter a preset name.");
      return;
    }
    if (presetMembers.length === 0) {
      showNotification(
        "warning",
        "Select People First",
        "Select at least one person for this preset.",
      );
      return;
    }

    setPresetSaving(true);
    try {
      if (editingPreset) {
        await updatePreset(editingPreset.id, presetName, presetMembers);
        showNotification("success", "Preset Updated", `"${presetName}" was updated.`);
      } else {
        await createPreset(presetName, presetMembers);
        showNotification("success", "Preset Created", `"${presetName}" was created.`);
      }
      setShowPresetModal(false);
      setPresetName("");
      setEditingPreset(null);
    } catch (error) {
      console.error("Error saving preset:", error);
      showNotification(
        "error",
        "Preset Not Saved",
        getUserFacingErrorMessage(error, "Couldn't save the preset. Please try again."),
      );
    } finally {
      setPresetSaving(false);
    }
  };

  const handleDeletePreset = (preset) => {
    setDeletePresetConfirm({ isOpen: true, preset });
  };

  const handleConfirmDeletePreset = async () => {
    if (presetDeleting || !deletePresetConfirm.preset) return;
    setPresetDeleting(true);
    try {
      await deletePreset(deletePresetConfirm.preset.id);
      showNotification(
        "success",
        "Preset Deleted",
        `"${deletePresetConfirm.preset.name}" was deleted.`,
      );
    } catch (error) {
      console.error("Error deleting preset:", error);
      showNotification(
        "error",
        "Preset Not Deleted",
        getUserFacingErrorMessage(error, "Couldn't delete the preset. Please try again."),
      );
    } finally {
      setPresetDeleting(false);
      setDeletePresetConfirm({ isOpen: false, preset: null });
    }
  };

  const handleCancelDeletePreset = () => {
    if (presetDeleting) return;
    setDeletePresetConfirm({ isOpen: false, preset: null });
  };

  const handleLoadPreset = (presetId) => {
    setSelectedPresetId(presetId);
    if (!presetId) {
      setSelectedPeople([]);
      return;
    }
    const preset = presets.find((p) => p.id === presetId);
    if (preset) {
      // Filter to only include IDs that still exist in combined data
      const validIds = (preset.personIds || []).filter((id) =>
        combinedDirectoryData.some((person) => person.id === id),
      );
      // A preset may deliberately include adjuncts and non-teaching faculty.
      const defaults = createDefaultDirectoryFilters();
      if (combinedDirectoryData.some((person) => validIds.includes(person.id) && person.isAdjunct)) {
        defaults.adjunct = "all";
      }
      setFilters(defaults);
      setShowOnlyWithCourses(false);
      setSearchTerm("");

      setSelectedPeople(validIds);

      if (validIds.length !== (preset.personIds?.length || 0)) {
        showNotification(
          "info",
          "Preset Loaded",
          `Loaded ${validIds.length} of ${pluralize(preset.personIds.length, "person", "people")}; the rest are no longer in the directory.`,
        );
      } else {
        showNotification(
          "success",
          "Preset Loaded",
          `Loaded "${preset.name}" with ${pluralize(validIds.length, "person", "people")}.`,
        );
      }
    }
  };

  const deletePresetLabel = deletePresetConfirm.preset?.name
    ? `"${deletePresetConfirm.preset.name}"`
    : "this preset";

  // Count active filters
  const activeFilterCount = useMemo(() => {
    if (isStudentList) return [includeInactive, studentFilters.jobTitles.length, studentFilters.buildings.length].filter(Boolean).length;
    let count = showOnlyWithCourses ? 1 : 0;
    if (filters.programs.length > 0) count++;
    if (filters.jobTitles.length > 0) count++;
    if (filters.buildings.length > 0) count++;
    if (filters.roleFilter !== "all") count++;
    if (filters.adjunct !== "exclude") count++;
    if (filters.tenured !== "all") count++;
    if (filters.director !== "all") count++;
    if (filters.isRemote !== "all") count++;
    return count;
  }, [filters, showOnlyWithCourses, isStudentList, studentFilters, includeInactive]);

  // Check if filters are at default values (adjuncts excluded)
  const isDefaultFilters = useMemo(() => {
    return (
      filters.programs.length === 0 &&
      filters.jobTitles.length === 0 &&
      filters.buildings.length === 0 &&
      filters.roleFilter === "all" &&
      filters.adjunct === "exclude" &&
      filters.tenured === "all" &&
      filters.director === "all" &&
      filters.isRemote === "all" &&
      !showOnlyWithCourses &&
      searchTerm === ""
    );
  }, [filters, searchTerm, showOnlyWithCourses]);

  const recipientPanel = (
    <RecipientPanel
      key={JSON.stringify([activeTab, selection.visible.map((person) => person.id), selection.hidden.map((person) => person.id)])}
      selection={selection}
      onCreatePreset={isStudentList ? undefined : handleOpenCreatePreset}
      onCopy={generateEmailList}
      onDownload={downloadCSV}
      outlookVersion={outlookVersion}
      setOutlookVersion={setOutlookVersion}
    />
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-3">
            {embedded ? (
              <h2 className="text-xl font-semibold text-gray-900">
                Email Lists
              </h2>
            ) : (
              <h1 className="text-2xl font-bold text-gray-900">Email Lists</h1>
            )}
            <HelpTooltip
              content="Create custom email lists for faculty, staff, and student workers using clear, practical filters."
              position="right"
              variant="help"
            />
          </div>
          <p className="text-gray-600 mt-1">
            Filter and select faculty and staff to create email lists for any
            email client
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {/* Start Tutorial Button */}
          <button
            onClick={handleStartTutorial}
            className="flex items-center gap-2 px-3 py-1.5 text-sm text-baylor-green border border-baylor-green rounded-lg hover:bg-baylor-green/5 transition-colors"
            title="Learn how to use Email Lists"
          >
            <Play className="w-4 h-4" />
            Tutorial
          </button>
          {activeFilterCount > 0 && (
            <div className="flex items-center text-sm text-baylor-green">
              <Filter className="w-4 h-4 mr-1" />
              <span className="font-medium">
                {activeFilterCount} filter{activeFilterCount !== 1 ? "s" : ""}{" "}
                active
              </span>
            </div>
          )}
          <div className="flex items-center space-x-2">
            <Users className="w-5 h-5 text-gray-500" />
            <span className="text-sm text-gray-600">
              {selection.visible.length} of {isStudentList ? filteredStudentData.length : filteredData.length} selected
              {selection.hidden.length > 0 && " · " + selection.hidden.length + " hidden"}
            </span>
          </div>
        </div>
      </div>

      {/* Tab Selectors */}
      <div data-tutorial="audience-tabs">
        <div className="border-b border-gray-200 mb-4">
          <nav className="-mb-px flex flex-wrap gap-x-4" aria-label="Email audiences">
            <button
              aria-pressed={activeTab === "faculty-staff"}
              onClick={() => setActiveTab("faculty-staff")}
              className={`${
                activeTab === "faculty-staff"
                  ? "border-baylor-green text-baylor-green"
                  : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300"
              } whitespace-nowrap py-4 px-1 border-b-2 font-medium text-sm flex items-center gap-2`}
            >
              <Users className="w-4 h-4" />
              Faculty & Staff
            </button>
            <button
              aria-pressed={activeTab === "student-workers"}
              onClick={() => setActiveTab("student-workers")}
              className={`${
                activeTab === "student-workers"
                  ? "border-baylor-green text-baylor-green"
                  : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300"
              } whitespace-nowrap py-4 px-1 border-b-2 font-medium text-sm flex items-center gap-2`}
            >
              <GraduationCap className="w-4 h-4" />
              Student Workers
            </button>
          </nav>
        </div>
      </div>

      {/* Faculty & Staff Content */}
      {activeTab === "faculty-staff" && (
        <>
          {/* Default Filters Notice */}
          {isDefaultFilters && (
            <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 flex items-start gap-3">
              <div className="flex-shrink-0 w-5 h-5 rounded-full bg-amber-400 text-white flex items-center justify-center text-xs font-bold mt-0.5">
                !
              </div>
              <div className="text-sm text-amber-800">
                Adjuncts are excluded.
              </div>
            </div>
          )}

          {/* Search and Filters */}
          <div className="bg-white rounded-lg border border-gray-200 p-4 space-y-4">
            <div className="flex flex-wrap items-center gap-4">
              {/* Search keeps a usable width; the controls wrap below it when space runs out. */}
              <div className="relative min-w-[min(100%,18rem)] flex-1" data-tutorial="search-input">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-4 h-4" />
                <input
                  type="search"
                  aria-label="Search people"
                  placeholder="Search by name, email, title, office, or role…"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-baylor-green focus:border-baylor-green"
                />
              </div>

              {/* Saved Presets */}
              <div
                className="flex items-center space-x-2"
                data-tutorial="preset-dropdown"
              >
                <FolderOpen className="w-4 h-4 text-gray-500" />
                <SelectDropdown
                  value={selectedPresetId}
                  aria-label="Load preset"
                  onChange={(e) => handleLoadPreset(e.target.value)}
                  className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-baylor-green focus:border-baylor-green min-w-[180px]"
                >
                  <option value="">Load preset…</option>
                  {presetsLoading ? (
                    <option disabled>Loading…</option>
                  ) : presets.length === 0 ? (
                    <option disabled>No presets saved</option>
                  ) : (
                    presets.map((preset) => (
                      <option key={preset.id} value={preset.id}>
                        {preset.name} ({preset.personIds?.length || 0} people)
                      </option>
                    ))
                  )}
                </SelectDropdown>
              </div>

              {/* Exclude Adjuncts Toggle */}
              <label
                className="flex items-center space-x-2 text-sm text-gray-700 cursor-pointer select-none"
                data-tutorial="adjunct-checkbox"
              >
                <input
                  type="checkbox"
                  checked={filters.adjunct === "exclude"}
                  onChange={(e) => {
                    setFilters((prev) => ({
                      ...prev,
                      adjunct: e.target.checked ? "exclude" : "all",
                    }));
                  }}
                  className="h-4 w-4 rounded border-gray-300 text-baylor-green focus:ring-baylor-green"
                />
                <span>Exclude Adjuncts</span>
                <HelpTooltip
                  content="Adjunct faculty are part-time instructors. They are hidden by default because most communications are for full-time faculty."
                  position="bottom"
                  variant="help"
                />
              </label>

              {/* Filter Toggle */}
              <button
                onClick={() => setShowFilters(!showFilters)}
                className={`flex items-center px-4 py-2 border rounded-lg transition-colors ${
                  showFilters
                    ? "bg-baylor-green text-white border-baylor-green"
                    : "border-gray-300 text-gray-700 hover:bg-gray-50"
                }`}
                data-tutorial="advanced-filters-btn"
              >
                <Settings className="w-4 h-4 mr-2" />
                Filters
                <ChevronDown
                  className={`w-4 h-4 ml-2 transition-transform ${showFilters ? "rotate-180" : ""}`}
                />
              </button>

              {/* Clear Filters */}
              <button
                onClick={clearFilters}
                disabled={
                  isDefaultFilters &&
                  selectedPeople.length === 0 &&
                  !selectedPresetId
                }
                className="flex items-center px-3 py-2 text-sm text-gray-600 hover:text-gray-800 border border-gray-300 rounded-lg hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-white disabled:text-gray-400"
              >
                <X className="w-4 h-4 mr-1" />
                Clear All
              </button>
            </div>

            {/* Expanded Filters */}
            {showFilters && (
              <div className="pt-4 border-t border-gray-200 space-y-6">
                <div
                  className="grid grid-cols-1 md:grid-cols-3 gap-4"
                  data-tutorial="program-filters"
                >
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2 flex items-center gap-2">
                      Programs
                      <HelpTooltip
                        content="Select programs to only show people from those programs. Leave empty to show all."
                        position="right"
                        variant="help"
                      />
                    </label>
                    <MultiSelectDropdown
                      aria-label="Programs"
                      options={filterOptions.programs}
                      selected={filters.programs}
                      onChange={(selected) =>
                        setFilters((prev) => ({
                          ...prev,
                          programs: selected,
                        }))
                      }
                      placeholder="Select programs…"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Job Titles
                    </label>
                    <MultiSelectDropdown
                      aria-label="Job titles"
                      options={filterOptions.jobTitles}
                      selected={filters.jobTitles}
                      onChange={(selected) =>
                        setFilters((prev) => ({
                          ...prev,
                          jobTitles: selected,
                        }))
                      }
                      placeholder="Select job titles…"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Buildings
                    </label>
                    <MultiSelectDropdown
                      aria-label="Buildings"
                      options={filterOptions.buildings}
                      selected={filters.buildings}
                      onChange={(selected) =>
                        setFilters((prev) => ({
                          ...prev,
                          buildings: selected,
                        }))
                      }
                      placeholder="Select buildings…"
                    />
                  </div>
                </div>

                {/* Role and Status Filters */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Role Type
                    </label>
                    <SelectDropdown
                      aria-label="Role type"
                      value={filters.roleFilter}
                      onChange={(e) =>
                        setFilters((prev) => ({
                          ...prev,
                          roleFilter: e.target.value,
                        }))
                      }
                      className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:ring-2 focus:ring-baylor-green focus:border-baylor-green"
                    >
                      <option value="all">All Roles</option>
                      <option value="faculty">Faculty Only</option>
                      <option value="staff">Staff Only</option>
                      <option value="both">Faculty & Staff</option>
                    </SelectDropdown>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Adjunct Status
                    </label>
                    <SelectDropdown
                      aria-label="Adjunct status"
                      value={filters.adjunct}
                      onChange={(e) =>
                        setFilters((prev) => ({
                          ...prev,
                          adjunct: e.target.value,
                        }))
                      }
                      className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:ring-2 focus:ring-baylor-green focus:border-baylor-green"
                    >
                      <option value="all">All</option>
                      <option value="include">Adjunct Only</option>
                      <option value="exclude">Exclude Adjunct</option>
                    </SelectDropdown>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Tenure Status
                    </label>
                    <SelectDropdown
                      aria-label="Tenure status"
                      value={filters.tenured}
                      onChange={(e) =>
                        setFilters((prev) => ({
                          ...prev,
                          tenured: e.target.value,
                        }))
                      }
                      className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:ring-2 focus:ring-baylor-green focus:border-baylor-green"
                    >
                      <option value="all">All</option>
                      <option value="include">Tenured Only</option>
                      <option value="exclude">Exclude Tenured</option>
                    </SelectDropdown>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Director Role
                    </label>
                    <SelectDropdown
                      aria-label="Director role"
                      value={filters.director}
                      onChange={(e) =>
                        setFilters((prev) => ({
                          ...prev,
                          director: e.target.value,
                        }))
                      }
                      className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:ring-2 focus:ring-baylor-green focus:border-baylor-green"
                    >
                      {DIRECTOR_FILTER_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </SelectDropdown>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Remote Status
                    </label>
                    <SelectDropdown
                      aria-label="Remote status"
                      value={filters.isRemote}
                      onChange={(e) =>
                        setFilters((prev) => ({
                          ...prev,
                          isRemote: e.target.value,
                        }))
                      }
                      className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:ring-2 focus:ring-baylor-green focus:border-baylor-green"
                    >
                      <option value="all">All</option>
                      <option value="include">Remote Only</option>
                      <option value="exclude">Exclude Remote</option>
                    </SelectDropdown>
                  </div>
                </div>
              </div>
            )}
          </div>

          {recipientPanel}

          {/* People List */}
          <div className="bg-white rounded-lg border border-gray-200 overflow-hidden">
            {/* Course count filter UI */}
            <div className="px-4 py-3 border-b border-gray-200 bg-gray-50 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-6">
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={showOnlyWithCourses}
                    onChange={(e) => setShowOnlyWithCourses(e.target.checked)}
                    className="h-4 w-4 rounded border-gray-300 text-baylor-green focus:ring-baylor-green"
                  />
                  Only show faculty with at least 1 course
                </label>
                {sortConfig.key === "name" && (
                  <div className="hidden md:flex items-center gap-2 text-sm">
                    <span className="text-gray-600">Sort by:</span>
                    <div className="flex rounded-lg border border-gray-300 overflow-hidden">
                      <button
                        onClick={() => setNameSort("firstName")}
                        className={`px-3 py-1 text-xs ${
                          nameSort === "firstName"
                            ? "bg-baylor-green text-white"
                            : "bg-white text-gray-700 hover:bg-gray-50"
                        }`}
                      >
                        First Name
                      </button>
                      <button
                        onClick={() => setNameSort("lastName")}
                        className={`px-3 py-1 text-xs ${
                          nameSort === "lastName"
                            ? "bg-baylor-green text-white"
                            : "bg-white text-gray-700 hover:bg-gray-50"
                        }`}
                      >
                        Last Name
                      </button>
                    </div>
                  </div>
                )}
              </div>
              <div
                className="flex items-center justify-between"
                data-tutorial="select-all-checkbox"
              >
                <label className="flex items-center">
                  <input
                    type="checkbox"
                    checked={selection.allVisible}
                    disabled={!filteredData.length}
                    aria-label="Select all visible people"
                    ref={(input) => {
                      if (input) input.indeterminate = selection.someVisible;
                    }}
                    onChange={handleSelectAll}
                    className="h-4 w-4 rounded border-gray-300 text-baylor-green focus:ring-baylor-green"
                  />
                  <span className="ml-3 text-sm font-medium text-gray-700">
                    Select All ({pluralize(filteredData.length, "person", "people")})
                  </span>
                  <HelpTooltip
                    content="Click to select/deselect all people in the current filtered list. Only selected people will be included in your email export."
                    position="right"
                    variant="help"
                  />
                </label>

              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="university-table min-w-full">
                <thead>
                  <tr>
                    <th scope="col" className="table-header-cell w-12">
                      <input
                        type="checkbox"
                        checked={selection.allVisible}
                        disabled={!filteredData.length}
                        aria-label="Select all visible people"
                        ref={(input) => {
                          if (input) input.indeterminate = selection.someVisible;
                        }}
                        onChange={handleSelectAll}
                        className="h-4 w-4 rounded border-gray-300 text-baylor-green focus:ring-baylor-green"
                      />
                    </th>
                    <SortableHeader
                      label="Contact"
                      columnKey="name"
                      sortConfig={sortConfig}
                      onSort={handleSort}
                    />
                    <SortableHeader
                      label="Role"
                      columnKey="role"
                      sortConfig={sortConfig}
                      onSort={handleSort}
                    />
                    <SortableHeader
                      label="Status"
                      columnKey="status"
                      sortConfig={sortConfig}
                      onSort={handleSort}
                    />
                  </tr>
                </thead>
                <tbody>
                  {filteredData.map((person) => (
                    <tr key={person.id}>
                      <td className="table-cell whitespace-nowrap">
                        <input
                          type="checkbox"
                          aria-label={"Select " + (person.name || person.email)}
                          checked={selectedPeople.includes(person.id)}
                          onChange={() => handleSelectPerson(person.id)}
                          className="h-4 w-4 rounded border-gray-300 text-baylor-green focus:ring-baylor-green"
                        />
                      </td>
                      <td className="table-cell whitespace-nowrap">
                        <button
                          onClick={() => setSelectedFacultyForCard(person)}
                          className="font-medium text-gray-900 hover:text-baylor-green text-left hover:underline"
                        >
                          {person.name}
                        </button>
                        <div className="text-sm text-gray-500">
                          {person.email || "No email"}
                        </div>
                      </td>
                      <td className="table-cell whitespace-nowrap">
                        <div className="text-sm text-gray-900">
                          {person.jobTitle || "No title"}
                        </div>
                        <div className="text-sm text-gray-500">
                          {person.program?.name || "No program"}
                        </div>
                      </td>
                      <td className="table-cell whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${
                              person.isAdjunct
                                ? "bg-purple-100 text-purple-800"
                                : person.roleType === "faculty"
                                  ? "bg-baylor-green/10 text-baylor-green"
                                  : person.roleType === "staff"
                                    ? "bg-green-100 text-green-800"
                                    : "bg-baylor-gold/20 text-baylor-gold"
                            }`}
                          >
                            {person.isAdjunct ? "Adjunct" : person.role}
                          </span>
                          {(person.directorAssignments || []).map(
                            (assignment) => (
                              <DirectorRoleBadge
                                key={`${assignment.programId}-${assignment.role}`}
                                role={assignment.role}
                                programName={assignment.programName}
                              />
                            ),
                          )}
                          {person.isRemote && (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-link-green/10 text-link-green">
                              <Wifi size={12} className="mr-1" />
                              Remote
                            </span>
                          )}
                          {(person.roleType === "faculty" ||
                            person.roleType === "both") &&
                            person.courseCount > 0 && (
                              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-baylor-green/10 text-baylor-green">
                                {person.courseCount} course
                                {person.courseCount !== 1 ? "s" : ""}
                              </span>
                            )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {filteredData.length === 0 && (
              <div className="p-8 text-center text-gray-500 border-t border-gray-200">
                <Users className="w-12 h-12 mx-auto mb-4 text-gray-300" />
                <p>No people match your current filters.</p>
                <p className="text-sm mt-2">
                  Try adjusting your search or filter criteria.
                </p>
                <button
                  type="button"
                  onClick={clearFilters}
                  className="mt-3 text-sm font-medium text-baylor-green hover:underline"
                >
                  Clear Search and Filters
                </button>
              </div>
            )}
          </div>

          {selectedFacultyForCard && (
            <FacultyContactCard
              person={selectedFacultyForCard}
              onClose={() => setSelectedFacultyForCard(null)}
            />
          )}

          {/* Preset Management Section */}
          {presets.length > 0 && (
            <div className="bg-white rounded-lg border border-gray-200 p-4">
              <h3 className="text-lg font-medium text-gray-900 mb-3 flex items-center gap-2">
                <FolderOpen className="w-5 h-5 text-baylor-green" />
                Saved Presets
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                {presets.map((preset) => (
                  <div
                    key={preset.id}
                    className="flex items-center justify-between p-3 bg-gray-50 rounded-lg border border-gray-200 hover:border-baylor-green/50 transition-colors"
                  >
                    <div className="flex-1 min-w-0">
                      <button
                        onClick={() => handleLoadPreset(preset.id)}
                        className="font-medium text-gray-900 hover:text-baylor-green truncate block w-full text-left"
                        title={`Load "${preset.name}"`}
                      >
                        {preset.name}
                      </button>
                      <p className="text-xs text-gray-500 truncate">
                        {preset.personIds?.length || 0} people
                        {preset.createdBy && (
                          <span className="ml-1">
                            • by {preset.createdBy.split("@")[0]}
                          </span>
                        )}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 ml-2">
                      <button
                        onClick={() => handleOpenEditPreset(preset)}
                        className="p-1.5 text-gray-400 hover:text-baylor-green hover:bg-gray-100 rounded transition-colors"
                        title="Edit preset"
                      >
                        <Edit2 className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => handleDeletePreset(preset)}
                        className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded transition-colors"
                        title="Delete preset"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {/* Student Workers Content */}
      {activeTab === "student-workers" && (
        <>
          {/* Student Filters */}
          <div className="bg-white rounded-lg border border-gray-200 p-4 space-y-4">
            <div className="flex items-center gap-4">
              {/* Search */}
              <div className="flex-1 relative">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-4 h-4" />
                <input
                  type="text"
                  aria-label="Search student workers"
                  placeholder="Search student workers…"
                  value={studentSearchTerm}
                  onChange={(e) => setStudentSearchTerm(e.target.value)}
                  className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-baylor-green"
                />
              </div>

              {/* Clear Filters */}
              {(includeInactive || selectedStudents.length > 0 || studentFilters.buildings.length > 0 ||
                studentFilters.jobTitles.length > 0 ||
                studentSearchTerm) && (
                <button
                  onClick={clearStudentFilters}
                  className="text-sm text-gray-500 hover:text-gray-700 flex items-center"
                >
                  <X className="w-4 h-4 mr-1" /> Clear
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-gray-100">
              {/* Building Filter */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Buildings
                </label>
                <MultiSelectDropdown
                  aria-label="Student buildings"
                  options={studentFilterOptions.buildings}
                  selected={studentFilters.buildings}
                  onChange={(sel) =>
                    setStudentFilters((prev) => ({
                      ...prev,
                      buildings: sel,
                    }))
                  }
                  placeholder="Select buildings…"
                />
              </div>

              {/* Job Title Filter */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Job Titles
                </label>
                <MultiSelectDropdown
                  aria-label="Student job titles"
                  options={studentFilterOptions.jobTitles}
                  selected={studentFilters.jobTitles}
                  onChange={(sel) =>
                    setStudentFilters((prev) => ({
                      ...prev,
                      jobTitles: sel,
                    }))
                  }
                  placeholder="Select job titles…"
                />
              </div>
            </div>
          </div>

          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={includeInactive}
              onChange={(event) => {
                setIncludeInactive(event.target.checked);
                if (!event.target.checked) {
                  const active = new Set(processedStudentData.filter((student) => student.employment.isActive).map((student) => student.id));
                  setSelectedStudents((previous) => previous.filter((id) => active.has(id)));
                }
              }}
            />
            Include inactive, ended and upcoming workers
          </label>
          {recipientPanel}

          {/* Student List Table */}
          <div className="bg-white rounded-lg border border-gray-200 overflow-hidden">
            {/* Header Select All */}
            <div className="px-6 py-3 bg-gray-50 border-b border-gray-200 flex items-center">
              <input
                type="checkbox"
                aria-label="Select all visible student workers"
                checked={selection.allVisible}
                disabled={!filteredStudentData.length}
                ref={(input) => {
                  if (input) input.indeterminate = selection.someVisible;
                }}
                onChange={handleSelectAll}
                className="h-4 w-4 rounded border-gray-300 text-baylor-green focus:ring-baylor-green mr-3"
              />
              <span className="text-sm font-medium text-gray-700">
                Select All
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="university-table min-w-full">
                <thead>
                  <tr>
                    <th scope="col" className="table-header-cell">
                      Selected
                    </th>
                    <SortableHeader
                      label="Name"
                      columnKey="name"
                      sortConfig={studentSortConfig}
                      onSort={handleStudentSort}
                    />
                    <th scope="col" className="table-header-cell">
                      Job Titles
                    </th>
                    <th scope="col" className="table-header-cell">
                      Buildings
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filteredStudentData.map((student) => (
                    <tr key={student.id}>
                      <td className="table-cell whitespace-nowrap">
                        <input
                          type="checkbox"
                          checked={selectedStudents.includes(student.id)}
                          aria-label={"Select " + (student.name || student.email)}
                          onChange={() => handleSelectPerson(student.id)}
                          className="h-4 w-4 rounded border-gray-300 text-baylor-green focus:ring-baylor-green"
                        />
                      </td>
                      <td className="table-cell">
                        <div className="font-medium text-gray-900">
                          {student.name}
                          {!student.employment.isActive && (
                            <span className="ml-2 text-xs text-amber-900">{student.employment.status}</span>
                          )}
                        </div>
                        <div className="text-sm text-gray-500">
                          {student.email}
                        </div>
                      </td>
                      <td className="table-cell text-gray-500">
                        {student.allJobTitles.join(", ") || "-"}
                      </td>
                      <td className="table-cell text-gray-500">
                        {student.buildings.map((b) => (
                          <span
                            key={b}
                            className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-gray-100 text-gray-800 mr-1"
                          >
                            {b}
                          </span>
                        ))}
                      </td>
                    </tr>
                  ))}
                  {filteredStudentData.length === 0 && (
                    <tr>
                      <td
                        colSpan="4"
                        className="px-6 py-12 text-center text-gray-500"
                      >
                        No student workers match your filters.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Preset Modal */}
      <Modal
        isOpen={showPresetModal}
        onClose={() => {
          setShowPresetModal(false);
          setPresetName("");
          setEditingPreset(null);
        }}
        size="sm"
        closeOnOverlayClick={false}
        title={editingPreset ? "Edit Preset" : "Create New Preset"}
        bodyClassName="modal-body space-y-4"
        footer={
          <>
            <button
              onClick={() => {
                setShowPresetModal(false);
                setPresetName("");
                setEditingPreset(null);
              }}
              className="px-4 py-2 text-sm text-gray-700 hover:bg-gray-100 rounded-lg transition-colors"
            >
              Cancel
            </button>
            <button
              onClick={handleSavePreset}
              disabled={
                !presetName.trim() ||
                presetMembers.length === 0 ||
                presetSaving
              }
              className="px-4 py-2 text-sm bg-baylor-green text-white rounded-lg hover:bg-baylor-green/90 disabled:opacity-50 disabled:cursor-not-allowed transition-colors flex items-center gap-2"
            >
              {presetSaving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Saving…
                </>
              ) : (
                <>
                  <Save className="w-4 h-4" />
                  {editingPreset ? "Update Preset" : "Save Preset"}
                </>
              )}
            </button>
          </>
        }
      >
        <div>
          <label
            htmlFor="email-list-preset-name"
            className="block text-sm font-medium text-gray-700 mb-1"
          >
            Preset Name
          </label>
          <input
            id="email-list-preset-name"
            type="text"
            value={presetName}
            onChange={(e) => setPresetName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !presetSaving) handleSavePreset();
            }}
            placeholder="e.g., Faculty Meeting Professors, Remote Adjuncts, etc."
            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-baylor-green focus:border-baylor-green"
            autoFocus
          />
        </div>
        <fieldset className="mt-3 rounded-lg bg-gray-50 p-3" disabled={presetSaving}>
          <legend className="text-sm font-medium text-gray-800">
            {pluralize(presetMembers.length, "person", "people")} in this shared preset
          </legend>
          <div className="max-h-48 space-y-2 overflow-y-auto">
            {combinedDirectoryData
              .filter((person) => editingPreset || presetMembers.includes(person.id))
              .map((person) => (
                <label key={person.id} className="flex items-center gap-2 text-sm">
                  {editingPreset && (
                    <input
                      type="checkbox"
                      checked={presetMembers.includes(person.id)}
                      onChange={() => setPresetMembers((current) =>
                        current.includes(person.id)
                          ? current.filter((id) => id !== person.id)
                          : [...current, person.id],
                      )}
                    />
                  )}
                  <span className="min-w-0 break-words">{person.name} · {person.email || "No email"}</span>
                </label>
              ))}
          </div>
        </fieldset>
      </Modal>

      <ConfirmDialog
        isOpen={deletePresetConfirm.isOpen}
        title="Delete Preset?"
        message={`Are you sure you want to delete ${deletePresetLabel}? This action cannot be undone.`}
        variant="danger"
        confirmText={presetDeleting ? "Deleting…" : "Delete Preset"}
        cancelText="Cancel"
        onConfirm={handleConfirmDeletePreset}
        onCancel={handleCancelDeletePreset}
      />
    </div>
  );
};

export default EmailLists;
