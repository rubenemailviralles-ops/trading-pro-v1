import React, { useEffect } from 'react';

/** Shown instead of the app when its saved data cannot be read, so it never starts empty by mistake. */
export const LoadError: React.FC<{ error: unknown }> = ({ error }) => {
  useEffect(() => console.error('Could not open saved data', error), [error]);
  return (
    <div role="alert" className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-lg font-bold">Your saved data could not be opened</h1>
      <p className="text-sm text-zinc-300 max-w-md">
        Nothing has been changed or deleted. Close other tabs of this app, then reload. If this keeps happening, restart your browser.
      </p>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="bg-emerald-500 hover:bg-emerald-600 text-black text-sm font-bold px-4 py-2 rounded-lg cursor-pointer"
      >
        Reload
      </button>
    </div>
  );
};
