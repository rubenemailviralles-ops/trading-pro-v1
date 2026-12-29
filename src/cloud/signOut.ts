import { endSession } from './api';
import { forgetProfile } from './profile';

/** Leaves this device's data where it is, behind the sign-in screen. */
export const signOut = async () => {
  forgetProfile();
  await endSession();
  window.location.reload();
};
