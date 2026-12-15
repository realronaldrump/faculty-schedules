import { useMemo, useState } from "react";
import {
  scanDataHealth,
  autoFixAllIssues,
  mergePeople,
  mergeRoomRecords,
  mergeScheduleRecords,
  markNotDuplicate,
  repairScheduleSpaceLinksForSchedule,
  previewHistoricalBaselineBackfill,
  runHistoricalBaselineBackfill,
  previewPostImportCleanup,
  runPostImportCleanup,
  previewLocationMigration,
  applyLocationMigration,
  previewBaylorIdOptionalityCleanup,
  applyBaylorIdOptionalityCleanup,
} from "../../../utils/dataHygiene";
import { reviewImportedItems } from "../../../utils/import/import-review";
import {
  previewDirectorMigration,
  applyDirectorMigration,
} from "../../../utils/directorMigration";
import {
  buildBlockingCategories,
  getDuplicatePairKey,
  getSafeFixableCount,
  getSpaceRepairKey,
  getTeachingConflictKey,
  getTotalBlockingIssues,
  toArray,
} from "./reportFormatters";
import { pluralize } from "../../../utils/pluralize";

const notify = (showNotification, type, title, message) => {
  showNotification?.(type, title, message);
};

const getPostCleanupCounts = (scanResult) => {
  const routineCount = getSafeFixableCount(scanResult);
  const totalCount = getTotalBlockingIssues(buildBlockingCategories(scanResult));
  return {
    routineCount,
    decisionCount: Math.max(0, totalCount - routineCount),
    totalCount,
  };
};

