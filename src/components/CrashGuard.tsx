import React from 'react';

interface CrashGuardProps {
  /** What stopped working, such as "This panel". */
  name: string;
  /** Another value here tries again, such as when the user opens another tab. */
  resetKey?: unknown;
  /** More that the user can do, next to reloading. */
  actions?: React.ReactNode;
  children: React.ReactNode;
}

const isDownloadProblem = (error: unknown) => /dynamically imported module|module script failed|Failed to fetch|preload CSS/i.test(String((error as Error)?.message));

/** Keeps the rest of the app working when one part of it fails, and says so. */
export class CrashGuard extends React.Component<CrashGuardProps, { error: unknown }> {
  declare props: CrashGuardProps;
  declare setState: React.Component<CrashGuardProps, { error: unknown }>['setState'];
  state: { error: unknown } = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return { error: error ?? new Error('Unknown error') };
  }

  componentDidUpdate(before: CrashGuardProps) {
    if (this.state.error && before.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  render() {
    if (!this.state.error) return this.props.children;
    const needsDownload = isDownloadProblem(this.state.error);
    return (
      <div role="alert" className="grid place-items-center content-center gap-3 min-h-40 p-6 rounded-xl border border-zinc-700 bg-zinc-900 text-center">
        <p className="text-sm font-bold text-zinc-100">{needsDownload ? `${this.props.name} could not be loaded` : `${this.props.name} stopped working`}</p>
        <p className="max-w-md text-xs text-zinc-300">
          {needsDownload ? 'Check your connection, then reload. This also happens when the app was just updated.' : 'Your saved data is safe. Reload the app to try again.'}
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          <button type="button" className="replay-button" onClick={() => window.location.reload()}>Reload</button>
          {this.props.actions}
        </div>
      </div>
    );
  }
}
