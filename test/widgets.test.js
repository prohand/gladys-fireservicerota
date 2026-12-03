import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { FireServiceRotaService } from '../src/service.js';
import {
  RESPONDER_STATUS_WIDGET,
  WIDGETS,
  WIDGET_ACTIONS,
  formatStationTime,
  refreshWidgets,
} from '../src/widgets.js';
import { DUTY_INTERVAL, FakePlatform, INCIDENT, flush, startService } from './helpers.js';

const widget = WIDGETS[RESPONDER_STATUS_WIDGET];
const request = { settings: {}, language: 'en', units: 'metric' };
const buttonsOf = (content) => content.components.filter((c) => c.type === 'button');

test('the content before any login is valid and asks to check the configuration', async () => {
  const service = new FireServiceRotaService(createFakeGladys());
  const content = await widget.get(service, request);
  assert.deepEqual(validateWidgetContent(content), []);
  assert.match(content.components[0].text.en, /check the configuration/);
});

test('without incident: duty status, no response buttons', async (t) => {
  const { service } = await startService(t);
  const content = await widget.get(service, request);
  assert.deepEqual(validateWidgetContent(content), []);
  assert.equal(buttonsOf(content).length, 0);
  const status = content.components.find((c) => c.type === 'status');
  assert.equal(status.items[0].value.en, 'Not on duty');
});

test('on duty with an incident: the incident card and the two response buttons', async (t) => {
  const platform = new FakePlatform();
  platform.intervals = [DUTY_INTERVAL];
  const { service, WebSocket } = await startService(t, { platform });
  WebSocket.last.handshake();
  WebSocket.last.pushIncident(INCIDENT);
  await flush();

  const content = await widget.get(service, request);
  assert.deepEqual(validateWidgetContent(content), [], 'rendered exactly as sent');
  const card = content.components.find((c) => c.type === 'card-list').items[0];
  assert.equal(card.title, INCIDENT.body);
  assert.equal(card.badge.text, 'A1');
  const status = content.components.find((c) => c.type === 'status');
  assert.deepEqual(
    status.items.map((item) => item.value.en ?? item.value),
    ['On duty', '03/12 20:00', 'Driver', 'None yet', 'Connected'],
  );
  assert.deepEqual(
    buttonsOf(content).map((b) => b.action.key),
    [WIDGET_ACTIONS.ACKNOWLEDGE, WIDGET_ACTIONS.REJECT],
  );
  for (const button of buttonsOf(content)) {
    assert.equal(button.action.confirm, true, 'a response is confirmed before sending');
  }
});

test('the response buttons send the response and answer a four-language toast', async (t) => {
  const platform = new FakePlatform();
  platform.intervals = [DUTY_INTERVAL];
  const { service, WebSocket } = await startService(t, { platform });
  WebSocket.last.handshake();
  WebSocket.last.pushIncident(INCIDENT);
  await flush();

  const toast = await widget.action(service, { actionKey: WIDGET_ACTIONS.ACKNOWLEDGE, params: {} });
  assert.equal(toast.en, 'Response sent: you are coming.');
  for (const lang of ['fr', 'de', 'es']) {
    assert.ok(toast[lang], `toast in ${lang}`);
  }
  assert.ok(toast.en.length <= 200);
  assert.equal(service.response.status, 'acknowledged');

  const content = await widget.get(service, request);
  const status = content.components.find((c) => c.type === 'status');
  assert.ok(status.items.some((item) => item.value.en === 'Coming'));
});

test('a blocked response is explained in the toast', async (t) => {
  const { service } = await startService(t);
  const toast = await widget.action(service, { actionKey: WIDGET_ACTIONS.REJECT, params: {} });
  assert.match(toast.en, /no incident/);
});

test('an unknown widget action fails, so the user sees the error', async (t) => {
  const { service } = await startService(t);
  await assert.rejects(
    widget.action(service, { actionKey: 'unknown', params: {} }),
    /Unknown widget action/,
  );
});

test('station times are shown as the platform wrote them', () => {
  assert.equal(formatStationTime('2026-12-03T20:00:00.000+01:00'), '03/12 20:00');
  assert.equal(formatStationTime(undefined), null);
});

test('refreshWidgets nudges every widget', () => {
  const gladys = createFakeGladys();
  refreshWidgets(gladys);
  assert.deepEqual(gladys.fake.widgetRefreshes, Object.keys(WIDGETS));
});
