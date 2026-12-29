import React, { useEffect, useState } from 'react';
import { ArrowLeft, Download, Eye, EyeOff, Loader2, TrendingUp } from 'lucide-react';
import { downloadBackup } from '../backupFile';
import { LoadError } from '../components/LoadError';
import { hasLargeStorage, loadAppData } from '../storage';
import { auth, cloudApi, CloudError, createProfile, sendPasswordLink, setPassword, signIn, User } from './api';
import { finishSwitch, keepJoinedBackup, LAST_EMAIL, onProfileChanged, releaseData, rememberProfile, signedInProfile, switchTo } from './profile';
import { SignedOutNotice } from './ProfileSettings';
import { countOwn } from './records';
import { signOut } from './signOut';
import { getSyncStatus, hasSynced, keepSyncing, readVault, restoreClearedSettings, sync } from './sync';

/** Missing for a profile that has synced only when the browser cleared its settings. */
const SETTINGS_OF = 'settings_of';
// Read before the sign-in code takes it out of the address
const isConfirmLink = /type=signup/.test(window.location.hash);
const MIN_PASSWORD = 8;

const Page: React.FC<{ title: string; text?: React.ReactNode; children: React.ReactNode }> = ({ title, text, children }) => (
  <main className="app-shell min-h-screen text-zinc-100 grid place-items-center p-5 text-left">
    <div className="w-full max-w-sm">
      <div className="flex items-center gap-2.5 mb-8">
        <span className="app-mark"><TrendingUp className="w-4 h-4" /></span>
        <span className="text-sm font-semibold">Trading Pro</span>
      </div>
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      {text && <p className="mt-2 text-sm leading-relaxed text-zinc-400">{text}</p>}
      <div className="mt-6 space-y-4">{children}</div>
    </div>
  </main>
);

const Problem: React.FC<{ text: string }> = ({ text }) => (text ? <p role="alert" className="text-sm text-rose-400">{text}</p> : null);

const mainButton = 'sidebar-primary w-full h-11 rounded-lg text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 disabled:cursor-default';
const sideButton = 'w-full h-11 rounded-lg border border-zinc-800 hover:border-zinc-600 text-sm font-medium text-zinc-200 flex items-center justify-center gap-2 cursor-pointer';
const linkButton = 'text-sm text-zinc-300 underline underline-offset-4 decoration-zinc-600 hover:text-zinc-100 cursor-pointer py-1';
const inputStyle = 'w-full h-11 px-3 rounded-lg bg-zinc-950 border border-zinc-800 focus:border-purple-400 outline-none text-base text-zinc-100';

