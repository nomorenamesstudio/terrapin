// Region is a custom listbox so each choice can carry its globe. Shared by the
// start menu and the statistics chart so both look and behave the same.
import { t } from '../i18n';
import { REGION_ORDER } from '../regions';
import type { Region } from '../regions';
import { icon } from './icons';
import { REGION_ICON } from './region-icons';

export function createRegionPicker(opts: {
  mount: HTMLElement;
  listId: string;
  buttonId?: string;
  value: Region;
  label(region: Region): string;
  onChange(region: Region): void;
}): { setValue(region: Region): void } {
  const mount = opts.mount;
  mount.classList.add('region-pick');
  mount.innerHTML = `
    <button class="region-btn"${opts.buttonId ? ` id="${opts.buttonId}"` : ''} type="button" role="combobox" aria-haspopup="listbox" aria-expanded="false" aria-controls="${opts.listId}" aria-label="${t('aria.region')}">
      <span class="region-icon" aria-hidden="true"></span><span class="region-name"></span>${icon('region')}
    </button>
    <ul id="${opts.listId}" class="region-list" role="listbox" aria-label="${t('aria.region')}" hidden>
      ${REGION_ORDER.map(
        (r) =>
          `<li role="option" tabindex="-1" data-region="${r}" aria-selected="false"><span class="region-icon" aria-hidden="true">${REGION_ICON[r]}</span><span class="region-name"></span></li>`,
      ).join('')}
    </ul>`;
  const btn = mount.querySelector<HTMLButtonElement>('.region-btn')!;
  const list = mount.querySelector<HTMLElement>('.region-list')!;
  let current = opts.value;

  const options = (): HTMLElement[] => [...list.querySelectorAll<HTMLElement>('[data-region]')];
  const close = (refocus = false): void => {
    if (list.hidden) return;
    list.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
    if (refocus) btn.focus();
  };
  const open = (): void => {
    list.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    (options().find((o) => o.dataset.region === current) ?? options()[0]).focus();
  };
  const paint = (): void => {
    for (const o of options()) {
      const r = o.dataset.region as Region;
      o.querySelector('.region-name')!.textContent = opts.label(r);
      o.setAttribute('aria-selected', String(r === current));
    }
    btn.dataset.value = current;
    btn.querySelector('.region-icon')!.innerHTML = REGION_ICON[current];
    btn.querySelector('.region-name')!.textContent = opts.label(current);
  };
  const choose = (r: Region): void => {
    close(true);
    current = r;
    paint();
    opts.onChange(current);
  };

  btn.addEventListener('click', () => (list.hidden ? open() : close()));
  btn.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      open();
    }
  });
  list.addEventListener('click', (e) => {
    const o = (e.target as HTMLElement).closest<HTMLElement>('[data-region]');
    if (o) choose(o.dataset.region as Region);
  });
  list.addEventListener('keydown', (e) => {
    const items = options();
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown') items[Math.min(items.length - 1, i + 1)].focus();
    else if (e.key === 'ArrowUp') items[Math.max(0, i - 1)].focus();
    else if (e.key === 'Home') items[0].focus();
    else if (e.key === 'End') items[items.length - 1].focus();
    else if (e.key === 'Enter' || e.key === ' ') choose(items[i].dataset.region as Region);
    else if (e.key === 'Escape') close(true);
    else if (e.key === 'Tab') close();
    else return;
    e.preventDefault();
    e.stopPropagation(); // Escape here closes the list, not the screen
  });
  // Capture so a screen that stops pointerdown bubbling still closes the list.
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (!mount.contains(e.target as Node)) close();
    },
    true,
  );
  paint();

  return {
    setValue(region: Region): void {
      current = region;
      paint();
    },
  };
}
