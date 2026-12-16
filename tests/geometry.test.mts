import test from 'node:test';
import assert from 'node:assert/strict';
import {fit, openingView} from '../src/geometry.ts';

test('opens a long export at its beginning while fit still shows the entire page', () => {
  const box = {x:-40,y:20,w:1900,h:9500};
  const overview = fit(box,1440,882);
  const initial = openingView(box,1440,882);
  assert.ok(overview.scale < .1);
  assert.ok(initial.scale >= .7);
  assert.equal(initial.y + box.y*initial.scale,62);
  assert.ok(initial.x + box.x*initial.scale >= 0);
});

test('keeps the complete initial overview for notes that fit at a readable scale', () => {
  const box = {x:-100,y:80,w:1100,h:700};
  assert.deepEqual(openingView(box,1440,950),fit(box,1440,950));
});
