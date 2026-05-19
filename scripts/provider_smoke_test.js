#!/usr/bin/env node

const fs = require('fs');
const path = require('path');

const DEFAULT_FIXTURE_PATH = path.join(
  __dirname,
  '..',
  'testing_assets',
  'provider_smoke_fixtures.json'
);

function configureProxyFromEnv() {
  const proxyUrl = process.env.HTTPS_PROXY || process.env.HTTP_PROXY || process.env.ALL_PROXY;

  if (!proxyUrl) return null;

  try {
    const { ProxyAgent, setGlobalDispatcher } = require('undici');
    setGlobalDispatcher(new ProxyAgent(proxyUrl));
    return proxyUrl;
  } catch (error) {
    console.warn(`Proxy env var is set, but undici ProxyAgent is unavailable: ${error.message}`);
    return null;
  }
}

function parseArgs(argv) {
  const options = {
    fixturePath: DEFAULT_FIXTURE_PATH,
    simulateProviderFailure: null,
  };

  argv.forEach((arg) => {
    if (arg.startsWith('--fixture=')) {
      options.fixturePath = path.resolve(arg.slice('--fixture='.length));
    } else if (arg.startsWith('--simulate-provider-failure=')) {
      options.simulateProviderFailure = arg.slice('--simulate-provider-failure='.length);
    } else if (arg === '--help' || arg === '-h') {
      options.help = true;
    }
  });

  return options;
}

function printHelp() {
  console.log(`Provider smoke test

Usage:
  npm run test:providers
  npm run test:providers -- --fixture=testing_assets/provider_smoke_fixtures.json
  npm run test:providers -- --simulate-provider-failure=jiosaavn-search

The script uses stable fixture inputs, validates provider response shape, and exits
with a non-zero code when any provider fails.`);
}

function loadFixture(fixturePath) {
  const raw = fs.readFileSync(fixturePath, 'utf8');
  const fixture = JSON.parse(raw);

  if (!Array.isArray(fixture.providers) || fixture.providers.length === 0) {
    throw new Error('Fixture must define a non-empty providers array.');
  }

  return fixture;
}

function buildUrl(provider) {
  const url = new URL(provider.url);

  Object.entries(provider.params || {}).forEach(([key, value]) => {
    url.searchParams.set(key, String(value));
  });

  return url.toString();
}

function normalize(value) {
  return String(value || '').toLowerCase();
}

function getTitle(result) {
  return result.trackName || result.name || result.title || '';
}

function getArtist(result) {
  if (result.artistName) return result.artistName;
  if (typeof result.artists === 'string') return result.artists;
  if (typeof result.primaryArtists === 'string') return result.primaryArtists;
  if (Array.isArray(result.artists?.primary)) {
    return result.artists.primary.map((artist) => artist.name).filter(Boolean).join(', ');
  }
  return '';
}

function hasDownloadUrl(result) {
  if (typeof result.downloadUrl === 'string') return result.downloadUrl.length > 0;
  if (Array.isArray(result.downloadUrl)) {
    return result.downloadUrl.some((entry) => entry && typeof entry.url === 'string' && entry.url.length > 0);
  }
  return false;
}

function hasLyrics(result) {
  return Boolean(
    (typeof result.syncedLyrics === 'string' && result.syncedLyrics.trim()) ||
    (typeof result.plainLyrics === 'string' && result.plainLyrics.trim()) ||
    (typeof result.lyrics === 'string' && result.lyrics.trim())
  );
}

function extractResults(provider, json) {
  if (provider.type === 'jiosaavn-search') {
    if (!json.success || !Array.isArray(json.data?.results)) {
      throw new Error('Expected JioSaavn response with data.results array.');
    }
    return json.data.results;
  }

  if (provider.type === 'gaana-search') {
    if (!json.success) {
      throw new Error('Expected Gaana response with success=true.');
    }
    if (Array.isArray(json.data)) return json.data;
    if (Array.isArray(json.data?.results)) return json.data.results;
    throw new Error('Expected Gaana response with data array or data.results array.');
  }

  if (provider.type === 'lrclib-search') {
    if (!Array.isArray(json)) {
      throw new Error('Expected LRCLIB response array.');
    }
    return json;
  }

  throw new Error(`Unsupported provider type: ${provider.type}`);
}

