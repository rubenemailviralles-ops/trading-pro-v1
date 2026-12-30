import { type AlertMessage, startChecker } from './run';

/**
 * Runs without a screen inside the Android app, also while the app is closed. The app calls checkAlerts on a clock of its
 * own, as Android slows down the clocks of pages that are out of view.
 */
const app = (window as unknown as { AndroidWatcher: { postMessage: (message: string) => void } }).AndroidWatcher;
const tell = (message: object) => app.postMessage(JSON.stringify(message));

const alert = (message: AlertMessage) => tell({ step: 'alert', ...message });
const check = startChecker(alert, alert);

Object.assign(window, {
  checkAlerts: () => {
    check().then(
      ({ watching, problem }) => tell({ step: 'checked', watching, problem }),
      error => {
        console.error('Could not check price alerts', error);
        tell({ step: 'checked', watching: -1, problem: 'Something went wrong while checking your alerts.' });
      },
    );
  },
});
tell({ step: 'ready' });
