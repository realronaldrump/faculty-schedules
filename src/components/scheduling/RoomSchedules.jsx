import { useState, useMemo, useEffect } from "react";
import { Link } from "react-router-dom";
import {
  MapPin,
  Calendar,
  CalendarDays,
  Grid,
  List,
  Building2,
  X,
  SlidersHorizontal,
  ArrowUpDown,
  Play,
  Info,
  Settings2,
} from "lucide-react";
import FacultyContactCard from "../FacultyContactCard";
import WeekView from "./WeekView";
import RoomCalendarView from "./RoomCalendarView";
import CourseDetailModal from "./CourseDetailModal";
import {
  getBuildingDisplay,
  getCanonicalBuildingList,
  splitMultiRoom,
} from "../../utils/locationService";
import {
  parseTime,
  formatMinutesToLabel,
  formatTimeRange,
  formatDuration,
  toLocalISODate,
} from "../../utils/timeUtils";
import { pluralize } from "../../utils/pluralize";
import { useData } from "../../contexts/DataContext";
import { usePeople } from "../../contexts/PeopleContext";
import { useTutorial } from "../../contexts/TutorialContext";
import { useAppConfig } from "../../contexts/AppConfigContext";
import { useSchedules } from "../../contexts/ScheduleContext";
import { parseTermDate } from "../../utils/termUtils";
import { downloadCSVFile } from "../../utils/csvUtils";

