import { useMemo, useState } from 'react';
import { MapPin, Download, Printer, Clock, Calendar } from 'lucide-react';
import CourseDetailModal from './CourseDetailModal';
import { parseTime, formatMinutesToLabel } from '../../utils/timeUtils';
import { getBuildingDisplay } from '../../utils/locationService';
import { buildCourseSectionKey } from '../../utils/courseUtils';
import { roomGridStart, meetingPattern, layoutRoomEvents } from "./roomSchedule";
import { DAY_NAMES as dayNames, dayCodeForDate } from "../../utils/scheduleMeetings";
import { instructorNames } from "../../utils/facultyFinderUtils";
import ScheduledInstructors from "./ScheduledInstructors";

const RoomCalendarView = ({
    roomSchedule,
    days: dayOrder,
    now,
    selectedRoom,
    density = 'comfortable',
    onShowContactCard,
    onExport,
    onPrint
}) => {
    const [selectedCourse, setSelectedCourse] = useState(null);
    const nowMinutes = now.getHours() * 60 + now.getMinutes();
    const currentDayCode = dayCodeForDate(now);
    // Get all sessions for calculating time range
    const allSessions = useMemo(() => {
        return Object.values(roomSchedule).flat();
    }, [roomSchedule]);

    // Calculate latest end time
    const dayStartMinutes = roomGridStart(allSessions);
    const latestEndMinutes = useMemo(() => {
        let maxEnd = 18 * 60; // default 6:00 PM
        allSessions.forEach(item => {
            const end = parseTime(item['End Time']);
            if (end != null && end > maxEnd) maxEnd = end;
        });
        const remainder = maxEnd % 15;
        return remainder === 0 ? maxEnd : maxEnd + (15 - remainder);
    }, [allSessions]);

    const pixelsPerMinute = density === 'compact' ? 0.9 : 1.2;
    const totalMinutes = Math.max(0, latestEndMinutes - dayStartMinutes);

    const hourTicks = useMemo(() => {
        const labels = [];
        for (let t = dayStartMinutes; t <= latestEndMinutes; t += 60) {
            labels.push(t);
        }
        return labels;
    }, [latestEndMinutes, dayStartMinutes]);

    // Open/close handlers for course detail card
    const openCourseCard = (item) => {
        if (!item) return;
        const pattern = meetingPattern(item);
        const room = selectedRoom;
        const building = getBuildingDisplay(room);
        setSelectedCourse({ item, pattern, room, building });
    };

    const closeCourseCard = () => setSelectedCourse(null);

    // Calculate position style for a schedule item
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
            left: '4px',
            right: '4px',
            zIndex: 10
        };
    };

    // Calculate statistics
    const stats = useMemo(() => {
        const totalSessions = allSessions.length;
        const totalHours = allSessions.reduce((sum, item) => {
            const start = parseTime(item['Start Time']);
            const end = parseTime(item['End Time']);
            if (start !== null && end !== null) {
                return sum + (end - start) / 60;
            }
            return sum;
        }, 0);
        const uniqueInstructors = new Set(allSessions.flatMap(instructorNames)).size;
        const courseKeys = new Set();
        allSessions.forEach((session) => {
            const key = buildCourseSectionKey(session);
            if (!key) return;
            courseKeys.add(key);
        });
        const uniqueCourses = courseKeys.size;

        return { totalSessions, totalHours, uniqueInstructors, uniqueCourses };
    }, [allSessions]);

    if (!selectedRoom) {
        return (
            <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-12 text-center">
                <Calendar className="w-16 h-16 text-gray-400 mx-auto mb-4" />
                <h3 className="text-lg font-semibold text-gray-900 mb-2">Select a Room</h3>
                <p className="text-gray-600">
                    Please select a room from the dropdown above to view its weekly calendar.
                </p>
            </div>
        );
    }

    return (
        <div className="space-y-6">
            {/* Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 no-print">
                <div>
                    <h2 className="text-lg font-serif font-semibold text-baylor-green flex items-center">
                        <MapPin className="mr-2 text-baylor-gold" size={20} />
                        {selectedRoom} — Weekly Calendar
                    </h2>
                    <p className="text-sm text-gray-600">
                        Full week view (Monday – {dayNames[dayOrder.at(-1)]})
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

            {/* Statistics */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 no-print">
                <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-4">
                    <div className="text-sm text-gray-600">Total Sessions</div>
                    <div className="text-2xl font-bold text-baylor-green">{stats.totalSessions}</div>
                </div>
                <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-4">
                    <div className="text-sm text-gray-600">Total Hours</div>
                    <div className="text-2xl font-bold text-baylor-green">{stats.totalHours.toFixed(1)}h</div>
                </div>
                <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-4">
                    <div className="text-sm text-gray-600">Unique Courses</div>
                    <div className="text-2xl font-bold text-baylor-green">{stats.uniqueCourses}</div>
                </div>
                <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-4">
                    <div className="text-sm text-gray-600">Instructors</div>
                    <div className="text-2xl font-bold text-baylor-green">{stats.uniqueInstructors}</div>
                </div>
            </div>

            {/* Calendar Grid */}
            <div className="bg-white rounded-lg border border-gray-200 overflow-x-auto">
                <div className="flex" style={{ minWidth: 80 + dayOrder.length * 136 }}>
                    {/* Time Axis */}
                    <div className="w-20 flex-shrink-0 border-r border-gray-200">
                        <div className="h-12 p-2 font-serif font-semibold text-baylor-green border-b-2 border-baylor-green bg-gray-50 flex items-center justify-center">
                            <Clock size={16} className="mr-1" /> Time
                        </div>
                        <div className="relative" style={{ height: `${totalMinutes * pixelsPerMinute}px` }}>
                            {hourTicks.map((tick) => (
                                <div
                                    key={`time-${tick}`}
                                    className="absolute w-full border-t border-gray-100"
                                    style={{ top: `${(tick - dayStartMinutes) * pixelsPerMinute}px` }}
                                >
                                    <span className="absolute -top-2.5 left-1 text-xs font-medium text-gray-500 bg-white px-1">
                                        {formatMinutesToLabel(tick)}
                                    </span>
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* Day Columns */}
                    <div className="flex-grow flex min-w-0">
                        {dayOrder.map((dayCode) => (
                            <div key={dayCode} className="flex-1 min-w-[120px] border-r border-gray-200 last:border-r-0">
                                {/* Day Header */}
                                <div className={`h-12 p-2 text-center font-serif font-semibold border-b-2 ${currentDayCode === dayCode
                                    ? 'bg-baylor-gold/20 text-baylor-green border-baylor-gold'
                                    : 'bg-gray-50 text-baylor-green border-baylor-green'
                                    }`}>
                                    {dayNames[dayCode]}
                                </div>

                                {/* Day Body */}
                                <div className="relative" style={{ height: `${totalMinutes * pixelsPerMinute}px` }}>
                                    {/* Hour grid lines */}
                                    {hourTicks.map((tick) => (
                                        <div
                                            key={`grid-${dayCode}-${tick}`}
                                            className="absolute w-full border-t border-gray-100"
                                            style={{ top: `${(tick - dayStartMinutes) * pixelsPerMinute}px` }}
                                        />
                                    ))}

                                    {/* Current time indicator */}
                                    {currentDayCode === dayCode && nowMinutes >= dayStartMinutes && nowMinutes <= latestEndMinutes && (
                                        <div
                                            className="absolute left-0 right-0 border-t-2 border-red-500 z-20"
                                            style={{ top: `${(nowMinutes - dayStartMinutes) * pixelsPerMinute}px` }}
                                        >
                                            <div className="absolute -left-1 -top-1.5 w-3 h-3 bg-red-500 rounded-full" />
                                        </div>
                                    )}

                                    {/* Scheduled Items */}
                                    {layoutRoomEvents(roomSchedule[dayCode] || []).map((ev, index) => {
                                        const { item, lane, lanes } = ev;
                                        const baseStyle = getScheduleItemStyle(item['Start Time'], item['End Time']);
                                        if (!baseStyle) return null;

                                        const gutter = 4;
                                        const widthPct = 100 / lanes;
                                        const leftPct = widthPct * lane;

                                        const style = {
                                            ...baseStyle,
                                            left: `calc(${leftPct}% + 4px)`,
                                            width: `calc(${widthPct}% - ${gutter}px - 8px)`,
                                            right: 'auto'
                                        };

                                        const pattern = meetingPattern(item);
                                        const isCurrent =
                                            currentDayCode === dayCode &&
                                            nowMinutes >= parseTime(item['Start Time']) &&
                                            nowMinutes < parseTime(item['End Time']);

                                        return (
                                            <div
                                                key={`${dayCode}-${index}`}
                                                style={style}
                                                className={`px-2 py-1 overflow-hidden text-left text-white text-xs rounded-md shadow-sm transition-all cursor-pointer ${isCurrent
                                                    ? 'bg-baylor-gold text-baylor-green ring-2 ring-baylor-gold/40'
                                                    : 'bg-baylor-green hover:bg-baylor-gold hover:text-baylor-green'
                                                    }`}
                                                title={`${item.Course} • ${item['Start Time']} – ${item['End Time']} • ${instructorNames(item).join(' / ') || item.Instructor || ''}`}
                                            >
                                                <button type="button" className="absolute inset-0"
                                                  aria-label={`View ${item.Course} on ${dayNames[dayCode]}, ${item['Start Time']} – ${item['End Time']}`}
                                                  onClick={() => openCourseCard(item)}
                                                />
                                                <div className="font-bold truncate">{item.Course}</div>
                                                <div className="truncate">
                                                    <ScheduledInstructors item={item} onShowContactCard={onShowContactCard} />
                                                </div>
                                                <div className="text-[0.65rem] opacity-80">
                                                    {item['Start Time']} – {item['End Time']}
                                                </div>
                                                {pattern && (
                                                    <div className="text-[0.65rem] opacity-80 font-medium">
                                                        {pattern}
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            </div>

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

export default RoomCalendarView;
