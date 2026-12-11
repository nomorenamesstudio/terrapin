// The shared studio credit line: a pink filled heart with a label, the linked studio
// name, and the version injected from package.json at build time.
import heart from '@phosphor-icons/core/assets/fill/heart-fill.svg?raw';
import { t } from '../i18n';

/** Injected by Vite from package.json; the fallback keeps plain vitest imports working. */
export const APP_VERSION = typeof __APP_VERSION__ === 'undefined' ? 'dev' : __APP_VERSION__;

export function createCredit(id: string): HTMLElement {
  const credit = document.createElement('p');
  credit.className = 'credit';
  credit.id = id;

  credit.append(t('credit.madeWith'));

  const heartWrap = document.createElement('span');
  heartWrap.className = 'heart';
  heartWrap.setAttribute('role', 'img');
  heartWrap.setAttribute('aria-label', t('credit.love'));
  heartWrap.innerHTML = heart.replace(
    '<svg ',
    '<svg class="heart-icon" aria-hidden="true" focusable="false" ',
  );
  credit.append(heartWrap, t('credit.by'));

  const studio = document.createElement('a');
  studio.href = 'https://nomorenames.studio';
  studio.target = '_blank';
  studio.rel = 'noopener';
  studio.textContent = 'No More Names Studio';
  credit.append(studio, ' \u00b7 ');

  const version = document.createElement('span');
  version.className = 'version';
  version.textContent = `v${APP_VERSION}`;
  credit.append(version);

  return credit;
}