function validateProviderResponse(provider, json) {
  const results = extractResults(provider, json);
  const minResults = provider.expect?.minResults ?? 1;

  if (results.length < minResults) {
    throw new Error(`Expected at least ${minResults} result(s), got ${results.length}.`);
  }

  const titleNeedle = normalize(provider.expect?.titleIncludes);
  const artistNeedle = normalize(provider.expect?.artistIncludes);
  const match = results.find((result) => {
    const titleMatches = !titleNeedle || normalize(getTitle(result)).includes(titleNeedle);
    const artistMatches = !artistNeedle || normalize(getArtist(result)).includes(artistNeedle);
    return titleMatches && artistMatches;
  });

  if (!match) {
    throw new Error(`No fixture match for title="${provider.expect?.titleIncludes}" artist="${provider.expect?.artistIncludes}".`);
  }

  if (provider.expect?.requiresDownloadUrl && !hasDownloadUrl(match)) {
    throw new Error('Matched result is missing a usable downloadUrl.');
  }

  if (provider.expect?.requiresLyrics && !hasLyrics(match)) {
    throw new Error('Matched result is missing plain, synced, or provider lyrics text.');
  }

  return {
    resultCount: results.length,
    title: getTitle(match),
    artist: getArtist(match),
  };
}

async function fetchJson(url, timeoutMs) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'LuvLyrics provider smoke test',
      },
      signal: controller.signal,
    });

    if (!response.ok) {
      throw Object.assign(new Error(`HTTP ${response.status} ${response.statusText}`), {
        category: 'network',
      });
    }

    const text = await response.text();
    try {
      return JSON.parse(text);
    } catch (error) {
      throw Object.assign(new Error(`Invalid JSON: ${error.message}`), {
        category: 'parse',
      });
    }
  } catch (error) {
    if (error.name === 'AbortError') {
      throw Object.assign(new Error(`Timed out after ${timeoutMs}ms`), {
        category: 'network',
      });
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

async function runProvider(provider, fixture, options) {
  const timeoutMs = provider.timeoutMs || fixture.timeoutMs || 15000;

  try {
    if (options.simulateProviderFailure === provider.id) {
      throw Object.assign(new Error('Simulated provider network failure.'), {
        category: 'network',
      });
    }

    const url = buildUrl(provider);
    const json = await fetchJson(url, timeoutMs);
    const details = validateProviderResponse(provider, json);
    return {
      id: provider.id,
      label: provider.label,
      status: 'PASS',
      detail: `${details.resultCount} result(s); matched "${details.title}" by ${details.artist}`,
    };
  } catch (error) {
    const category = error.category || 'network';
    return {
      id: provider.id,
      label: provider.label,
      status: 'FAIL',
      category,
      detail: error.message,
    };
  }
}

function printResult(result) {
  const prefix = result.status === 'PASS' ? 'PASS' : `FAIL/${result.category.toUpperCase()}`;
  console.log(`${prefix.padEnd(12)} ${result.id.padEnd(18)} ${result.label}`);
  console.log(`             ${result.detail}`);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));

  if (options.help) {
    printHelp();
    return;
  }

  const fixture = loadFixture(options.fixturePath);
  const proxyUrl = configureProxyFromEnv();

  console.log('Provider smoke test');
  console.log(`Fixture: ${path.relative(process.cwd(), options.fixturePath)}`);
  console.log(`Providers: ${fixture.providers.map((provider) => provider.id).join(', ')}`);
  if (proxyUrl) {
    console.log(`Using proxy from environment: ${proxyUrl}`);
  }

  if (options.simulateProviderFailure) {
    console.log(`Simulating network failure for: ${options.simulateProviderFailure}`);
  }

  console.log('');

  const results = [];
  for (const provider of fixture.providers) {
    const result = await runProvider(provider, fixture, options);
    results.push(result);
    printResult(result);
  }

  const failed = results.filter((result) => result.status === 'FAIL');
  console.log('');
  console.log(`Summary: ${results.length - failed.length}/${results.length} passed`);

  if (failed.length > 0) {
    console.log('Failures:');
    failed.forEach((result) => {
      console.log(`- ${result.id}: ${result.category} - ${result.detail}`);
    });
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error('Provider smoke test crashed:', error);
  process.exitCode = 1;
});
