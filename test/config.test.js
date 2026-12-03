import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONFIG, PLATFORMS, isConfigured, normalizeConfig } from '../src/config.js';

test('normalizeConfig returns the defaults when called with no argument', () => {
  assert.deepEqual(normalizeConfig(), DEFAULT_CONFIG);
});

test('normalizeConfig keeps the user values and trims the username', () => {
  const config = normalizeConfig({
    platform: PLATFORMS.FIRESERVICEROTA,
    username: ' jan@example.test ',
    password: ' secret ',
  });
  assert.equal(config.platform, PLATFORMS.FIRESERVICEROTA);
  assert.equal(config.username, 'jan@example.test');
  assert.equal(config.password, ' secret ', 'a password is never altered');
});

test('an unknown platform falls back to the default one', () => {
  assert.equal(
    normalizeConfig({ platform: 'evil.example.com' }).platform,
    PLATFORMS.BRANDWEERROOSTER,
  );
});

test('poll_frequency is coerced and kept between one minute and one hour', () => {
  assert.equal(normalizeConfig({ poll_frequency: '600' }).poll_frequency, 600);
  assert.equal(normalizeConfig({ poll_frequency: 5 }).poll_frequency, 60);
  assert.equal(normalizeConfig({ poll_frequency: 99999 }).poll_frequency, 3600);
  assert.equal(normalizeConfig({ poll_frequency: 'abc' }).poll_frequency, 60);
});

test('isConfigured needs both credentials', () => {
  assert.equal(isConfigured(normalizeConfig()), false);
  assert.equal(isConfigured(normalizeConfig({ username: 'jan' })), false);
  assert.equal(isConfigured(normalizeConfig({ username: 'jan', password: 'x' })), true);
});
