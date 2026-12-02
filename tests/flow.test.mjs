import test from 'node:test';
import assert from 'node:assert/strict';
import {flowGeometry} from '../flow.js';

function fixture(amounts) {
  const months = amounts[0].map((_, index) => `2026-${String(index + 1).padStart(2, '0')}`);
  const lanes = amounts.map((values, index) => ({
    id: `lane-${index}`, name: `Источник ${index}`, color: ['#fb7185', '#38bdf8'][index % 2],
    months: values.map((value, monthIndex) => ({month: months[monthIndex], total: value ?? 0, count: value === null ? 0 : 1}))
  }));
  const summary = {months: months.map((month, index) => ({
    month, total: lanes.reduce((sum, lane) => sum + lane.months[index].total, 0),
    count: lanes.reduce((sum, lane) => sum + lane.months[index].count, 0)
  }))};
  return {summary, lanes, selectedIds: ['all']};
}

test('ribbon thickness is proportional to exact money on one common scale', () => {
  const model = fixture([[10000, 20000], [30000, 20000]]);
  const geometry = flowGeometry(model, 1000, 400, {animate: false});
  for (const month of geometry.stacks) {
    assert.equal(month.levels.at(-1).upper, month.total);
    assert.equal(month.total, 40000);
    assert.equal(month.levels[0].upper, month.levels[1].lower);
    const thickness = month.levels.map(level => geometry.levelY(level.lower, month.total) - geometry.levelY(level.upper, month.total));
    assert.ok(Math.abs(thickness[0] / thickness[1] - (month.levels[0].upper / (month.total - month.levels[0].upper))) < 1e-10);
  }
  assert.equal(geometry.stackY(1, 0), geometry.totalY(0));
  assert.equal(geometry.hoverSeries, model.lanes);
  assert.doesNotMatch(geometry.svg, /flow-enter/);
});

test('monthly ribbons float symmetrically around one center with fixed monetary thickness', () => {
  const geometry = flowGeometry(fixture([[10000, 30000], [20000, 5000]]), 1000, 400);
  geometry.stacks.forEach((month, index) => {
    const upper = geometry.totalY(index), lower = geometry.levelY(0, month.total);
    assert.equal((upper + lower) / 2, geometry.center);
    assert.ok(Math.abs(lower - upper - month.total * geometry.pixelsPerUnit) < 1e-10);
    assert.equal(geometry.stackY(1, index), upper);
  });
  assert.doesNotMatch(geometry.svg, /class="gridline"/);
  assert.match(geometry.svg, /Толщина потока = доход/);
  assert.match(geometry.svg, /class="flow-scale"/);
});

test('unobserved aggregate months split every ribbon instead of joining across gaps', () => {
  const geometry = flowGeometry(fixture([[10000, null, 20000], [20000, null, 10000]]), 900, 400);
  assert.equal((geometry.svg.match(/class="flow-band/g) || []).length, 4);
  assert.equal((geometry.svg.match(/data-segment="0-0"/g) || []).length, 2);
  assert.equal((geometry.svg.match(/data-segment="2-2"/g) || []).length, 2);
  assert.doesNotMatch(geometry.svg, /data-segment="0-2"/);
  assert.equal(geometry.stacks[1].observed, false);
});

test('an individually missing source contributes no invented income and receives an unavailable marker', () => {
  const geometry = flowGeometry(fixture([[10000, null], [20000, 40000]]), 900, 400);
  assert.equal(geometry.stacks[1].total, 40000);
  assert.deepEqual(geometry.stacks[1].missingIds, ['lane-0']);
  assert.match(geometry.svg, /class="flow-gate" data-month="2026-02" data-missing="1"/);
  assert.match(geometry.svg, /Нет записи: Источник 0/);
});

test('a recorded zero stays observed and visible without becoming an unrecorded month', () => {
  const geometry = flowGeometry(fixture([[0], [0]]), 600, 400);
  assert.equal(geometry.stacks[0].observed, true);
  assert.deepEqual(geometry.stacks[0].missingIds, []);
  assert.equal((geometry.svg.match(/class="flow-zero/g) || []).length, 2);
  assert.doesNotMatch(geometry.svg, /NaN|Infinity|flow-gate"/);
});

test('source names and IDs are escaped and unsafe SVG colors fall back safely', () => {
  const model = fixture([[10000], [20000]]);
  model.lanes[0].name = '<script>alert("x")</script>';
  model.lanes[0].id = '\"><script>bad</script>';
  model.lanes[0].color = 'red\" onload=\"alert(1)';
  const geometry = flowGeometry(model, 600, 400);
  assert.doesNotMatch(geometry.svg, /<script>|onload=/);
  assert.match(geometry.svg, /&lt;script&gt;/);
  assert.match(geometry.svg, /--series-color:var\(--accent\)/);
});

test('an empty model yields finite accessible geometry and bounded axis labels', () => {
  const empty = flowGeometry({summary: {months: []}, lanes: [], selectedIds: []}, 280);
  assert.equal(empty.height, 400);
  assert.doesNotMatch(empty.svg, /NaN|Infinity/);
  assert.match(empty.svg, /aria-labelledby="flow-title flow-description"/);
  const model = fixture([Array(24).fill(10000)]);
  // Build a proper two-year sequence rather than invalid month numbers.
  model.summary.months.forEach((month, index) => month.month = `${2025 + Math.floor(index / 12)}-${String(index % 12 + 1).padStart(2, '0')}`);
  const geometry = flowGeometry(model, 1200, 400);
  assert.equal((geometry.svg.match(/text-anchor="middle"/g) || []).length, 12);
  assert.match(geometry.svg, /янв 25/);
  assert.match(geometry.svg, /дек 26/);
});
