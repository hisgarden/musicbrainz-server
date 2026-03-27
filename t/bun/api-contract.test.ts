/**
 * API contract tests — validates WS v2 responses against expected schema.
 *
 * These tests hit the actual MusicBrainz API (local or production).
 * Set MB_API_BASE to override the default (https://musicbrainz.local/ws/2).
 *
 * Run: MB_API_BASE=http://localhost:5000/ws/2 bun test t/bun/api-contract.test.ts
 */

import {describe, expect, test, beforeAll, setDefaultTimeout} from 'bun:test';

// Local instances behind Rosetta emulation can be slow
setDefaultTimeout(30_000);

const API_BASE = process.env.MB_API_BASE || 'https://musicbrainz.org/ws/2';

// Well-known MBIDs for testing
const METALLICA_MBID = '65f4f0c5-ef9e-490c-aee3-909e7ae6b2ab';
const METALLICA_RELEASE_MBID = '7499768c-6c6b-4f4c-a93a-d41ad439d181'; // Power Metal
const ENTER_SANDMAN_MBID = 'cd3ed501-4798-4423-9113-b9bea2d5df16';

async function apiFetch(path: string): Promise<any> {
  const url = `${API_BASE}${path}${path.includes('?') ? '&' : '?'}fmt=json`;
  const res = await fetch(url, {
    headers: {'User-Agent': 'MusicBrainz-Server-Fork/test (bun test)'},
  });
  if (!res.ok) {
    throw new Error(`API ${res.status}: ${url}`);
  }
  return res.json();
}

describe('WS v2 Artist', () => {
  test('lookup returns valid artist', async () => {
    const data = await apiFetch(`/artist/${METALLICA_MBID}`);
    expect(data.id).toBe(METALLICA_MBID);
    expect(data.name).toBe('Metallica');
    expect(data['sort-name']).toBe('Metallica');
    expect(data.type).toBe('Group');
    expect(data['life-span']).toBeDefined();
    expect(data['life-span'].begin).toMatch(/^1981-10/);
    expect(data['life-span'].ended).toBe(false);
  });

  test('lookup with inc=aliases returns aliases', async () => {
    const data = await apiFetch(`/artist/${METALLICA_MBID}?inc=aliases`);
    expect(data.aliases).toBeDefined();
    expect(Array.isArray(data.aliases)).toBe(true);
  });

  test('search returns valid response structure', async () => {
    const data = await apiFetch('/artist/?query=metallica&limit=5');
    // count may be 0 if Solr index isn't populated
    expect(typeof data.count).toBe('number');
    expect(data.artists).toBeDefined();
    expect(Array.isArray(data.artists)).toBe(true);
    if (data.artists.length > 0) {
      expect(data.artists[0].score).toBeDefined();
      expect(data.artists[0].id).toBeDefined();
      expect(data.artists[0].name).toBeDefined();
    }
  });
});

describe('WS v2 Release', () => {
  test('lookup returns valid release', async () => {
    const data = await apiFetch(`/release/${METALLICA_RELEASE_MBID}`);
    expect(data.id).toBe(METALLICA_RELEASE_MBID);
    expect(data.title).toBeDefined();
    expect(data['text-representation']).toBeDefined();
  });

  test('lookup with inc=recordings returns tracks', async () => {
    const data = await apiFetch(`/release/${METALLICA_RELEASE_MBID}?inc=recordings`);
    expect(data.media).toBeDefined();
    expect(data.media.length).toBeGreaterThan(0);
    const firstMedium = data.media[0];
    expect(firstMedium['track-count']).toBeGreaterThan(0);
    expect(firstMedium.tracks).toBeDefined();
    expect(firstMedium.tracks[0].title).toBeDefined();
    expect(firstMedium.tracks[0].recording).toBeDefined();
    expect(firstMedium.tracks[0].recording.id).toBeDefined();
  });
});

describe('WS v2 Recording', () => {
  test('lookup returns valid recording', async () => {
    const data = await apiFetch(`/recording/${ENTER_SANDMAN_MBID}`);
    expect(data.id).toBe(ENTER_SANDMAN_MBID);
    expect(data.title).toBe('Enter Sandman');
    expect(typeof data.length).toBe('number');
  });

  test('search returns valid response structure', async () => {
    const data = await apiFetch('/recording/?query=enter+sandman+artist:metallica&limit=3');
    expect(typeof data.count).toBe('number');
    expect(data.recordings).toBeDefined();
    expect(Array.isArray(data.recordings)).toBe(true);
    if (data.recordings.length > 0) {
      expect(data.recordings[0].score).toBeDefined();
      expect(data.recordings[0].title).toBeDefined();
    }
  });
});

describe('WS v2 Error Handling', () => {
  test('invalid MBID returns 400', async () => {
    const res = await fetch(`${API_BASE}/artist/not-a-uuid?fmt=json`, {
      headers: {'User-Agent': 'MusicBrainz-Server-Fork/test'},
    });
    expect(res.status).toBe(400);
  });

  test('nonexistent MBID returns 404 or 400', async () => {
    const res = await fetch(
      `${API_BASE}/artist/00000000-0000-0000-0000-000000000000?fmt=json`,
      {headers: {'User-Agent': 'MusicBrainz-Server-Fork/test'}},
    );
    // Some servers return 400 (invalid), others 404 (not found)
    expect([400, 404]).toContain(res.status);
  });
});
