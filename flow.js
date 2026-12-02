import {niceCeiling, SHORT_MONTHS} from './model.js';

const escapeMarkup = value => String(value).replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[character]));

function safeColor(value) {
  return /^(?:#[\da-f]{3,8}|var\(--[\w-]+\))$/i.test(value) ? value : 'var(--accent)';
}

function boundaryPath(points) {
  let path = `M ${points[0][0]} ${points[0][1]}`;
  for (let index = 1; index < points.length; index++) {
    const previous = points[index - 1], point = points[index];
    const middle = (previous[0] + point[0]) / 2;
    path += ` C ${middle} ${previous[1]}, ${middle} ${point[1]}, ${point[0]} ${point[1]}`;
  }
  return path;
}

/** Monetary thickness uses one fixed scale around a floating monthly midpoint. */
export function flowGeometry(model, containerWidth, containerHeight = 400, {animate = true} = {}) {
  const {summary, lanes, selectedIds = []} = model;
  const width = Math.max(280, containerWidth), height = Math.max(160, containerHeight);
  const left = 20, right = 20, top = 30, bottom = 42;
  const plotWidth = width - left - right, plotHeight = height - top - bottom;
  const months = summary.months;
  const step = plotWidth / Math.max(1, months.length);
  const x = index => left + step * (index + .5);
  const stacks = months.map((month, monthIndex) => {
    let total = 0;
    const levels = lanes.map(lane => {
      const point = lane.months[monthIndex];
      const amount = point.count ? point.total : 0;
      const lower = total;
      total += amount;
      return {id: lane.id, lower, upper: total, count: point.count};
    });
    return {
      month: month.month,
      total,
      observed: month.count > 0,
      missingIds: lanes.filter(lane => !lane.months[monthIndex].count).map(lane => lane.id),
      levels
    };
  });
  const ceiling = niceCeiling(stacks.reduce((maximum, month) => Math.max(maximum, month.total), 0));
  const center = top + plotHeight / 2;
  const pixelsPerUnit = .8 * plotHeight / ceiling;
  const levelY = (amount, total) => center + (total / 2 - amount) * pixelsPerUnit;
  const y = amount => top + plotHeight * (1 - amount / ceiling);
  const stackY = (laneIndex, monthIndex) => levelY(stacks[monthIndex].levels[laneIndex].upper, stacks[monthIndex].total);
  const totalY = monthIndex => levelY(stacks[monthIndex].total, stacks[monthIndex].total);

  // Every band uses identical interpolation parameters on shared boundaries.
  // The difference between two such curves stays nonnegative between samples.
  const segments = [];
  let segment = [];
  stacks.forEach((month, index) => {
    if (month.observed) segment.push(index);
    else if (segment.length) { segments.push(segment); segment = []; }
  });
  if (segment.length) segments.push(segment);

  const selected = new Set(selectedIds);
  const emphasizeAll = !selected.size || selected.has('all');
  let definitions = '', bands = '', outlines = '', gates = '', axes = '';
  axes += `<text class="axis-label flow-explanation" x="${left}" y="14">Толщина потока = доход</text>`;
  const labelCount = Math.min(months.length, width < 500 ? 5 : 12);
  const labelIndices = new Set(Array.from({length: labelCount}, (_, index) =>
    labelCount === 1 ? 0 : Math.round(index * (months.length - 1) / (labelCount - 1))));
  const crossesYears = months.length && months[0].month.slice(0, 4) !== months.at(-1).month.slice(0, 4);
  for (const index of labelIndices) {
    const month = months[index].month;
    const label = SHORT_MONTHS[Number(month.slice(5)) - 1] + (crossesYears ? ` ${month.slice(2, 4)}` : '');
    axes += `<text class="axis-label" x="${x(index)}" y="${height - 10}" text-anchor="middle">${escapeMarkup(label)}</text>`;
  }

  lanes.forEach((lane, laneIndex) => {
    const color = safeColor(lane.color), name = escapeMarkup(lane.name), id = escapeMarkup(lane.id);
    const muted = emphasizeAll || selected.has(lane.id) ? '' : ' is-muted';
    definitions += `<linearGradient id="flow-fill-${laneIndex}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${color}" stop-opacity=".88"/><stop offset="100%" stop-color="${color}" stop-opacity=".38"/></linearGradient>`;
    for (const indices of segments) {
      if (!indices.some(index => stacks[index].levels[laneIndex].upper > stacks[index].levels[laneIndex].lower)) continue;
      const first = indices[0], last = indices.at(-1);
      const points = indices.map(index => [x(index), stacks[index].levels[laneIndex], stacks[index].total]);
      // Extend to the monthly cell edge, including a single recorded month.
      points.unshift([x(first) - step * .42, stacks[first].levels[laneIndex], stacks[first].total]);
      points.push([x(last) + step * .42, stacks[last].levels[laneIndex], stacks[last].total]);
      const upper = points.map(([position, level, total]) => [position, levelY(level.upper, total)]);
      const lower = points.map(([position, level, total]) => [position, levelY(level.lower, total)]).reverse();
      const upperPath = boundaryPath(upper);
      const lowerPath = boundaryPath(lower).replace(/^M /, 'L ');
      bands += `<path class="flow-band${muted}" data-lane="${id}" data-segment="${first}-${last}" style="--series-color:${color}" d="${upperPath} ${lowerPath} Z" fill="url(#flow-fill-${laneIndex})"><title>${name}</title></path>`;
      outlines += `<path class="flow-boundary${muted}" data-lane="${id}" style="--series-color:${color}" d="${upperPath}" fill="none" stroke="${color}"/>`;
    }
    stacks.forEach((month, index) => {
      const level = month.levels[laneIndex];
      if (month.observed && level.count && level.upper === level.lower) {
        const half = Math.min(step * .16, 6);
        outlines += `<path class="flow-zero${muted}" data-lane="${id}" style="--series-color:${color}" d="M ${x(index) - half} ${levelY(level.upper, month.total)} H ${x(index) + half}" fill="none" stroke="${color}"><title>${name}: 0 ₽</title></path>`;
      }
    });
  });

  stacks.forEach((month, index) => {
    if (!month.observed || !month.missingIds.length) return;
    const names = lanes.filter(lane => month.missingIds.includes(lane.id)).map(lane => lane.name).join(', ');
    gates += `<line class="flow-gate" data-month="${month.month}" data-missing="${month.missingIds.length}" x1="${x(index)}" x2="${x(index)}" y1="${top}" y2="${height - bottom}" stroke="var(--muted)" stroke-dasharray="2 6" opacity=".16"><title>Нет записи: ${escapeMarkup(names)}</title></line>`;
  });
  const scaleAmount = ceiling / 4, scaleHeight = scaleAmount * pixelsPerUnit;
  const scaleBottom = height - bottom - 12, scaleTop = scaleBottom - scaleHeight;
  const scaleX = width - right;
  const scaleLabel = new Intl.NumberFormat('ru-RU', {notation: 'compact', maximumFractionDigits: 2}).format(scaleAmount / 100);
  const scale = `<g class="flow-scale" aria-hidden="true"><path d="M ${scaleX - 5} ${scaleTop} H ${scaleX} V ${scaleBottom} H ${scaleX - 5}" fill="none" stroke="var(--muted)" stroke-width="1" opacity=".55"/><text class="axis-label" x="${scaleX - 10}" y="${(scaleTop + scaleBottom) / 2 + 4}" text-anchor="end">${escapeMarkup(scaleLabel)} ₽</text></g>`;
  const dots = lanes.map((lane, index) => `<circle id="hover-dot-${index}" class="chart-point hover-dot" style="--series-color:${safeColor(lane.color)}" r="4.5" opacity="0"/>`).join('');
  const svg = `<svg class="flow-svg${animate ? ' flow-enter' : ''}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="flow-title flow-description"><title id="flow-title">Поток доходов по источникам</title><desc id="flow-description">Толщина каждой ленты соответствует сумме дохода за месяц на единой денежной шкале. Поток расположен по центру. Пропущенные месяцы разделяют поток. Пунктир отмечает месяцы с отсутствующими записями отдельных источников.</desc><defs>${definitions}</defs>${axes}<g class="flow-ribbons">${bands}${outlines}</g>${gates}${scale}<line id="crosshair" x1="0" x2="0" y1="${top}" y2="${height - bottom}" stroke="var(--muted)" stroke-dasharray="3 4" opacity="0"/>${dots}</svg>`;
  return {svg, width, height, left, step, x, y, hoverSeries: lanes, stackY, totalY, levelY, stacks, ceiling, center, pixelsPerUnit};
}
