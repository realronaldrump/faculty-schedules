import { useEffect, useMemo, useRef, useState } from "react";
import { ShieldAlert } from "lucide-react";
import { useAuth } from "../../../contexts/AuthContext";
import { useUI } from "../../../contexts/UIContext";
import { useSchedules } from "../../../contexts/ScheduleContext";
import ConfirmDialog from "../../shared/ConfirmDialog";
import PageHeader from "../../shared/PageHeader";
import DecisionReviewSection from "./DecisionReviewSection";
import RareRepairToolsSection from "./RareRepairToolsSection";
import RoutineWorkflowSection from "./RoutineWorkflowSection";
import useDataCleanupActions from "./useDataCleanupActions";

const DataCleanupRepairsPage = () => {
  const { showNotification } = useUI();
  const { isOwner } = useAuth();
  const { termOptions = [], selectedTermMeta } = useSchedules();

  const actions = useDataCleanupActions({ showNotification, isOwner });

  const [isRareOpen, setIsRareOpen] = useState(false);
  const [isRareUnlocked, setIsRareUnlocked] = useState(false);
  const [confirmType, setConfirmType] = useState("");
  const hasAutoScannedRef = useRef(false);

  useEffect(() => {
    if (!isOwner) return;
    if (!actions.termCode && selectedTermMeta?.termCode) {
      actions.setTermCode(selectedTermMeta.termCode);
    }
    if (!actions.reviewTerm && selectedTermMeta?.term) {
      actions.setReviewTerm(selectedTermMeta.term);
    }
  }, [
    actions,
    isOwner,
    actions.reviewTerm,
    actions.termCode,
    selectedTermMeta?.term,
    selectedTermMeta?.termCode,
  ]);

  useEffect(() => {
    if (hasAutoScannedRef.current || actions.scanResult || actions.isScanning) {
      return;
    }
    hasAutoScannedRef.current = true;
    actions.handleScan();
  }, [actions]);

  const confirmConfig = useMemo(() => {
    if (!isOwner || !isRareUnlocked) return null;
    if (confirmType === "baseline") {
      return {
        variant: "danger",
        title: "Run full data refresh?",
        message:
          "This can update many entries across all terms. Use it only for large cleanup with support guidance.",
        confirmText: "Run Refresh",
        confirmDisabled: actions.isRunningBaseline || !actions.baselinePreviewReport,
        onConfirm: async () => {
          await actions.runBaseline();
        },
      };
    }

    if (confirmType === "location") {
      return {
        variant: "warning",
        title: "Update room links?",
        message:
          "This applies the previewed room-link updates and can update many classes and rooms.",
        confirmText: "Update Links",
        confirmDisabled:
          actions.isApplyingLocationMigration || !actions.locationPreview,
        onConfirm: async () => {
          await actions.applyLocationChanges();
        },
      };
    }

    if (confirmType === "directors") {
      return {
        variant: "warning",
        title: "Migrate program directors?",
        message:
          "This moves all legacy UPD data into the canonical director assignments on program records and removes the legacy fields. Review the preview (including any manual-review items) first.",
        confirmText: "Migrate Directors",
        confirmDisabled:
          actions.isApplyingDirectorMigration ||
          !actions.directorMigrationPreview,
        onConfirm: async () => {
          await actions.applyDirectorMigrationChanges();
        },
      };
    }

    if (confirmType === "term") {
      return {
        variant: "warning",
        title: "Refresh this semester?",
        message: "Apply the previewed room repairs, duplicate merges and cross-list links for this semester.",
        confirmText: "Refresh semester",
        confirmDisabled: actions.isRunningTermRepair || !actions.termRepairPreviewReport,
        onConfirm: actions.runTermRepair,
      };
    }

    if (confirmType === "baylor-id-cleanup") {
      return {
        variant: "warning",
        title: "Apply Baylor ID cleanup?",
        message:
          "This applies the previewed Baylor ID cleanup inside the app. It normalizes unassigned IDs and scrubs Baylor ID values from app-managed history records.",
        confirmText: "Apply Cleanup",
        confirmDisabled:
          actions.isApplyingBaylorIdCleanup || !actions.baylorIdCleanupPreview,
        onConfirm: async () => {
          await actions.applyBaylorIdCleanup();
        },
      };
    }

    return null;
  }, [confirmType, actions, isOwner, isRareUnlocked]);

  const closeConfirm = () => setConfirmType("");

  const handleConfirm = async () => {
    if (!confirmConfig?.onConfirm || confirmConfig.confirmDisabled) return;
    try {
      await confirmConfig.onConfirm();
      closeConfirm();
    } catch (_error) {
      // Error notifications are handled in the action hook.
    }
  };


  const decisionCount = Math.max(
    0,
    Number(actions.totalBlockingIssues || 0) -
      Number(actions.safeFixableCount || 0),
  );
  const showRemainingCleanupState =
    Boolean(actions.safeFixResult) && Number(actions.safeFixableCount || 0) > 0;
  const hideRoutineDecisionItems =
    Number(actions.safeFixableCount || 0) > 0 && !showRemainingCleanupState;
  const shouldShowDecisionQueue =
    Boolean(actions.scanResult) &&
    !actions.isScanning &&
    !actions.isFixingSafe &&
    Number(actions.totalBlockingIssues || 0) > 0 &&
    (decisionCount > 0 || showRemainingCleanupState);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Data Health Check"
        subtitle="Review cleanup suggestions and resolve conflicts."
        className="mb-0"
      />

      <RoutineWorkflowSection
        scanResult={actions.scanResult}
        safeFixResult={actions.safeFixResult}
        isScanning={actions.isScanning}
        isFixingSafe={actions.isFixingSafe}
        safeFixableCount={actions.safeFixableCount}
        totalBlockingIssues={actions.totalBlockingIssues}
        lastRunError={actions.lastRunError}
        onRunScan={actions.handleScan}
        onRunSafeFix={actions.handleSafeFix}
      />

      {shouldShowDecisionQueue && (
        <DecisionReviewSection
          scanResult={actions.scanResult}
          blockingCategories={actions.blockingCategories}
          totalBlockingIssues={actions.totalBlockingIssues}
          expandedCategories={actions.expandedCategories}
          pendingActionKey={actions.pendingActionKey}
          pendingMergeConfirmationKey={actions.pendingMergeConfirmationKey}
          isFixingSafe={actions.isFixingSafe}
          onToggleCategory={actions.toggleCategory}
          onRunSafeFix={actions.handleSafeFix}
          onMergeDuplicate={actions.handleMergeDuplicate}
          onCancelMergeConfirmation={actions.cancelMergeConfirmation}
          onMarkDuplicateAsDistinct={actions.handleMarkDuplicateAsDistinct}
          onRepairSpaceIssue={actions.handleRepairSpaceIssue}
          onMarkConflictAsDistinct={actions.handleMarkConflictAsDistinct}
          onCopyValue={actions.handleCopyValue}
          hideRoutineItems={hideRoutineDecisionItems}
          showRemainingCleanupState={showRemainingCleanupState}
        />
      )}

      {isOwner && (
        <RareRepairToolsSection
          isOpen={isRareOpen}
          onToggleOpen={() => setIsRareOpen((prev) => !prev)}
          isUnlocked={isRareUnlocked}
          onUnlock={() => {
            setIsRareUnlocked(true);
            showNotification?.(
              "warning",
              "Support Tools Shown",
              "Use these tools only with support guidance.",
            );
          }}
          termOptions={termOptions}
          baselinePreviewReport={actions.baselinePreviewReport}
          isLoadingBaselinePreview={actions.isLoadingBaselinePreview}
          onLoadBaselinePreview={actions.loadBaselinePreview}
          baselineReport={actions.baselineReport}
          isRunningBaseline={actions.isRunningBaseline}
          onRequestBaselineConfirm={() => setConfirmType("baseline")}
          termCode={actions.termCode}
          setTermCode={actions.setTermCode}
          termRepairPreviewReport={actions.termRepairPreviewReport}
          isLoadingTermRepairPreview={actions.isLoadingTermRepairPreview}
          onLoadTermRepairPreview={actions.loadTermRepairPreview}
          termRepairReport={actions.termRepairReport}
          isRunningTermRepair={actions.isRunningTermRepair}
          onRunTermRepair={() => setConfirmType("term")}
          locationPreview={actions.locationPreview}
          locationApplyReport={actions.locationApplyReport}
          isLoadingLocationPreview={actions.isLoadingLocationPreview}
          isApplyingLocationMigration={actions.isApplyingLocationMigration}
          onLoadLocationPreview={actions.loadLocationPreview}
          onRequestLocationConfirm={() => setConfirmType("location")}
          directorMigrationPreview={actions.directorMigrationPreview}
          directorMigrationReport={actions.directorMigrationReport}
          isLoadingDirectorMigrationPreview={actions.isLoadingDirectorMigrationPreview}
          isApplyingDirectorMigration={actions.isApplyingDirectorMigration}
          onLoadDirectorMigrationPreview={actions.loadDirectorMigrationPreview}
          onRequestDirectorMigrationConfirm={() => setConfirmType("directors")}
          reviewTerm={actions.reviewTerm}
          setReviewTerm={actions.setReviewTerm}
          importReview={actions.importReview}
          isReviewingImports={actions.isReviewingImports}
          onReviewImports={actions.reviewImports}
          baylorIdCleanupPreview={actions.baylorIdCleanupPreview}
          baylorIdCleanupReport={actions.baylorIdCleanupReport}
          isLoadingBaylorIdCleanupPreview={
            actions.isLoadingBaylorIdCleanupPreview
          }
          isApplyingBaylorIdCleanup={actions.isApplyingBaylorIdCleanup}
          onLoadBaylorIdCleanupPreview={actions.loadBaylorIdCleanupPreview}
          onRequestBaylorIdCleanupConfirm={() =>
            setConfirmType("baylor-id-cleanup")
          }
        />
      )}

      <ConfirmDialog
        isOpen={Boolean(confirmConfig)}
        variant={confirmConfig?.variant || "warning"}
        title={confirmConfig?.title || "Confirm"}
        message={confirmConfig?.message || "Are you sure?"}
        confirmText={confirmConfig?.confirmText || "Confirm"}
        cancelText="Cancel"
        confirmDisabled={Boolean(confirmConfig?.confirmDisabled)}
        onConfirm={handleConfirm}
        onCancel={closeConfirm}
        icon={ShieldAlert}
      />
    </div>
  );
};

export default DataCleanupRepairsPage;
