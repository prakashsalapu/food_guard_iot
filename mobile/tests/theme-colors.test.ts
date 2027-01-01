import assert from 'node:assert/strict';
import { test } from 'node:test';
import { darkColor, palette } from '../src/lib/theme-colors.ts';
import { darkTheme } from '../src/constants/native-theme.ts';
test('dark tokens adapt surfaces and text while preserving safety and brand colors', () => {
  assert.equal(darkColor('#fff', 'background'), '#121412');
  assert.equal(darkColor('#172b20', 'text'), '#f0f4f1');
  assert.equal(darkColor('#a12222', 'text'), '#ffb8b2');
  assert.equal(darkColor('#16452e', 'background'), '#16452e');
  assert.equal(darkColor('#a93a32', 'background'), '#a93a32');
  assert.equal(darkColor('#ffffff', 'text'), '#ffffff');
  assert.equal(darkColor('#eaf7d3', 'background'), '#203b29');
  assert.equal(darkColor('#55685c', 'text'), '#a6b2aa');
  assert.equal(darkColor('#f1f7ed', 'background'), '#252a25');
});

test('dark authentication and account colors use readable semantic tokens', () => {
  assert.equal(palette('#304e3c', 'text'), darkTheme.text);
  assert.equal(palette('#203d2b', 'text'), darkTheme.text);
  assert.equal(palette('#fff', 'background'), '#0D1412');
  assert.equal(palette('#e1f1d4', 'background'), darkTheme.elevated);
  assert.equal(palette('#165b30', 'text'), darkTheme.accent);
  assert.equal(palette('#4d7a51', 'text'), darkTheme.accent);
  assert.equal(palette('#e5ece1', 'border'), darkTheme.border);
  assert.equal(palette('#fff8f8', 'background'), '#4a2928');
  assert.equal(palette('#a93a32', 'background'), '#a93a32');
});

test('screen background uses the solid dark token', () => {
  assert.equal(darkTheme.background, '#0C0D0E');
});
