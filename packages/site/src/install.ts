// Small helpers for the install guide. The page works without them: every step is plain HTML.
import { TEXT } from './installCopy';

// Chrome blocks links to chrome:// pages from websites, so offer a copy button instead.
for (const button of document.querySelectorAll<HTMLButtonElement>('button[data-copy]')) {
  button.hidden = false;
  button.textContent = TEXT.copy;
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(button.dataset.copy ?? '');
      button.textContent = TEXT.copied;
    } catch {
      button.textContent = TEXT.copyFailed;
    }
    window.setTimeout(() => (button.textContent = TEXT.copy), 2000);
  });
}

interface UserAgentData {
  mobile: boolean;
  brands: { brand: string; version: string }[];
}

const notice = document.querySelector<HTMLElement>('[data-browser-notice]');
if (notice) {
  const need = Number(notice.dataset.minChrome);
  const uaData = (navigator as Navigator & { userAgentData?: UserAgentData }).userAgentData;
  const ua = navigator.userAgent;
  const mobile = uaData ? uaData.mobile : /Android|iPhone|iPad|Mobile/i.test(ua);
  const chrome = uaData?.brands.find((b) => b.brand === 'Google Chrome');
  const version = chrome ? Number(chrome.version) : 0;
  let message = '';
  let ok = false;
  if (mobile) message = TEXT.notDesktop;
  else if (!chrome) message = TEXT.notChrome;
  else if (version < need) message = TEXT.oldChrome(version, need);
  else {
    message = TEXT.goodChrome(version);
    ok = true;
  }
  notice.textContent = message;
  notice.classList.toggle('ok', ok);
  notice.hidden = false;
}
