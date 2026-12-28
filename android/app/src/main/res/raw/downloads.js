// Runs before the web app's own code. A WebView ignores <a download> on blob:
// links, which is how the web app saves backups, CSV and PDF files. This hands
// those files to MainActivity, which writes them to the Downloads folder.
(() => {
  const blobs = new Map();
  const createObjectURL = URL.createObjectURL.bind(URL);
  const revokeObjectURL = URL.revokeObjectURL.bind(URL);

  URL.createObjectURL = (object) => {
    const url = createObjectURL(object);
    if (object instanceof Blob) blobs.set(url, object);
    return url;
  };
  URL.revokeObjectURL = (url) => {
    blobs.delete(url);
    revokeObjectURL(url);
  };

  // Sent in pieces, each confirmed before the next: a backup full of screenshots
  // is too big to hand over at once without running the app out of memory.
  const CHUNK_BYTES = 768 * 1024;

  let answer = () => {};
  AndroidDownloads.onmessage = (event) => answer(event.data === 'ok');
  const send = (message) => new Promise((resolve) => {
    answer = resolve;
    AndroidDownloads.postMessage(JSON.stringify(message));
  });

  const readBase64 = (blob) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(',') + 1));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

  // After a refused message MainActivity has already told the user, so just stop.
  const transfer = async (blob, name) => {
    if (!await send({ step: 'start', name, type: blob.type.split(';')[0] })) return;
    try {
      for (let at = 0; at < blob.size; at += CHUNK_BYTES) {
        const data = await readBase64(blob.slice(at, at + CHUNK_BYTES));
        if (!await send({ step: 'data', data })) return;
      }
    } catch (error) {
      console.error(`Could not read ${name}`, error);
      await send({ step: 'abort' });
      return;
    }
    await send({ step: 'finish' });
  };

  let queue = Promise.resolve();
  const save = (link) => {
    if (!(link instanceof HTMLAnchorElement) || !link.hasAttribute('download')) return false;
    const blob = blobs.get(link.href);
    if (!blob) return false;
    const name = link.download || 'download';
    queue = queue.then(() => transfer(blob, name));
    return true;
  };

  // Links that are clicked from code, often without being on the page.
  const click = HTMLElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (!save(this)) click.call(this);
  };
  const dispatchEvent = EventTarget.prototype.dispatchEvent;
  HTMLAnchorElement.prototype.dispatchEvent = function (event) {
    if (event.type === 'click' && save(this)) return true;
    return dispatchEvent.call(this, event);
  };

  // Links that are tapped.
  document.addEventListener('click', (event) => {
    const link = event.target instanceof Element && event.target.closest('a[download]');
    if (link && save(link)) event.preventDefault();
  }, true);
})();
