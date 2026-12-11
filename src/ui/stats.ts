// Statistics: this device only. Bests per region and level, run totals, a hand-drawn
// SVG of finished-run times, and a two-step reset. Storage values are rendered with
// textContent only; the SVG is decoration with a screen-reader table equivalent.
import {
  LEVELS,
  graphPoints,
  loadStats,
  timesFor,
  trendOf,
  type StatsData,
} from '../game/stats';
import { fmtTime, plural, t } from '../i18n';
import { REGION_LABEL, REGION_ORDER } from '../regions';
import type { Region } from '../regions';
import type { Level } from '../types';
import type { ExtraCode } from '../worldview';
import { createCredit } from './credit';
import { icon } from './icons';
import { createRegionPicker } from './region-picker';

const LEVEL_LABEL: Record<Level, string> = {
  easy: t('level.easy'),
  medium: t('level.medium'),
  hard: t('level.hard'),
};
const DASH = '\u2014';
const SVG_NS = 'http://www.w3.org/2000/svg';

const svg = (tag: string): SVGElement => document.createElementNS(SVG_NS, tag);

export function createStatsScreen(opts: {
  best(region: Region, level: Level): number | null;
  extras(): readonly ExtraCode[];
  onReset(): void;
}): { open(region: Region, level: Level): void; close(): void } {
  const el = document.createElement('div');
  el.id = 'stats-screen';
  el.hidden = true;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-labelledby', 'stats-title');
  el.innerHTML = `
    <div class="settings-sheet stats-sheet">
      <header class="settings-head">
        <button id="btn-stats-back" class="back" type="button" aria-label="${t('aria.backToStart')}">${icon('back')}<span>${t('common.back')}</span></button>
        <h1 id="stats-title">${t('stats.title')}</h1>
      </header>
      <section class="settings-group" aria-labelledby="stats-totals-title">
        <h2 id="stats-totals-title">${t('stats.thisDevice')}</h2>
        <div class="stats-totals">
          <div><div class="stat-number" id="stats-started">0</div><div class="stat-label">${t('stats.runsStarted')}</div></div>
          <div><div class="stat-number" id="stats-finished">0</div><div class="stat-label">${t('stats.runsFinished')}</div></div>
          <div><div class="stat-number" id="stats-misses">0</div><div class="stat-label">${t('stats.totalMisses')}</div></div>
        </div>
      </section>
      <section class="settings-group" aria-labelledby="stats-best-title">
        <h2 id="stats-best-title">${t('stats.bestTimes')}</h2>
        <p class="settings-hint">${t('stats.bestHint')}</p>
        <table id="stats-best" class="best-table">
          <caption class="sr-only">${t('stats.bestCaption')}</caption>
          <thead><tr><th scope="col">${t('stats.region')}</th><th scope="col">${t('level.easy')}</th><th scope="col">${t('level.medium')}</th><th scope="col">${t('level.hard')}</th></tr></thead>
          <tbody></tbody>
        </table>
      </section>
      <section class="settings-group" aria-labelledby="stats-graph-title">
        <h2 id="stats-graph-title">${t('stats.graphTitle')}</h2>
        <div id="stats-region"></div>
        <div id="stats-level" class="choices stats-levels" role="group" aria-label="${t('aria.difficulty')}"></div>
        <p id="stats-trend" class="stats-trend" aria-live="polite"></p>
        <p id="stats-chart-summary" class="settings-hint"></p>
        <div id="stats-chart" class="stats-chart"></div>
        <div id="stats-table-wrap" class="sr-only"></div>
      </section>
      <section class="settings-group stats-danger" aria-labelledby="stats-reset-title">
        <h2 id="stats-reset-title">${t('stats.reset')}</h2>
        <p>${t('stats.keepP')}</p>
        <button id="btn-stats-reset" class="quiet danger" type="button">${t('stats.resetButton')}</button>
        <p id="stats-reset-status" class="settings-hint" role="status"></p>
      </section>
    </div>`;
  document.body.append(el);
  el.querySelector('.settings-sheet')!.append(createCredit('stats-credit'));

  // The reset confirmation is a native <dialog> in the top layer, like the share
  // card, so Escape and a backdrop tap cancel it and focus returns to the button.
  const resetDialog = document.createElement('dialog');
  resetDialog.id = 'reset-dialog';
  resetDialog.setAttribute('aria-labelledby', 'reset-title');
  resetDialog.setAttribute('aria-describedby', 'reset-warning');
  resetDialog.innerHTML = `
    <div class="reset-panel">
      <h2 id="reset-title">${t('stats.resetTitle')}</h2>
      <p id="reset-warning" class="stats-warning">${t('stats.resetWarning')}</p>
      <button id="btn-stats-cancel" class="quiet" type="button">${t('stats.keepStatistics')}</button>
      <button id="btn-stats-confirm" class="go danger-solid" type="button">${t('stats.resetConfirm')}</button>
    </div>`;
  document.body.append(resetDialog);

  const started = el.querySelector<HTMLElement>('#stats-started')!;
  const finished = el.querySelector<HTMLElement>('#stats-finished')!;
  const misses = el.querySelector<HTMLElement>('#stats-misses')!;
  const bestBody = el.querySelector<HTMLTableSectionElement>('#stats-best tbody')!;
  const regionGroup = el.querySelector<HTMLElement>('#stats-region')!;
  const levelGroup = el.querySelector<HTMLElement>('#stats-level')!;
  const trend = el.querySelector<HTMLElement>('#stats-trend')!;
  const chartSummary = el.querySelector<HTMLElement>('#stats-chart-summary')!;
  const chart = el.querySelector<HTMLElement>('#stats-chart')!;
  const tableWrap = el.querySelector<HTMLElement>('#stats-table-wrap')!;
  const resetButton = el.querySelector<HTMLButtonElement>('#btn-stats-reset')!;
  const cancelReset = resetDialog.querySelector<HTMLButtonElement>('#btn-stats-cancel')!;
  const confirmReset = resetDialog.querySelector<HTMLButtonElement>('#btn-stats-confirm')!;
  const resetStatus = el.querySelector<HTMLElement>('#stats-reset-status')!;
  const back = el.querySelector<HTMLButtonElement>('#btn-stats-back')!;
  const startScreen = document.querySelector<HTMLElement>('#start-screen');

  let data: StatsData = loadStats(opts.extras());
  let selectedRegion: Region = 'europe';
  let selectedLevel: Level = 'easy';
  const regionPicker = createRegionPicker({
    mount: regionGroup,
    listId: 'stats-region-list',
    value: selectedRegion,
    label: (r) => REGION_LABEL[r],
    onChange: (r) => {
      selectedRegion = r;
      renderGraph();
    },
  });
  for (const level of LEVELS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.level = level;
    b.innerHTML = `${icon(level)}<span>${LEVEL_LABEL[level]}</span>`;
    levelGroup.append(b);
  }

  const renderTotals = (): void => {
    started.textContent = String(data.started);
    finished.textContent = String(data.finished);
    misses.textContent = String(data.misses);
  };

  const renderBest = (): void => {
    bestBody.replaceChildren();
    for (const region of REGION_ORDER) {
      const row = document.createElement('tr');
      const name = document.createElement('th');
      name.scope = 'row';
      name.textContent = REGION_LABEL[region];
      row.append(name);
      for (const level of LEVELS) {
        const cell = document.createElement('td');
        const history = timesFor(data, region, level);
        const saved = opts.best(region, level);
        const best = saved === null ? (history.length ? Math.min(...history) : null) : Math.min(saved, ...history);
        cell.textContent = best === null ? DASH : fmtTime(best);
        row.append(cell);
      }
      bestBody.append(row);
    }
  };

  const renderPressed = (): void => {
    regionPicker.setValue(selectedRegion);
    for (const b of levelGroup.querySelectorAll<HTMLElement>('button'))
      b.setAttribute('aria-pressed', String(b.dataset.level === selectedLevel));
  };

  const renderTable = (times: readonly number[]): void => {
    tableWrap.replaceChildren();
    const table = document.createElement('table');
    table.id = 'stats-table';
    const caption = document.createElement('caption');
    caption.textContent = t('stats.caption', {
      region: REGION_LABEL[selectedRegion],
      level: LEVEL_LABEL[selectedLevel],
    });
    const head = document.createElement('thead');
    const headRow = document.createElement('tr');
    for (const label of [t('stats.run'), t('stats.time')]) {
      const th = document.createElement('th');
      th.scope = 'col';
      th.textContent = label;
      headRow.append(th);
    }
    head.append(headRow);
    const body = document.createElement('tbody');
    times.forEach((time, i) => {
      const row = document.createElement('tr');
      const n = document.createElement('th');
      n.scope = 'row';
      n.textContent = String(i + 1);
      const timeCell = document.createElement('td');
      timeCell.textContent = fmtTime(time);
      row.append(n, timeCell);
      body.append(row);
    });
    table.append(caption, head, body);
    tableWrap.append(table);
  };

  const renderGraph = (): void => {
    const times = timesFor(data, selectedRegion, selectedLevel);
    // The empty message lives inside the chart, so the trend paragraph carries it
    // only for screen readers (its live region announces the change).
    const emptyText = t('stats.empty', {
      level: LEVEL_LABEL[selectedLevel],
      region: REGION_LABEL[selectedRegion],
    });
    trend.classList.toggle('sr-only', times.length === 0);
    trend.textContent = times.length === 0 ? emptyText : trendOf(times).text;
    renderTable(times);
    chart.replaceChildren();

    const width = 320;
    const height = 176;
    const plot = { left: 48, top: 24, right: 300, bottom: 148 };
    const root = svg('svg');
    root.setAttribute('viewBox', `0 0 ${width} ${height}`);
    root.setAttribute('aria-hidden', 'true');
    root.setAttribute('class', 'stats-svg');

    const axis = svg('line');
    axis.setAttribute('x1', String(plot.left));
    axis.setAttribute('y1', String(plot.bottom));
    axis.setAttribute('x2', String(plot.right));
    axis.setAttribute('y2', String(plot.bottom));
    axis.setAttribute('class', 'axis');
    const yAxis = svg('line');
    yAxis.setAttribute('x1', String(plot.left));
    yAxis.setAttribute('y1', String(plot.top));
    yAxis.setAttribute('x2', String(plot.left));
    yAxis.setAttribute('y2', String(plot.bottom));
    yAxis.setAttribute('class', 'axis');
    root.append(axis, yAxis);

    if (times.length === 0) {
      chartSummary.textContent = '';
      const centre = (plot.left + plot.right) / 2;
      // A faint rule keeps the plot area recognisable, so nothing jumps when data arrives.
      const placeholder = svg('line');
      placeholder.setAttribute('x1', String(plot.left));
      placeholder.setAttribute('y1', String((plot.top + plot.bottom) / 2));
      placeholder.setAttribute('x2', String(plot.right));
      placeholder.setAttribute('y2', String((plot.top + plot.bottom) / 2));
      placeholder.setAttribute('class', 'stats-empty-line');
      const message = svg('text');
      message.setAttribute('class', 'stats-empty-message');
      message.setAttribute('x', String(centre));
      message.setAttribute('y', '74');
      message.setAttribute('text-anchor', 'middle');
      message.textContent = emptyText;
      const hint = svg('text');
      hint.setAttribute('class', 'stats-empty-hint');
      hint.setAttribute('x', String(centre));
      hint.setAttribute('y', '102');
      hint.setAttribute('text-anchor', 'middle');
      hint.textContent = t('stats.emptyHint');
      root.append(placeholder, message, hint);
      chart.append(root);
      return;
    }

    const fastest = Math.min(...times);
    const slowest = Math.max(...times);
    chartSummary.textContent = t('stats.summary', {
      runs: plural('stats.runs', times.length),
      fastest: fmtTime(fastest),
      slowest: fmtTime(slowest),
    });
    // Slower times sit at the top and faster at the bottom, so an improving run
    // makes the line fall, matching the "getting faster" wording.
    const points = graphPoints(
      times,
      plot.right - plot.left,
      plot.bottom - plot.top,
      8,
    ).map((p) => ({ x: p.x + plot.left, y: p.y + plot.top }));

    const label = (cls: string, text: string, x: number, y: number, anchor: string): void => {
      const node = svg('text');
      node.setAttribute('class', `axis-label ${cls}`);
      node.setAttribute('x', String(x));
      node.setAttribute('y', String(y));
      node.setAttribute('text-anchor', anchor);
      node.textContent = text;
      root.append(node);
    };
    label('label-top', fmtTime(slowest), 2, plot.top + 4, 'start');
    label('label-bottom', fmtTime(fastest), 2, plot.bottom + 4, 'start');
    label('label-first', t('stats.first'), plot.left, height - 4, 'start');
    label('label-latest', t('stats.latest'), plot.right, height - 4, 'end');

    if (points.length > 1) {
      const line = svg('polyline');
      line.setAttribute('points', points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' '));
      line.setAttribute('class', 'trend-line');
      root.append(line);
    }
    if (points.length <= 60) {
      for (const p of points) {
        const dot = svg('circle');
        dot.setAttribute('cx', String(p.x));
        dot.setAttribute('cy', String(p.y));
        dot.setAttribute('r', '2.8');
        dot.setAttribute('class', 'point');
        root.append(dot);
      }
    }
    chart.append(root);
  };

  const render = (): void => {
    renderTotals();
    renderBest();
    renderPressed();
    renderGraph();
  };

  const close = (): void => {
    if (el.hidden) return;
    if (resetDialog.open) resetDialog.close();
    resetStatus.textContent = '';
    el.hidden = true;
    if (startScreen) startScreen.inert = false;
    (document.querySelector<HTMLElement>('#btn-stats') ?? back).focus();
  };

  const focusables = (): HTMLElement[] =>
    [...el.querySelectorAll<HTMLElement>('button, a[href]')].filter(
      (node) => !node.hasAttribute('disabled') && node.offsetParent !== null,
    );

  levelGroup.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('button[data-level]');
    if (!b) return;
    selectedLevel = b.dataset.level as Level;
    renderPressed();
    renderGraph();
  });
  resetButton.addEventListener('click', () => {
    resetStatus.textContent = '';
    if (!resetDialog.open) resetDialog.showModal();
    cancelReset.focus();
  });
  cancelReset.addEventListener('click', () => resetDialog.close());
  confirmReset.addEventListener('click', () => {
    opts.onReset();
    data = loadStats(opts.extras());
    render();
    resetDialog.close();
    resetStatus.textContent = t('stats.resetDone');
  });
  // A backdrop tap closes the dialog; a tap inside the panel does not.
  resetDialog.addEventListener('click', (e) => {
    if (e.target === resetDialog) resetDialog.close();
  });
  resetDialog.addEventListener('close', () => {
    if (!el.hidden) resetButton.focus();
  });
  back.addEventListener('click', () => close());
  el.addEventListener('pointerdown', (e) => e.stopPropagation());

  el.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const list = focusables();
    if (list.length === 0) return;
    const first = list[0];
    const last = list[list.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  });

  // Escape also works after a tap on a non-focusable part of the screen. The reset
  // dialog handles its own Escape, so only the screen itself closes here.
  document.addEventListener('keydown', (e) => {
    if (el.hidden || e.key !== 'Escape' || resetDialog.open) return;
    e.preventDefault();
    close();
  });

  return {
    open(region: Region, level: Level): void {
      if (!el.hidden) return;
      selectedRegion = region;
      selectedLevel = level;
      data = loadStats(opts.extras());
      if (resetDialog.open) resetDialog.close();
      resetStatus.textContent = '';
      render();
      el.hidden = false;
      if (startScreen) startScreen.inert = true;
      back.focus();
    },
    close,
  };
}
