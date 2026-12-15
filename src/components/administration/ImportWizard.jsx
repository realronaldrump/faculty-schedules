import { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  Upload,
  CheckCircle,
  AlertCircle,
  History,
  ChevronRight,
  Calendar,
  Users,
} from "lucide-react";
import {
  previewImportChanges,
  commitTransaction,
  getImportTransaction,
} from "../../utils/import/core";
import { projectSchedulePreviewRow } from "../../utils/importScheduleRowUtils";
import { parseCSVRecords } from "../../utils/csvUtils";
import { parseClssFile } from "../../utils/import/clss/parse-clss-file";
import ImportPreviewModal from "./ImportPreviewModal";
import ImportHistoryModal from "./ImportHistoryModal";
import PageHeader from "../shared/PageHeader";
import { useSchedules } from "../../contexts/ScheduleContext";
import { usePeople } from "../../contexts/PeopleContext";
import { useUI } from "../../contexts/UIContext";
import { termCodeFromLabel } from "../../utils/termUtils";
import { hashString, hashRecord } from "../../utils/hashUtils";
import { trackAction, trackFailure } from "../../utils/activityTracking";
import { getUserFacingErrorMessage } from "../../utils/errorMessages";
import { pluralize } from "../../utils/pluralize";

const PREVIEW_ROW_LIMIT = 100;

const DIRECTORY_FIRST_NAME_HEADERS = ["First Name", "FirstName", "firstName"];
const DIRECTORY_LAST_NAME_HEADERS = ["Last Name", "LastName", "lastName"];
const DIRECTORY_EMAIL_HEADERS = ["E-mail Address", "E-mail", "Email", "email"];
const DIRECTORY_PHONE_HEADERS = ["Phone", "Business Phone", "Home Phone", "phone"];
const DIRECTORY_BAYLOR_ID_HEADERS = ["Baylor ID", "BaylorID", "baylorId"];
const DIRECTORY_CLSS_ID_HEADERS = [
  "CLSS Instructor ID",
  "clssInstructorId",
  "Instructor ID",
  "InstructorID",
];
const DIRECTORY_IGNITE_PERSON_NUMBER_HEADERS = [
  "Person Number",
  "PersonNumber",
  "Person #",
  "personNumber",
  "person_number",
  "ignitePersonNumber",
  "Ignite Person Number",
  "ignitePersonId",
  "Ignite Person ID",
  "igniteId",
  "Ignite ID",
];

const hasAnyHeader = (headers, candidates) =>
  candidates.some((candidate) => headers.includes(candidate));

const readDirectoryPreviewValue = (row, candidates) => {
  for (const candidate of candidates) {
    const value = row?.[candidate];
    if (value === undefined || value === null) continue;
    const normalized = String(value).trim();
    if (normalized) return normalized;
  }
  return "";
};

