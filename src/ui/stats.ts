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
import { formatTime } from '../game/run';
import { REGION_LABEL, REGION_ORDER } from '../regions';
import type { Region } from '../regions';
import type { Level } from '../types';
import type { ExtraCode } from '../worldview';
import { createCredit } from './credit';
import { icon } from './icons';

const LEVEL_LABEL: Record<Level, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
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
        <button id="btn-stats-back" class="back" type="button" aria-label="Back to start">${icon('back')}<span>Back</span></button>
        <h1 id="stats-title">Statistics</h1>
      </header>
      <section class="settings-group" aria-labelledby="stats-totals-title">
        <h2 id="stats-totals-title">This device</h2>
        <div class="stats-totals">
          <div><div class="stat-number" id="stats-started">0</div><div class="stat-label">Runs started</div></div>
          <div><div class="stat-number" id="stats-finished">0</div><div class="stat-label">Runs finished</div></div>
          <div><div class="stat-number" id="stats-misses">0</div><div class="stat-label">Total misses</div></div>
        </div>
      </section>
      <section class="settings-group" aria-labelledby="stats-best-title">
        <h2 id="stats-best-title">Best times</h2>
        <p class="settings-hint">Per region, level and World view. A dash means no finish yet.</p>
        <table id="stats-best" class="best-table">
          <caption class="sr-only">Best time per region and level</caption>
          <thead><tr><th scope="col">Region</th><th scope="col">Easy</th><th scope="col">Medium</th><th scope="col">Hard</th></tr></thead>
          <tbody></tbody>
        </table>
      </section>
      <section class="settings-group" aria-labelledby="stats-graph-title">
        <h2 id="stats-graph-title">Times over runs</h2>
        <div id="stats-region" class="choices stats-regions" role="group" aria-label="Region"></div>
        <div id="stats-level" class="choices stats-levels" role="group" aria-label="Level"></div>
        <p id="stats-trend" class="stats-trend" aria-live="polite"></p>
        <p id="stats-chart-summary" class="settings-hint"></p>
        <div id="stats-chart" class="stats-chart"></div>
        <div id="stats-table-wrap" class="sr-only"></div>
      </section>
      <section class="settings-group stats-danger" aria-labelledby="stats-reset-title">
        <h2 id="stats-reset-title">Reset</h2>
        <p>Best times and run history are kept on this device only.</p>
        <button id="btn-stats-reset" class="quiet danger" type="button">Reset statistics</button>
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
      <h2 id="reset-title">Reset statistics?</h2>
      <p id="reset-warning" class="stats-warning">This clears every best time and all run history on this device. It cannot be undone.</p>
      <button id="btn-stats-cancel" class="quiet" type="button">Keep statistics</button>
      <button id="btn-stats-confirm" class="go danger-solid" type="button">Yes, reset everything</button>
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

  const button = (label: string): HTMLButtonElement => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    return b;
  };
  for (const region of REGION_ORDER) {
    const b = button(REGION_LABEL[region]);
    b.dataset.region = region;
    regionGroup.append(b);
  }
  for (const level of LEVELS) {
    const b = button(LEVEL_LABEL[level]);
    b.dataset.level = level;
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
        cell.textContent = best === null ? DASH : formatTime(best);
        row.append(cell);
      }
      bestBody.append(row);
    }
  };

  const renderPressed = (): void => {
    for (const b of regionGroup.querySelectorAll<HTMLElement>('button'))
      b.setAttribute('aria-pressed', String(b.dataset.region === selectedRegion));
    for (const b of levelGroup.querySelectorAll<HTMLElement>('button'))
      b.setAttribute('aria-pressed', String(b.dataset.level === selectedLevel));
  };

  const renderTable = (times: readonly number[]): void => {
    tableWrap.replaceChildren();
    const table = document.createElement('table');
    table.id = 'stats-table';
    const caption = document.createElement('caption');
    caption.textContent = `Finished run times for ${REGION_LABEL[selectedRegion]}, ${LEVEL_LABEL[selectedLevel]}.`;
    const head = document.createElement('thead');
    const headRow = document.createElement('tr');
    for (const label of ['Run', 'Time']) {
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
      const t = document.createElement('td');
      t.textContent = formatTime(time);
      row.append(n, t);
      body.append(row);
    });
    table.append(caption, head, body);
    tableWrap.append(table);
  };

  const renderGraph = (): void => {
    const times = timesFor(data, selectedRegion, selectedLevel);
    // The empty message lives inside the chart, so the trend paragraph carries it
    // only for screen readers (its live region announces the change).
    const emptyText = `No ${LEVEL_LABEL[selectedLevel]} runs in ${
      REGION_LABEL[selectedRegion]
    } yet`;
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
      hint.textContent = 'Finish a Timed run to see your times here.';
      root.append(placeholder, message, hint);
      chart.append(root);
      return;
    }

    const fastest = Math.min(...times);
    const slowest = Math.max(...times);
    chartSummary.textContent = `${times.length} ${
      times.length === 1 ? 'run' : 'runs'
    } \u00b7 fastest ${formatTime(fastest)} \u00b7 slowest ${formatTime(slowest)}`;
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
    label('label-top', formatTime(slowest), 2, plot.top + 4, 'start');
    label('label-bottom', formatTime(fastest), 2, plot.bottom + 4, 'start');
    label('label-first', 'First', plot.left, height - 4, 'start');
    label('label-latest', 'Latest', plot.right, height - 4, 'end');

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

  regionGroup.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('button[data-region]');
    if (!b) return;
    selectedRegion = b.dataset.region as Region;
    renderPressed();
    renderGraph();
  });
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
    resetStatus.textContent = 'Statistics reset.';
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
