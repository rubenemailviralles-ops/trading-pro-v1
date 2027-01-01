import { binance } from './binance';
import { Broker, BrokerError, BrokerId, Credentials, TradeAccount, TradeKey } from './broker';
import { bybit } from './bybit';
import { gate } from './gate';
import { toSigningKey } from './http';
import { oanda } from './oanda';
import { okx } from './okx';

/** Every broker that trades can be sent to, the largest first. */
export const BROKERS: Broker[] = [binance, okx, bybit, gate, oanda];
export const brokerOf = (id: BrokerId): Broker => BROKERS.find(b => b.id === id)!;

/** Checks what the trader typed in, and turns the secret into a key that only signs. A key for importing may not trade. */
export async function checkCredentials(broker: Broker, account: TradeAccount, { region, apiKey, secret, passphrase, accountId }: Credentials, isForImport = false): Promise<TradeKey> {
  if (/[^\x21-\x7e]/.test(apiKey + secret)) throw new BrokerError('The key holds a space or a character that does not belong there. Copy it again.', 'bad-key');
  const key: TradeKey = {
    broker: broker.id, account, region, apiKey, ...(broker.hash && { key: await toSigningKey(secret, broker.hash) }), ...(broker.labels.passphrase && { passphrase }), ...(broker.labels.accountId && accountId && { accountId }),
  };
  const session = await broker.open(key);
  await (isForImport ? session.checkImport() : session.check());
  return key;
}
