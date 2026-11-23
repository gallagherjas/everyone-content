// Host integration for the unmodified platform adapters; browsers survive worker exit.
import { chrome, launchChrome, closeConnection } from './chrome-shim.mjs';
globalThis.chrome = chrome;
const cdp = await import('./publisher/lib/cdp.js');
export const sleep = cdp.sleep;
export const evaluate = cdp.evaluate;
export const click = cdp.click;
export const ensure = launchChrome;
export const close = closeConnection;
export async function withTab(url, fn, { wait = 8000 } = {}) {
  const tab = await chrome.tabs.create({ url, active: false });
  try { await sleep(wait); return await fn(tab.id); }
  finally { await chrome.tabs.remove(tab.id).catch(() => {}); }
}
export async function login(url) {
  await launchChrome({ foreground: true });
  await chrome.tabs.create({ url, active: true });
}
