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

  const save = (link) => {
    if (!(link instanceof HTMLAnchorElement) || !link.hasAttribute('download')) return false;
    const blob = blobs.get(link.href);
    if (!blob) return false;
    const name = link.download || 'download';
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result);
      AndroidDownloads.postMessage(JSON.stringify({
        name,
        type: blob.type.split(';')[0],
        data: dataUrl.slice(dataUrl.indexOf(',') + 1),
      }));
    };
    reader.onerror = () => AndroidDownloads.postMessage(JSON.stringify({ name, failed: true }));
    reader.readAsDataURL(blob);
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