import SelectDropdown from "../SelectDropdown";
import { campusNow, dayCodeForDate, DAY_NAMES, isMeetingInScope } from "../../utils/scheduleMeetings";
import { buildRoomWeek, meetingPattern, layoutRoomEvents, roomDayStats } from "./roomSchedule";
import ScheduledInstructors from "./ScheduledInstructors";
const RoomSchedules = ({ embedded = false }) => {
  const { scheduleData: rows = [], facultyData = [], allFacultyData = [] } = useData();
  const scheduleData = useMemo(() => rows.filter((row) => isMeetingInScope(row)), [rows]);
  const { loadPeople } = usePeople();
  const { startTutorial } = useTutorial();
  const { buildingConfigVersion } = useAppConfig();

  const { selectedSemester, selectedTermMeta } = useSchedules();

  useEffect(() => {
    loadPeople();
  }, [loadPeople]);

  const [selectedDate, setSelectedDate] = useState(() => campusNow());

  const roomScheduleDay = dayCodeForDate(selectedDate);

  const isDateInTerm = useMemo(() => {
    if (!selectedTermMeta?.startDate || !selectedTermMeta?.endDate) return true; // Assume valid if no dates set
    const start = parseTermDate(selectedTermMeta.startDate);
    const end = parseTermDate(selectedTermMeta.endDate);
    const current = new Date(selectedDate);
    current.setHours(0, 0, 0, 0);

    // Check if valid dates
    if (!start || !end) return true;

    return current >= start && current <= end;
  }, [selectedDate, selectedTermMeta]);
  const [viewMode, setViewMode] = useState("timeline"); // 'timeline', 'list', or 'week'
  const [roomFilter, setSelectedRoom] = useState("");
  const [selectedFacultyForCard, setSelectedFacultyForCard] = useState(null);
  const [selectedBuilding, setSelectedBuilding] = useState("");
  const [showOnlyInUse, setShowOnlyInUse] = useState(false);
  const [density, setDensity] = useState("comfortable"); // 'comfortable' | 'compact'
  const [sortBy, setSortBy] = useState("room"); // 'room' | 'sessions' | 'utilization'
  const [weekViewMode, setWeekViewMode] = useState("all"); // 'all', 'mwf', 'tr', 'mw', 'trf'
  const [now, setNow] = useState(() => campusNow());
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const [selectedCourseForModal, setSelectedCourseForModal] = useState(null);
  const isSelectedDateToday = toLocalISODate(selectedDate) === toLocalISODate(now);
  const facultyLookupData = allFacultyData.length > 0 ? allFacultyData : facultyData;

  useEffect(() => {
    const interval = setInterval(() => setNow(campusNow()), 60000);
    return () => clearInterval(interval);
  }, []);

  // Get unique rooms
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

  // Building options - use canonical list plus any additional from data
  const buildingOptions = useMemo(() => {
    const buildings = new Set(getCanonicalBuildingList());
    uniqueRooms.forEach((room) => {
      const b = getBuildingDisplay(room);
      if (b && b !== "Online" && b !== "Off Campus") buildings.add(b);
    });
    return Array.from(buildings).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true }),
    );
  }, [uniqueRooms, buildingConfigVersion]);

  // Filter rooms based on building
  const filteredRooms = useMemo(() => {
    if (!selectedBuilding) {
      return uniqueRooms;
    }
    return uniqueRooms.filter(
      (room) => getBuildingDisplay(room) === selectedBuilding,
    );
  }, [uniqueRooms, selectedBuilding]);

  const selectedRoom = filteredRooms.includes(roomFilter) ? roomFilter : "";
  const calendarMode = viewMode === "calendar";
  const weeklyMode = calendarMode || viewMode === "week";
  const patternFilter = viewMode === "week" ? weekViewMode : "all";
  const scopedRooms = useMemo(() => selectedRoom ? [selectedRoom] : filteredRooms, [selectedRoom, filteredRooms]);
  const { schedule: weeklyRoomSchedules, days: daysToShow } = useMemo(
    () => buildRoomWeek(scheduleData, scopedRooms, patternFilter, showOnlyInUse && !calendarMode),
    [scheduleData, scopedRooms, patternFilter, showOnlyInUse, calendarMode],
  );

  const dailyRoomSchedules = useMemo(() => {
    if (!isDateInTerm || !roomScheduleDay) return {};
    return Object.fromEntries(Object.entries(weeklyRoomSchedules).map(([room, days]) => [
      room, (days[roomScheduleDay] || []).filter((row) => isMeetingInScope(row, selectedDate)),
    ]));
  }, [weeklyRoomSchedules, isDateInTerm, roomScheduleDay, selectedDate]);

  const openCourseCard = (item, roomOverride) => {
    if (!item) return;
    const pattern = meetingPattern(item);
    const room =
      roomOverride ||
      item.__room ||
      splitMultiRoom(item.Room || "")[0] ||
      "";
    const building = getBuildingDisplay(room);
    setSelectedCourseForModal({ item, pattern, room, building });
  };

  const closeCourseCard = () => setSelectedCourseForModal(null);

  const timelineByRoom = useMemo(() => Object.fromEntries(
    Object.entries(dailyRoomSchedules).map(([room, rows]) => [room, layoutRoomEvents(rows)]),
  ), [dailyRoomSchedules]);

  const roomStats = useMemo(() => Object.fromEntries(
    Object.entries(timelineByRoom).map(([room, events]) => [room, roomDayStats(events)]),
  ), [timelineByRoom]);

  // Compute final visible rooms considering toggles and sorting
  const visibleRooms = useMemo(() => {
    const baseRooms = Object.keys(dailyRoomSchedules);
    let roomsToProcess = baseRooms;

    if (showOnlyInUse) {
      roomsToProcess = roomsToProcess.filter(
        (r) => (dailyRoomSchedules[r] || []).length > 0,
      );
    }

    const sorted = [...roomsToProcess].sort((a, b) => {
      if (sortBy === "sessions") {
        return (
          (roomStats[b]?.sessions || 0) - (roomStats[a]?.sessions || 0) ||
          a.localeCompare(b, undefined, { numeric: true })
        );
      }
      if (sortBy === "utilization") {
        return (
          (roomStats[b]?.utilization || 0) - (roomStats[a]?.utilization || 0) ||
          a.localeCompare(b, undefined, { numeric: true })
        );
      }
      return a.localeCompare(b, undefined, { numeric: true });
    });
    return sorted;
  }, [dailyRoomSchedules, roomStats, showOnlyInUse, sortBy, filteredRooms]);

  const visibleStats = useMemo(() => {
    const statsForVisible = visibleRooms
      .map((r) => roomStats[r])
      .filter(Boolean);
    const totals = statsForVisible.reduce(
      (acc, s) => {
        acc.sessions += s.sessions;
        acc.hours += s.hours;
        acc.utilizationSum += s.utilization;
        return acc;
      },
      { sessions: 0, hours: 0, utilizationSum: 0 },
    );
    const avgUtil =
      statsForVisible.length > 0
        ? totals.utilizationSum / statsForVisible.length
        : 0;
    return {
      count: visibleRooms.length,
      sessions: totals.sessions,
      hours: totals.hours,
      avgUtilization: avgUtil,
    };
  }, [visibleRooms, roomStats]);

  const facultyById = useMemo(() => {
    return new Map((facultyLookupData || []).map((faculty) => [faculty.id, faculty]));
  }, [facultyLookupData]);

  const handleShowContactCard = (facultyIdOrName, fallbackName = "") => {
    const byName = facultyLookupData.filter((person) => person.name === (fallbackName || facultyIdOrName));
    const faculty = facultyById.get(facultyIdOrName) || (byName.length === 1 && byName[0]);
    if (faculty) {
      setSelectedCourseForModal(null);
      setSelectedFacultyForCard(faculty);
    }
  };

  // Export week view to CSV
  const handleExportWeekView = () => {
    // Extract semester from schedule data
    const getSemesterFromData = () => {
      const terms = scheduleData.map((item) => item.Term).filter(Boolean);
      const uniqueTerms = [...new Set(terms)];
      return uniqueTerms.length === 1
        ? uniqueTerms[0]
        : uniqueTerms.length > 1
          ? "Multiple"
          : "Unknown";
    };

    const semester = getSemesterFromData().replace(/\s+/g, "_");
    const roomPart = selectedRoom
      ? selectedRoom.replace(/\s+/g, "_")
      : "all_rooms";
    const buildingPart = selectedBuilding
      ? `-${selectedBuilding.replace(/\s+/g, "_")}`
      : "";

    const csvData = [];
    const headers = [
      "Room",
      "Day",
      "Course",
      "Instructor",
      "Start Time",
      "End Time",
      "Meeting Pattern",
    ];
    csvData.push(headers);

    Object.entries(weeklyRoomSchedules).forEach(([room, daySchedules]) => {
      Object.entries(daySchedules).forEach(([day, schedules]) => {
        schedules.forEach((schedule) => {
          csvData.push([
            room,
            DAY_NAMES[day],
            schedule.Course,
            schedule.Instructor,
            schedule["Start Time"],
            schedule["End Time"],
            meetingPattern(schedule),
          ]);
        });
      });
    });

    downloadCSVFile(
      `${roomPart}${buildingPart}-${patternFilter}-${semester}-${toLocalISODate(now)}.csv`,
      csvData[0],
      csvData.slice(1),
    );
  };

  // Print week view
  const handlePrintWeekView = () => {
    window.print();
  };

  // ICS export removed (use OutlookRoomExport tool)

  // Timeline view component
  const TimelineView = () => {
    // 8 AM–6 PM, widened to the hour so early and evening classes stay on the grid.
    let dayStart = 8 * 60;
    let dayEnd = 18 * 60;
    visibleRooms.forEach((room) => {
      (dailyRoomSchedules[room] || []).forEach((item) => {
        const start = parseTime(item["Start Time"]);
        const end = parseTime(item["End Time"]);
        if (start === null || end === null || end <= start) return;
        dayStart = Math.min(dayStart, Math.floor(start / 60) * 60);
        dayEnd = Math.max(dayEnd, Math.ceil(end / 60) * 60);
      });
    });
    const totalMinutes = dayEnd - dayStart;
    const timeLabels = Array.from(
      { length: (dayEnd - dayStart) / 60 + 1 },
      (_, i) => dayStart + i * 60,
    );
    const rowHeight = density === "compact" ? 56 : 76;
    const showNow =
      isSelectedDateToday && nowMinutes >= dayStart && nowMinutes <= dayEnd;

    return (
      <div className="overflow-x-auto bg-white rounded-lg border border-gray-200">
        <div
          className="relative"
          style={{ minWidth: `${160 + (totalMinutes / 60) * 64}px` }}
        >
          {/* Timeline Header */}
          <div className="flex sticky top-0 bg-white z-10 border-b-2 border-baylor-green">
            <div className="w-40 flex-shrink-0 font-serif font-semibold p-3 text-baylor-green border-r border-gray-200">
              Room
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

          {/* Room Rows */}
          {visibleRooms.map((room) => (
            <div
              key={room}
              className="relative flex items-center border-t border-gray-200 hover:bg-gray-50"
              style={{ height: rowHeight * Math.max(1, ...timelineByRoom[room].map((event) => event.lanes)) }}
            >
              <div className="w-40 flex-shrink-0 font-medium p-3 text-sm text-baylor-green border-r border-gray-200">
                <div className="font-semibold">{room}</div>
                <div className="text-xs text-gray-500">
                  {pluralize(roomStats[room]?.sessions || 0, "session")} •{" "}
                  {(roomStats[room]?.hours || 0).toFixed(1)}h
                </div>
                <div className="mt-1 h-1.5 bg-gray-200 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-baylor-green"
                    style={{
                      width: `${Math.min(100, Math.max(0, roomStats[room]?.utilization || 0))}%`,
                    }}
                  />
                </div>
              </div>

              <div className="absolute top-0 left-40 right-0 h-full bg-gray-50/30">
                {/* Grid lines */}
                {timeLabels.slice(1, -1).map((time) => (
                  <div
                    key={time}
                    style={{
                      left: `${((time - dayStart) / totalMinutes) * 100}%`,
                    }}
                    className="absolute top-0 bottom-0 w-px bg-gray-200"
                  ></div>
                ))}
                {/* Current time indicator (today only) */}
                {showNow && (
                  <div
                    className="absolute top-0 bottom-0 w-0.5 bg-red-500/70"
                    style={{
                      left: `${((nowMinutes - dayStart) / totalMinutes) * 100}%`,
                    }}
                  />
                )}

                {/* Scheduled Items */}
                {timelineByRoom[room].map(({ item, start, end, lane, lanes }) => {
                  const visibleStart = Math.max(start, dayStart);
                  const visibleEnd = Math.min(end, dayEnd);
                  if (visibleEnd <= visibleStart) return null;
                  const left =
                    ((visibleStart - dayStart) / totalMinutes) * 100;
                  const width =
                    ((visibleEnd - visibleStart) / totalMinutes) * 100;
                  const inSession =
                    isSelectedDateToday &&
                    nowMinutes >= start &&
                    nowMinutes < end;

                  return (
                    <div
                      key={item.id}
                      style={{
                        position: "absolute",
                        left: `${left}%`,
                        width: `${width}%`,
                        top: `calc(${100 * lane / lanes}% + 4px)`,
                        height: `calc(${100 / lanes}% - 8px)`,
                      }}
                      className={`cursor-pointer overflow-hidden rounded-md px-2 py-1 text-left text-xs transition-colors ${
                        inSession
                          ? "bg-baylor-gold text-baylor-green ring-2 ring-baylor-gold/40"
                          : "bg-baylor-green text-white hover:bg-baylor-gold hover:text-baylor-green"
                      }`}
                      title={`${item.Course} • ${item.Instructor || ''} • ${formatTimeRange(start, end)}`}
                    >
                      <button type="button" className="absolute inset-0"
                        aria-label={`View ${item.Course} in ${room}, ${formatTimeRange(start, end)}`}
                        onClick={() => openCourseCard(item, room)}
                      />
                      <div className="font-bold truncate">{item.Course}</div>
                      <div className="truncate">
                        <ScheduledInstructors item={item} onShowContactCard={handleShowContactCard} />
                      </div>
                      <div className="text-xs">
                        {formatTimeRange(start, end)}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  };

  // List view component
  const ListView = () => (
    <div className="space-y-4">
      {visibleRooms.map((room) => (
        <div
          key={room}
          className="bg-white rounded-lg border border-gray-200 shadow-sm"
        >
          <div className="bg-baylor-green/5 px-6 py-4 border-b border-gray-200">
            <div className="flex items-center justify-between">
              <h3 className="font-serif font-semibold text-baylor-green text-lg flex items-center">
                <MapPin className="mr-2 text-baylor-gold" size={18} />
                {room}
              </h3>
              <div className="text-sm text-gray-600">
                {pluralize(roomStats[room]?.sessions || 0, "session")} •{" "}
                {(roomStats[room]?.hours || 0).toFixed(1)} hours •{" "}
                {(roomStats[room]?.utilization || 0).toFixed(0)}% utilization
              </div>
            </div>
          </div>

          <div className="p-6">
            {(dailyRoomSchedules[room] || []).length > 0 ? (
              <div className="space-y-3">
                {(dailyRoomSchedules[room] || []).map((session, index) => (
                  <div
                    key={index}
                    className={`flex items-center justify-between ${density === "compact" ? "p-3" : "p-4"} bg-gray-50 rounded-lg hover:bg-gray-100 transition-colors cursor-pointer`}
                    onClick={() => openCourseCard(session, room)}
                  >
                    <div className="flex-1">
                      <button type="button" className="flex flex-wrap gap-x-4 text-left" onClick={(event) => {
                        event.stopPropagation();
                        openCourseCard(session, room);
                      }}>
                        <span className="font-semibold text-baylor-green">{session.Course}</span>
                        <span className="text-sm text-gray-600">{session["Course Title"]}</span>
                      </button>
                      <div className="mt-1 text-sm text-baylor-green">
                        <ScheduledInstructors item={session} onShowContactCard={handleShowContactCard} />
                      </div>
                    </div>
                    <div className="text-right">
                      {(() => {
                        const start = parseTime(session["Start Time"]);
                        const end = parseTime(session["End Time"]);
                        const timed = start !== null && end !== null;
                        return (
                          <>
                            <div className="font-semibold text-baylor-green">
                              {timed
                                ? formatTimeRange(start, end)
                                : `${session["Start Time"]} – ${session["End Time"]}`}
                            </div>
                            {timed && (
                              <div className="text-sm text-gray-500">
                                {formatDuration(end - start)}
                              </div>
                            )}
                          </>
                        );
                      })()}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-8 text-gray-500">
                <Calendar className="w-8 h-8 mx-auto mb-2 text-gray-400" />
                <p className="text-sm">No classes scheduled</p>
              </div>
            )}
            <div className="mt-4">
              <div className="h-2 bg-gray-200 rounded-full overflow-hidden">
                <div
                  className="h-full bg-baylor-green"
                  style={{
                    width: `${Math.min(100, Math.max(0, roomStats[room]?.utilization || 0))}%`,
                  }}
                />
              </div>
              <div className="mt-1 text-xs text-gray-500 text-right">
                {(roomStats[room]?.utilization || 0).toFixed(0)}% of day used
              </div>
            </div>
          </div>
        </div>
      ))}
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex items-center justify-between">
        {!embedded && (
        <div>
            <h1 className="text-2xl font-bold text-gray-900 mb-2">
              Room Schedules
            </h1>

        </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/facilities/spaces"
            className="flex items-center gap-2 px-3 py-1.5 text-sm text-gray-600 border border-gray-300 rounded-lg hover:bg-gray-50 transition-colors"
            title="Manage spaces and rooms"
          >
            <Settings2 className="w-4 h-4" />
            Manage Spaces
          </Link>
          <button
            onClick={() => {
              // Reset page to default state before starting tutorial
              setSelectedDate(campusNow());
              setViewMode("timeline");
              setSelectedRoom("");
              setSelectedBuilding("");
              setShowOnlyInUse(false);
              setDensity("comfortable");
              setSortBy("room");
              setWeekViewMode("all");
              startTutorial("room-schedules");
            }}
            className="flex items-center gap-2 px-3 py-1.5 text-sm text-baylor-green border border-baylor-green rounded-lg hover:bg-baylor-green/5 transition-colors"
            title="Learn how to use Room Schedules"
          >
            <Play className="w-4 h-4" />
            Tutorial
          </button>
        </div>
      </div>

      <p className="text-sm text-gray-600">
        Class schedules only. Use Reservations to check bookings for a specific date.
      </p>

      {/* Controls */}
      <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-6">
        <div className="flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-baylor-green">
              <SlidersHorizontal className="h-4 w-4" />
              <span className="font-medium">Filters & View</span>
            </div>
            {(selectedRoom ||
              selectedBuilding ||
              showOnlyInUse ||
              sortBy !== "room" ||
              density !== "comfortable" || weekViewMode !== "all") && (
              <button
                onClick={() => {
                  setSelectedRoom("");
                  setSelectedBuilding("");
                  setShowOnlyInUse(false);
                  setSortBy("room");
                  setWeekViewMode("all");
                  setDensity("comfortable");
                }}
                className="inline-flex items-center text-sm text-gray-600 hover:text-gray-900"
              >
                <X className="mr-1 h-4 w-4" /> Clear
              </button>
            )}
          </div>
          {!weeklyMode && (
          <div className="grid grid-cols-1 gap-4">
            {/* Date Selector */}
            <div className="flex-1">
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Select Date
              </label>
              <div className="flex flex-wrap items-center gap-3">
                <input
                  type="date"
                  value={toLocalISODate(selectedDate)}
                  aria-label="Select date"
                  onChange={(e) => setSelectedDate(parseTermDate(e.target.value) || campusNow())}
                  className="px-4 py-2 border border-gray-300 rounded-lg focus:ring-baylor-green focus:border-baylor-green"
                  data-tutorial="day-selector"
                />
                <div className="flex items-center gap-2 text-sm text-gray-600 bg-gray-50 px-3 py-2 rounded-lg border border-gray-200">
                  <Calendar className="w-4 h-4 text-baylor-green" />
                  <span>
                    {selectedDate.toLocaleDateString("en-US", {
                      weekday: "long",
                      year: "numeric",
                      month: "long",
                      day: "numeric",
                    })}
                  </span>
                </div>
                {!isDateInTerm && (
                  <div className="flex items-center gap-2 text-sm text-amber-700 bg-amber-50 px-3 py-2 rounded-lg border border-amber-200 animate-fadeIn">
                    <Info className="w-4 h-4" />
                    <span>Outside of {selectedSemester} semester dates</span>
                  </div>
                )}
              </div>
            </div>
          </div>

          )}
          {/* Row 2: Building, Room, View Mode */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
            {/* Building Filter */}
            <div className="flex-1 max-w-full" data-tutorial="building-filter">
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Building
              </label>
              <div className="relative">
                <Building2
                  className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400"
                  size={16}
                />
                <SelectDropdown
                  value={selectedBuilding}
                  aria-label="Building"
                  onChange={(e) => {
                    const building = e.target.value;
                    setSelectedBuilding(building);
                    if (building && getBuildingDisplay(roomFilter) !== building) setSelectedRoom("");
                  }}
                  className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:ring-baylor-green focus:border-baylor-green bg-white"
                >
                  <option value="">All buildings</option>
                  {buildingOptions.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </SelectDropdown>
              </div>
            </div>

            {/* Room Selector */}
            <div className="flex-1 max-w-full">
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Room
              </label>
              <div className="relative" data-tutorial="room-selector">
                <MapPin
                  className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400"
                  size={16}
                />
                <SelectDropdown
                  aria-label="Room"
                  value={selectedRoom}
                  onChange={(e) => setSelectedRoom(e.target.value)}
                  className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:ring-baylor-green focus:border-baylor-green bg-white"
                >
                  <option value="">All rooms</option>
                  {(selectedBuilding ? filteredRooms : uniqueRooms).map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </SelectDropdown>
              </div>
            </div>

            {/* View Mode Toggle */}
            <div className="flex-1 max-w-full">
              <label className="block text-sm font-medium text-gray-700 mb-2">
                View Mode
              </label>
              <div
                className="flex flex-wrap items-center gap-1 bg-gray-100 p-1 rounded-lg"
                data-tutorial="view-mode-toggle"
              >
                <button
                  aria-pressed={viewMode === "timeline"}
                  onClick={() => setViewMode("timeline")}
                  className={`px-2 py-2 text-sm font-medium rounded-md transition-colors flex items-center justify-center ${
                    viewMode === "timeline"
                      ? "bg-baylor-green text-white shadow"
                      : "text-gray-600 hover:bg-gray-200"
                  }`}
                >
                  <Grid className="mr-1" size={14} />
                  Timeline
                </button>
                <button
                  aria-pressed={viewMode === "list"}
                  onClick={() => setViewMode("list")}
                  className={`px-2 py-2 text-sm font-medium rounded-md transition-colors flex items-center justify-center ${
                    viewMode === "list"
                      ? "bg-baylor-green text-white shadow"
                      : "text-gray-600 hover:bg-gray-200"
                  }`}
                >
                  <List className="mr-1" size={14} />
                  List
                </button>
                <button
                  aria-pressed={viewMode === "week"}
                  onClick={() => setViewMode("week")}
                  className={`px-2 py-2 text-sm font-medium rounded-md transition-colors flex items-center justify-center ${
                    viewMode === "week"
                      ? "bg-baylor-green text-white shadow"
                      : "text-gray-600 hover:bg-gray-200"
                  }`}
                >
                  <Calendar className="mr-1" size={14} />
                  Week
                </button>
                <button
                  aria-pressed={viewMode === "calendar"}
                  onClick={() => setViewMode("calendar")}
                  className={`px-2 py-2 text-sm font-medium rounded-md transition-colors flex items-center justify-center ${
                    viewMode === "calendar"
                      ? "bg-baylor-green text-white shadow"
                      : "text-gray-600 hover:bg-gray-200"
                  }`}
                >
                  <CalendarDays className="mr-1" size={14} />
                  Calendar
                </button>
              </div>
            </div>
          </div>

          {/* Row 3: Only-in-use, Density, Sort, Week View Mode
              (wraps instead of squeezing, so controls never overlap) */}
          <div className="flex flex-wrap items-end gap-x-8 gap-y-4">
            {/* Only In Use Toggle */}
            {!calendarMode && <div
              className="flex min-h-11 items-center gap-3"
              data-tutorial="only-in-use-toggle"
            >
              <span
                id="only-rooms-in-use-label"
                className="text-sm font-medium text-gray-700"
              >
                Only rooms in use
              </span>
              <button
                type="button"
                onClick={() => setShowOnlyInUse((v) => !v)}
                className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${showOnlyInUse ? "bg-baylor-green" : "bg-gray-300"}`}
                aria-pressed={showOnlyInUse}
                aria-labelledby="only-rooms-in-use-label"
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white transition-transform ${showOnlyInUse ? "translate-x-5" : "translate-x-1"}`}
                />
              </button>
            </div>}

            {/* Density Toggle */}
            <div
              className="flex min-h-11 items-center gap-2"
              data-tutorial="density-toggle"
            >
              <span className="text-sm font-medium text-gray-700">
                Density
              </span>
              <div className="flex items-center gap-1 bg-gray-100 p-1 rounded-lg">
                <button
                  aria-pressed={density === "comfortable"}
                  onClick={() => setDensity("comfortable")}
                  className={`px-3 py-1.5 text-sm rounded-md ${density === "comfortable" ? "bg-baylor-green text-white shadow" : "text-gray-600 hover:bg-gray-200"}`}
                >
                  Comfortable
                </button>
                <button
                  aria-pressed={density === "compact"}
                  onClick={() => setDensity("compact")}
                  className={`px-3 py-1.5 text-sm rounded-md ${density === "compact" ? "bg-baylor-green text-white shadow" : "text-gray-600 hover:bg-gray-200"}`}
                >
                  Compact
                </button>
              </div>
            </div>

            {/* Sort */}
            {!weeklyMode && <div className="w-64 max-w-full" data-tutorial="sort-by">
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Sort By
              </label>
              <SelectDropdown
                aria-label="Sort rooms"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                leadingIcon={<ArrowUpDown className="h-4 w-4 text-gray-400" />}
              >
                <option value="room">Room (A–Z)</option>
                <option value="sessions">Sessions (High → Low)</option>
                <option value="utilization">Utilization (High → Low)</option>
              </SelectDropdown>
            </div>}

            {/* Week View Mode (only show when in week view) */}
            {viewMode === "week" && (
              <div className="w-48 max-w-full">
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Week Pattern
                </label>
                <SelectDropdown
                  aria-label="Week pattern"
                  value={weekViewMode}
                  onChange={(e) => setWeekViewMode(e.target.value)}
                  leadingIcon={<Calendar className="h-4 w-4 text-gray-400" />}
                >
                  <option value="all">All Days</option>
                  <option value="mwf">MWF</option>
                  <option value="tr">TR</option>
                  <option value="mw">MW</option>
                  <option value="trf">TRF</option>
                </SelectDropdown>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Summary Stats (hide in week view) */}
      {!weeklyMode && (
        <div
          className="grid grid-cols-1 md:grid-cols-4 gap-4"
          data-tutorial="stats-cards"
        >
          <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-4">
            <div className="text-sm text-gray-600">Rooms Shown</div>
            <div className="text-2xl font-bold text-baylor-green">
              {visibleStats.count}
            </div>
            <div className="text-xs text-gray-500">
              of {uniqueRooms.length} total
            </div>
          </div>
          <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-4">
            <div className="text-sm text-gray-600">Total Sessions</div>
            <div className="text-2xl font-bold text-baylor-green">
              {visibleStats.sessions}
            </div>
            <div className="text-xs text-gray-500">
              on {selectedDate.toLocaleDateString("en-US", { weekday: "long" })}
            </div>
          </div>
          <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-4">
            <div className="text-sm text-gray-600">Total Hours</div>
            <div className="text-2xl font-bold text-baylor-green">
              {visibleStats.hours.toFixed(1)}h
            </div>
            <div className="text-xs text-gray-500">class time</div>
          </div>
          <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-4">
            <div className="text-sm text-gray-600">Avg Utilization</div>
            <div className="text-2xl font-bold text-baylor-green">
              {visibleStats.count > 0
                ? visibleStats.avgUtilization.toFixed(0)
                : 0}
              %
            </div>
            <div className="text-xs text-gray-500">of 9-hour day</div>
          </div>
        </div>
      )}

      {/* Schedule Display */}
      <div data-tutorial="schedule-display">
        {!weeklyMode && (
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-serif font-semibold text-baylor-green">
              {selectedDate.toLocaleDateString("en-US", {
                weekday: "long",
                month: "short",
                day: "numeric",
              })}{" "}
              Schedule
            </h2>
          </div>
        )}

        {viewMode === "calendar" ? (
          <RoomCalendarView
            selectedRoom={selectedRoom}
            roomSchedule={weeklyRoomSchedules[selectedRoom] || {}}
            now={now}
            days={daysToShow}
            density={density}
            onShowContactCard={handleShowContactCard}
            onExport={handleExportWeekView}
            onPrint={handlePrintWeekView}
          />
        ) : (weeklyMode ? Object.keys(weeklyRoomSchedules).length : visibleRooms.length) > 0 ? (
          viewMode === "timeline" ? (
            <TimelineView />
          ) : viewMode === "list" ? (
            <ListView />
          ) : viewMode === "week" ? (
            <WeekView
              weeklyRoomSchedules={weeklyRoomSchedules}
              daysToShow={daysToShow}
              now={now}
              weekViewMode={weekViewMode}
              density={density}
              onShowContactCard={handleShowContactCard}
              onExport={handleExportWeekView}
              onPrint={handlePrintWeekView}
            />
          ) : (
            <TimelineView />
          )
        ) : (
          <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-12 text-center">
            <MapPin className="w-16 h-16 text-gray-400 mx-auto mb-4" />
            <h3 className="text-lg font-semibold text-gray-900 mb-2">
              No Rooms Found
            </h3>
            <p className="text-gray-600">
              No room data available for the selected day.
            </p>
          </div>
        )}
      </div>

      {/* Faculty Contact Card Modal */}
      {selectedFacultyForCard && (
        <FacultyContactCard
          person={selectedFacultyForCard}
          onClose={() => setSelectedFacultyForCard(null)}
        />
      )}

      {/* Course Detail Modal */}
      {selectedCourseForModal && (
        <CourseDetailModal
          item={selectedCourseForModal.item}
          pattern={selectedCourseForModal.pattern}
          room={selectedCourseForModal.room}
          building={selectedCourseForModal.building}
          onClose={closeCourseCard}
          onShowContactCard={handleShowContactCard}
        />
      )}
    </div>
  );
};

export default RoomSchedules;
