import React, { useState } from 'react';
import { Credentials } from '../brokers/broker';
import { Importer } from '../brokers/importer';

/** What the fields need to know of a broker. */
type Asked = Pick<Importer, 'name' | 'regions' | 'labels' | 'isPublic' | 'needsAccountId'>;

export const field = 'w-full bg-zinc-950 border border-zinc-800 text-zinc-200 text-xs rounded-lg px-3 h-10';
export const primary = 'sidebar-primary h-10 px-5 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed';

export const Labelled: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <label className="block space-y-1.5">
    <span className="block text-xs text-zinc-400">{label}</span>
    {children}
  </label>
);

const EMPTY = { apiKey: '', secret: '', passphrase: '', accountId: '' };

/** What the trader types in to connect an account at a broker. */
export function useCredentials({ regions, labels, needsAccountId }: Asked) {
  const [region, setRegion] = useState(Object.keys(regions)[0]);
  const [typed, setTyped] = useState(EMPTY);
  const credentials: Credentials = { region, apiKey: typed.apiKey.trim(), secret: typed.secret.trim(), passphrase: typed.passphrase, accountId: typed.accountId.trim() };
  return {
    credentials, typed, setRegion,
    set: (name: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement>) => setTyped({ ...typed, [name]: e.target.value }),
    clear: () => setTyped(EMPTY),
    isComplete: Boolean(credentials.apiKey && (!labels.secret || credentials.secret) && (!labels.passphrase || credentials.passphrase) && (!needsAccountId || credentials.accountId)),
  };
}

interface CredentialFieldsProps {
  broker: Asked;
  form: ReturnType<typeof useCredentials>;
  /** Comes before the name of the key, to tell two forms on one page apart. */
  prefix?: string;
  hasRegions: boolean;
}

export const CredentialFields: React.FC<CredentialFieldsProps> = ({ broker: { name, regions, labels, isPublic }, form, prefix = '', hasRegions }) => (
  <>
    {hasRegions && Object.keys(regions).length > 1 && (
      <Labelled label={`${name} region`}>
        <select value={form.credentials.region} onChange={e => form.setRegion(e.target.value)} className={field}>
          {Object.keys(regions).map(id => <option key={id} value={id}>{regions[id].name}</option>)}
        </select>
      </Labelled>
    )}
    <Labelled label={`${prefix}${labels.apiKey}`}>
      <input type={labels.secret || isPublic ? 'text' : 'password'} value={form.typed.apiKey} onChange={form.set('apiKey')} autoComplete="off" spellCheck={false} className={field} />
    </Labelled>
    {labels.secret && (
      <Labelled label={`${prefix}${labels.secret}`}>
        <input type="password" value={form.typed.secret} onChange={form.set('secret')} autoComplete="off" className={field} />
      </Labelled>
    )}
    {labels.passphrase && (
      <Labelled label={labels.passphrase}>
        <input type="password" value={form.typed.passphrase} onChange={form.set('passphrase')} autoComplete="off" className={field} />
      </Labelled>
    )}
    {labels.accountId && (
      <Labelled label={labels.accountId}>
        <input type="text" value={form.typed.accountId} onChange={form.set('accountId')} autoComplete="off" spellCheck={false} className={field} />
      </Labelled>
    )}
  </>
);