const PasswordField: React.FC<{ value: string; onChange: (value: string) => void; label: string; isNew: boolean }> = ({ value, onChange, label, isNew }) => {
  const [isShown, setIsShown] = useState(false);
  return (
    <div>
      <label htmlFor="profile-password" className="block text-[13px] text-zinc-300 mb-1.5">{label}</label>
      <div className="relative">
        <input
          id="profile-password" name="password" type={isShown ? 'text' : 'password'} required minLength={isNew ? MIN_PASSWORD : undefined}
          autoComplete={isNew ? 'new-password' : 'current-password'} value={value} onChange={e => onChange(e.target.value)} className={`${inputStyle} pr-12`}
        />
        <button type="button" aria-label={isShown ? 'Hide password' : 'Show password'} onClick={() => setIsShown(!isShown)} className="absolute inset-y-0 right-0 w-11 grid place-items-center text-zinc-400 hover:text-zinc-100 cursor-pointer">
          {isShown ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
        </button>
      </div>
      {isNew && <p className="mt-1.5 text-xs text-zinc-500">At least {MIN_PASSWORD} characters.</p>}
    </div>
  );
};

type View = 'create' | 'signIn' | 'forgot' | 'confirmEmail' | 'linkSent';

export const SignIn: React.FC<{ onSignedIn: (user: User) => Promise<void> }> = ({ onSignedIn }) => {
  const [view, setView] = useState<View>(() => (localStorage.getItem(LAST_EMAIL) ? 'signIn' : 'create'));
  const [email, setEmail] = useState(() => localStorage.getItem(LAST_EMAIL) ?? '');
  const [password, setPasswordText] = useState('');
  const [problem, setProblem] = useState('');
  const [isBusy, setIsBusy] = useState(false);

  const go = (next: View) => { setProblem(''); setView(next); };
  const run = async (work: () => Promise<void>) => {
    setIsBusy(true);
    setProblem('');
    try {
      await work();
    } catch (e) {
      if (!(e instanceof CloudError)) console.error('Sign-in failed', e);
      setProblem(e instanceof CloudError ? e.message : 'Something went wrong. Try again.');
    }
    setIsBusy(false);
  };
  const enter = async () => onSignedIn(await signIn(email.trim(), password));

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (isBusy) return;
    void run(async () => {
      if (view === 'forgot') {
        await sendPasswordLink(email.trim());
        go('linkSent');
      } else if (view === 'create') {
        const user = await createProfile(email.trim(), password);
        if (user) await onSignedIn(user);
        else go('confirmEmail');
      } else await enter();
    });
  };
  const wait = isBusy && <Loader2 className="w-4 h-4 animate-spin" />;

  if (view === 'confirmEmail') return (
    <Page title="Check your email" text={<>We sent a link to <strong className="text-zinc-200">{email.trim()}</strong>. Open it on any device to confirm that the address is yours, then come back here.</>}>
      <Problem text={problem} />
      <button type="button" disabled={isBusy} onClick={() => run(enter)} className={mainButton}>{wait}I opened the link</button>
      <button type="button" onClick={() => go('create')} className={linkButton}>Use another email</button>
    </Page>
  );
  if (view === 'linkSent') return (
    <Page title="Check your email" text={<>If <strong className="text-zinc-200">{email.trim()}</strong> has a profile, a link to choose a new password is on its way. After that, sign in here with the new password.</>}>
      <button type="button" onClick={() => { setPasswordText(''); go('signIn'); }} className={mainButton}>Back to sign in</button>
    </Page>
  );

  const isNew = view === 'create';
  const [title, text, action] = {
    create: ['Create your profile', 'Your trades, backtests and journal are saved to your profile, and are the same on every device you sign in on.', 'Create profile'],
    signIn: ['Sign in', 'Your trades, backtests and journal are waiting in your profile.', 'Sign in'],
    forgot: ['Forgot your password?', 'Enter your email and we send you a link to choose a new one.', 'Send link'],
  }[view];
  return (
    <Page title={title} text={text}>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label htmlFor="profile-email" className="block text-[13px] text-zinc-300 mb-1.5">Email</label>
          <input id="profile-email" name="email" type="email" required autoComplete="username" autoCapitalize="none" value={email} onChange={e => setEmail(e.target.value)} className={inputStyle} />
        </div>
        {view !== 'forgot' && <PasswordField value={password} onChange={setPasswordText} label={isNew ? 'Choose a password' : 'Password'} isNew={isNew} />}
        <Problem text={problem} />
        <button type="submit" disabled={isBusy} className={mainButton}>{wait}{action}</button>
      </form>
      {view === 'forgot' ? (
        <button type="button" onClick={() => go('signIn')} className={`${linkButton} flex items-center gap-1.5`}><ArrowLeft className="w-3.5 h-3.5" />Back to sign in</button>
      ) : (
        <div className="flex flex-wrap justify-between gap-x-4 gap-y-1">
          <button type="button" onClick={() => go(isNew ? 'signIn' : 'create')} className={linkButton}>{isNew ? 'I already have a profile' : 'Create a new profile'}</button>
          {!isNew && <button type="button" onClick={() => go('forgot')} className={linkButton}>Forgot password</button>}
        </div>
      )}
    </Page>
  );
};

/** Opened from the link in a "forgot password" email. */
const NewPassword: React.FC<{ onDone: (user: User) => Promise<void> }> = ({ onDone }) => {
  const [password, setPasswordText] = useState('');
  const [problem, setProblem] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  return (
    <Page title="Choose a new password" text="You will use it on all your devices from now on.">
      <form
        className="space-y-4"
        onSubmit={async event => {
          event.preventDefault();
          setIsBusy(true);
          setProblem('');
          try {
            await onDone(await setPassword(password));
          } catch (e) {
            setProblem(e instanceof CloudError ? e.message : 'Something went wrong. Try again.');
          }
          setIsBusy(false);
        }}
      >
        <PasswordField value={password} onChange={setPasswordText} label="New password" isNew />
        <Problem text={problem} />
        <button type="submit" disabled={isBusy} className={mainButton}>{isBusy && <Loader2 className="w-4 h-4 animate-spin" />}Save password</button>
      </form>
    </Page>
  );
};

const plural = (count: number, one: string, many = `${one}s`) => (count === 0 ? [] : [`${count.toLocaleString('en-US')} ${count === 1 ? one : many}`]);

