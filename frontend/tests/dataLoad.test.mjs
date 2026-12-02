import assert from 'node:assert/strict';
import test from 'node:test';

const savedValues = new Map();
globalThis.localStorage = {
  getItem: key => savedValues.get(key) ?? null,
  setItem: (key, value) => savedValues.set(key, String(value)),
};

const { useAppStore } = await import('../src/store/appStore.ts');

test('failed data loads preserve existing data and recover on retry', async () => {
  const originalFetch = globalThis.fetch;
  const originalConsoleError = console.error;
  const planet = { id: 'planet-1', name: 'Existing planet', moons: [] };
  useAppStore.setState({ profileId: 'test-profile', planets: [planet], knowledgeRecords: [] });

  try {
    console.error = () => {};
    globalThis.fetch = async url => {
      if (url.endsWith('/planets/')) {
        return new Response(JSON.stringify({ detail: 'backend error' }), { status: 503 });
      }
      throw new TypeError('Failed to fetch');
    };

    await Promise.all([useAppStore.getState().fetchPlanets(), useAppStore.getState().fetchRecords()]);
    assert.equal(useAppStore.getState().planetsLoadError, true);
    assert.equal(useAppStore.getState().recordsLoadError, true);
    assert.deepEqual(useAppStore.getState().planets, [planet]);

    globalThis.fetch = async url => new Response(JSON.stringify(url.endsWith('/planets/') ? [planet] : []), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });

    await Promise.all([useAppStore.getState().fetchPlanets(), useAppStore.getState().fetchRecords()]);
    assert.equal(useAppStore.getState().planetsLoadError, false);
    assert.equal(useAppStore.getState().recordsLoadError, false);
    assert.deepEqual(useAppStore.getState().planets, [planet]);
  } finally {
    globalThis.fetch = originalFetch;
    console.error = originalConsoleError;
  }
});
