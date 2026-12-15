import { useState, useMemo, useEffect, useRef } from "react";
import { Calendar, Clock, ChevronsUpDown, X, Eye, Info, Building, Users, GraduationCap } from "lucide-react";
import FacultyContactCard from "../FacultyContactCard";
import Modal from "../shared/Modal";
import { formatMinutesToTime, formatMinutesToLabel, formatTimeRange } from "../../utils/timeUtils";
import { comparisonGrid } from "./facultySchedule";

const FacultySchedules = ({
  week, dayNames, selected: selectedFaculty, setSelected: setSelectedFaculty,
  selectedDays, setSelectedDays, uniqueInstructors, uniquePrograms, programsLoaded,
  getFacultyByProgram, showAdjuncts, toggleAdjuncts,
}) => {
  const { label, byId, sessions } = week;
  const [searchTerm, setSearchTerm] = useState("");
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [selectedFacultyForCard, setSelectedFacultyForCard] = useState(null);
  const [selectedCourse, setSelectedCourse] = useState(null);
  const [isProgramDropdownOpen, setIsProgramDropdownOpen] = useState(false);
  const [programSearchTerm, setProgramSearchTerm] = useState("");

  const facultyDropdownRef = useRef(null);
  const programDropdownRef = useRef(null);

  const { start: dayStart, end: dayEnd } = comparisonGrid(selectedFaculty, sessions, selectedDays);

  const handleDayToggle = (dayCode) => {
    setSelectedDays(selectedDays.includes(dayCode)
      ? selectedDays.filter((day) => day !== dayCode) : [...selectedDays, dayCode]);
  };

  const filteredInstructors = useMemo(
    () =>
      uniqueInstructors.filter((instructor) =>
        label(instructor).toLowerCase().includes(searchTerm.toLowerCase()),
      ),
    [uniqueInstructors, searchTerm],
  );

  const filteredPrograms = useMemo(
    () =>
      uniquePrograms.filter((program) =>
        program.toLowerCase().includes(programSearchTerm.toLowerCase()),
      ),
    [uniquePrograms, programSearchTerm],
  );

  // Handle adding all faculty from a program
  const handleAddProgramFaculty = (programName) => {
    const programFaculty = getFacultyByProgram(programName);
    const newFaculty = programFaculty.filter(
      (name) => !selectedFaculty.includes(name),
    );

    if (newFaculty.length === 0) {
      // All faculty from this program are already selected
      return;
    }

    setSelectedFaculty((prev) => [...prev, ...newFaculty]);
    setIsProgramDropdownOpen(false);
    setProgramSearchTerm("");
  };

  // Handle click outside to close dropdowns
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (
        facultyDropdownRef.current &&
        !facultyDropdownRef.current.contains(event.target)
      ) {
        setIsDropdownOpen(false);
      }
      if (
        programDropdownRef.current &&
        !programDropdownRef.current.contains(event.target)
      ) {
        setIsProgramDropdownOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  // Timeline View for a single day
  const renderDay = (dayCode) => {
    const totalMinutes = dayEnd - dayStart;
    const timeLabels = Array.from(
      { length: (dayEnd - dayStart) / 60 + 1 },
      (_, i) => dayStart + i * 60,
    );

    return (
      <div className="mt-6" key={dayCode}>
        <h2 className="text-xl font-serif font-semibold text-baylor-green mb-4">
          {dayNames[dayCode]}
        </h2>
        <div className="overflow-x-auto bg-white rounded-lg border border-gray-200">
          <div className="relative" style={{ minWidth: Math.max(860, totalMinutes + 192) }}>
            <div className="flex sticky top-0 bg-white z-10 border-b-2 border-baylor-green">
              <div className="w-48 flex-shrink-0 font-serif font-semibold p-3 text-baylor-green border-r border-gray-200">
                Faculty Member
              </div>
              <div className="flex-grow flex">
                {timeLabels.slice(0, -1).map((time) => (
                  <div
                    key={time}
                    style={{ width: `${(60 / totalMinutes) * 100}%` }}
                    className="text-center text-xs font-medium p-2 border-l border-gray-200 text-baylor-green"
                  >
                    {formatMinutesToLabel(time)}
                  </div>
                ))}
              </div>
            </div>

            {selectedFaculty.map((facultyName) => {
              const courses = sessions.get(facultyName)?.[dayCode] || [];
              const laneEnds = [];
              const placements = courses.map(({ start, end }) => {
                const open = laneEnds.findIndex((time) => time <= start);
                const lane = open === -1 ? laneEnds.length : open;
                laneEnds[lane] = end;
                return lane;
              });

              return (
                <div
                  key={facultyName}
                  className="flex border-b border-gray-100 hover:bg-gray-50/50"
                >
                  <div className="w-48 flex-shrink-0 break-words p-4 border-r border-gray-200 bg-gray-50/30">
                    <button
                      disabled={!byId.has(facultyName)}
                      onClick={() => {
                        const faculty = byId.get(facultyName);
                        if (faculty) {
                          setSelectedFacultyForCard(faculty);
                          setSelectedCourse(null); // Close course modal if open
                        }
                      }}
                      className="font-semibold text-baylor-green hover:underline text-left"
                    >
                      {label(facultyName)}
                    </button>
                    <button
                      aria-label={`Remove ${label(facultyName)} from comparison`}
                      onClick={() =>
                        setSelectedFaculty((prev) =>
                          prev.filter((f) => f !== facultyName),
                        )
                      }
                      className="ml-2 text-gray-400 hover:text-red-500"
                    >
                      <X size={16} />
                    </button>
                  </div>

                  <div className="flex-grow relative" style={{ minHeight: Math.max(1, laneEnds.length) * 80 }}>
                    {courses.map((course, index) => {
                      const left = Math.max(
                        0,
                        ((course.start - dayStart) / totalMinutes) * 100,
                      );
                      const width =
                        ((course.end - course.start) / totalMinutes) * 100;

                      if (course.end < dayStart || course.start > dayEnd)
                        return null;

                      return (
                        <button
                          type="button"
                          key={course.id}
                          style={{
                            position: "absolute",
                            left: `${left}%`,
                            width: `${width}%`,
                            top: placements[index] * 80 + 8,
                            height: "64px",
                          }}
                          className="px-2 py-1 overflow-hidden text-left text-white text-xs rounded-md bg-baylor-green hover:bg-baylor-gold hover:text-baylor-green shadow-sm transition-all cursor-pointer"
                          onClick={() => {
                            setSelectedCourse({ ...course, facultyName });
                            setSelectedFacultyForCard(null); // Close faculty card if open
                          }}
                          title={`${course.course} - ${course.title}\n${formatTimeRange(course.start, course.end)}\nRoom: ${course.room}`}
                        >
                          <div className="font-bold truncate">
                            {course.course}
                          </div>
                          <div className="text-xs opacity-75 truncate">
                            {course.room}
                          </div>
                          <div className="text-xs opacity-75 truncate">
                            {formatMinutesToTime(course.start)} -{" "}
                            {formatMinutesToTime(course.end)}
                          </div>
                        </button>
                      );
                    })}

                    {courses.length === 0 && (
                      <div className="absolute inset-0 flex items-center justify-center text-gray-400 text-sm">
                        No classes scheduled
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  };

  const CourseDetailModal = ({ course, onClose }) => {
    if (!course) return null;

    const { rawData, facultyName } = course;
    const faculty = byId.get(facultyName);

    return (
      <Modal
        isOpen={!!course}
        onClose={onClose}
        size="md"
        title={course.course || "Course"}
        subtitle={course.title}
        bodyClassName="modal-body"
      >
        <div className="space-y-4 text-gray-700">
            <div className="flex items-center">
              <Users size={20} className="text-gray-400 mr-4" />
              <div>
                <p className="font-semibold">Credits</p>
                <p>{rawData.Credits ?? rawData.credits ?? "—"}</p>
              </div>
            </div>
            <div className="flex items-center">
              <Info size={20} className="text-gray-400 mr-4" />
              <div>
                <p className="font-semibold">Section</p>
                <p>{course.section}</p>
              </div>
            </div>
            <div className="flex items-center">
              <Building size={20} className="text-gray-400 mr-4" />
              <div>
                <p className="font-semibold">Room</p>
                <p>{course.room || "N/A"}</p>
              </div>
            </div>
            <div className="flex items-center">
              <Clock size={20} className="text-gray-400 mr-4" />
              <div>
                <p className="font-semibold">Time</p>
                <p>
                  {formatTimeRange(course.start, course.end)}
                </p>
              </div>
            </div>
          </div>

          {faculty && (
            <div className="mt-8 pt-6 border-t border-gray-200">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-semibold text-gray-800">
                  Instructor
                </h3>
                <button
                  onClick={() => {
                    onClose();
                    setSelectedFacultyForCard(faculty);
                  }}
                  className="text-sm text-baylor-green hover:text-baylor-gold font-medium flex items-center gap-1"
                >
                  View Contact Card
                  <Eye size={16} />
                </button>
              </div>
              <p className="mt-2 text-gray-700">{label(facultyName)}</p>
              {faculty.email && (
                <p className="text-sm text-gray-600 mt-1">{faculty.email}</p>
              )}
            </div>
          )}
      </Modal>
    );
  };

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-6">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Add Faculty to Compare
            </label>
            <div className="relative" ref={facultyDropdownRef}>
              <button
                data-tutorial="faculty-search"
                aria-expanded={isDropdownOpen}
                onClick={() => setIsDropdownOpen(!isDropdownOpen)}
                className="app-dropdown-trigger"
              >
                <span>Add faculty member…</span>
                <ChevronsUpDown className="w-5 h-5 text-baylor-green" />
              </button>

              {isDropdownOpen && (
                <div className="app-dropdown-menu absolute mt-1 w-full max-h-60">
                  <div className="p-2 border-b border-gray-200">
                    <input
                      type="text"
                      aria-label="Search faculty" placeholder="Search faculty…"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      autoFocus
                      className="app-dropdown-search"
                    />
                  </div>

                  <div className="max-h-48 overflow-auto">
                    {filteredInstructors.filter(
                      (instructor) => !selectedFaculty.includes(instructor),
                    ).length === 0 ? (
                      <div className="app-dropdown-empty">
                        {searchTerm
                          ? "No faculty found matching your search."
                          : !showAdjuncts
                            ? "No full-time faculty available."
                            : "No faculty available."}
                      </div>
                    ) : (
                      filteredInstructors
                        .filter(
                          (instructor) => !selectedFaculty.includes(instructor),
                        )
                        .map((instructor) => (
                          <button
                            key={instructor}
                            onClick={() => {
                              setSelectedFaculty((prev) => [
                                ...prev,
                                instructor,
                              ]);
                              setIsDropdownOpen(false);
                              setSearchTerm("");
                            }}
                            className="app-dropdown-option"
                          >
                            {label(instructor)}
                          </button>
                        ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Add Faculty by Program
            </label>
            <div className="relative" ref={programDropdownRef}>
              <button
                aria-expanded={isProgramDropdownOpen}
                onClick={() => setIsProgramDropdownOpen(!isProgramDropdownOpen)}
                className="app-dropdown-trigger"
              >
                <span>Select program…</span>
                <GraduationCap className="w-5 h-5 text-baylor-green" />
              </button>

              {isProgramDropdownOpen && (
                <div className="app-dropdown-menu absolute mt-1 w-full max-h-60">
                  <div className="p-2 border-b border-gray-200">
                    <input
                      type="text"
                      aria-label="Search programs" placeholder="Search programs…"
                      value={programSearchTerm}
                      onChange={(e) => setProgramSearchTerm(e.target.value)}
                      className="app-dropdown-search"
                    />
                  </div>

                  <div className="max-h-48 overflow-auto">
                    {filteredPrograms.length === 0 ? (
                      <div className="app-dropdown-empty">
                        {programSearchTerm
                          ? "No programs found matching your search."
                          : !programsLoaded
                            ? "Loading programs…"
                            : !showAdjuncts
                              ? "No programs with full-time faculty available."
                              : "No programs available."}
                      </div>
                    ) : (
                      filteredPrograms.map((program) => {
                        const programFaculty = getFacultyByProgram(program);
                        const availableFaculty = programFaculty.filter(
                          (name) => !selectedFaculty.includes(name),
                        );
                        const facultyCount = availableFaculty.length;

                        return (
                          <button
                            key={program}
                            onClick={() => handleAddProgramFaculty(program)}
                            disabled={facultyCount === 0}
                            className={`app-dropdown-option ${
                              facultyCount === 0
                                ? "text-gray-400 cursor-not-allowed"
                                : ""
                            }`}
                          >
                            <div className="flex items-center justify-between">
                              <span>{program}</span>
                              <span className="text-xs text-gray-500">
                                {facultyCount === 0
                                  ? "All selected"
                                  : `${facultyCount} faculty`}
                              </span>
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Select Days to View
            </label>
            <div
              data-tutorial="day-toggles"
              className="flex flex-wrap items-center gap-1 bg-gray-100 p-1 rounded-lg"
            >
              {Object.entries(dayNames).map(([dayCode, dayName]) => (
                <button
                  key={dayCode}
                  aria-pressed={selectedDays.includes(dayCode)}
                  onClick={() => handleDayToggle(dayCode)}
                  className={`px-3 py-2 text-sm font-medium rounded-md transition-colors flex-1 ${
                    selectedDays.includes(dayCode)
                      ? "bg-baylor-green text-white shadow"
                      : "text-gray-600 hover:bg-gray-200"
                  }`}
                >
                  {dayName.slice(0, 3)}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Adjunct Filter Toggle */}
        <div className="mt-4 pt-4 border-t border-gray-200">
          <div className="flex items-center justify-between">
            <div>
              <label className="text-sm font-medium text-gray-700">
                Include Adjunct Faculty
              </label>

            </div>
            <button
              onClick={toggleAdjuncts}
              aria-label="Include Adjunct Faculty"
              aria-pressed={showAdjuncts}
              className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-baylor-green focus:ring-offset-2 ${
                showAdjuncts ? "bg-baylor-green" : "bg-gray-200"
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                  showAdjuncts ? "translate-x-6" : "translate-x-1"
                }`}
              />
            </button>
          </div>
          {!showAdjuncts && (
            <div className="mt-2 p-2 bg-baylor-green/5 border border-baylor-green/20 rounded-md">
              <p className="text-xs text-baylor-green">
                Adjunct faculty are currently hidden. Only full-time faculty
                schedules are displayed.
              </p>
            </div>
          )}
        </div>

        {selectedFaculty.length > 0 && (
          <div className="mt-4 pt-4 border-t border-gray-200">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center space-x-2">
                <span className="text-sm font-medium text-gray-700">
                  Comparing:
                </span>
                <span className="text-sm text-gray-600">
                  {selectedFaculty.length} faculty member
                  {selectedFaculty.length !== 1 ? "s" : ""}
                </span>
              </div>
              {showAdjuncts &&
                (() => {
                  const adjunctCount = selectedFaculty.filter((name) => {
                    const faculty = byId.get(name);
                    return faculty && faculty.isAdjunct;
                  }).length;
                  return adjunctCount > 0 ? (
                    <div className="text-xs text-gray-500">
                      {adjunctCount} adjunct{adjunctCount !== 1 ? "s" : ""}{" "}
                      included
                    </div>
                  ) : null;
                })()}
            </div>
            <div className="flex items-center space-x-2 flex-wrap">
              {selectedFaculty.map((facultyName) => {
                const faculty = byId.get(facultyName);
                const programName = faculty?.program?.name;
                const isAdjunct = faculty?.isAdjunct;

                return (
                  <div
                    key={facultyName}
                    className={`flex items-center px-3 py-1 rounded-full text-sm ${
                      isAdjunct
                        ? "bg-baylor-gold/20 text-baylor-gold border border-baylor-gold/30"
                        : "bg-baylor-green/10 text-baylor-green"
                    }`}
                  >
                    <span className="break-all">{label(facultyName)}</span>
                    {programName && (
                      <span className="ml-1 text-xs opacity-75">
                        ({programName})
                      </span>
                    )}
                    {isAdjunct && (
                      <span className="ml-1 text-xs bg-baylor-gold/30 px-1 rounded">
                        Adjunct
                      </span>
                    )}
                    <button
                      aria-label={`Remove ${label(facultyName)} from comparison`}
                      onClick={() =>
                        setSelectedFaculty((prev) =>
                          prev.filter((f) => f !== facultyName),
                        )
                      }
                      className="ml-2 hover:text-red-500 transition-colors"
                    >
                      <X size={14} />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <div data-tutorial="compare-grid">
        {selectedFaculty.length > 0 ? (
          <div className="space-y-8">
            {selectedDays.length > 0 ? (
              [...selectedDays]
                .sort(
                  (a, b) =>
                    Object.keys(dayNames).indexOf(a) -
                    Object.keys(dayNames).indexOf(b),
                )
                .map(renderDay)
            ) : (
              <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-12 text-center">
                <Calendar className="w-16 h-16 text-gray-400 mx-auto mb-4" />
                <h3 className="text-lg font-semibold text-gray-900 mb-2">
                  No Days Selected
                </h3>
                <p className="text-gray-600">
                  Please select at least one day to view schedules.
                </p>
              </div>
            )}
          </div>
        ) : (
          <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-12 text-center">
            <Users className="w-16 h-16 text-gray-400 mx-auto mb-4" />
            <h3 className="text-lg font-semibold text-gray-900 mb-2">
              Select Faculty to Compare
            </h3>
            <p className="text-gray-600">
              Choose one or more faculty members to view and compare their
              schedules.
            </p>
          </div>
        )}
      </div>

      {selectedCourse && (
        <CourseDetailModal
          course={selectedCourse}
          onClose={() => setSelectedCourse(null)}
        />
      )}

      {selectedFacultyForCard && (
        <FacultyContactCard
          person={selectedFacultyForCard}
          onClose={() => setSelectedFacultyForCard(null)}
          showNotification={() => {}}
        />
      )}
    </div>
  );
};

export default FacultySchedules;
