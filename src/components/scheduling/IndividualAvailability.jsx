import { useState, useRef, useEffect } from "react";
import { User, Calendar, Clock, Search, ChevronsUpDown } from "lucide-react";
import FacultyContactCard from "../FacultyContactCard";
import { formatTimeRange, formatDuration } from "../../utils/timeUtils";
import { useSchedules } from "../../contexts/ScheduleContext";
import { availableSlots } from "./facultySchedule";

const IndividualAvailability = ({
  week, dayNames, individual: selectedIndividual, selectIndividual,
}) => {
  const { selectedSemester } = useSchedules();
  const { byId, label, instructors, sessions } = week;
  const [selectedFacultyForCard, setSelectedFacultyForCard] = useState(null);
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const search = useRef(null);
  useEffect(() => {
    if (!isDropdownOpen) return;
    const close = (event) => {
      if (!search.current?.contains(event.target)) setIsDropdownOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [isDropdownOpen]);

  const filteredInstructors = instructors.filter((id) =>
    label(id).toLowerCase().includes(searchTerm.toLowerCase()),
  );
  const availability = Object.fromEntries(week.days.map((day) => {
    const busyPeriods = sessions.get(selectedIndividual)?.[day] || [];
    return [day, { busyPeriods, availableSlots: availableSlots(busyPeriods) }];
  }));

  const dropdown = (
    <div className="relative" ref={search} onKeyDown={(e) => {
      if (e.key === "Escape") setIsDropdownOpen(false);
    }}>
      <button
        type="button"
        data-tutorial="availability-search"
        aria-expanded={isDropdownOpen}
        onClick={() => setIsDropdownOpen(!isDropdownOpen)}
        className="app-dropdown-trigger"
      >
        <span className="block truncate text-left">
          {label(selectedIndividual) || "Choose a faculty member…"}
        </span>
        <ChevronsUpDown
          className={`w-5 h-5 text-baylor-green transition-transform ${isDropdownOpen ? "transform rotate-180" : ""}`}
        />
      </button>

      {isDropdownOpen && (
        <div className="app-dropdown-menu absolute mt-1 w-full max-h-60">
          {/* Search input */}
          <div className="p-2 border-b border-gray-200">
            <div className="relative">
              <Search
                className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400"
                size={16}
              />
              <input
                type="text"
                aria-label="Search faculty" placeholder="Search faculty…"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                autoFocus
                className="app-dropdown-search pl-9"
                onClick={(e) => e.stopPropagation()}
              />
            </div>
          </div>

          {/* Options */}
          <div className="max-h-48 overflow-auto">
            {filteredInstructors.length > 0 ? (
              filteredInstructors.map((instructor) => (
                <button
                  key={instructor}
                  onClick={() => {
                    selectIndividual(instructor);
                    setIsDropdownOpen(false);
                    setSearchTerm("");
                  }}
                  className={`app-dropdown-option ${
                    instructor === selectedIndividual
                      ? "app-dropdown-option-selected"
                      : ""
                  }`}
                >
                  {label(instructor)}
                </button>
              ))
            ) : (
              <div className="app-dropdown-empty">
                No faculty found
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );

  const DaySchedule = ({ dayName, dayData }) => (
    <div className="bg-white border border-gray-200 rounded-lg shadow-sm overflow-hidden">
      {/* Day Header */}
      <div className="bg-baylor-green/5 px-6 py-4 border-b border-gray-200">
        <h4 className="font-serif font-semibold text-baylor-green text-lg flex items-center">
          <Calendar className="mr-2 text-baylor-gold" size={18} />
          {dayName}
        </h4>
      </div>

      <div className="p-6">
        <div className="grid md:grid-cols-2 gap-6">
          {/* Classes & Commitments */}
          <div>
            <h5 className="text-sm font-semibold text-baylor-green mb-3 border-b border-baylor-gold/30 pb-2 flex items-center">
              <Clock className="mr-2" size={16} />
              Classes & Commitments
            </h5>
            {dayData.busyPeriods.length > 0 ? (
              <div className="space-y-3">
                {dayData.busyPeriods.map((period, index) => (
                  <div
                    key={index}
                    className="bg-baylor-gold/5 border border-baylor-gold/30 rounded-lg p-4 hover:bg-baylor-gold/10 transition-colors"
                  >
                    <div className="flex items-center justify-between mb-2">
                      <div className="font-semibold text-baylor-green">
                        {formatTimeRange(period.start, period.end)}
                      </div>
                      <div className="text-xs text-gray-500 bg-white rounded px-2 py-1">
                        {formatDuration(period.end - period.start)}
                      </div>
                    </div>
                    <div className="text-sm font-medium text-baylor-green/90 mb-1">
                      {period.course} - {period.title}
                    </div>
                    <div className="text-xs text-gray-600 flex items-center">
                      <span className="font-medium">Room:</span>
                      <span className="ml-1">{period.room}</span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-8 text-gray-500 bg-gray-50 rounded-lg">
                <Calendar className="w-8 h-8 mx-auto mb-2 text-gray-400" />
                <p className="text-sm">No scheduled classes</p>
              </div>
            )}
          </div>

          {/* Available Time Slots */}
          <div>
            <h5 className="text-sm font-semibold text-baylor-green mb-3 border-b border-baylor-gold/30 pb-2 flex items-center">
              <Clock className="mr-2" size={16} />
              Available Time Slots
            </h5>
            {dayData.availableSlots.length > 0 ? (
              <div className="space-y-3">
                {dayData.availableSlots.map((slot, index) => (
                  <div
                    key={index}
                    className="bg-baylor-green/5 border border-baylor-green/20 rounded-lg p-4 hover:bg-baylor-green/10 transition-colors"
                  >
                    <div className="flex items-center justify-between mb-2">
                      <div className="font-semibold text-baylor-green">
                        {formatTimeRange(slot.start, slot.end)}
                      </div>
                      <div className="text-xs text-gray-500 bg-white rounded px-2 py-1">
                        {formatDuration(slot.duration)}
                      </div>
                    </div>

                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-8 text-gray-500 bg-gray-50 rounded-lg">
                <Clock className="w-8 h-8 mx-auto mb-2 text-gray-400" />
                <p className="text-sm">No openings of 30 minutes or more</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-5 space-y-3">
        <div className="max-w-md">{dropdown}</div>
        <p className="text-sm text-gray-600">Openings of at least 30 minutes between 8 a.m. and 5 p.m. are based on class times only.</p>
      </div>

      {/* Schedule Display */}
      {selectedIndividual && (
        <div className="space-y-6">
          {/* Faculty Info Header */}
          <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 break-words">
                <h3 className="text-xl font-serif font-semibold text-baylor-green">{label(selectedIndividual)}</h3>
                <p className="text-gray-600">{selectedSemester}</p>
              </div>
              {byId.has(selectedIndividual) && (
                <button
                  onClick={() => setSelectedFacultyForCard(byId.get(selectedIndividual))}
                  className="px-4 py-2 bg-baylor-green/10 text-baylor-green rounded-lg hover:bg-baylor-green/20 font-medium text-sm flex items-center"
                >
                  <User className="mr-2" size={16} />
                  View Contact Info
                </button>
              )}
            </div>
          </div>

          {/* Weekly Schedule */}
          <div className="space-y-4">
            {Object.entries(dayNames).map(([dayCode, dayName]) => {
              const dayData = availability[dayCode];
              return (
                <DaySchedule
                  key={dayCode}
                  dayName={dayName}
                  dayData={dayData}
                />
              );
            })}
          </div>

          {/* Weekly Summary */}
          <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-6">
            <h3 className="text-lg font-serif font-semibold text-baylor-green mb-4 border-b border-baylor-gold/30 pb-2">
              Weekly Summary
            </h3>

            <div className="grid md:grid-cols-3 gap-6">
              {(() => {
                const totalBusyPeriods = Object.values(availability).reduce(
                  (sum, day) => sum + day.busyPeriods.length,
                  0,
                );
                const totalAvailableSlots = Object.values(availability).reduce(
                  (sum, day) => sum + day.availableSlots.length,
                  0,
                );
                const totalTeachingHours = Object.values(availability).reduce(
                  (sum, day) => {
                    return (
                      sum +
                      day.busyPeriods.reduce(
                        (daySum, period) =>
                          daySum + (period.end - period.start) / 60,
                        0,
                      )
                    );
                  },
                  0,
                );

                return (
                  <>
                    <div className="text-center p-4 bg-baylor-green/5 rounded-lg">
                      <div className="text-2xl font-bold text-baylor-green">
                        {totalBusyPeriods}
                      </div>
                      <div className="text-sm text-gray-600">
                        Weekly Classes
                      </div>
                    </div>
                    <div className="text-center p-4 bg-baylor-gold/10 rounded-lg">
                      <div className="text-2xl font-bold text-baylor-green">
                        {totalTeachingHours.toFixed(1)}h
                      </div>
                      <div className="text-sm text-gray-600">
                        Teaching Hours
                      </div>
                    </div>
                    <div className="text-center p-4 bg-green-50 rounded-lg">
                      <div className="text-2xl font-bold text-baylor-green">
                        {totalAvailableSlots}
                      </div>
                      <div className="text-sm text-gray-600">
                        Available Slots
                      </div>
                    </div>
                  </>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {/* Empty State */}
      {!selectedIndividual && (
        <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-12 text-center">
          <User className="w-16 h-16 text-gray-400 mx-auto mb-4" />
          <h3 className="text-lg font-semibold text-gray-900 mb-2">
            Select a Faculty Member
          </h3>
          <p className="text-gray-600">
            Choose a faculty member from the dropdown above to view their
            detailed schedule and availability.
          </p>
        </div>
      )}

      {/* Faculty Contact Card Modal */}
      {selectedFacultyForCard && (
        <FacultyContactCard
          person={selectedFacultyForCard}
          onClose={() => setSelectedFacultyForCard(null)}
        />
      )}
    </div>
  );
};

export default IndividualAvailability;
