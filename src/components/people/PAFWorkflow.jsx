import { useMemo, useState, useEffect, useCallback } from "react";
import {
  Search,
  ChevronDown,
  ChevronRight,
  Copy,
  Check,
  Eye,
  EyeOff,
  Edit,
  Save,
  X,
  FileText,
  Users,
  AlertCircle,
} from "lucide-react";
import { doc, updateDoc } from "firebase/firestore";
import { usePeople } from "../../contexts/PeopleContext";
import { useData } from "../../contexts/DataContext";
import { useUI } from "../../contexts/UIContext";
import { db, COLLECTIONS } from "../../firebase";
import { logUpdate } from "../../utils/changeLogger";
import {
  PAF_DEFAULTS,
  buildIgnitePersonNumberUpdate,
  buildPAFCoursesByInstructorId,
  formatCourseForPAF,
  getIgnitePersonNumber,
  normalizeIgnitePersonNumber,
  copyToClipboard,
} from "../../utils/pafUtils";

const getBaylorId = (person) =>
  (person?.baylorId || person?.externalIds?.baylorId || "").toString().trim();

const PAFWorkflow = ({ embedded = false }) => {
  const { people: directoryData, peopleIndex, loadPeople } = usePeople();
  const { scheduleData, selectedSemester } = useData();
  const { showNotification } = useUI();

  const [searchText, setSearchText] = useState("");
  const [expandedIds, setExpandedIds] = useState(new Set());
  const [copiedField, setCopiedField] = useState(null);
  const [revealedIgniteIds, setRevealedIgniteIds] = useState(new Set());
  const [editingIgniteId, setEditingIgniteId] = useState(null);
  const [igniteIdDraft, setIgniteIdDraft] = useState("");
  const [igniteIdError, setIgniteIdError] = useState("");

  useEffect(() => {
    loadPeople();
  }, [loadPeople]);

  // Get adjuncts only
  const adjuncts = useMemo(() => {
    if (!Array.isArray(directoryData)) return [];
    return directoryData
      .filter((p) => p && p.isAdjunct === true && p.isActive !== false)
      .sort((a, b) => {
        const nameA = (a.lastName || "").toLowerCase();
        const nameB = (b.lastName || "").toLowerCase();
        return nameA.localeCompare(nameB);
      });
  }, [directoryData]);

  // Build a map of instructorId -> courses for current semester
  const { coursesByInstructorId, ambiguous } = useMemo(() => {
    const ambiguous = new Set();
    const coursesByInstructorId = buildPAFCoursesByInstructorId(scheduleData, directoryData, {
      resolvePersonId: peopleIndex?.resolvePersonId,
      onAmbiguousName: (course, name) => {
        const section = formatCourseForPAF(course)?.courseLine || course.crn || "Unknown section";
        ambiguous.add(section + " — " + name);
      },
    });
    return { coursesByInstructorId, ambiguous: [...ambiguous] };
  }, [scheduleData, directoryData, peopleIndex]);

  // Adjuncts with their courses for this semester
  const adjunctsWithCourses = useMemo(() => {
    return adjuncts.map((adjunct) => {
      const courses = coursesByInstructorId.get(adjunct.id) || [];
      return {
        ...adjunct,
        courses,
        courseCount: courses.length,
      };
    });
  }, [adjuncts, coursesByInstructorId]);

  // Filter by search text
  const filteredAdjuncts = useMemo(() => {
    const term = searchText.trim().toLowerCase();
    if (!term) return adjunctsWithCourses;

    return adjunctsWithCourses.filter((a) => {
      const name = `${a.firstName || ""} ${a.lastName || ""}`.toLowerCase();
      const email = (a.email || "").toLowerCase();
      const baylorId = getBaylorId(a).toLowerCase();
      return (
        name.includes(term) ||
        email.includes(term) ||
        baylorId.includes(term)
      );
    });
  }, [adjunctsWithCourses, searchText]);

  // Adjuncts with at least one course this semester
  const adjunctsWithCoursesThisTerm = useMemo(() => {
    return filteredAdjuncts.filter((a) => a.courseCount > 0);
  }, [filteredAdjuncts]);

  const toggleExpand = (id) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleCopy = useCallback(async (text, fieldKey) => {
    const success = await copyToClipboard(text);
    if (success) {
      setCopiedField(fieldKey);
      setTimeout(() => setCopiedField(null), 2000);
    } else {
      showNotification?.("error", "Copy failed", "Select the text and copy it manually.");
    }
  }, [showNotification]);

  const toggleIgniteReveal = (id) => {
    setRevealedIgniteIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const startEditIgniteId = (adjunct) => {
    setEditingIgniteId(adjunct.id);
    setIgniteIdDraft(getIgnitePersonNumber(adjunct));
    setIgniteIdError("");
  };

  const cancelEditIgniteId = () => {
    setEditingIgniteId(null);
    setIgniteIdDraft("");
    setIgniteIdError("");
  };

  const validateIgniteId = (value) => {
    const trimmed = value.trim();
    if (!trimmed) return ""; // Allow empty to clear
    if (!/^\d+$/.test(trimmed)) return "Ignite # must be numeric only";
    return "";
  };

  const saveIgniteId = async (adjunct) => {
    const validation = validateIgniteId(igniteIdDraft);
    if (validation) {
      setIgniteIdError(validation);
      return;
    }
    if (!adjunct?.id) {
      setIgniteIdError("Cannot save: missing person id");
      return;
    }

    const nextIgnitePersonNumber = normalizeIgnitePersonNumber(igniteIdDraft);
    const previousIgnitePersonNumber = getIgnitePersonNumber(adjunct);

    try {
      const updateData = buildIgnitePersonNumberUpdate(
        adjunct,
        nextIgnitePersonNumber,
      );
      await updateDoc(doc(db, COLLECTIONS.PEOPLE, adjunct.id), updateData);
      await logUpdate(
        `Person - ${adjunct.name || `${adjunct.firstName || ""} ${adjunct.lastName || ""}`.trim() || adjunct.id}`,
        COLLECTIONS.PEOPLE,
        adjunct.id,
        updateData,
        adjunct,
        "PAFWorkflow.jsx - saveIgniteId",
        { field: "ignitePersonNumber" }
      );
      await loadPeople({ force: true });
      setEditingIgniteId(null);
      setIgniteIdDraft("");
      setIgniteIdError("");
      if (nextIgnitePersonNumber !== previousIgnitePersonNumber) {
        setRevealedIgniteIds((prev) => {
          const next = new Set(prev);
          if (nextIgnitePersonNumber) {
            next.add(adjunct.id);
          } else {
            next.delete(adjunct.id);
          }
          return next;
        });
      }
      showNotification?.(
        "success",
        "Updated",
        `Ignite # updated for ${adjunct.firstName} ${adjunct.lastName}`
      );
    } catch (e) {
      setIgniteIdError(e?.message || "Failed to save");
      showNotification?.(
        "error",
        "Update Failed",
        "Ignite # was not saved. Please try again."
      );
    }
  };

  const CopyButton = ({ text, fieldKey, label }) => {
    const isCopied = copiedField === fieldKey;
    return (
      <button
        onClick={() => handleCopy(text, fieldKey)}
        className="p-1 text-gray-400 hover:text-baylor-green hover:bg-baylor-green/10 rounded transition-colors"
        title={`Copy ${label || "to clipboard"}`}
      >
        {isCopied ? (
          <Check size={14} className="text-green-600" />
        ) : (
          <Copy size={14} />
        )}
      </button>
    );
  };

  return (
    <div className="space-y-6">
      <div>
        {embedded ? (
          <h2 className="text-xl font-semibold text-gray-900">PAF Workflow</h2>
        ) : (
          <h1 className="text-2xl font-bold text-gray-900">PAF Workflow</h1>
        )}
        <p className="text-gray-600">
          Generate PAF data for adjunct faculty with copy-paste friendly output.
        </p>
      </div>

      <div className="university-card">
        <div className="university-card-header flex justify-between items-center">
          <div>
            <h2 className="university-card-title">Adjunct Faculty PAF Data</h2>
            <p className="text-sm text-gray-500 mt-1">
              {adjunctsWithCoursesThisTerm.length} adjunct
              {adjunctsWithCoursesThisTerm.length !== 1 ? "s" : ""} with courses
              this semester
            </p>
          </div>
          <div className="flex items-center gap-3">
            <span className="rounded-full bg-baylor-green/10 px-3 py-1.5 text-sm font-medium text-baylor-green">
              {selectedSemester}
            </span>
            <div className="p-3 bg-baylor-green/10 rounded-lg">
              <FileText className="h-6 w-6 text-baylor-green" />
            </div>
          </div>
        </div>

        <div className="university-card-content">
          <div className="mb-4">
            <div className="relative">
              <Search
                className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
                size={18}
              />
              <input
                type="text"
                aria-label="Search adjuncts by name, email, or Baylor ID"
                placeholder="Search by name, email, or Baylor ID…"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                className="w-full md:w-80 pl-10 p-2 border border-gray-300 rounded-lg focus:ring-baylor-green focus:border-baylor-green"
              />
            </div>
          </div>

          {ambiguous.length > 0 && (
            <div role="status" className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              <p>Multiple people share a name. Choose the instructor in Courses → Manage to include these assignments.</p>
              <ul className="list-disc pl-5">
                {ambiguous.map((entry) => <li key={entry}>{entry}</li>)}
              </ul>
            </div>
          )}
          {adjunctsWithCoursesThisTerm.length === 0 ? (
            <div className="text-center py-12">
              <Users className="mx-auto h-12 w-12 text-gray-400" />
              <h3 className="mt-2 text-sm font-medium text-gray-900">
                No adjuncts with courses
              </h3>
              <p className="mt-1 text-sm text-gray-500">
                {searchText.trim()
                  ? "No adjuncts with courses match this search."
                  : `No adjuncts have courses assigned for ${selectedSemester}.`}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {adjunctsWithCoursesThisTerm.map((adjunct) => {
                const isExpanded = expandedIds.has(adjunct.id);
                const isIgniteRevealed = revealedIgniteIds.has(adjunct.id);
                const isEditingIgnite = editingIgniteId === adjunct.id;
                const fullName = `${adjunct.lastName || ""}, ${adjunct.firstName || ""}`.trim();
                const ignitePersonNumber = getIgnitePersonNumber(adjunct);

                return (
                  <div
                    key={adjunct.id}
                    className="border border-gray-200 rounded-lg overflow-hidden"
                  >
                    {/* Header row */}
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      className="flex w-full items-center justify-between p-4 text-left bg-gray-50 hover:bg-gray-100 transition-colors"
                      onClick={() => toggleExpand(adjunct.id)}
                    >
                      <div className="flex items-center gap-3">
                        {isExpanded ? (
                          <ChevronDown size={18} className="text-gray-500" />
                        ) : (
                          <ChevronRight size={18} className="text-gray-500" />
                        )}
                        <div>
                          <div className="font-medium text-gray-900">
                            {fullName || "Unknown"}
                          </div>
                          <div className="text-sm text-gray-500">
                            {adjunct.courseCount} course
                            {adjunct.courseCount !== 1 ? "s" : ""} this semester
                          </div>
                        </div>
                      </div>
                    </button>

                    {/* Expanded content */}
                    {isExpanded && (
                      <div className="p-4 border-t border-gray-200 bg-white space-y-4">
                        {/* Contact info */}
                        <div className="grid gap-2 text-sm">
                          <div className="flex items-center gap-2">
                            <span className="text-gray-500 w-24">Last Name:</span>
                            <span className="font-mono text-gray-800">
                              {adjunct.lastName || "-"}
                            </span>
                            {adjunct.lastName && (
                              <CopyButton
                                text={adjunct.lastName}
                                fieldKey={`lastname-${adjunct.id}`}
                                label="last name"
                              />
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-gray-500 w-24">First Name:</span>
                            <span className="font-mono text-gray-800">
                              {adjunct.firstName || "-"}
                            </span>
                            {adjunct.firstName && (
                              <CopyButton
                                text={adjunct.firstName}
                                fieldKey={`firstname-${adjunct.id}`}
                                label="first name"
                              />
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-gray-500 w-24">Email:</span>
                            <span className="font-mono text-gray-800">
                              {adjunct.email || "-"}
                            </span>
                            {adjunct.email && (
                              <CopyButton
                                text={adjunct.email}
                                fieldKey={`email-${adjunct.id}`}
                                label="email"
                              />
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-gray-500 w-24">Baylor ID:</span>
                            <span className="font-mono text-gray-800">
                              {getBaylorId(adjunct) || "-"}
                            </span>
                            {getBaylorId(adjunct) && (
                              <CopyButton
                                text={getBaylorId(adjunct)}
                                fieldKey={`baylorid-${adjunct.id}`}
                                label="Baylor ID"
                              />
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-gray-500 w-24">Ignite #:</span>
                            {isEditingIgnite ? (
                              <div className="flex items-center gap-2">
                                <input
                                  value={igniteIdDraft}
                                  onChange={(e) => {
                                    setIgniteIdDraft(e.target.value);
                                    if (igniteIdError) setIgniteIdError("");
                                  }}
                                  inputMode="numeric"
                                  aria-label="Ignite person number"
                                  aria-invalid={Boolean(igniteIdError)}
                                  placeholder="Numeric ID"
                                  className={`w-32 px-2 py-1 border rounded text-sm font-mono ${
                                    igniteIdError
                                      ? "border-red-500"
                                      : "border-gray-300"
                                  }`}
                                  autoFocus
                                />
                                <button
                                  onClick={() => saveIgniteId(adjunct)}
                                  className="p-1 text-baylor-green hover:bg-baylor-green/10 rounded"
                                  title="Save"
                                >
                                  <Save size={14} />
                                </button>
                                <button
                                  onClick={cancelEditIgniteId}
                                  className="p-1 text-red-600 hover:bg-red-100 rounded"
                                  title="Cancel"
                                >
                                  <X size={14} />
                                </button>
                                {igniteIdError && (
                                  <span role="alert" className="text-xs text-red-600 flex items-center gap-1">
                                    <AlertCircle size={12} />
                                    {igniteIdError}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <>
                                {ignitePersonNumber ? (
                                  isIgniteRevealed ? (
                                    <>
                                      <span className="font-mono text-gray-800">
                                        {ignitePersonNumber}
                                      </span>
                                      <CopyButton
                                        text={ignitePersonNumber}
                                        fieldKey={`ignite-${adjunct.id}`}
                                        label="Ignite #"
                                      />
                                      <button
                                        onClick={() => toggleIgniteReveal(adjunct.id)}
                                        className="p-1 text-gray-400 hover:text-gray-600 rounded"
                                        title="Hide"
                                      >
                                        <EyeOff size={14} />
                                      </button>
                                    </>
                                  ) : (
                                    <button
                                      onClick={() => toggleIgniteReveal(adjunct.id)}
                                      className="flex items-center gap-1 text-sm text-baylor-green hover:text-baylor-green/80"
                                    >
                                      <Eye size={14} />
                                      Click to reveal
                                    </button>
                                  )
                                ) : (
                                  <span className="text-gray-400 italic">
                                    Not set
                                  </span>
                                )}
                                <button
                                  onClick={() => startEditIgniteId(adjunct)}
                                  className="p-1 text-gray-400 hover:text-baylor-green rounded"
                                  title="Edit Ignite #"
                                >
                                  <Edit size={14} />
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        {/* Courses */}
                        <div>
                          <h4 className="text-sm font-medium text-gray-700 mb-2">
                            Courses:
                          </h4>
                          <div className="space-y-1">
                            {adjunct.courses.map((course, idx) => {
                              const formattedCourse = formatCourseForPAF(course);
                              if (!formattedCourse) return null;
                              const courseLine = formattedCourse.courseLine || formattedCourse.displayLine;
                              const maxEnrollmentValue = formattedCourse.maxEnrollmentValue;
                              return (
                                <div
                                  key={`${adjunct.id}-course-${idx}`}
                                  className="flex flex-wrap items-center gap-3 text-sm"
                                >
                                  <div className="flex min-w-0 items-center gap-2 flex-1">
                                    <span className="font-mono text-gray-800 truncate">
                                      {courseLine || "-"}
                                    </span>
                                    {courseLine && (
                                      <CopyButton
                                        text={courseLine}
                                        fieldKey={`course-${adjunct.id}-${idx}`}
                                        label="course"
                                      />
                                    )}
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <span className="text-gray-500">Max Enroll:</span>
                                    <span className="font-mono text-gray-800">
                                      {maxEnrollmentValue || "-"}
                                    </span>
                                    {maxEnrollmentValue && (
                                      <CopyButton
                                        text={maxEnrollmentValue}
                                        fieldKey={`max-enrollment-${adjunct.id}-${idx}`}
                                        label="max enrollment"
                                      />
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>

                        {/* Costing info */}
                        <div className="border-t border-gray-200 pt-4">
                          <h4 className="text-sm font-medium text-gray-700 mb-2">
                            Costing:
                          </h4>
                          <div className="grid gap-2 text-sm">
                            <div className="flex items-center gap-2">
                              <span className="text-gray-500 w-24">Costing:</span>
                              <span className="font-mono text-gray-800">
                                {PAF_DEFAULTS.costing}
                              </span>
                              <CopyButton
                                text={PAF_DEFAULTS.costing}
                                fieldKey={`costing-${adjunct.id}`}
                                label="costing"
                              />
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="text-gray-500 w-24">FTE:</span>
                              <span className="font-mono text-gray-800">
                                {PAF_DEFAULTS.fte}
                              </span>
                              <CopyButton
                                text={PAF_DEFAULTS.fte}
                                fieldKey={`fte-${adjunct.id}`}
                                label="FTE"
                              />
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="text-gray-500 w-24">Pay:</span>
                              <span className="font-mono text-gray-800">
                                {PAF_DEFAULTS.pay}
                              </span>
                              <CopyButton
                                text={PAF_DEFAULTS.pay}
                                fieldKey={`pay-${adjunct.id}`}
                                label="pay"
                              />
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="text-gray-500 w-24">Monthly Pay:</span>
                              <span className="font-mono text-gray-800">
                                {PAF_DEFAULTS.monthlyPay}
                              </span>
                              <CopyButton
                                text={PAF_DEFAULTS.monthlyPay}
                                fieldKey={`monthlypay-${adjunct.id}`}
                                label="monthly pay"
                              />
                            </div>
                          </div>
                        </div>

                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default PAFWorkflow;
