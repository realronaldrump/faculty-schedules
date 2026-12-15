import { useState, useMemo, useRef, useEffect } from "react";
import {
  Search,
  Clock,
  Users,
  Calendar,
  X,
  CheckCircle,
  Eye,
  GraduationCap,
} from "lucide-react";
import { Link } from "react-router-dom";
import FacultyContactCard from "../FacultyContactCard";
import SelectDropdown from "../SelectDropdown";
import Modal from "../shared/Modal";
import { parseTime, formatTimeRange, formatDuration } from "../../utils/timeUtils";
import { splitMultiRoom } from "../../utils/locationService";
import { availableSlots } from "./facultySchedule";

const GroupMeetings = ({
  week, dayNames, selected: selectedProfessors, setSelected: setSelectedProfessors,
  uniqueInstructors, uniquePrograms, getFacultyByProgram, programsLoaded,
  showAdjuncts, toggleAdjuncts, viewSchedule, meetingDuration, setMeetingDuration,
  bufferTime, setBufferTime,
}) => {
  const { byId, label, activeRows: scheduleData } = week;
  const [searchTerm, setSearchTerm] = useState("");
  const [showResults, setShowResults] = useState(false);
  const [selectedFacultyForCard, setSelectedFacultyForCard] = useState(null);
  const [selectedSlotForRoomSearch, setSelectedSlotForRoomSearch] =
    useState(null);
  const [isProgramDropdownOpen, setIsProgramDropdownOpen] = useState(false);
  const [programSearchTerm, setProgramSearchTerm] = useState("");
  const programDropdownRef = useRef(null);
  // Close program dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (
        isProgramDropdownOpen &&
        programDropdownRef.current &&
        !programDropdownRef.current.contains(event.target)
      ) {
        setIsProgramDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isProgramDropdownOpen]);

  const uniqueRooms = useMemo(() => {
    const allRooms = scheduleData.flatMap((item) =>
      splitMultiRoom(item.Room || ""),
    );
    return [...new Set(allRooms)]
      .filter(
        (room) =>
          room &&
          room.toLowerCase() !== "online" &&
          !room.toLowerCase().includes("no room needed") &&
          !room.toLowerCase().includes("general assignment"),
      )
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [scheduleData]);

  const filteredInstructors = useMemo(
    () =>
      uniqueInstructors.filter((instructor) =>
        label(instructor).toLowerCase().includes(searchTerm.toLowerCase()),
      ),
    [uniqueInstructors, searchTerm],
  );

  const filteredPrograms = useMemo(
    () =>
      uniquePrograms.filter((p) =>
        p.toLowerCase().includes(programSearchTerm.toLowerCase()),
      ),
    [uniquePrograms, programSearchTerm],
  );

  // Bulk add from program
  const handleAddProgramFaculty = (programName) => {
    const programFaculty = getFacultyByProgram(programName);
    const toAdd = programFaculty.filter(
      (name) => !selectedProfessors.includes(name),
    );
    if (toAdd.length === 0) return;
    setSelectedProfessors((prev) => [...prev, ...toAdd]);
    setIsProgramDropdownOpen(false);
    setProgramSearchTerm("");
  };

  const commonAvailability = useMemo(() => {
    if (!showResults) return {};
    return Object.fromEntries(week.days.map((day) => [
      day, availableSlots(
        selectedProfessors.flatMap((id) => week.sessions.get(id)?.[day] || []),
        meetingDuration, bufferTime,
      ),
    ]));
  }, [week, showResults, selectedProfessors, meetingDuration, bufferTime]);

  // Event handlers
  const toggleProfessor = (professor) => {
    setSelectedProfessors((prev) =>
      prev.includes(professor)
        ? prev.filter((p) => p !== professor)
        : [...prev, professor],
    );
  };

  const handleShowContactCard = (facultyName) => {
    const faculty = byId.get(facultyName);
    if (faculty) {
      setSelectedFacultyForCard(faculty);
    }
  };

  const handleSlotClick = (dayCode, dayName, slot) => {
    setSelectedSlotForRoomSearch({ dayCode, dayName, slot, meetingStart: slot.start });
  };

  const renderRoomModal = () => {
    if (!selectedSlotForRoomSearch) return null;

    const { dayCode, dayName, slot, meetingStart } = selectedSlotForRoomSearch;
    const meetingEnd = meetingStart + meetingDuration;
    const lastStart = slot.end - meetingDuration;
    const starts = [slot.start];
    for (let start = Math.ceil((slot.start + 1) / 15) * 15; start < lastStart; start += 15) {
      starts.push(start);
    }
    if (lastStart !== slot.start) starts.push(lastStart);

    // Determine availability using same multi-room parsing as RoomSchedules
    const availableRooms = uniqueRooms.filter((room) => {
      return !scheduleData.some((item) => {
        if (item.Day !== dayCode) return false;
        const itemRooms = splitMultiRoom(item.Room || "");
        if (!itemRooms.includes(room)) return false;
        const itemStart = parseTime(item["Start Time"]);
        const itemEnd = parseTime(item["End Time"]);
        if (itemStart == null || itemEnd == null) return false;
        // overlap check
        return (
          Math.max(itemStart, meetingStart) < Math.min(itemEnd, meetingEnd)
        );
      });
    });

    return (
      <Modal
        isOpen
        onClose={() => setSelectedSlotForRoomSearch(null)}
        size="md"
        title="Rooms without classes"
        subtitle={dayName + " · " + formatTimeRange(meetingStart, meetingEnd)}
        footer={
          <>
            <button type="button" onClick={() => setSelectedSlotForRoomSearch(null)} className="btn-secondary">
              Close
            </button>
            <Link to="/scheduling/rooms?tab=reservations" className="btn-primary">
              Check reservations
            </Link>
          </>
        }
      >
        {starts.length > 1 && (
          <div className="mb-4">
            <SelectDropdown
              aria-label="Meeting time"
              value={meetingStart}
              onChange={(event) => setSelectedSlotForRoomSearch({
                ...selectedSlotForRoomSearch, meetingStart: Number(event.target.value),
              })}
            >
              {starts.map((start) => (
                <option key={start} value={start}>{formatTimeRange(start, start + meetingDuration)}</option>
              ))}
            </SelectDropdown>
          </div>
        )}
        <p className="mb-3 text-sm text-gray-600">
          This list uses weekly classes only. Check reservations for a specific date.
        </p>
        {availableRooms.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {availableRooms.map((room) => (
              <div
                key={room}
                className="flex items-center p-3 bg-baylor-green/5 border border-baylor-green/20 rounded-lg"
              >
                <CheckCircle className="w-5 h-5 text-baylor-green mr-3" />
                <span className="font-medium text-baylor-green">{room}</span>
              </div>
            ))}
          </div>
        ) : (
          <div className="text-center py-12 text-gray-500">
            <Calendar className="w-8 h-8 mx-auto mb-2 text-gray-300" />
            <p className="text-lg">No available rooms for this time slot.</p>
            <p className="text-sm">
              Try a different time or a shorter meeting duration.
            </p>
          </div>
        )}
      </Modal>
    );
  };

  return (
    <div className="space-y-6">
      <p className="text-sm text-gray-600">
        Find shared openings between 8 a.m. and 5 p.m. using weekly class schedules.
      </p>
      {!showResults ? (
        <div className="space-y-6">
          {/* Meeting Configuration */}
          <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-6">
            <h2 className="text-xl font-serif font-semibold text-baylor-green mb-4 flex items-center border-b border-baylor-gold pb-2">
              <Clock className="mr-2 text-baylor-gold" size={20} />
              Meeting Details
            </h2>

            <div className="space-y-6">
              {/* Meeting Duration */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-3">
                  Meeting Duration
                </label>
                <div
                  data-tutorial="meeting-duration"
                  className="grid grid-cols-3 md:grid-cols-6 gap-3"
                >
                  {[30, 60, 90, 120, 150, 180].map((duration) => (
                    <button
                      aria-pressed={meetingDuration === duration}
                      key={duration}
                      onClick={() => setMeetingDuration(duration)}
                      className={`p-3 rounded-lg border text-center transition-all ${
                        meetingDuration === duration
                          ? "bg-baylor-green text-white border-baylor-green shadow-md"
                          : "bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100"
                      }`}
                    >
                      <div className="font-medium">
                        {duration === 60
                          ? "1 hr"
                          : duration === 120
                            ? "2 hrs"
                            : `${duration}m`}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Buffer Time */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-3">
                  Buffer Time (before and after)
                </label>
                <div className="grid grid-cols-3 md:grid-cols-6 gap-3">
                  {[0, 5, 10, 15, 20, 30].map((buffer) => (
                    <button
                      aria-pressed={bufferTime === buffer}
                      key={buffer}
                      onClick={() => setBufferTime(buffer)}
                      className={`p-3 rounded-lg border text-center transition-all ${
                        bufferTime === buffer
                          ? "bg-baylor-gold text-baylor-green font-bold border-baylor-gold shadow-md"
                          : "bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100"
                      }`}
                    >
                      <div className="font-medium">
                        {buffer === 0 ? "None" : `${buffer}m`}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Faculty Selection */}
          <div
            data-tutorial="meeting-professors"
            className="bg-white rounded-lg shadow-sm border border-gray-200 p-6"
          >
            <h2 className="text-xl font-serif font-semibold text-baylor-green mb-4 flex items-center border-b border-baylor-gold pb-2">
              <Users className="mr-2 text-baylor-gold" size={20} />
              Select Attendees ({selectedProfessors.length} selected)
            </h2>

            {/* Program Add and Adjunct Toggle */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
              {/* Program Dropdown */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Add Faculty by Program
                </label>
                <div className="relative" ref={programDropdownRef}>
                  <button
                    aria-expanded={isProgramDropdownOpen}
                    onClick={() => setIsProgramDropdownOpen((prev) => !prev)}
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
                            const available = programFaculty.filter(
                              (n) => !selectedProfessors.includes(n),
                            );
                            const count = available.length;
                            return (
                              <button
                                key={program}
                                onClick={() => handleAddProgramFaculty(program)}
                                disabled={count === 0}
                                className={`app-dropdown-option ${count === 0 ? "app-dropdown-option-disabled" : ""}`}
                              >
                                <div className="flex items-center justify-between">
                                  <span>{program}</span>
                                  <span className="text-xs text-gray-500">
                                    {count === 0
                                      ? "All selected"
                                      : `${count} faculty`}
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

              {/* Adjunct toggle */}
              <div className="flex items-center justify-between rounded-lg border border-gray-200 p-3">
                <div>
                  <label className="text-sm font-medium text-gray-700">
                    Include Adjunct Faculty
                  </label>

                </div>
                <button
                  aria-label="Include Adjunct Faculty"
                  aria-pressed={showAdjuncts}
                  onClick={toggleAdjuncts}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-baylor-green focus:ring-offset-2 ${showAdjuncts ? "bg-baylor-green" : "bg-gray-200"}`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${showAdjuncts ? "translate-x-6" : "translate-x-1"}`}
                  />
                </button>
              </div>
            </div>

            {/* Search */}
            <div className="mb-4">
              <div className="relative">
                <Search
                  className="absolute left-3 top-3 text-baylor-green"
                  size={16}
                />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full pl-10 p-2 border border-gray-300 rounded-lg focus:ring-baylor-green focus:border-baylor-green bg-white text-gray-900"
                  aria-label="Search faculty" placeholder="Search faculty…"
                />
              </div>
            </div>

            {/* Selected Professors */}
            {selectedProfessors.length > 0 && (
              <div
                data-tutorial="meeting-selected"
                className="mb-4 p-4 bg-baylor-green/10 rounded-lg border border-baylor-green/20"
              >
                <div className="flex flex-wrap gap-2">
                  {selectedProfessors.map((professor) => {
                    const faculty = byId.get(professor);
                    const programName = faculty?.program?.name;
                    const isAdjunct = faculty?.isAdjunct;
                    return (
                      <span
                        key={professor}
                        className={`inline-flex items-center px-3 py-1 rounded-full text-sm ${isAdjunct ? "bg-orange-100 text-orange-700 border border-orange-200" : "bg-baylor-green text-white"}`}
                      >
                        <button
                          disabled={!faculty}
                          className="break-all hover:underline"
                          onClick={() => handleShowContactCard(professor)}
                        >
                          {label(professor)}
                        </button>
                        {programName && (
                          <span
                            className={`ml-2 text-xs ${isAdjunct ? "bg-orange-200 text-orange-900" : "bg-white/20 text-white"} px-1 rounded`}
                          >
                            {programName}
                          </span>
                        )}
                        {isAdjunct && (
                          <span className="ml-1 text-2xs bg-orange-200 text-orange-900 px-1 rounded">
                            Adjunct
                          </span>
                        )}
                        <button
                          aria-label={`Remove ${label(professor)} from meeting`}
                          onClick={() => toggleProfessor(professor)}
                          className={`ml-2 rounded-full p-1 ${isAdjunct ? "hover:bg-orange-200/70" : "hover:bg-baylor-green/80"}`}
                        >
                          <X size={12} />
                        </button>
                      </span>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Faculty Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 max-h-64 overflow-y-auto">
              {filteredInstructors.length === 0 ? (
                <div className="col-span-full px-3 py-2 text-sm text-gray-500">
                  {searchTerm
                    ? "No faculty found matching your search."
                    : !showAdjuncts
                      ? "No full-time faculty available."
                      : "No faculty available."}
                </div>
              ) : (
                filteredInstructors.map((professor) => {
                  const faculty = byId.get(professor);
                  const isAdjunct = faculty?.isAdjunct;

                  return (
                    <div
                      key={professor}
                      className={`p-3 rounded-lg border transition-all flex justify-between items-center ${
                        selectedProfessors.includes(professor)
                          ? "bg-baylor-green/10 border-baylor-green text-baylor-green"
                          : isAdjunct
                            ? "bg-gray-50 border-gray-200"
                            : "bg-white border-gray-200"
                      }`}
                    >
                      <button
                        onClick={() => toggleProfessor(professor)}
                        aria-pressed={selectedProfessors.includes(professor)}
                        className="flex items-center flex-grow text-left break-words min-w-0"
                      >
                        <div
                          className={`w-3 h-3 rounded-full mr-3 ${
                            selectedProfessors.includes(professor)
                              ? "bg-baylor-green"
                              : "bg-gray-300"
                          }`}
                        ></div>
                        <span className="text-sm font-medium break-all">
                          {label(professor)}
                          {isAdjunct && (
                            <span className="ml-1 text-xs text-gray-500">(adjunct)</span>
                          )}
                        </span>
                      </button>
                      <button
                        aria-label={`View availability for ${label(professor)}`}
                        title="View individual availability"
                        onClick={() => viewSchedule(professor)}
                        className="p-2 rounded-full hover:bg-baylor-green/20"
                      >
                        <Eye size={16} className="text-baylor-green" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            {/* Find Meeting Times Button */}
            <div className="text-center mt-6">
              <button
                data-tutorial="meeting-results"
                onClick={() => setShowResults(true)}
                disabled={selectedProfessors.length === 0}
                className="px-8 py-3 bg-baylor-green text-white rounded-lg hover:bg-baylor-green/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed font-bold text-lg shadow-md"
              >
                <span className="flex items-center justify-center">
                  <Calendar className="mr-2" size={18} />
                  Find Available Times
                </span>
              </button>
              {selectedProfessors.length === 0 && (
                <p className="text-gray-500 text-sm mt-2">
                  Select at least one faculty member to continue
                </p>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* Results View */
        <div data-tutorial="meeting-results-view" className="space-y-6">
          {/* Results Header */}
          <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-6">
            <div className="flex flex-wrap gap-2 items-center justify-between">
              <h2 className="text-xl font-serif font-semibold text-baylor-green mb-2">
                Available Meeting Times
              </h2>
              <button
                onClick={() => setShowResults(false)}
                className="px-4 py-2 bg-baylor-green text-white rounded-lg hover:bg-baylor-green/90 transition-colors flex items-center"
              >
                <span className="mr-2">←</span> Back to Setup
              </button>
            </div>
            <div className="mt-4 p-3 bg-baylor-green/5 rounded-lg border border-baylor-green/20">
              <div className="flex flex-wrap gap-2">
                {selectedProfessors.map((professor) => (
                  <span
                    key={professor}
                    className="px-3 py-1 bg-white rounded-lg text-sm text-baylor-green border border-baylor-green/30 font-medium"
                  >
                    {label(professor)}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* Available Time Slots by Day */}
          <div className="grid gap-4">
            {Object.entries(dayNames).map(([dayCode, dayName]) => {
              const slots = commonAvailability[dayCode] || [];
              return (
                <div
                  key={dayCode}
                  className="bg-white rounded-lg shadow-sm border border-gray-200 p-6"
                >
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="text-lg font-serif font-semibold text-baylor-green flex items-center">
                      <Calendar className="mr-2 text-baylor-gold" size={18} />
                      {dayName}
                    </h3>
                    <span
                      className={`px-3 py-1 rounded-full text-sm font-medium ${
                        slots.length > 0
                          ? "bg-baylor-green/10 text-baylor-green"
                          : "bg-red-100 text-red-800"
                      }`}
                    >
                      {slots.length > 0
                        ? `${slots.length} slot${slots.length !== 1 ? "s" : ""}`
                        : "No availability"}
                    </span>
                  </div>

                  {slots.length > 0 ? (
                    <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-3">
                      {slots.map((slot, index) => (
                        <button
                          key={index}
                          onClick={() =>
                            handleSlotClick(dayCode, dayName, slot)
                          }
                          className="w-full text-left p-4 bg-baylor-green/5 border border-baylor-green/20 rounded-lg hover:bg-baylor-green/10 hover:shadow-md transition-all"
                        >
                          <div className="font-semibold text-baylor-green text-lg">
                            {formatTimeRange(slot.start, slot.end)}
                          </div>
                          <div className="text-sm text-baylor-green/80 mt-1">
                            {formatDuration(slot.duration)} window
                          </div>
                          <div className="text-xs text-baylor-gold font-bold mt-2">
                            Click to Find a Room →
                          </div>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="text-center py-8 text-gray-500">
                      <div className="mt-2">
                        No availability found for all participants
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Modals */}
      {renderRoomModal()}
      {selectedFacultyForCard && (
        <FacultyContactCard
          person={selectedFacultyForCard}
          onClose={() => setSelectedFacultyForCard(null)}
        />
      )}
    </div>
  );
};

export default GroupMeetings;
