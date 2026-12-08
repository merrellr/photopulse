// Every user facing string in the install guide script lives here.
// RULE: no hyphen, en dash or em dash characters in any string in this file.
// scripts/check-copy.mjs enforces this.
export const TEXT = {
  copy: 'Copy',
  copied: 'Copied',
  copyFailed: 'Select and copy it',
  notDesktop: 'PhotoPulse needs Chrome on a desktop or laptop computer. Open this page there to install it.',
  notChrome: 'This guide is for Google Chrome. You can follow along in another browser, but PhotoPulse is only tested in Chrome.',
  oldChrome: (have: number, need: number) =>
    `Your Chrome is version ${have}. PhotoPulse needs version ${need} or newer, so update Chrome first.`,
  goodChrome: (have: number) => `You are using Chrome ${have}, which works with PhotoPulse.`,
};
