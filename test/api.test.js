import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError, FireServiceRotaApi, InvalidAuthError, formatApiDate } from '../src/api.js';
import { DUTY_INTERVAL, FakePlatform, NOW } from './helpers.js';

const HOST = 'www.brandweerrooster.nl';

function createApi(platform, password = 'secret') {
  return new FireServiceRotaApi({
    host: HOST,
    username: 'jan@example.test',
    password,
    fetch: platform.fetch,
  });
}

test('login uses the OAuth2 password grant', async () => {
  const platform = new FakePlatform();
  const api = createApi(platform);
  await api.login();
  assert.equal(api.accessToken, 'access-1');
  assert.deepEqual(platform.calls[0], { method: 'POST', path: '/oauth/token', query: {} });
});

test('wrong credentials raise InvalidAuthError', async () => {
  const api = createApi(new FakePlatform(), 'wrong');
  await assert.rejects(api.login(), InvalidAuthError);
});

test('missing credentials raise InvalidAuthError without a request', async () => {
  const platform = new FakePlatform();
  const api = new FireServiceRotaApi({
    host: HOST,
    username: '',
    password: '',
    fetch: platform.fetch,
  });
  await assert.rejects(api.login(), InvalidAuthError);
  assert.equal(platform.calls.length, 0);
});

test('a network failure raises ApiError', async () => {
  const platform = new FakePlatform();
  platform.down = true;
  await assert.rejects(createApi(platform).login(), ApiError);
});

test('an expired access token is refreshed once, transparently', async () => {
  const platform = new FakePlatform();
  const api = createApi(platform);
  await api.getUser();
  platform.expireAccessToken();
  const user = await api.getUser();
  assert.equal(user.id, 42);
  assert.equal(api.accessToken, 'access-2', 'renewed with the refresh token');
});

test('a refused refresh token falls back to the credentials', async () => {
  const platform = new FakePlatform();
  const api = createApi(platform);
  await api.login();
  platform.expireAccessToken();
  platform.validRefresh = null;
  await api.getUser();
  assert.equal(api.accessToken, 'access-2');
});

test('the availability is the interval covering now, with its function name', async () => {
  const platform = new FakePlatform();
  platform.intervals = [
    {
      ...DUTY_INTERVAL,
      start_time: '2026-12-03T00:00:00.000+01:00',
      end_time: '2026-12-03T08:00:00.000+01:00',
    },
    DUTY_INTERVAL,
  ];
  const availability = await createApi(platform).getAvailability(new Date(NOW));
  assert.equal(availability.available, true);
  assert.equal(availability.type, 'standby_duty');
  assert.equal(availability.assigned_function, 'Driver');
  assert.equal(availability.end_time, DUTY_INTERVAL.end_time);
  const schedule = platform.calls.find((c) => c.path.endsWith('/combined_schedule'));
  assert.deepEqual(schedule.query, {
    start_time: '2026-12-03T00:00:00+0000',
    end_time: '2026-12-04T00:00:00+0000',
  });
});

test('no available interval now means not on duty', async () => {
  const platform = new FakePlatform();
  platform.intervals = [{ ...DUTY_INTERVAL, available: false }];
  assert.deepEqual(await createApi(platform).getAvailability(new Date(NOW)), { available: false });
});

test('the incident response is the one of the logged-in user', async () => {
  const platform = new FakePlatform();
  platform.responses[1001] = [
    { user_id: 1, status: 'rejected' },
    { user_id: 42, status: 'acknowledged' },
  ];
  const response = await createApi(platform).getIncidentResponse(1001);
  assert.equal(response.status, 'acknowledged');
});

test('setIncidentResponse posts acknowledged or rejected', async () => {
  const platform = new FakePlatform();
  const api = createApi(platform);
  await api.setIncidentResponse(1001, false);
  assert.equal((await api.getIncidentResponse(1001)).status, 'rejected');
  await api.setIncidentResponse(1001, true);
  assert.equal((await api.getIncidentResponse(1001)).status, 'acknowledged');
  const post = platform.calls.find(
    (c) => c.method === 'POST' && c.path.includes('incident_responses'),
  );
  assert.deepEqual(post.query, { status: 'rejected' });
});

test('the stream URL carries the current access token', async () => {
  const api = createApi(new FakePlatform());
  await api.login();
  assert.equal(api.streamUrl(), 'wss://www.brandweerrooster.nl/cable?access_token=access-1');
});

test('formatApiDate writes the offset the API expects', () => {
  assert.equal(formatApiDate(new Date(NOW)), '2026-12-03T12:00:00+0000');
});
