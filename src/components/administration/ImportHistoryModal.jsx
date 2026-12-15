import { useState, useEffect } from 'react';
import {
  RotateCcw,
  Clock,
  CheckCircle,
  Trash2,
  Eye,
  Calendar,
  Users,
  MapPin,
  Database,
  AlertTriangle,
  Loader2,
} from 'lucide-react';
import { getImportTransactions, rollbackTransaction, deleteTransaction } from '../../utils/import/core';
import { buildGroupedChanges } from '../../utils/import/transaction-model';
import Modal from '../shared/Modal';
import ConfirmDialog from '../shared/ConfirmDialog';
import { getUserFacingErrorMessage } from '../../utils/errorMessages';

const getCollectionChangeCount = (groupedChanges, collection) => (
  Object.values(groupedChanges[collection] || { added: [], modified: [], deleted: [] })
    .reduce((sum, arr) => sum + arr.length, 0)
);

const ImportHistoryModal = ({
  onClose,
  showNotification,
  onDataRefresh,
  onResumePreview,
  onDeletePreview,
  initialSelectedTransactionId = "",
}) => {
  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [rollbackError, setRollbackError] = useState("");
  const [selectedTransaction, setSelectedTransaction] = useState(null);
  const [isRollingBack, setIsRollingBack] = useState(false);
  const [showConfirmRollback, setShowConfirmRollback] = useState(null);
  const [deletePreviewId, setDeletePreviewId] = useState("");
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    loadTransactions();
  }, []);

  useEffect(() => {
    if (!Array.isArray(transactions) || transactions.length === 0) {
      setSelectedTransaction(null);
      return;
    }

    if (initialSelectedTransactionId) {
      const initialMatch = transactions.find(
        (transaction) => transaction.id === initialSelectedTransactionId,
      );
      if (initialMatch) {
        setSelectedTransaction(initialMatch);
        return;
      }
    }

    setSelectedTransaction((current) => {
      if (!current?.id) return transactions[0];
      const refreshedCurrent = transactions.find(
        (transaction) => transaction.id === current.id,
      );
      return refreshedCurrent || transactions[0];
    });
  }, [transactions, initialSelectedTransactionId]);

  const loadTransactions = async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const allTransactions = await getImportTransactions();
      // Sort by timestamp, most recent first
      const sorted = allTransactions.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
      setTransactions(sorted);
    } catch (error) {
      console.error('Error loading transactions:', error);
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  };

  const handleRollback = async (transactionId) => {
    setIsRollingBack(true);
    try {
      await rollbackTransaction(transactionId);
      showNotification('success', 'Import Rolled Back', 'The recorded import changes were reversed.');
      await loadTransactions();
      try {
        await onDataRefresh?.();
      } catch {
        showNotification('warning', 'Rollback saved', 'Reload the dashboard to see the restored records.');
      }
      setShowConfirmRollback(null);
    } catch (error) {
      console.error('Error rolling back transaction:', error);
      setRollbackError(getUserFacingErrorMessage(error, 'Could not roll back this import. Review the history and try again.'));
      setShowConfirmRollback(null);
    } finally {
      setIsRollingBack(false);
    }
  };

  const handleDeleteTransaction = async (transactionId) => {
    if (deleting || !transactionId) return;
    setDeleting(true);
    try {
      await deleteTransaction(transactionId);
      onDeletePreview?.(transactionId);
      await loadTransactions();
      showNotification('success', 'Transaction Deleted', 'Import record has been removed');
    } catch (error) {
      console.error('Error deleting transaction:', error);
      showNotification('error', 'Delete Failed', getUserFacingErrorMessage(error, 'Could not delete this preview.'));
    } finally {
      setDeletePreviewId("");
      setDeleting(false);
    }
  };

  const formatDate = (timestamp) => {
    return new Date(timestamp).toLocaleString();
  };

  const getStatusColor = (status) => {
    switch (status) {
      case 'committed': return 'text-baylor-green bg-baylor-green/10';
      case 'rolled_back': return 'text-red-600 bg-red-50';
      case 'preview': return 'text-baylor-gold bg-baylor-gold/10';
      case 'partial': return 'text-orange-700 bg-orange-100';
      case 'failed':
      case 'failed_integrity':
        return 'text-red-700 bg-red-100';
      default: return 'text-gray-600 bg-gray-50';
    }
  };

  const getStatusIcon = (status) => {
    switch (status) {
      case 'committed': return CheckCircle;
      case 'rolled_back': return RotateCcw;
      case 'preview': return Clock;
      case 'partial':
      case 'failed':
      case 'failed_integrity':
      default:
        return AlertTriangle;
    }
  };

  const getStatusLabel = (status) => {
    switch (status) {
      case 'committed': return 'Applied';
      case 'rolled_back': return 'Rolled Back';
      case 'preview': return 'Preview Only';
      case 'partial': return 'Partially Applied';
      case 'failed': return 'Failed';
      case 'failed_integrity': return 'Integrity Finalization Failed';
      default: return status;
    }
  };

  const getCollectionIcon = (collection) => {
    switch (collection) {
      case 'schedules': return Calendar;
      case 'people': return Users;
      case 'rooms': return MapPin;
      default: return Database;
    }
  };

  const TransactionDetails = ({ transaction }) => {
    const allChanges = transaction.getAllChanges().filter((change) =>
      transaction.status === 'preview' || (change.applied && !change.noop));
    const groupedChanges = buildGroupedChanges(allChanges);

    return (
      <div className="space-y-4">
        <div className="grid grid-cols-3 gap-4 text-center">
          <div>
            <div className="text-lg font-bold text-green-600">
              {getCollectionChangeCount(groupedChanges, 'schedules')}
            </div>
            <div className="text-sm text-gray-600">Schedule Changes</div>
          </div>
          <div>
            <div className="text-lg font-bold text-baylor-green">
              {getCollectionChangeCount(groupedChanges, 'people')}
            </div>
            <div className="text-sm text-gray-600">People Changes</div>
          </div>
          <div>
            <div className="text-lg font-bold text-baylor-gold">
              {getCollectionChangeCount(groupedChanges, 'rooms')}
            </div>
            <div className="text-sm text-gray-600">Room Changes</div>
          </div>
        </div>

        <div className="space-y-3">
          {Object.entries(groupedChanges).map(([collection, actions]) => {
            const CollectionIcon = getCollectionIcon(collection);
            const hasChanges = Object.values(actions).some(arr => arr.length > 0);

            if (!hasChanges) return null;

            return (
              <div key={collection} className="border border-gray-200 rounded-lg p-3">
                <div className="flex items-center space-x-2 mb-2">
                  <CollectionIcon className="w-4 h-4 text-gray-600" />
                  <span className="font-medium text-gray-900 capitalize">{collection}</span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-sm">
                  <div className="text-center">
                    <div className="font-semibold text-green-600">{actions.added.length}</div>
                    <div className="text-gray-600">Added</div>
                  </div>
                  <div className="text-center">
                    <div className="font-semibold text-baylor-green">{actions.modified.length}</div>
                    <div className="text-gray-600">Modified</div>
                  </div>
                  <div className="text-center">
                    <div className="font-semibold text-red-600">{actions.deleted.length}</div>
                    <div className="text-gray-600">Deleted</div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const ConfirmRollbackModal = ({ transaction, onConfirm, onCancel, isLoading }) => (
    <Modal isOpen onClose={onCancel} size="sm" showClose={false} closeOnEsc={!isLoading} closeOnOverlayClick={!isLoading} bodyClassName="p-6">
      <div className="flex items-center space-x-3 mb-4">
        <div className="p-2 bg-red-100 rounded-lg">
          <AlertTriangle className="w-6 h-6 text-red-600" />
        </div>
        <div>
          <h3 className="text-lg font-semibold text-gray-900">Confirm Rollback</h3>
          <p className="text-sm text-gray-600">Reverse the recorded changes from this import.</p>
        </div>
      </div>

      <div className="mb-6">
        <p className="text-gray-700 mb-3">
          Are you sure you want to roll back the import for <strong>{transaction.semester}</strong>?
        </p>
        <p className="flex gap-2 text-sm text-gray-600 bg-red-50 p-3 rounded-lg">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
          <span>
            This removes records the import created and restores fields it changed.
            If a later edit conflicts, the entire rollback stops. This action cannot be undone.
          </span>
        </p>
      </div>

      <div className="flex items-center justify-end space-x-3">
        <button
          onClick={onCancel}
          disabled={isLoading}
          className="px-4 py-2 border border-gray-300 rounded-lg text-gray-700 hover:bg-gray-50 transition-colors"
        >
          Cancel
        </button>
        <button
          onClick={onConfirm}
          disabled={isLoading}
          className="px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors disabled:opacity-50 flex items-center space-x-2"
        >
          {isLoading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Rolling Back…</span>
            </>
          ) : (
            <>
              <RotateCcw className="w-4 h-4" />
              <span>Roll Back Import</span>
            </>
          )}
        </button>
      </div>
    </Modal>
  );

  return (
    <>
      <Modal
        isOpen
        onClose={onClose}
        size="lg"
        title="Import History"
        subtitle="Review imports and resume saved previews."
        closeOnEsc={!showConfirmRollback && !deletePreviewId}
        bodyClassName="flex flex-col overflow-y-auto"
      >
        {rollbackError && <p role="alert" className="px-4 py-2 text-sm text-red-700">{rollbackError}</p>}
        {loading ? (
          <p className="p-5" role="status">Loading imports…</p>
        ) : loadError ? (
          <div className="p-5 space-y-3">
            <p role="alert">Could not load import history.</p>
            <button className="btn-secondary" onClick={loadTransactions}>Try again</button>
          </div>
        ) : transactions.length === 0 ? (
              <div className="flex items-center justify-center h-full">
                <div className="text-center">
                  <Database className="w-12 h-12 text-gray-400 mx-auto mb-4" />
                  <h3 className="text-lg font-semibold text-gray-900 mb-2">No Import History</h3>
                  <p className="text-gray-600">No imports have been performed yet.</p>
                </div>
              </div>
            ) : (
              <div className="flex min-h-0 flex-col sm:flex-row">
                {/* Transaction List */}
                <div className="max-h-[28vh] sm:max-h-none sm:w-1/2 border-r border-gray-200 overflow-y-auto">
                  <div className="p-4">
                    <h3 className="font-semibold text-gray-900 mb-3">Import Transactions</h3>
                    <div className="space-y-3">
                      {transactions.map((transaction) => {
                        const StatusIcon = getStatusIcon(transaction.status);
                        return (
                          <button
                            type="button"
                            key={transaction.id}
                            aria-pressed={selectedTransaction?.id === transaction.id}
                            onClick={() => { setSelectedTransaction(transaction); setRollbackError(""); }}
                            className={`block w-full text-left p-4 border rounded-lg cursor-pointer transition-colors ${selectedTransaction?.id === transaction.id
                                ? 'border-baylor-green bg-baylor-green/5'
                                : 'border-gray-200 hover:border-gray-300'
                              }`}
                          >
                            <div className="flex items-center justify-between mb-2">
                              <div className="flex items-center space-x-2">
                                <StatusIcon className="w-4 h-4 text-gray-600" />
                                <span className="font-medium text-gray-900">
                                  {transaction.semester}
                                </span>
                              </div>
                              <span className={`px-2 py-1 rounded-full text-xs font-medium ${getStatusColor(transaction.status)}`}>
                                {getStatusLabel(transaction.status)}
                              </span>
                            </div>
                            <div className="text-sm text-gray-600 mb-2">
                              {formatDate(transaction.timestamp)}
                            </div>
                            <div className="text-sm text-gray-700">
                              {transaction.stats.totalChanges} changes
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Transaction Details */}
                <div className="sm:w-1/2 overflow-y-auto">
                  {selectedTransaction ? (
                    <div className="p-4">
                      <div className="flex flex-wrap gap-2 items-center justify-between mb-4">
                        <h3 className="font-semibold text-gray-900">Import Details</h3>
                        <div className="flex items-center space-x-2">
                          {['committed', 'partial', 'failed', 'failed_integrity'].includes(selectedTransaction.status) && (
                            <button
                              onClick={() => { setRollbackError(""); setShowConfirmRollback(selectedTransaction); }}
                              className="px-3 py-1 bg-red-100 text-red-700 rounded-lg hover:bg-red-200 transition-colors text-sm flex items-center space-x-1"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Roll Back</span>
                            </button>
                          )}
                          {selectedTransaction.status === 'preview' && (
                            <>
                              {onResumePreview && (
                                <button
                                  type="button"
                                  className="btn-secondary"
                                  onClick={() => onResumePreview(selectedTransaction)}
                                >
                                  Resume Preview
                                </button>
                              )}
                              <button
                                onClick={() => setDeletePreviewId(selectedTransaction.id)}
                                className="px-3 py-1 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 transition-colors text-sm flex items-center space-x-1"
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>Delete</span>
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="space-y-4">
                        <div className="bg-gray-50 rounded-lg p-4">
                          <div className="grid grid-cols-2 gap-4 text-sm">
                            <div>
                              <span className="font-medium text-gray-600">Type:</span>
                              <span className="ml-2 text-gray-900 capitalize">{selectedTransaction.type}</span>
                            </div>
                            <div>
                              <span className="font-medium text-gray-600">Semester:</span>
                              <span className="ml-2 text-gray-900">{selectedTransaction.semester}</span>
                            </div>
                            <div>
                              <span className="font-medium text-gray-600">Date:</span>
                              <span className="ml-2 text-gray-900">{formatDate(selectedTransaction.timestamp)}</span>
                            </div>
                            <div>
                              <span className="font-medium text-gray-600">Status:</span>
                              <span className={`ml-2 px-2 py-1 rounded-full text-xs font-medium ${getStatusColor(selectedTransaction.status)}`}>
                                {getStatusLabel(selectedTransaction.status)}
                              </span>
                            </div>
                          </div>
                        </div>

                        <TransactionDetails transaction={selectedTransaction} />

                        {selectedTransaction.status === 'rolled_back' && (
                          <div className="bg-green-50 border border-green-200 rounded-lg p-4">
                            <div className="flex items-center space-x-2">
                              <CheckCircle className="w-4 h-4 text-green-700" />
                              <span className="text-sm font-medium text-green-800">
                                Rollback completed
                              </span>
                            </div>
                            {selectedTransaction.rollbackVerification && (
                              <div className="text-xs text-green-900 mt-2">
                                Checked {selectedTransaction.rollbackVerification.checked || 0} applied change
                                {(selectedTransaction.rollbackVerification.checked || 0) === 1 ? '' : 's'}.
                              </div>
                            )}
                          </div>
                        )}

                        {selectedTransaction.status === 'failed' && selectedTransaction.rollbackError && (
                          <div className="bg-red-50 border border-red-200 rounded-lg p-4">
                            <div className="flex items-center space-x-2">
                              <AlertTriangle className="w-4 h-4 text-red-700" />
                              <span className="text-sm font-medium text-red-800">
                                Last rollback attempt failed
                              </span>
                            </div>
                            <p className="text-sm text-red-700 mt-1">
                              {selectedTransaction.rollbackError}
                            </p>
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center justify-center h-full">
                      <div className="text-center">
                        <Eye className="w-8 h-8 text-gray-400 mx-auto mb-2" />
                        <p className="text-gray-600">Select an import to view details</p>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(deletePreviewId)}
        title="Delete saved preview?"
        message="The preview will disappear from Import History. Department records will stay unchanged."
        variant="danger"
        confirmText="Delete preview"
        confirmDisabled={deleting}
        onConfirm={() => handleDeleteTransaction(deletePreviewId)}
        onCancel={() => !deleting && setDeletePreviewId("")}
      />

      {/* Confirm Rollback Modal */}
      {showConfirmRollback && (
        <ConfirmRollbackModal
          transaction={showConfirmRollback}
          onConfirm={() => handleRollback(showConfirmRollback.id)}
          onCancel={() => setShowConfirmRollback(null)}
          isLoading={isRollingBack}
        />
      )}
    </>
  );
};

export default ImportHistoryModal; 
