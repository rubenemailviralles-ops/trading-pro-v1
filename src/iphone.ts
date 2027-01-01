import { closeToast, showToast } from './toasts';

/** iPhones and iPads, in any browser. Only those know whether a page was opened from the Home Screen. */
export const isIphone = () => 'standalone' in navigator && navigator.maxTouchPoints > 0;
/** Opened from its icon on the Home Screen, without the bars of the browser. */
export const isHomeScreenApp = () => isIphone() && (navigator as { standalone?: boolean }).standalone === true;

const READY = 'file-ready';

/** Opens the share sheet, where "Save to Files" is. */
const share = async (file: File) => {
  closeToast(READY);
  try {
    await navigator.share({ files: [file] });
  } catch (error) {
    if ((error as Error).name === 'AbortError') return; // closed by the user
    // Preparing the file took too long for the tap to still count
    showToast({ id: READY, title: 'Your file is ready', text: file.name, button: 'Save', onPress: () => void share(file) });
  }
};

/** An app on the Home Screen has no downloads, so its files go to the share sheet instead. */
const shareDownloads = () => {
  const blobs = new Map<string, Blob>();
  const create = URL.createObjectURL.bind(URL);
  const revoke = URL.revokeObjectURL.bind(URL);
  URL.createObjectURL = object => {
    const url = create(object);
    if (object instanceof Blob) blobs.set(url, object);
    return url;
  };
  URL.revokeObjectURL = url => { blobs.delete(url); revoke(url); };

  const save = (link: HTMLAnchorElement) => {
    const blob = link.hasAttribute('download') ? blobs.get(link.href) : undefined;
    if (!blob) return false;
    const file = new File([blob], link.download || 'download', { type: blob.type.split(';')[0] });
    if (!navigator.canShare?.({ files: [file] })) return false;
    void share(file);
    return true;
  };
  // The app clicks its download links from code, often without putting them on the page
  const click = HTMLElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () { if (!save(this)) click.call(this); };
};

export const prepareIphone = () => {
  if (!isIphone()) return;
  // Asks the browser not to clear the trades when it needs room
  void navigator.storage?.persist?.().catch(() => {});
  if (isHomeScreenApp()) shareDownloads();
};
