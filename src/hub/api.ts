import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { auth } from '../cloud/api';
import { CLOUD_KEY, CLOUD_URL } from '../cloud/config';

/** Its message is written for the trader. */
export class HubError extends Error {}

let client: SupabaseClient | null = null;
/** Made on first use. It asks the sign-in of the app for its session, so there is only one. */
export const hub = (): SupabaseClient => (client ??= createClient(CLOUD_URL, CLOUD_KEY, {
  accessToken: async () => (await auth().getSession()).data.session?.access_token ?? null,
}));

export const signedInId = async (): Promise<string | null> => (await auth().getSession()).data.session?.user.id ?? null;

interface Answer<T> { data: T | null; error: { code?: string; message: string } | null }
const unwrap = <T,>({ data, error }: Answer<T>): T => {
  if (!error) return data as T;
  // The database marks what it wrote for the trader with this code
  if (error.code === 'HB001') throw new HubError(error.message);
  console.error('The hub refused a request', error);
  if (!navigator.onLine || /fetch|network/i.test(error.message)) throw new HubError('Could not reach the hub. Check your connection.');
  throw new HubError('Something went wrong in the hub. Try again in a moment.');
};

/** Runs one of the functions in the migration. The database checks who is asking. */
export const call = async <T = void,>(name: string, args: Record<string, unknown> = {}): Promise<T> => unwrap<T>(await hub().rpc(`hub_${name}`, args));
export const read = async <T,>(query: PromiseLike<Answer<unknown>>): Promise<T> => unwrap<T>(await query as Answer<T>);

const MOST_PIXELS = 1600;
const MOST_BYTES = 1_400_000;

/** Redraws a picture smaller. This also leaves out where and when a photo was taken. */
export const shrinkPicture = async (file: Blob): Promise<Blob> => {
  const image = await createImageBitmap(file).catch(() => { throw new HubError('That file is not a picture this app can read.'); });
  const scale = Math.min(1, MOST_PIXELS / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const draw = canvas.getContext('2d')!;
  draw.fillStyle = '#fff';
  draw.fillRect(0, 0, canvas.width, canvas.height);
  draw.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  const as = (type: string, quality: number) => new Promise<Blob | null>(done => canvas.toBlob(done, type, quality));
  for (const [type, quality] of [['image/webp', 0.85], ['image/jpeg', 0.85], ['image/jpeg', 0.6]] as const) {
    const made = await as(type, quality);
    // A browser that cannot write a type answers with a large PNG instead
    if (made?.type === type && made.size <= MOST_BYTES) return made;
  }
  throw new HubError('That picture is too large. Crop it, then try again.');
};

export const sendPicture = async (me: string, picture: Blob): Promise<string> => {
  const path = `${me}/${crypto.randomUUID()}.${picture.type === 'image/webp' ? 'webp' : 'jpg'}`;
  const { error } = await hub().storage.from('hub').upload(path, picture, { contentType: picture.type });
  if (error) throw new HubError('The picture could not be sent. You can send 40 an hour.');
  return path;
};

const pictures = new Map<string, Promise<string>>();
const MOST_PICTURES = 60;
/** An address for a picture on this page. The newest ones are kept, so scrolling back does not download them again. */
export const loadPicture = (path: string): Promise<string> => {
  const known = pictures.get(path);
  if (known) return known;
  const loading = hub().storage.from('hub').download(path).then(({ data, error }) => {
    if (error) { pictures.delete(path); throw error; }
    return URL.createObjectURL(data);
  });
  pictures.set(path, loading);
  if (pictures.size > MOST_PICTURES) {
    const [oldest, address] = pictures.entries().next().value!;
    pictures.delete(oldest);
    void address.then(URL.revokeObjectURL, () => undefined);
  }
  return loading;
};

/** Takes the person's own pictures off the server, before their profile goes. */
export const deletePictures = async (me: string): Promise<void> => {
  const files = hub().storage.from('hub');
  for (;;) {
    const { data, error } = await files.list(me, { limit: 100 });
    if (error) throw new HubError('Your pictures could not be deleted. Try again in a moment.');
    if (data.length === 0) return;
    const removed = await files.remove(data.map(f => `${me}/${f.name}`));
    if (removed.error || removed.data.length === 0) throw new HubError('Your pictures could not be deleted. Try again in a moment.');
  }
};
