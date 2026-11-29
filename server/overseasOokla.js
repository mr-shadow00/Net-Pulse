// server/overseasOokla.js
//
// GLOBAL-ONLY fallback, used by runner.js when M-Lab fails or rate-limits.
// The Local test never imports this file and never calls anything in it.
//
// It asks Ookla's public server search for servers in OVERSEAS countries
// near Bangladesh, keeps a handful from different countries, pings each, and
// tests the fastest-answering one. If that one fails it moves to the next, so
// one server going down never kills the run.
//
// Safety rule: a server in the home country (Bangladesh) is NEVER used here.
// Every candidate's country is checked, both when picking and again on the
// result the CLI reports, so a wrong pick becomes an error instead of a
// silently wrong "global" number.

const net = require('net');
const { ensureBinary, runCli } = require('./ooklaSpeedtest');

const HOME_COUNTRY = 'bangladesh';
// Nearest-first. Override with GLOBAL_COUNTRIES in the compose file if wanted.
const DEFAULT_COUNTRIES = ['India', 'Singapore', 'Malaysia', 'Sri Lanka', 'Thailand', 'Hong Kong'];
const POOL_SIZE = 5;         // servers compared
const PER_COUNTRY_MAX = 2;   // spread across countries
const SEARCH_TIMEOUT_MS = 10000;
const PING_TIMEOUT_MS = 4000;

// Used only if Ookla's server search can't be reached. IDs can go stale over
// time, which is why the live search is tried first and dead ones are skipped.
const BACKUP_SERVERS = [
  { id: 4955, host: 'speedtest.sg.telstra.net:8080', name: 'Singapore', country: 'Singapore' },
  { id: 13623, host: 'speedtest.singnet.com.sg:8080', name: 'Singapore', country: 'Singapore' },
  { id: 12295, host: 'speedtest.mumbai.airtel.in:8080', name: 'Mumbai', country: 'India' },
  { id: 16086, host: 'speedtest.kul.telstra.net:8080', name: 'Kuala Lumpur', country: 'Malaysia' },
  { id: 2827, host: 'speedtest.dialog.lk:8080', name: 'Colombo', country: 'Sri Lanka' }
];

function countries() {
  const env = (process.env.GLOBAL_COUNTRIES || '').split(',').map((c) => c.trim()).filter(Boolean);
  return (env.length ? env : DEFAULT_COUNTRIES).filter((c) => c.toLowerCase() !== HOME_COUNTRY);
}

function isOverseas(country) {
  return !!country && String(country).toLowerCase() !== HOME_COUNTRY;
}

/** Searches Ookla's public server list for one country. */
async function searchCountry(country) {
  const url = `https://www.speedtest.net/api/js/servers?engine=js&limit=10&search=${encodeURIComponent(country)}`;
  const res = await fetch(url, {
    signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
    headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) NetPulse', Accept: 'application/json' }
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const list = await res.json();
  return (Array.isArray(list) ? list : [])
    .filter((s) => String(s.country || '').toLowerCase() === country.toLowerCase())
    .map((s) => ({ id: Number(s.id), host: s.host, name: s.name, sponsor: s.sponsor, country: s.country }));
}

function probe(host) {
  return new Promise((resolve) => {
    const [h, port] = String(host || '').split(':');
    if (!h) return resolve(null);
    const t0 = Date.now();
    const sock = net.connect({ host: h, port: Number(port) || 8080 });
    const done = (ms) => { sock.destroy(); resolve(ms); };
    sock.setTimeout(PING_TIMEOUT_MS, () => done(null));
    sock.on('connect', () => done(Date.now() - t0));
    sock.on('error', () => done(null));
  });
}

async function gatherCandidates() {
  const wanted = countries();
  const found = [];
  const results = await Promise.allSettled(wanted.map((c) => searchCountry(c)));
  results.forEach((r) => {
    if (r.status !== 'fulfilled') return;
    r.value.slice(0, PER_COUNTRY_MAX).forEach((s) => found.push(s));
  });
  const live = found.filter((s) => isOverseas(s.country) && s.id);
  return live.length ? live : BACKUP_SERVERS.filter((s) => isOverseas(s.country));
}

/** Overseas servers, fastest-answering first, at most POOL_SIZE. */
async function pickServers() {
  const candidates = await gatherCandidates();
  const timed = await Promise.all(candidates.map(async (s) => ({ s, ms: await probe(s.host) })));
  return timed.filter((t) => t.ms != null).sort((a, b) => a.ms - b.ms).slice(0, POOL_SIZE).map((t) => t.s);
}

async function runOverseasOoklaTest() {
  const bin = await ensureBinary();
  const servers = await pickServers();
  if (!servers.length) throw new Error(`no overseas Ookla server answered (looked in: ${countries().join(', ')})`);

  const round = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
  const errors = [];
  for (const sv of servers) {
    try {
      const r = await runCli(bin, ['--server-id', String(sv.id)]);
      if (!(r.download && r.download.bandwidth > 0) || !(r.upload && r.upload.bandwidth > 0) || !r.ping) {
        throw new Error('incomplete result');
      }
      const reported = r.server && r.server.country;
      if (reported && !isOverseas(reported)) {
        throw new Error(`server was in ${reported}, which is not overseas — result discarded`);
      }
      const where = [sv.name, sv.country].filter(Boolean).join(', ');
      return {
        latency: round(r.ping.latency),
        jitter: round(r.ping.jitter || 0),
        download: round((r.download.bandwidth * 8) / 1e6),
        upload: round((r.upload.bandwidth * 8) / 1e6),
        serverLabel: `Ookla overseas (${where})`,
        serverUrl: (r.server && r.server.host) || sv.host || String(sv.id)
      };
    } catch (e) {
      errors.push(`${sv.name || sv.id} (${sv.country}): ${e.message}`);
    }
  }
  throw new Error(`all ${servers.length} overseas Ookla servers failed (${errors.join('; ')})`);
}

module.exports = { runOverseasOoklaTest };
