import { binance } from './binance';
import { Broker, BrokerError, BrokerId, Credentials, TradeAccount, TradeKey } from './broker';
import { bybit } from './bybit';
import { bitget, blofin, dydx, hyperliquid, kraken, kucoin, mexc } from './crypto';
import { gate } from './gate';
import { toSigningKey } from './http';
import { Importer, ImporterId, ImportKey } from './importer';
import { oanda } from './oanda';
import { okx } from './okx';
import { alpaca, ibkr, tastytrade, topstepx, tradier, trading212 } from './stocks';

/** Every broker that trades can be sent to, the largest first. */
export const BROKERS: Broker[] = [binance, okx, bybit, gate, oanda];
export const brokerOf = (id: BrokerId): Broker => BROKERS.find(b => b.id === id)!;

/** Every broker that closed trades can be imported from automatically. */
export const IMPORTERS: Importer[] = [
  ...BROKERS.map((b): Importer => ({
    ...b, importPage: b.keyPage.real, covers: b.id === 'oanda' ? 'Covers every market on your OANDA account.' : 'Covers crypto futures, not spot.', open: key => b.open(key as TradeKey),
  })),
  ibkr, tastytrade, alpaca, tradier, trading212, topstepx, bitget, kucoin, mexc, kraken, blofin, hyperliquid, dydx,
];
export const importerOf = (id: ImporterId): Importer => IMPORTERS.find(b => b.id === id)!;

const toKey = async <B extends BrokerId | ImporterId>({ id, hash, labels, isSecretBase64 }: Pick<Importer, 'hash' | 'labels' | 'isSecretBase64'> & { id: B }, account: TradeAccount, { region, apiKey, secret, passphrase, accountId }: Credentials) => {
  if (/[^\x21-\x7e]/.test(apiKey + secret)) throw new BrokerError('The key holds a space or a character that does not belong there. Copy it again.', 'bad-key');
  let key: CryptoKey | undefined;
  try {
    key = hash && await toSigningKey(secret, hash, isSecretBase64);
  } catch {
    throw new BrokerError('The secret is not complete. Copy it again.', 'bad-key');
  }
  return { broker: id, account, region, apiKey, ...(key && { key }), ...(labels.passphrase && { passphrase: hash ? passphrase : passphrase.trim() }), ...(labels.accountId && accountId && { accountId }) };
};

/** Checks what the trader typed in, and turns the secret into a key that only signs. */
export async function checkCredentials(broker: Broker, account: TradeAccount, credentials: Credentials): Promise<TradeKey> {
  const key = await toKey(broker, account, credentials);
  await (await broker.open(key)).check();
  return key;
}

/** The same for a key that is only used for importing. It may not trade, as far as the broker lets the app see that. */
export async function checkImportCredentials(broker: Importer, credentials: Credentials): Promise<ImportKey> {
  const key = await toKey(broker, 'real', credentials);
  await (await broker.open(key)).checkImport();
  return key;
}
