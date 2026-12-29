import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { CloudOff, Download, LogOut, RefreshCw } from 'lucide-react';
import { Backup, downloadBackup } from '../backupFile';
import { flush } from '../storage';
import { cloudApi } from './api';
import { isCloudOn } from './config';
import { readJoinedBackup, signedInProfile } from './profile';
import { signOut } from './signOut';
import { getSyncStatus, subscribeSyncStatus, sync } from './sync';

const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** Who is signed in, and whether everything is saved online. */
export const ProfileSettings: React.FC = () => {
  const status = useSyncExternalStore(subscribeSyncStatus, getSyncStatus);
  const [user] = useState(signedInProfile);
  const [isLeaving, setIsLeaving] = useState<'saving' | 'unsaved' | null>(null);
  const [joined, setJoined] = useState<Backup>();
  useEffect(() => { if (isCloudOn) readJoinedBackup().then(setJoined, () => undefined); }, []);
  if (!isCloudOn || !user) return null;

  const leave = async () => {
    setIsLeaving('saving');
    if (await flush() && await sync(cloudApi(user.id))) await signOut();
    else setIsLeaving('unsaved');
  };
  const button = 'h-10 px-3.5 rounded-lg border border-zinc-800 hover:border-zinc-600 text-[13px] font-medium text-zinc-200 flex items-center gap-2 cursor-pointer disabled:opacity-60';

  return (
    <section aria-label="Profile" className="space-y-3 text-left">
      <div>
        <h4 className="text-[13px] font-semibold text-zinc-100 break-all">{user.email}</h4>
        <p role="status" className={`mt-0.5 text-xs ${status.phase === 'failed' ? 'text-amber-400' : 'text-zinc-400'}`}>
          {status.phase === 'failed' ? status.message : status.at ? `Saved to your profile at ${clock(status.at)}.` : 'Saving to your profile…'}
        </p>
      </div>
      {isLeaving === 'unsaved' ? (
        <div className="p-3 rounded-lg border border-amber-500/40 space-y-3">
          <p className="text-xs leading-relaxed text-zinc-300">Your latest changes are not online yet. They stay on this device and are sent the next time you sign in here.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={signOut} className={button}>Sign out anyway</button>
            <button type="button" onClick={() => setIsLeaving(null)} className={button}>Stay signed in</button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {status.needsSignIn
            ? <button type="button" onClick={signOut} className={button}>Sign in again</button>
            : <button type="button" disabled={status.phase === 'syncing'} onClick={() => sync(cloudApi(user.id))} className={button}><RefreshCw className="w-3.5 h-3.5" />Sync now</button>}
          <button type="button" disabled={isLeaving !== null} onClick={leave} className={button}><LogOut className="w-3.5 h-3.5" />Sign out</button>
        </div>
      )}
      {joined && (
        <button type="button" onClick={() => downloadBackup(joined, 'before_first_sync')} className="flex items-center gap-1.5 text-xs text-zinc-400 hover:text-zinc-200 underline underline-offset-4 decoration-zinc-700 cursor-pointer">
          <Download className="w-3.5 h-3.5" />Download this device’s data from before its first sync
        </button>
      )}
    </section>
  );
};

/** Syncing has stopped until the trader signs in again. Everything keeps working on this device. */
export const SignedOutNotice: React.FC = () => {
  const { needsSignIn } = useSyncExternalStore(subscribeSyncStatus, getSyncStatus);
  if (!needsSignIn) return null;
  return (
    <div role="alert" className="fixed bottom-20 lg:bottom-4 inset-x-4 z-40 mx-auto max-w-md flex items-center gap-3 p-3 rounded-xl border border-zinc-700 bg-zinc-900 shadow-2xl text-left">
      <CloudOff className="w-4 h-4 text-amber-400 shrink-0" />
      <p className="text-[13px] text-zinc-200 mr-auto">Syncing is paused. Sign in again to continue.</p>
      <button type="button" onClick={signOut} className="shrink-0 text-[13px] font-semibold text-zinc-100 underline underline-offset-4 cursor-pointer">Sign in</button>
    </div>
  );
};
