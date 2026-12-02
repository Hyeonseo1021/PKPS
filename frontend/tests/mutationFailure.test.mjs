import assert from 'node:assert/strict';
import test from 'node:test';

const savedValues = new Map();
globalThis.localStorage = {
  getItem: key => savedValues.get(key) ?? null,
  setItem: (key, value) => savedValues.set(key, String(value)),
};

const { useAppStore } = await import('../src/store/appStore.ts');

test('failed mutations reject without refreshing or changing local data', async () => {
  const originalFetch = globalThis.fetch;
  const planet = { id: 'planet-1', name: 'Existing planet', moons: [] };
  useAppStore.setState({ profileId: 'test-profile', planets: [planet], knowledgeRecords: [] });
  const requests = [];

  try {
    globalThis.fetch = async (url, options) => {
      requests.push([url, options?.method]);
      return new Response(JSON.stringify({ detail: '저장 실패' }), {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    await assert.rejects(useAppStore.getState().addPlanet('New planet', 2), /저장 실패/);
    await assert.rejects(useAppStore.getState().deletePlanet(planet.id), /저장 실패/);
    assert.deepEqual(requests.map(([, method]) => method), ['POST', 'DELETE']);
    assert.deepEqual(useAppStore.getState().planets, [planet]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('successful mutation refreshes data before resolving', async () => {
  const originalFetch = globalThis.fetch;
  useAppStore.setState({ profileId: 'test-profile', planets: [], knowledgeRecords: [] });
  const requests = [];

  try {
    globalThis.fetch = async (url, options) => {
      requests.push(options?.method ?? 'GET');
      return options?.method === 'POST'
        ? new Response('{}', { status: 201 })
        : new Response(JSON.stringify([{ id: 'new-planet', name: 'Saved', moons: [] }]), { status: 200 });
    };

    await useAppStore.getState().addPlanet('Saved', 2);
    assert.deepEqual(requests, ['POST', 'GET']);
    assert.equal(useAppStore.getState().planets[0].name, 'Saved');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