const ImportWizard = ({ embedded = false }) => {
  const location = useLocation();
  const { selectedSemester, refreshSchedules, refreshTerms } = useSchedules();
  const { loadPeople } = usePeople();
  const { showNotification } = useUI();
  const [step, setStep] = useState(1);
  const [fileName, setFileName] = useState("");
  const [fileHash, setFileHash] = useState("");
  const [fileSize, setFileSize] = useState(0);
  const [csvData, setCsvData] = useState([]);
  const [importType, setImportType] = useState(null); // 'schedule' | 'directory'
  const [detectedTerm, setDetectedTerm] = useState("");
  const [previewTransaction, setPreviewTransaction] = useState(null);
  const [showPreviewModal, setShowPreviewModal] = useState(false);
  const [isCommitting, setIsCommitting] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [historyTransactionId, setHistoryTransactionId] = useState("");
  const [resultsSummary, setResultsSummary] = useState(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [previewError, setPreviewError] = useState("");
  const [clssSchemaReport, setClssSchemaReport] = useState(null);
  const [handledRouteIntent, setHandledRouteIntent] = useState("");

  const handleDataRefresh = async () => {
    await Promise.all([
      refreshSchedules(),
      refreshTerms?.(),
      loadPeople({ force: true }),
    ]);
  };

  const isCLSS = useMemo(() => importType === "schedule", [importType]);

  useEffect(() => {
    const search = location.search || "";
    if (!search || handledRouteIntent === search) return;

    const params = new URLSearchParams(search);
    const transactionId = (params.get("transaction") || "").trim();
    const view = (params.get("view") || "").trim().toLowerCase();
    if (!transactionId) {
      setHandledRouteIntent(search);
      return;
    }

    let cancelled = false;

    const resolveRouteIntent = async () => {
      try {
        const matchingTransaction = await getImportTransaction(transactionId);
        if (cancelled) return;

        if (!matchingTransaction) {
          showNotification?.(
            "warning",
            "Import Transaction Not Found",
            `Could not find transaction ${transactionId}.`,
          );
          return;
        }

        if (view === "history") {
          setHistoryTransactionId(matchingTransaction.id);
          setShowHistory(true);
          return;
        }

        if (matchingTransaction.status !== "preview") {
          setHistoryTransactionId(matchingTransaction.id);
          setShowHistory(true);
          showNotification?.(
            "warning",
            "Decision Queue Closed",
            "This import is no longer in preview. Opened Import History instead.",
          );
          return;
        }

        setCsvData([]);
        setFileName(matchingTransaction.importMetadata?.fileName || "Saved preview");
        setClssSchemaReport(null);
        setPreviewTransaction(matchingTransaction);
        setImportType(matchingTransaction.type || null);
        setDetectedTerm(matchingTransaction.semester || "");
        setStep(3);
        setShowPreviewModal(true);
      } catch (error) {
        console.error("Failed to resolve import transaction intent:", error);
        showNotification?.(
          "error",
          "Unable To Open Transaction",
          error?.message || "Could not load the requested import transaction.",
        );
      } finally {
        if (!cancelled) {
          setHandledRouteIntent(search);
        }
      }
    };

    resolveRouteIntent();

    return () => {
      cancelled = true;
    };
  }, [handledRouteIntent, location.search, showNotification]);

  const previewRows = useMemo(() => {
    if (!csvData || csvData.length === 0) return [];
    const rowsToPreview = csvData.slice(0, PREVIEW_ROW_LIMIT);
    if (importType === "schedule") {
      const fallbackTerm = detectedTerm || selectedSemester || "";
      return rowsToPreview.map((row) => projectSchedulePreviewRow(row, fallbackTerm));
    }
    if (importType === "directory") {
      return rowsToPreview.map((row) => ({
        "First Name": readDirectoryPreviewValue(row, DIRECTORY_FIRST_NAME_HEADERS),
        "Last Name": readDirectoryPreviewValue(row, DIRECTORY_LAST_NAME_HEADERS),
        "Preferred Name":
          row["Preferred First Name"] || row["Preferred Name"] || "",
        "E-mail Address": readDirectoryPreviewValue(row, DIRECTORY_EMAIL_HEADERS),
        "Baylor ID": readDirectoryPreviewValue(row, DIRECTORY_BAYLOR_ID_HEADERS),
        "CLSS Instructor ID": readDirectoryPreviewValue(row, DIRECTORY_CLSS_ID_HEADERS),
        "Ignite Person Number": readDirectoryPreviewValue(
          row,
          DIRECTORY_IGNITE_PERSON_NUMBER_HEADERS,
        ),
        Phone: readDirectoryPreviewValue(row, DIRECTORY_PHONE_HEADERS),
        Office: row["Office"] || row["Office Location"] || "",
      }));
    }
    return [];
  }, [csvData, importType, detectedTerm, selectedSemester]);

  const hiddenPreviewRowCount = Math.max(0, csvData.length - previewRows.length);

  const previewHeaders = useMemo(() => {
    const headerSet = new Set();
    previewRows.forEach((row) => {
      Object.keys(row).forEach((key) => headerSet.add(key));
    });
    return Array.from(headerSet);
  }, [previewRows]);

  const handleFileChange = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".csv")) {
      showNotification?.(
        "warning",
        "Invalid File",
        "Please select a CSV file (.csv)",
      );
      return;
    }
    setIsProcessing(true);
    setPreviewError("");
    setFileName(file.name);
    setFileSize(file.size || 0);
    const reader = new FileReader();
    reader.onload = (e) => {
      const text = String(e.target?.result || "");
      setFileHash(hashString(text));
      try {
        const clssResult = parseClssFile(text, { strict: false });

        if (clssResult?.isClss) {
          const clssRows = Array.isArray(clssResult.rows) ? clssResult.rows : [];
          setCsvData(clssRows);
          setImportType("schedule");
          setClssSchemaReport(clssResult.schemaReport || null);
          const term = (
            clssRows[0]?.Semester ||
            clssRows[0]?.Term ||
            ""
          ).trim();
          setDetectedTerm(term);
        } else {
          setClssSchemaReport(null);
          // Robust CSV parse for directory imports (supports commas, quotes, multiline fields)
          const rows = parseCSVRecords(text);
          if (!rows || rows.length < 2) throw new Error("CSV has no data rows");
          const normalizeHeader = (value) =>
            String(value || "")
              .replace(/\s+/g, " ")
              .trim();
          const headers = rows[0].map((h) => normalizeHeader(h));
          const data = [];
          for (let i = 1; i < rows.length; i += 1) {
            const values = rows[i] || [];
            const isEmpty = values.every((value) => !String(value || "").trim());
            if (isEmpty) continue;
            const obj = {};
            headers.forEach((h, idx) => {
              obj[h] = String(values[idx] ?? "").trim();
            });
            obj.__rowIndex = i + 1;
            const hashInput = { ...obj };
            delete hashInput.__rowIndex;
            obj.__rowHash = hashRecord(hashInput);
            data.push(obj);
          }
          setCsvData(data);
          setImportType("directory");
        }
        setStep(2);
      } catch (err) {
        console.error("CSV parse error:", err);
        showNotification?.(
          "error",
          "CSV Parse Error",
          err.message || "Failed to parse CSV file",
        );
        setFileName("");
        setCsvData([]);
        setImportType(null);
        setClssSchemaReport(null);
      }
    };
    reader.onerror = () => {
      setFileName("");
      showNotification?.("error", "File unavailable", "Choose the file again or try another copy.");
    };
    reader.onloadend = () => setIsProcessing(false);
    event.target.value = "";
    reader.readAsText(file);
  };

  const validateDetected = () => {
    if (!csvData || csvData.length === 0) return false;
    if (importType === "schedule") {
      const missingRequired = Array.isArray(clssSchemaReport?.missingRequired)
        ? clssSchemaReport.missingRequired
        : [];
      return missingRequired.length === 0;
    }
    if (importType === "directory") {
      const headers = Object.keys(csvData[0] || {});
      const hasNameEmail =
        hasAnyHeader(headers, DIRECTORY_FIRST_NAME_HEADERS) &&
        hasAnyHeader(headers, DIRECTORY_LAST_NAME_HEADERS) &&
        hasAnyHeader(headers, DIRECTORY_EMAIL_HEADERS);
      const hasExternalIdentifier =
        hasAnyHeader(headers, DIRECTORY_BAYLOR_ID_HEADERS) ||
        hasAnyHeader(headers, DIRECTORY_CLSS_ID_HEADERS) ||
        hasAnyHeader(headers, DIRECTORY_IGNITE_PERSON_NUMBER_HEADERS);
      return hasNameEmail || hasExternalIdentifier;
    }
    return false;
  };

  const closePreview = () => {
    if (isCommitting) return;
    setShowPreviewModal(false);
    setStep(2);
  };

  const startPreview = async () => {
    if (previewTransaction) {
      setShowPreviewModal(true);
      setStep(3);
      return;
    }
    if (importType === "schedule") {
      const missingRequired = Array.isArray(clssSchemaReport?.missingRequired)
        ? clssSchemaReport.missingRequired
        : [];
      if (missingRequired.length > 0) {
        showNotification?.(
          "warning",
          "CLSS Schema Validation Failed",
          `Missing required CLSS columns: ${missingRequired.join(", ")}`,
        );
        return;
      }
    }

    if (!validateDetected()) {
      showNotification?.(
        "warning",
        "Invalid CSV",
        "CSV columns do not match the detected import type",
      );
      return;
    }
    setIsProcessing(true);
    setPreviewError("");
    try {
      const semester = detectedTerm || selectedSemester || "";
      const importMetadata = {
        fileName,
        fileHash,
        fileSize,
      };
      if (importType === "schedule" && clssSchemaReport) {
        importMetadata.clssProfileId = clssSchemaReport.profileId || "";
        importMetadata.clssProfileVersion = clssSchemaReport.profileVersion || "";
        importMetadata.headerMap = clssSchemaReport.headerMap || {};
        importMetadata.unknownColumns = clssSchemaReport.unknownColumns || [];
        importMetadata.missingRequired = clssSchemaReport.missingRequired || [];
        importMetadata.clssSchemaConfidence = clssSchemaReport.confidence || 0;
      }
      const tx = await previewImportChanges(csvData, importType, semester, {
        persist: true,
        importMetadata,
      });
      setPreviewTransaction(tx);
      setShowPreviewModal(true);
      setStep(3);
    } catch (error) {
      console.error("Preview error:", error);
      setPreviewError(getUserFacingErrorMessage(
        error,
        "Could not save the preview. Your file is still here. Try again.",
      ));
    } finally {
      setIsProcessing(false);
    }
  };

  const handleCommit = async (
    transactionId,
    selectedChanges = null,
    selectedFieldMap = null,
    matchResolutions = null,
  ) => {
    setIsCommitting(true);
    try {
      const result = await commitTransaction(
        transactionId,
        selectedChanges,
        selectedFieldMap,
        matchResolutions,
      );
      const stats = result.getSummary().stats;
      const termCodes = new Set();
      (result.changes?.schedules?.added || []).forEach((change) => {
        const tc = change?.newData?.termCode;
        if (tc) termCodes.add(tc);
      });
      (result.changes?.schedules?.modified || []).forEach((change) => {
        const tc = change?.newData?.termCode || change?.originalData?.termCode;
        if (tc) termCodes.add(tc);
      });
      if (termCodes.size === 0) {
        const tc = termCodeFromLabel(result.getSummary().semester || "");
        if (tc) termCodes.add(tc);
      }
      setResultsSummary({
        transactionId: result.getSummary().id,
        termCodes: Array.from(termCodes),
        total: stats.totalChanges,
        schedulesAdded: stats.schedulesAdded,
        peopleAdded: stats.peopleAdded,
        roomsAdded: stats.roomsAdded,
        semester: result.getSummary().semester,
        exclusionSummary: result.exclusionSummary || null,
        integrityFinalizeReport: result.integrityFinalizeReport || null,
        entityResolutionReport: result.entityResolutionReport || null,
        entityCleanupReport: result.entityCleanupReport || null,
      });
      showNotification?.(
        "success",
        "Import Applied",
        `Applied ${pluralize(stats.totalChanges, "change")}`,
      );
      trackAction("import_applied", {
        importType,
        changes: stats.totalChanges,
      });
      setShowPreviewModal(false);
      setPreviewTransaction(null);
      setStep(4);
      try {
        await Promise.all([
          importType === "schedule" ? refreshSchedules() : null,
          importType === "schedule" ? refreshTerms?.() : null,
          importType === "directory" || stats.peopleAdded || stats.peopleModified
            ? loadPeople({ force: true, throwOnError: true }) : null,
        ]);
      } catch (refreshError) {
        console.error("Import refresh failed:", refreshError);
        showNotification?.("warning", "Import saved", "Reload the dashboard to see the updated records.");
      }
    } catch (e) {
      console.error("Commit error:", e);
      trackFailure("schedule_import", e);
      const message = getUserFacingErrorMessage(e, "Could not apply the import. Check Import History before retrying.");
      if (e?.needsNewPreview) {
        setShowPreviewModal(false);
        setPreviewTransaction(null);
        setPreviewError(message);
        setStep(csvData.length ? 2 : 1);
      }
      showNotification?.("error", "Import stopped", message);
    } finally {
      setIsCommitting(false);
    }
  };

  const resetWizard = () => {
    setStep(1);
    setPreviewError("");
    setFileName("");
    setCsvData([]);
    setImportType(null);
    setDetectedTerm("");
    setPreviewTransaction(null);
    setShowPreviewModal(false);
    setIsCommitting(false);
    setResultsSummary(null);
    setFileHash("");
    setFileSize(0);
    setClssSchemaReport(null);
  };

  const clssMissingRequired = Array.isArray(clssSchemaReport?.missingRequired)
    ? clssSchemaReport.missingRequired
    : [];
  const clssUnknownColumns = Array.isArray(clssSchemaReport?.unknownColumns)
    ? clssSchemaReport.unknownColumns
    : [];
  const clssHeaderMappings = Object.entries(clssSchemaReport?.headerMap || {});

  // "24 schedules added · 12 people added · 9 rooms added"
  const addedSummary = resultsSummary
    ? [
        [resultsSummary.schedulesAdded, "schedule", "schedules"],
        [resultsSummary.peopleAdded, "person", "people"],
        [resultsSummary.roomsAdded, "room", "rooms"],
      ]
        .filter(([count]) => count > 0)
        .map(([count, one, many]) => `${pluralize(count, one, many)} added`)
        .join(" · ")
    : "";

  return (
    <div className="space-y-6">
      <PageHeader
        title={embedded ? <span className="text-xl">Import Wizard</span> : "Import Wizard"}
        subtitle="Upload a CLSS schedule or directory CSV and review the changes."
        className="mb-0"
        actions={
          <button
            type="button"
            data-tutorial="import-history"
            disabled={isProcessing || isCommitting}
            onClick={() => {
              setHistoryTransactionId("");
              setShowHistory(true);
            }}
            className="btn-secondary"
          >
            <History className="w-4 h-4" />
            <span>Import History</span>
          </button>
        }
      />

      <div data-tutorial="import-stepper" className="flex flex-wrap items-center gap-y-2 mb-6 text-sm">
        <div
          className={`flex items-center ${step >= 1 ? "text-baylor-green" : "text-gray-600"}`}
        >
          <span className="font-semibold">1. Upload</span>
        </div>
        <ChevronRight className="w-4 h-4 mx-2 text-gray-400" />
        <div
          className={`flex items-center ${step >= 2 ? "text-baylor-green" : "text-gray-600"}`}
        >
          <span className="font-semibold">2. Validate</span>
        </div>
        <ChevronRight className="w-4 h-4 mx-2 text-gray-400" />
        <div
          className={`flex items-center ${step >= 3 ? "text-baylor-green" : "text-gray-600"}`}
        >
          <span className="font-semibold">3. Preview</span>
        </div>
        <ChevronRight className="w-4 h-4 mx-2 text-gray-400" />
        <div
          className={`flex items-center ${step >= 4 ? "text-baylor-green" : "text-gray-600"}`}
        >
          <span className="font-semibold">4. Results</span>
        </div>
      </div>

      {step === 1 && (
        <div
          data-tutorial="upload-dropzone"
          className="border-2 border-dashed border-gray-300 rounded-xl p-12 text-center bg-gray-50/50"
        >
          <div className="bg-white rounded-lg p-4 inline-block mb-4 shadow-sm">
            <Upload className="w-8 h-8 text-baylor-green mx-auto" />
          </div>
          <div>
            <label className="cursor-pointer focus-within:ring-2 focus-within:ring-baylor-green">
              <span className="text-xl font-semibold text-gray-700 hover:text-baylor-green">
                Select CSV File
              </span>
              <input
                type="file"
                accept=".csv"
                onChange={handleFileChange}
                disabled={isProcessing}
                className="sr-only"
              />
            </label>
            <p className="text-gray-500 mt-3">
              CLSS schedule or directory (.csv)
            </p>
          </div>
          {fileName && (
            <div className="mt-6 inline-flex items-center px-4 py-2 bg-green-50 border border-green-200 rounded-lg text-green-700">
              <CheckCircle className="w-5 h-5 mr-2" />
              <span className="font-medium">{fileName}</span>
            </div>
          )}
        </div>
      )}

      {step === 2 && (
        <div className="space-y-6">
          <div className="bg-white border border-gray-200 rounded-xl p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm text-gray-600 break-all">{fileName}</div>
                <div className="text-lg font-semibold text-gray-900 capitalize">
                  {isCLSS ? "CLSS Schedule Import" : "Directory Import"}
                </div>
              </div>
              <div className="text-sm text-gray-600 flex items-center space-x-2">
                <Calendar className="w-4 h-4" />
                <span>
                  {previewTransaction?.semester || detectedTerm || selectedSemester || "Semester not detected"}
                </span>
              </div>
            </div>
            <div className="mt-4 p-3 bg-gray-50 border border-gray-200 rounded-lg text-sm text-gray-700">
              {previewTransaction ? (
                <p>Preview saved. Resume to review your selections.</p>
              ) : isCLSS ? (
                <div className="space-y-3">
                  {clssMissingRequired.length === 0 ? (
                    <div className="flex items-start gap-2 text-green-800">
                      <CheckCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>
                        All required columns found ({clssHeaderMappings.length}{" "}
                        columns recognized).
                      </span>
                    </div>
                  ) : (
                    <div className="flex items-start gap-2 text-red-700">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>
                        Missing required columns: {clssMissingRequired.join(", ")}
                      </span>
                    </div>
                  )}
                  {clssUnknownColumns.length > 0 && (
                    <div className="text-gray-600">
                      Ignored columns: {clssUnknownColumns.join(", ")}
                    </div>
                  )}

                  {/* Parser internals stay available for troubleshooting. */}
                  <details className="rounded-lg border border-gray-200 bg-white">
                    <summary className="cursor-pointer select-none px-3 py-2 font-medium text-gray-700">
                      Technical details
                    </summary>
                    <div className="space-y-2 border-t border-gray-100 px-3 py-3 text-xs sm:text-sm">
                      <div>
                        Profile:{" "}
                        <span className="font-medium">
                          {clssSchemaReport?.profileId || "unknown"}
                        </span>{" "}
                        (v{clssSchemaReport?.profileVersion || "n/a"})
                      </div>
                      <div>
                        Parser confidence:{" "}
                        <span className="font-medium">
                          {Math.round(Number(clssSchemaReport?.confidence || 0) * 100)}%
                        </span>
                      </div>
                      <div>
                        Header row index:{" "}
                        <span className="font-medium">
                          {clssSchemaReport?.headerRowIndex ?? "n/a"}
                        </span>
                      </div>
                      <div>
                        <div className="font-medium mb-1">Column mapping</div>
                        {clssHeaderMappings.length === 0 ? (
                          <div className="text-gray-600">No mapped headers detected.</div>
                        ) : (
                          <div className="space-y-1">
                            {clssHeaderMappings.map(([fieldId, header]) => (
                              <div key={fieldId}>
                                <span className="font-mono">{fieldId}</span>
                                {" → "}
                                <span className="font-medium">{header}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </details>
                </div>
              ) : (
                <div className="flex items-center space-x-2">
                  <Users className="w-4 h-4" />
                  <span>
                    Include first name, last name and email, or a Baylor, CLSS or Ignite ID.
                  </span>
                </div>
              )}
            </div>
          </div>

          {previewRows.length > 0 && (
            <div className="bg-white border border-gray-200 rounded-xl p-6">
              <div className="mb-3 flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
                <div className="text-md font-semibold text-baylor-green">
                  Data Preview
                </div>
                <div className="text-sm text-gray-500">
                  Showing {previewRows.length.toLocaleString()} of{" "}
                  {csvData.length.toLocaleString()} rows
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="university-table university-table--compact min-w-full">
                  <thead>
                    <tr>
                      {previewHeaders.map((h) => (
                        <th
                          key={h}
                          className="table-header-cell align-top"
                        >
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {previewRows.map((row, idx) => (
                      <tr key={idx}>
                        {previewHeaders.map((header) => {
                          const value = row[header];
                          const display =
                            value === null || value === undefined
                              ? ""
                              : String(value);
                          return (
                            <td
                              key={header}
                              className={`table-cell text-gray-800 align-top ${
                                display.length <= 24 || display.includes("\n")
                                  ? "whitespace-pre"
                                  : "min-w-[12rem] whitespace-pre-wrap break-words"
                              }`}
                            >
                              {display}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {hiddenPreviewRowCount > 0 && (
                <div className="mt-3 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-600">
                  {hiddenPreviewRowCount.toLocaleString()} additional rows will be
                  included when you generate the import preview.
                </div>
              )}
              <div className="mt-4 flex items-center">
                {validateDetected() ? (
                  <div className="flex items-center p-2 bg-green-50 border border-green-200 rounded-lg text-green-800 text-sm">
                    <CheckCircle className="w-4 h-4 mr-2" /> CSV looks valid for{" "}
                    {isCLSS ? "CLSS schedule" : "directory"} import
                  </div>
                ) : (
                  <div className="flex items-center p-2 bg-red-50 border border-red-200 rounded-lg text-red-800 text-sm">
                    <AlertCircle className="w-4 h-4 mr-2" />
                    {isCLSS && clssMissingRequired.length > 0
                      ? `Import blocked: missing required CLSS columns (${clssMissingRequired.join(", ")})`
                      : "CSV columns don’t match expected format"}
                  </div>
                )}
              </div>
            </div>
          )}

          {previewError && <p role="alert" className="text-sm text-red-700">{previewError}</p>}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              disabled={isProcessing}
              onClick={resetWizard}
              className="px-4 py-2 border border-gray-300 rounded-lg text-gray-700 hover:bg-gray-50"
            >
              Start Over
            </button>
            <button
              onClick={startPreview}
              disabled={(!previewTransaction && !validateDetected()) || isProcessing}
              className="px-6 py-3 bg-baylor-green text-white rounded-lg hover:bg-baylor-green/90 disabled:opacity-50"
            >
              {isProcessing ? "Generating Preview…" : previewTransaction ? "Resume Preview" : "Generate Preview"}
            </button>
          </div>
        </div>
      )}

      {step === 4 && resultsSummary && (
        <div className="bg-white border border-gray-200 rounded-xl p-6">
          <div className="flex items-center gap-2 text-lg font-semibold text-gray-900 mb-2">
            <CheckCircle className="h-5 w-5 text-green-700" />
            Import Complete
          </div>
          <div className="text-gray-700">
            Applied {pluralize(resultsSummary.total, "change")} to{" "}
            {resultsSummary.semester || "the selected semester"}.
          </div>
          {addedSummary && (
            <div className="mt-1 text-sm text-gray-600">{addedSummary}</div>
          )}
          {resultsSummary.integrityFinalizeReport?.scheduleDuplicatesWouldMerge > 0 && (
            <p className="mt-3 text-sm text-amber-800">
              Review {pluralize(resultsSummary.integrityFinalizeReport.scheduleDuplicatesWouldMerge, "possible duplicate")}
              {" "}in <Link to="/admin/data-hygiene">Data Health Check</Link>. No sections were merged.
            </p>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button
              onClick={() => {
                setHistoryTransactionId("");
                setShowHistory(true);
              }}
              className="btn-secondary"
            >
              <History className="w-4 h-4" />
              View Import History
            </button>
            <button onClick={resetWizard} className="btn-primary">
              Import Another File
            </button>
          </div>

          {/* Cleanup and integrity reports stay available for troubleshooting. */}
          <details className="mt-4 rounded-lg border border-gray-200 bg-gray-50">
            <summary className="cursor-pointer select-none px-4 py-2 text-sm font-medium text-gray-700">
              Technical details
            </summary>
            <div className="space-y-4 border-t border-gray-200 px-4 py-3 text-sm text-gray-700">
              <div>
                <div className="font-medium text-gray-900">
                  Entity resolution and cleanup
                </div>
                <div className="mt-1 space-y-1">
                  <div>
                    Person creates matched to existing records:{" "}
                    {resultsSummary?.entityResolutionReport?.personCreatesMatchedExisting || 0}
                  </div>
                  <div>
                    Deterministic person records created:{" "}
                    {resultsSummary?.entityResolutionReport?.deterministicPersonCreates || 0}
                  </div>
                  <div>
                    Course records upserted:{" "}
                    {resultsSummary?.entityResolutionReport?.courseUpserts || 0}
                  </div>
                  <div>
                    People duplicate candidates found:{" "}
                    {resultsSummary?.entityCleanupReport?.peopleDuplicatesWouldMerge || 0}
                  </div>
                  <div>
                    Room duplicate candidates found:{" "}
                    {resultsSummary?.entityCleanupReport?.roomDuplicatesWouldMerge || 0}
                  </div>
                </div>
              </div>
              {importType === "schedule" && (
                <div>
                  <div className="font-medium text-gray-900">
                    Schedule checks
                  </div>
                  <div className="mt-1 space-y-1">
                    <div>
                      Rooms created: {resultsSummary?.integrityFinalizeReport?.roomsCreated || 0}
                    </div>
                    <div>
                      Schedule space links repaired: {resultsSummary?.integrityFinalizeReport?.spaceLinkRepairs?.schedulesUpdated || 0}
                    </div>
                    <div>
                      Cross-list links updated: {resultsSummary?.integrityFinalizeReport?.crossListAutoLink?.schedulesUpdated || 0}
                    </div>
                    <div>
                      Possible duplicates for review: {resultsSummary?.integrityFinalizeReport?.scheduleDuplicatesWouldMerge || 0}
                    </div>
                    <div>
                      Excluded rows: {resultsSummary?.exclusionSummary?.excludedRowCount || 0}
                    </div>
                  </div>
                </div>
              )}
              <pre className="text-xs bg-white border border-gray-200 rounded-lg p-3 overflow-x-auto">
                {JSON.stringify(
                  {
                    exclusionSummary: resultsSummary.exclusionSummary || null,
                    integrityFinalizeReport:
                      resultsSummary.integrityFinalizeReport || null,
                    entityResolutionReport:
                      resultsSummary.entityResolutionReport || null,
                    entityCleanupReport:
                      resultsSummary.entityCleanupReport || null,
                  },
                  null,
                  2,
                )}
              </pre>
            </div>
          </details>
        </div>
      )}

      {previewTransaction && (
        <ImportPreviewModal
          key={previewTransaction.id}
          isOpen={showPreviewModal}
          transaction={previewTransaction}
          onClose={closePreview}
          onCommit={handleCommit}
          onCancel={closePreview}
          isCommitting={isCommitting}
        />
      )}

      {showHistory && (
        <ImportHistoryModal
          onClose={() => setShowHistory(false)}
          showNotification={showNotification}
          onDataRefresh={handleDataRefresh}
          onDeletePreview={(id) => {
            if (previewTransaction?.id !== id) return;
            setPreviewTransaction(null);
            setStep(csvData.length ? 2 : 1);
          }}
          onResumePreview={(entry) => {
            if (entry.id !== previewTransaction?.id) {
              resetWizard();
              setPreviewTransaction(entry);
              setFileName(entry.importMetadata?.fileName || "Saved preview");
              setImportType(entry.type);
              setDetectedTerm(entry.semester);
            }
            setShowHistory(false);
            setStep(3);
            setShowPreviewModal(true);
          }}
          initialSelectedTransactionId={historyTransactionId}
        />
      )}
    </div>
  );
};

export default ImportWizard;