const useDataCleanupActions = ({ showNotification, isOwner = false } = {}) => {
  const [activeStep, setActiveStep] = useState(1);
  const [scanResult, setScanResult] = useState(null);
  const [safeFixResult, setSafeFixResult] = useState(null);
  const [isScanning, setIsScanning] = useState(false);
  const [isFixingSafe, setIsFixingSafe] = useState(false);
  const [lastRunError, setLastRunError] = useState("");

  const [expandedCategories, setExpandedCategories] = useState({});
  const [pendingActionKey, setPendingActionKey] = useState("");
  const [pendingMergeConfirmationKey, setPendingMergeConfirmationKey] =
    useState("");

  const [baselineReport, setBaselineReport] = useState(null);
  const [baselinePreviewReport, setBaselinePreviewReport] = useState(null);
  const [isLoadingBaselinePreview, setIsLoadingBaselinePreview] = useState(false);
  const [isRunningBaseline, setIsRunningBaseline] = useState(false);

  const [termCode, setTermCode] = useState("");
  const [termRepairReport, setTermRepairReport] = useState(null);
  const [termRepairPreviewReport, setTermRepairPreviewReport] = useState(null);
  const [isLoadingTermRepairPreview, setIsLoadingTermRepairPreview] = useState(false);
  const [isRunningTermRepair, setIsRunningTermRepair] = useState(false);

  const [locationPreview, setLocationPreview] = useState(null);
  const [locationApplyReport, setLocationApplyReport] = useState(null);
  const [isLoadingLocationPreview, setIsLoadingLocationPreview] = useState(false);
  const [isApplyingLocationMigration, setIsApplyingLocationMigration] =
    useState(false);

  const [directorMigrationPreview, setDirectorMigrationPreview] = useState(null);
  const [directorMigrationReport, setDirectorMigrationReport] = useState(null);
  const [isLoadingDirectorMigrationPreview, setIsLoadingDirectorMigrationPreview] =
    useState(false);
  const [isApplyingDirectorMigration, setIsApplyingDirectorMigration] =
    useState(false);

  const [reviewTerm, setReviewTerm] = useState("");
  const [importReview, setImportReview] = useState(null);
  const [isReviewingImports, setIsReviewingImports] = useState(false);

  const [baylorIdCleanupPreview, setBaylorIdCleanupPreview] = useState(null);
  const [baylorIdCleanupReport, setBaylorIdCleanupReport] = useState(null);
  const [isLoadingBaylorIdCleanupPreview, setIsLoadingBaylorIdCleanupPreview] =
    useState(false);
  const [isApplyingBaylorIdCleanup, setIsApplyingBaylorIdCleanup] =
    useState(false);

  const blockingCategories = useMemo(
    () => buildBlockingCategories(scanResult),
    [scanResult],
  );

  const totalBlockingIssues = useMemo(
    () => getTotalBlockingIssues(blockingCategories),
    [blockingCategories],
  );

  const safeFixableCount = useMemo(
    () => getSafeFixableCount(scanResult),
    [scanResult],
  );

  const refreshScanResult = async () => {
    const refreshed = await scanDataHealth();
    setScanResult(refreshed);
    return refreshed;
  };

  const handleScan = async () => {
    setIsScanning(true);
    setLastRunError("");
    try {
      const result = await scanDataHealth();
      setScanResult(result);
      setSafeFixResult(null);
      setActiveStep(result?.canAutoFix ? 2 : 3);
      setExpandedCategories({});
      setPendingMergeConfirmationKey("");
      const issues = Number(result?.summary?.blockingIssues || 0);
      notify(
        showNotification,
        "success",
        "Data Health Check Complete",
        `Found ${issues} item${issues === 1 ? "" : "s"} that may need your choice.`,
      );
    } catch (error) {
      setLastRunError(error?.message || "Unable to check data health.");
      notify(
        showNotification,
        "error",
        "Data Health Check Could Not Finish",
        error?.message || "Unable to check data health.",
      );
    } finally {
      setIsScanning(false);
    }
  };

  const handleSafeFix = async () => {
    setIsFixingSafe(true);
    setLastRunError("");
    try {
      let result = null;
      let refreshed = null;
      let passCount = 0;
      const maxPasses = 2;
      const passResults = [];
      let previousRemainingRoutine = getSafeFixableCount(scanResult);
      if (previousRemainingRoutine <= 0) {
        previousRemainingRoutine = Number.POSITIVE_INFINITY;
      }

      while (passCount < maxPasses) {
        passCount += 1;
        result = await autoFixAllIssues({
          fixLegacyModel: true,
          standardizeData: true,
          backfillInstructorIds: true,
          mergeHighConfidenceDuplicates: true,
          fixLocations: true,
        });
        passResults.push(result);
        refreshed = await refreshScanResult();
        const { routineCount: remainingRoutine } = getPostCleanupCounts(refreshed);
        if (
          remainingRoutine === 0 ||
          remainingRoutine >= previousRemainingRoutine
        ) {
          break;
        }
        previousRemainingRoutine = remainingRoutine;
      }

      const totalFixed = passResults.reduce(
        (total, passResult) => total + Number(passResult?.totalFixed || 0),
        0,
      );
      const errors = passResults.flatMap((passResult) =>
        Array.isArray(passResult?.errors) ? passResult.errors : [],
      );
      setSafeFixResult({
        ...(result || {}),
        totalFixed,
        errors,
        passes: passCount,
        passResults,
        postScan: refreshed || null,
      });
      setActiveStep(3);
      setExpandedCategories({});
      setPendingMergeConfirmationKey("");

      const { routineCount: remainingRoutine, decisionCount: remainingDecision } =
        getPostCleanupCounts(refreshed);
      const errorCount = errors.length;
      const firstError = errorCount > 0 ? String(errors[0] || "").trim() : "";

      if (remainingRoutine === 0 && errorCount === 0) {
        notify(
          showNotification,
          "success",
          "Routine Cleanup Complete",
          remainingDecision > 0
            ? `Routine cleanup finished. ${remainingDecision} item${
                remainingDecision === 1 ? "" : "s"
              } still need your choice.`
            : "Routine cleanup finished.",
        );
      } else {
        const summaryParts = [
          remainingRoutine === 0 ? "Review the cleanup notes." : `Cleanup ran, but ${remainingRoutine} routine item${
            remainingRoutine === 1 ? " is" : "s are"
          } still showing.`,
        ];
        if (remainingDecision > 0) {
          summaryParts.push(
            `${remainingDecision} item${remainingDecision === 1 ? "" : "s"} also need your choice.`,
          );
        }
        if (errorCount > 0) {
          summaryParts.push(
            `${errorCount} cleanup note${errorCount === 1 ? "" : "s"} found.`,
          );
        }
        if (firstError) {
          summaryParts.push(`First note: ${firstError}`);
        }
        notify(
          showNotification,
          "warning",
          "Routine Cleanup Needs Review",
          summaryParts.join(" "),
        );
      }
    } catch (error) {
      setLastRunError(error?.message || "Could not run routine cleanup.");
      notify(
        showNotification,
        "error",
        "Routine Cleanup Could Not Finish",
        error?.message || "Could not run routine cleanup.",
      );
    } finally {
      setIsFixingSafe(false);
    }
  };

  const handleCopyValue = async (value, label = "ID") => {
    if (!value) return;
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(String(value));
        notify(showNotification, "success", "Copied", `${label} copied to clipboard.`);
      } else {
        throw new Error("Clipboard is not available in this browser.");
      }
    } catch (error) {
      notify(
        showNotification,
        "warning",
        "Copy Failed",
        error?.message || "Could not copy to clipboard.",
      );
    }
  };

  const handleMergeDuplicate = async (duplicate) => {
    const [primary, secondary] = toArray(duplicate?.records);
    if (!primary?.id || !secondary?.id || !duplicate?.entityType) {
      notify(
        showNotification,
        "error",
        "Merge Failed",
        "This duplicate entry does not include two valid items.",
      );
      return;
    }

    const duplicatePairKey = getDuplicatePairKey(duplicate);
    if (pendingMergeConfirmationKey !== duplicatePairKey) {
      setPendingMergeConfirmationKey(duplicatePairKey);
      notify(
        showNotification,
        "warning",
        "Review Merge",
        "Confirm the merge inside the item card.",
      );
      return;
    }

    const actionKey = `merge:${duplicatePairKey}`;
    setPendingActionKey(actionKey);
    setPendingMergeConfirmationKey("");

    try {
      if (duplicate.entityType === "people") {
        await mergePeople(primary.id, secondary.id);
      } else if (duplicate.entityType === "schedules") {
        await mergeScheduleRecords(duplicate);
      } else if (duplicate.entityType === "rooms") {
        await mergeRoomRecords(duplicate);
      } else {
        throw new Error("Unsupported duplicate type.");
      }

      await refreshScanResult();
      notify(
        showNotification,
        "success",
        "Duplicate Merged",
        "The entries were merged successfully.",
      );
    } catch (error) {
      notify(
        showNotification,
        "error",
        "Merge Failed",
        error?.message || "Could not merge duplicate entries.",
      );
    } finally {
      setPendingActionKey("");
    }
  };

  const handleMarkDuplicateAsDistinct = async (duplicate) => {
    const [primary, secondary] = toArray(duplicate?.records);
    if (!primary?.id || !secondary?.id || !duplicate?.entityType) {
      notify(
        showNotification,
        "error",
        "Action Failed",
        "This duplicate entry does not include two valid items.",
      );
      return;
    }

    const actionKey = `distinct:${getDuplicatePairKey(duplicate)}`;
    setPendingActionKey(actionKey);

    try {
      await markNotDuplicate({
        entityType: duplicate.entityType,
        idA: primary.id,
        idB: secondary.id,
        reason: "Marked from Data Health Check",
      });
      await refreshScanResult();
      notify(
        showNotification,
        "success",
        "Marked As Separate",
        "This pair will be ignored in duplicate/conflict checks.",
      );
      setPendingMergeConfirmationKey("");
    } catch (error) {
      notify(
        showNotification,
        "error",
        "Action Failed",
        error?.message || "Could not mark this pair as separate.",
      );
    } finally {
      setPendingActionKey("");
    }
  };

  const handleRepairSpaceIssue = async (issue) => {
    const scheduleId = issue?.record?.id;
    if (!scheduleId) {
      notify(
        showNotification,
        "error",
        "Room Link Update Could Not Finish",
        "This issue does not include a schedule ID.",
      );
      return;
    }

    const actionKey = getSpaceRepairKey(issue);
    setPendingActionKey(actionKey);

    try {
      const result = await repairScheduleSpaceLinksForSchedule(scheduleId);
      await refreshScanResult();
      notify(
        showNotification,
        "success",
        "Room Link Updated",
        `Updated ${result?.schedulesUpdated || 0} schedule entr${
          (result?.schedulesUpdated || 0) === 1 ? "y" : "ies"
        }.`,
      );
    } catch (error) {
      notify(
        showNotification,
        "error",
        "Room Link Update Could Not Finish",
        error?.message || "Could not update schedule room links.",
      );
    } finally {
      setPendingActionKey("");
    }
  };

  const handleMarkConflictAsDistinct = async (conflict) => {
    const [scheduleA, scheduleB] = toArray(conflict?.schedules);
    if (!scheduleA?.id || !scheduleB?.id) {
      notify(
        showNotification,
        "error",
        "Action Failed",
        "This conflict does not include two valid schedules.",
      );
      return;
    }

    const actionKey = `distinct:${getTeachingConflictKey(conflict)}`;
    setPendingActionKey(actionKey);

    try {
      await markNotDuplicate({
        entityType: "schedules",
        idA: scheduleA.id,
        idB: scheduleB.id,
        reason: "Marked from conflict review in Data Health Check",
      });
      await refreshScanResult();
      notify(
        showNotification,
        "success",
        "Conflict Suppressed",
        "The selected schedule pair is now marked as separate.",
      );
      setPendingMergeConfirmationKey("");
    } catch (error) {
      notify(
        showNotification,
        "error",
        "Action Failed",
        error?.message || "Could not suppress this conflict pair.",
      );
    } finally {
      setPendingActionKey("");
    }
  };

  const toggleCategory = (categoryId) => {
    setExpandedCategories((prev) => {
      const nextValue = !(prev[categoryId] ?? true);
      return {
        ...prev,
        [categoryId]: nextValue,
      };
    });
  };

  const cancelMergeConfirmation = () => {
    setPendingMergeConfirmationKey("");
  };

  const runBaseline = async () => {
    if (!isOwner || !baselinePreviewReport) return null;
    setIsRunningBaseline(true);
    try {
      const report = await runHistoricalBaselineBackfill();
      setBaselineReport(report);
      setBaselinePreviewReport(null);
      notify(
        showNotification,
        "success",
        "Full Data Refresh Complete",
        `Processed ${pluralize(report?.summary?.totalSchedulesProcessed, "schedule")} across all semesters.`,
      );
      return report;
    } catch (error) {
      notify(
        showNotification,
        "error",
        "Full Data Refresh Could Not Finish",
        error?.message || "Failed to run full data refresh.",
      );
      throw error;
    } finally {
      setIsRunningBaseline(false);
    }
  };

  const loadBaselinePreview = async () => {
    if (!isOwner) return null;
    setBaselinePreviewReport(null);
    setIsLoadingBaselinePreview(true);
    try {
      const preview = await previewHistoricalBaselineBackfill();
      setBaselinePreviewReport(preview);
      notify(
        showNotification,
        "success",
        "Full Data Refresh Preview Ready",
        `Previewed ${pluralize(preview?.summary?.totalSchedulesProcessed, "schedule")} across all semesters.`,
      );
      return preview;
    } catch (error) {
      notify(
        showNotification,
        "error",
        "Full Data Refresh Preview Could Not Finish",
        error?.message || "Failed to preview full data refresh.",
      );
      return null;
    } finally {
      setIsLoadingBaselinePreview(false);
    }
  };

  const updateTermCode = (value) => {
    setTermCode(value);
    setTermRepairPreviewReport(null);
    setTermRepairReport(null);
  };

  const loadTermRepairPreview = async () => {
    if (!isOwner) return null;
    const normalized = termCode.trim();
    if (!normalized) {
      notify(
        showNotification,
        "warning",
        "Semester Required",
        "Choose a semester before previewing a semester refresh.",
      );
      return null;
    }

    setTermRepairPreviewReport(null);
    setIsLoadingTermRepairPreview(true);
    try {
      const preview = await previewPostImportCleanup({ termCode: normalized });
      setTermRepairPreviewReport(preview);
      notify(
        showNotification,
        "success",
        "Semester Refresh Preview Ready",
        `Previewed refresh actions for ${normalized}.`,
      );
      return preview;
    } catch (error) {
      notify(
        showNotification,
        "error",
        "Semester Preview Could Not Finish",
        error?.message || "Failed to preview the semester refresh.",
      );
      return null;
    } finally {
      setIsLoadingTermRepairPreview(false);
    }
  };

  const runTermRepair = async () => {
    if (!isOwner || !termRepairPreviewReport) return null;
    const normalized = termCode.trim();
    if (!normalized) {
      notify(
        showNotification,
        "warning",
        "Semester Required",
        "Choose a semester before refreshing a semester.",
      );
      return null;
    }

    setIsRunningTermRepair(true);
    try {
      const report = await runPostImportCleanup({ termCode: normalized });
      setTermRepairReport(report);
      setTermRepairPreviewReport(null);
      notify(
        showNotification,
        "success",
        "Semester Refresh Complete",
        `Updated ${report?.spaceLinkRepairs?.schedulesUpdated || 0} schedule links for ${normalized}.`,
      );
      return report;
    } catch (error) {
      notify(
        showNotification,
        "error",
        "Semester Refresh Could Not Finish",
        error?.message || "Failed to refresh the semester.",
      );
      throw error;
    } finally {
      setIsRunningTermRepair(false);
    }
  };

  const loadLocationPreview = async () => {
    if (!isOwner) return null;
    setLocationPreview(null);
    setIsLoadingLocationPreview(true);
    try {
      const preview = await previewLocationMigration();
      setLocationPreview(preview);
      setLocationApplyReport(null);
      notify(
        showNotification,
        "success",
        "Room Link Preview Ready",
        "Room link preview has been generated.",
      );
      return preview;
    } catch (error) {
      notify(
        showNotification,
        "error",
        "Room Link Preview Could Not Finish",
        error?.message || "Could not preview room link updates.",
      );
      return null;
    } finally {
      setIsLoadingLocationPreview(false);
    }
  };

  const applyLocationChanges = async () => {
    if (!isOwner || !locationPreview) return null;
    setIsApplyingLocationMigration(true);
    try {
      const report = await applyLocationMigration();
      setLocationApplyReport(report);
      setLocationPreview(null);
      notify(
        showNotification,
        "success",
        "Room Link Update Complete",
        `Updated ${pluralize(report?.roomsUpdated, "room")} and ${pluralize(report?.schedulesUpdated, "schedule")}.`,
      );
      return report;
    } catch (error) {
      notify(
        showNotification,
        "error",
        "Room Link Update Could Not Finish",
        error?.message || "Failed to update room links.",
      );
      throw error;
    } finally {
      setIsApplyingLocationMigration(false);
    }
  };

  const loadDirectorMigrationPreview = async () => {
    if (!isOwner) return null;
    setDirectorMigrationPreview(null);
    setIsLoadingDirectorMigrationPreview(true);
    try {
      const plan = await previewDirectorMigration();
      setDirectorMigrationPreview(plan);
      setDirectorMigrationReport(null);
      notify(
        showNotification,
        "success",
        "Director Migration Preview Ready",
        `${plan?.summary?.migratedAssignments || 0} UPD assignment${(plan?.summary?.migratedAssignments || 0) === 1 ? "" : "s"} ready to migrate.`,
      );
      return plan;
    } catch (error) {
      notify(
        showNotification,
        "error",
        "Director Migration Preview Could Not Finish",
        error?.message || "Could not preview the director migration.",
      );
      return null;
    } finally {
      setIsLoadingDirectorMigrationPreview(false);
    }
  };

  const applyDirectorMigrationChanges = async () => {
    if (!isOwner || !directorMigrationPreview) return null;
    setIsApplyingDirectorMigration(true);
    try {
      const report = await applyDirectorMigration();
      setDirectorMigrationReport(report);
      setDirectorMigrationPreview(null);
      notify(
        showNotification,
        "success",
        "Director Migration Complete",
        `Updated ${pluralize(report?.applied?.programsUpdated, "program")} and cleaned ${pluralize(report?.applied?.peopleUpdated, "person", "people")}.`,
      );
      return report;
    } catch (error) {
      notify(
        showNotification,
        "error",
        "Director Migration Could Not Finish",
        error?.message || "Failed to apply the director migration.",
      );
      throw error;
    } finally {
      setIsApplyingDirectorMigration(false);
    }
  };

  const updateReviewTerm = (value) => {
    setReviewTerm(value);
    setImportReview(null);
  };

  const reviewImports = async () => {
    if (!isOwner) return null;
    const normalizedTerm = reviewTerm.trim();
    if (!normalizedTerm) {
      notify(
        showNotification,
        "warning",
        "Semester Required",
        "Choose a semester to review.",
      );
      return null;
    }

    setImportReview(null);
    setIsReviewingImports(true);
    try {
      const report = await reviewImportedItems(normalizedTerm);
      setImportReview(report);
      notify(
        showNotification,
        "success",
        "Review complete",
        `Reviewed ${pluralize(report.sections, "section")} for ${report.term}.`,
      );
      return report;
    } catch (error) {
      notify(
        showNotification,
        "error",
        "Review failed",
        error?.message || "Could not review this semester.",
      );
      return null;
    } finally {
      setIsReviewingImports(false);
    }
  };

  const loadBaylorIdCleanupPreview = async () => {
    if (!isOwner) return null;
    setBaylorIdCleanupPreview(null);
    setIsLoadingBaylorIdCleanupPreview(true);
    try {
      const preview = await previewBaylorIdOptionalityCleanup();
      setBaylorIdCleanupPreview(preview);
      setBaylorIdCleanupReport(null);
      notify(
        showNotification,
        "success",
        "Baylor ID Cleanup Preview Ready",
        `${preview?.summary?.totalWritesPlanned || 0} cleanup write${
          (preview?.summary?.totalWritesPlanned || 0) === 1 ? "" : "s"
        } planned.`,
      );
      return preview;
    } catch (error) {
      notify(
        showNotification,
        "error",
        "Baylor ID Cleanup Preview Could Not Finish",
        error?.message || "Could not preview Baylor ID cleanup.",
      );
      return null;
    } finally {
      setIsLoadingBaylorIdCleanupPreview(false);
    }
  };

  const applyBaylorIdCleanup = async () => {
    if (!isOwner || !baylorIdCleanupPreview) return null;
    setIsApplyingBaylorIdCleanup(true);
    try {
      const report = await applyBaylorIdOptionalityCleanup();
      setBaylorIdCleanupReport(report);
      setBaylorIdCleanupPreview(null);
      notify(
        showNotification,
        "success",
        "Baylor ID Cleanup Complete",
        `Applied ${report?.summary?.totalWritesApplied || 0} cleanup write${
          (report?.summary?.totalWritesApplied || 0) === 1 ? "" : "s"
        }.`,
      );
      return report;
    } catch (error) {
      notify(
        showNotification,
        "error",
        "Baylor ID Cleanup Could Not Finish",
        error?.message || "Failed to apply Baylor ID cleanup.",
      );
      throw error;
    } finally {
      setIsApplyingBaylorIdCleanup(false);
    }
  };

  return {
    activeStep,
    setActiveStep,
    scanResult,
    safeFixResult,
    isScanning,
    isFixingSafe,
    lastRunError,
    blockingCategories,
    totalBlockingIssues,
    safeFixableCount,
    expandedCategories,
    pendingActionKey,
    pendingMergeConfirmationKey,

    baselineReport,
    baselinePreviewReport,
    isLoadingBaselinePreview,
    isRunningBaseline,
    termCode,
    termRepairReport,
    termRepairPreviewReport,
    isLoadingTermRepairPreview,
    isRunningTermRepair,
    locationPreview,
    locationApplyReport,
    isLoadingLocationPreview,
    isApplyingLocationMigration,
    directorMigrationPreview,
    directorMigrationReport,
    isLoadingDirectorMigrationPreview,
    isApplyingDirectorMigration,
    reviewTerm,
    importReview,
    isReviewingImports,
    baylorIdCleanupPreview,
    baylorIdCleanupReport,
    isLoadingBaylorIdCleanupPreview,
    isApplyingBaylorIdCleanup,

    handleScan,
    handleSafeFix,
    handleCopyValue,
    handleMergeDuplicate,
    handleMarkDuplicateAsDistinct,
    handleRepairSpaceIssue,
    handleMarkConflictAsDistinct,
    toggleCategory,
    cancelMergeConfirmation,

    loadBaselinePreview,
    runBaseline,
    setTermCode: updateTermCode,
    loadTermRepairPreview,
    runTermRepair,
    loadLocationPreview,
    applyLocationChanges,
    loadDirectorMigrationPreview,
    applyDirectorMigrationChanges,
    setReviewTerm: updateReviewTerm,
    reviewImports,
    loadBaylorIdCleanupPreview,
    applyBaylorIdCleanup,
  };
};

export default useDataCleanupActions;
