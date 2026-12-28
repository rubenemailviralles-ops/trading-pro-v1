import React, { useState, useSyncExternalStore } from 'react';
import { AlertCircle, Download, RefreshCw } from 'lucide-react';
import { getSaveStatus, retryFailedSaves, subscribeSaveStatus } from '../storage';

interface SaveStatusBannerProps {
  onDownloadBackup: () => void;
}

/** Shown for as long as any change could not be written to browser storage. */
export const SaveStatusBanner: React.FC<SaveStatusBannerProps> = ({ onDownloadBackup }) => {
  const { failedKeys } = useSyncExternalStore(subscribeSaveStatus, getSaveStatus);
  const [isRetrying, setIsRetrying] = useState(false);

  if (failedKeys.length === 0) return null;

  const handleRetry = async () => {
    setIsRetrying(true);
    await retryFailedSaves();
    setIsRetrying(false);
  };

  return (
    <div
      id="save-status-banner"
      role="alert"
      className="fixed bottom-20 lg:bottom-4 inset-x-4 z-[100] mx-auto max-w-2xl bg-zinc-950 border border-rose-500 rounded-xl p-4 shadow-2xl text-left"
    >
      <div className="flex items-start gap-3">
        <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
        <div className="space-y-3">
          <div className="space-y-1">
            <p className="text-sm font-bold text-zinc-100">Your latest changes are not saved</p>
            <p className="text-xs text-zinc-300 leading-relaxed">
              This browser could not store them, most likely because its storage or your disk is full.
              Keep this tab open and download a backup so nothing is lost. Then free up disk space or
              delete entries with large screenshots, and try again.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onDownloadBackup}
              className="flex items-center gap-1.5 bg-emerald-500 hover:bg-emerald-600 text-black text-xs font-bold px-3 py-1.5 rounded-lg cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download backup</span>
            </button>
            <button
              type="button"
              onClick={handleRetry}
              disabled={isRetrying}
              className="flex items-center gap-1.5 bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-100 text-xs font-bold px-3 py-1.5 rounded-lg cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Try again</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
