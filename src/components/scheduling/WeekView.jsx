import { useMemo, useState } from 'react';
import { MapPin, Download, Printer } from 'lucide-react';
import CourseDetailModal from './CourseDetailModal';
import { parseTime, formatMinutesToLabel, formatTimeRange } from '../../utils/timeUtils';
import { getBuildingDisplay, splitMultiRoom } from '../../utils/locationService';
import { useAppConfig } from '../../contexts/AppConfigContext';
import { groupRoomPatterns, roomGridStart, meetingPattern, layoutRoomEvents } from "./roomSchedule";
import { dayCodeForDate } from "../../utils/scheduleMeetings";
import ScheduledInstructors from "./ScheduledInstructors";

const WeekView = ({
  weeklyRoomSchedules,
  daysToShow,
  now,
  weekViewMode,
  density,
  onShowContactCard,
  onExport,
  onPrint
}) => {
  const { buildingConfigVersion } = useAppConfig();
  const [selectedCourse, setSelectedCourse] = useState(null);

  const allVisibleSessions = useMemo(() => {
    const sessions = [];
    Object.values(weeklyRoomSchedules).forEach(daysObj => {
      Object.values(daysObj || {}).forEach(dayArr => {
        (dayArr || []).forEach(item => sessions.push(item));
      });
    });
    return sessions;
  }, [weeklyRoomSchedules]);

  const dayStartMinutes = roomGridStart(allVisibleSessions);
  const latestEndMinutes = useMemo(() => {
    let maxEnd = 18 * 60; // default to 6:00 PM if nothing scheduled
    allVisibleSessions.forEach(item => {
      const end = parseTime(item['End Time']);
      if (end != null && end > maxEnd) maxEnd = end;
    });
    // Round up to next 15-minute mark for clean grid
    const remainder = maxEnd % 15;
    return remainder === 0 ? maxEnd : maxEnd + (15 - remainder);
  }, [allVisibleSessions]);

  const pixelsPerMinute = useMemo(() => (density === 'compact' ? 0.75 : 1), [density]);
  const hourTicks = useMemo(() => {
    const labels = [];
    for (let t = dayStartMinutes; t <= latestEndMinutes; t += 60) {
      labels.push(t);
    }
    return labels;
  }, [latestEndMinutes, dayStartMinutes]);
  const totalMinutes = Math.max(0, latestEndMinutes - dayStartMinutes);

  // Open/close handlers for course detail card
  const openCourseCard = (item) => {
    if (!item) return;
    const pattern = item.__pattern || meetingPattern(item);
    const room = item.__room || splitMultiRoom(item.Room || '')[0] || '';
    const building = getBuildingDisplay(room);
    setSelectedCourse({ item, pattern, room, building });
  };

  const closeCourseCard = () => setSelectedCourse(null);

  const currentDay = dayCodeForDate(now);
  const currentTime = now.getHours() * 60 + now.getMinutes();

  // Calculate cell position and size for a schedule item (consistent scale)
  const getScheduleItemStyle = (startTime, endTime) => {
    const start = parseTime(startTime);
    const end = parseTime(endTime);
    if (start === null || end === null || end <= start) return null;
    if (end <= dayStartMinutes || start >= latestEndMinutes) return null;

    const safeStart = Math.max(start, dayStartMinutes);
    const topPx = (safeStart - dayStartMinutes) * pixelsPerMinute;
    const heightPx = Math.max(6, (Math.min(end, latestEndMinutes) - safeStart) * pixelsPerMinute);

    return {
      position: 'absolute',
      top: `${topPx}px`,
      height: `${heightPx}px`,
      left: '2px',
      right: '2px',
      zIndex: 10
    };
  };

  // Group rooms by building
  const roomsByBuilding = useMemo(() => {
    const groups = {};
    Object.keys(weeklyRoomSchedules).forEach(room => {
      const building = getBuildingDisplay(room);
      if (!groups[building]) groups[building] = [];
      groups[building].push(room);
    });
    // Sort rooms within each building
    for (const building in groups) {
      groups[building].sort();
    }
    return groups;
  }, [weeklyRoomSchedules, buildingConfigVersion]);

  const buildingPatternSchedules = useMemo(() => {
    const groups = {};
    for (const item of groupRoomPatterns(weeklyRoomSchedules)) {
      const room = item.__room;
      const building = getBuildingDisplay(room);
      const pattern = item.__pattern;
      const bucket = /^[MWF]+$/.test(pattern) ? "MWF" : /^[TR]+$/.test(pattern) ? "TR" : pattern;
      groups[building] ??= {};
      groups[building][bucket] ??= {};
      groups[building][bucket][room] ??= [];
      groups[building][bucket][room].push(item);
    }
    return groups;
  }, [weeklyRoomSchedules, buildingConfigVersion]);

  return (
    <div className="space-y-6">
      {/* Week View Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <div>
          <h2 className="text-lg font-serif font-semibold text-baylor-green">
            Weekly Schedule View
          </h2>
          <p className="text-sm text-gray-600">
            {weekViewMode === 'all' ? 'All Days' :
              weekViewMode === 'mwf' ? 'Monday, Wednesday, Friday' :
                weekViewMode === 'tr' ? 'Tuesday, Thursday' :
                  weekViewMode === 'mw' ? 'Monday, Wednesday' :
                    'Tuesday, Thursday, Friday'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={onExport}
            className="inline-flex items-center px-3 py-2 text-sm font-medium text-baylor-green bg-white border border-baylor-green rounded-lg hover:bg-baylor-green hover:text-white transition-colors"
            title="Export to CSV"
          >
            <Download className="w-4 h-4 mr-2" />
            Export CSV
          </button>

          <button
            onClick={onPrint}
            className="inline-flex items-center px-3 py-2 text-sm font-medium text-baylor-green bg-white border border-baylor-green rounded-lg hover:bg-baylor-green hover:text-white transition-colors"
            title="Print-friendly view"
          >
            <Printer className="w-4 h-4 mr-2" />
            Print
          </button>
        </div>
      </div>

      {/* Summary Statistics */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 no-print">
        <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-4">
          <div className="text-sm text-gray-600">Total Rooms</div>
          <div className="text-2xl font-bold text-baylor-green">
            {Object.keys(weeklyRoomSchedules).length}
          </div>
        </div>
        <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-4">
          <div className="text-sm text-gray-600">Total Sessions</div>
          <div className="text-2xl font-bold text-baylor-green">
            {Object.values(weeklyRoomSchedules).reduce((total, room) =>
              total + Object.values(room).reduce((dayTotal, day) => dayTotal + day.length, 0), 0
            )}
          </div>
        </div>
        <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-4">
          <div className="text-sm text-gray-600">Days Shown</div>
          <div className="text-2xl font-bold text-baylor-green">
            {daysToShow.length}
          </div>
        </div>
        <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-4">
          <div className="text-sm text-gray-600">Time Range</div>
          <div className="text-2xl font-bold text-baylor-green">
            {formatTimeRange(dayStartMinutes, latestEndMinutes)}
          </div>
        </div>
      </div>

      {allVisibleSessions.length === 0 && <p className="text-gray-600">No classes match these days and rooms.</p>}
      {/* Room schedules by building and meeting pattern */}
      {Object.entries(roomsByBuilding).map(([building, rooms]) => (
        <div key={building} className="space-y-6 week-view-section">
          {Object.keys(buildingPatternSchedules[building] || {}).map((bucket) => (
            <div key={`${building}-${bucket}`} className="space-y-4">
              <h3 className="text-lg font-semibold text-baylor-green flex items-center">
                <MapPin className="mr-2 text-baylor-gold" size={20} />
                {building} <span className="ml-2 text-gray-500 font-normal">({daysToShow.filter((day) => bucket.includes(day)).join("")})</span>
              </h3>

              <div className="flex bg-white rounded-lg border border-gray-200">
                {/* Time Axis */}
                <div className="w-20 flex-shrink-0">
                  <div className="h-12 p-3 font-serif font-semibold text-baylor-green border-r border-gray-200 border-b-2 border-baylor-green bg-gray-50 flex items-end">Time</div>
                  <div className="relative" style={{ height: `${totalMinutes * pixelsPerMinute}px` }}>
                    {hourTicks.map((tick) => (
                      <div key={`time-${tick}`} className="absolute w-full" style={{ top: `${(tick - dayStartMinutes) * pixelsPerMinute}px`, height: `${60 * pixelsPerMinute}px` }}>
                        <div className="relative top-[-0.75em] text-center">
                          <span className="text-xs font-medium text-gray-500 bg-white px-1">
                            {formatMinutesToLabel(tick)}
                          </span>
                        </div>
                        <div className="border-b border-gray-100 h-full"></div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Schedule Grid (Rooms only across the top; classes plotted once with meeting pattern) */}
                <div className="flex-grow overflow-x-auto">
                  <div style={{ minWidth: Math.max(640, rooms.length * 140) }}>
                    {/* Room Header */}
                    <div className="sticky top-0 bg-white z-10">
                      <div className="flex border-b-2 border-baylor-green bg-gray-50">
                        {rooms.map(room => (
                          <div key={`${bucket}-hdr-${room}`} className="h-12 flex-1 p-3 truncate text-center font-serif font-semibold text-baylor-green border-r border-gray-200 last:border-r-0">
                            {room.replace(building, '').trim()}
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Schedule Body */}
                    <div className="flex relative" style={{ height: `${totalMinutes * pixelsPerMinute}px` }}>
                      {rooms.map((room) => (
                        <div key={`${bucket}-body-${room}`} className="flex-1 relative border-r last:border-r-0">
                          {layoutRoomEvents(buildingPatternSchedules?.[building]?.[bucket]?.[room] || []).map((ev, index) => {
                            const { item, lane, lanes } = ev;
                            const baseStyle = getScheduleItemStyle(item['Start Time'], item['End Time']);
                            if (!baseStyle) return null;

                            // Side-by-side width/offset within a collision cluster
                            const gutter = 4; // px space between overlapping blocks
                            const widthPct = 100 / lanes;
                            const leftPct = widthPct * lane;

                            const style = {
                              ...baseStyle,
                              left: `calc(${leftPct}% + 2px)`,
                              width: `calc(${widthPct}% - ${gutter}px - 4px)`,
                              right: 'auto'
                            };

                            const pattern = item.__pattern || meetingPattern(item);
                            const isCurrent =
                              (pattern || '').includes(currentDay) &&
                              currentTime >= parseTime(item['Start Time']) &&
                              currentTime < parseTime(item['End Time']);

                            return (
                              <div
                                key={`${building}-${bucket}-${room}-${index}`}
                                style={style}
                                className={`px-2 py-1 overflow-hidden text-left text-white text-xs rounded-md shadow-sm transition-all cursor-pointer group ${isCurrent
                                    ? 'bg-baylor-gold text-baylor-green ring-2 ring-baylor-gold/40'
                                    : 'bg-baylor-green hover:bg-baylor-gold hover:text-baylor-green'
                                  }`}
                                title={`${item.Course} • ${item['Start Time']} – ${item['End Time']} • ${pattern}`}
                              >
                                <button type="button" className="absolute inset-0"
                                  aria-label={`View ${item.Course} in ${room}, ${pattern} ${item['Start Time']} – ${item['End Time']}`}
                                  onClick={() => openCourseCard(item)}
                                />
                                <div className="font-bold truncate">{item.Course}</div>
                                <div className="truncate">
                                  <ScheduledInstructors item={item} onShowContactCard={onShowContactCard} />
                                </div>
                                <div className="text-[0.7rem] opacity-80">
                                  {item['Start Time']} – {item['End Time']}
                                </div>
                                {pattern && (
                                  <div className="text-[0.7rem] opacity-80 font-medium">
                                    {pattern}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      ))}
      {/* Course Detail Modal */}
      {selectedCourse && (
        <CourseDetailModal
          item={selectedCourse.item}
          pattern={selectedCourse.pattern}
          room={selectedCourse.room}
          building={selectedCourse.building}
          onClose={closeCourseCard}
          onShowContactCard={(...args) => { closeCourseCard(); onShowContactCard(...args); }}
        />
      )}
    </div>
  );
};

export default WeekView;