/** The first time a profile is used on this device: its data and that of the device become one. */
const Join: React.FC<{ user: User; onDone: () => void; onSignOut: () => Promise<void> }> = ({ user, onDone, onSignOut }) => {
  const [own] = useState(() => countOwn(readVault()));
  const parts = [...plural(own.liveTrades, 'live trade'), ...plural(own.systems, 'trading system'), ...plural(own.backtests, 'backtest'), ...plural(own.journalDays, 'journal day')];
  const [isStarted, setIsStarted] = useState(parts.length === 0);
  const [progress, setProgress] = useState('');
  const [problem, setProblem] = useState('');

  useEffect(() => {
    if (!isStarted) return;
    let isCurrent = true;
    setProblem('');
    void (async () => {
      try {
        if (parts.length > 0) await keepJoinedBackup();
      } catch (e) {
        console.error('Could not keep a copy', e);
        if (isCurrent) { setProblem('This device has no room for a safety copy of your trades. Save a backup file first.'); setIsStarted(false); }
        return;
      }
      const isDone = await sync(cloudApi(user.id), text => { if (isCurrent) setProgress(text); });
      if (!isCurrent) return;
      if (isDone) onDone();
      else { setProblem(getSyncStatus().message ?? ''); setIsStarted(false); }
    })();
    return () => { isCurrent = false; };
  }, [isStarted]);

  if (isStarted) return (
    <Page title="Getting everything ready" text="Keep the app open. This only takes long the first time.">
      <p role="status" className="flex items-center gap-2.5 text-sm text-zinc-300"><Loader2 className="w-4 h-4 animate-spin" />{progress || 'Connecting'}</p>
    </Page>
  );
  return (
    <Page
      title={parts.length > 0 ? 'Add this device’s trades?' : 'Could not connect'}
      text={parts.length > 0 && <>This device has {parts.join(', ').replace(/, ([^,]*)$/, ' and $1')}. They will be added to <strong className="text-zinc-200">{user.email}</strong> and combined with what is already there.</>}
    >
      <Problem text={problem} />
      <button type="button" onClick={() => setIsStarted(true)} className={mainButton}>{problem ? 'Try again' : 'Add them and continue'}</button>
      {parts.length > 0 && <button type="button" onClick={() => downloadBackup()} className={sideButton}><Download className="w-4 h-4" />Save a backup file first</button>}
      <button type="button" onClick={onSignOut} className={linkButton}>Use another profile</button>
    </Page>
  );
};

/** Shows the app to a profile that is signed in, and the sign-in screen to everyone else. */
export const ProfileGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user] = useState(signedInProfile);
  const [stage, setStage] = useState<'loading' | 'signIn' | 'join' | 'open' | 'newPassword'>('loading');
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    onProfileChanged(() => window.location.reload());
    const { data } = auth().onAuthStateChange(event => { if (event === 'PASSWORD_RECOVERY') setStage('newPassword'); });
    void (async () => {
      await finishSwitch();
      if (!user && isConfirmLink) {
        const session = (await auth().getSession()).data.session;
        if (session) return enter({ id: session.user.id, email: session.user.email ?? '' });
      }
      const next = user ? await openData(user) : 'signIn';
      setStage(current => (current === 'loading' ? next : current));
    })().catch(setError);
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => (stage === 'open' && user ? keepSyncing(cloudApi(user.id)) : undefined), [stage]);

  if (error) return <LoadError error={error} />;

  const enter = async (next: User) => {
    localStorage.setItem(LAST_EMAIL, next.email);
    await switchTo(next.id);
    rememberProfile(next);
    // A fresh start, so that nothing of another profile is left in memory
    window.location.reload();
    await new Promise(() => undefined);
  };

  if (stage === 'loading') return <div className="app-shell min-h-screen" />;
  if (stage === 'newPassword') return <NewPassword onDone={enter} />;
  if (stage === 'signIn') return <SignIn onSignedIn={enter} />;
  if (stage === 'join') return <Join user={user!} onDone={() => { localStorage.setItem(SETTINGS_OF, user!.id); setStage('open'); }} onSignOut={async () => { await releaseData(); await signOut(); }} />;
  return <>{children}<SignedOutNotice /></>;
};

async function openData(user: User): Promise<'open' | 'join'> {
  await switchTo(user.id);
  await loadAppData();
  if (!hasLargeStorage()) throw new Error('Profiles need IndexedDB');
  if (!(await hasSynced())) return 'join';
  if (localStorage.getItem(SETTINGS_OF) !== user.id) await restoreClearedSettings();
  localStorage.setItem(SETTINGS_OF, user.id);
  return 'open';
}
