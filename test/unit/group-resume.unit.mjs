// Fallback rules when the card resumes a paused Test Group. Uses the real kiosk backend over a fake websocket.
// Usage: node test/unit/group-resume.unit.mjs
import { rollup } from 'rollup';
import typescript from '@rollup/plugin-typescript';
import resolve from '@rollup/plugin-node-resolve';
import { mkdirSync } from 'node:fs';

const OUT = new URL('../tmp/unit-group-resume/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const bundle = await rollup({ input: ['src/group-resume.ts', 'src/backend/kiosk.ts'], plugins: [resolve(), typescript({ tsconfig: './tsconfig.json', outDir: OUT, noEmitOnError: true })] });
await bundle.write({ dir: OUT, format: 'es', entryFileNames: '[name].mjs', chunkFileNames: '[name]-[hash].mjs' });
await bundle.close();
const { playEntity } = await import(OUT + 'group-resume.mjs');
const { KioskBackend } = await import(OUT + 'kiosk.mjs');

let failures = 0, total = 0;
function check(name, ok, info = '') { total++; if (!ok) failures++; console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (info ? '  — ' + info : '')); }
const J = JSON.stringify;
const warnings = [];
const originalWarn = console.warn;
console.warn = (...args) => warnings.push(args.map(String).join(' '));

const GROUP = 'media_player.test_group', SPEAKER = 'media_player.test_speaker';
const GID = 'syncgroup_placeholder', SID = 'speaker_placeholder';

async function run({ error, hasError = false, entity = GROUP, queue = true, failPlay = false } = {}) {
  const calls = [];
  const hass = {
    states: {
      [GROUP]: { state: 'paused', attributes: { friendly_name: 'Test Group' } },
      [SPEAKER]: { state: 'paused', attributes: { friendly_name: 'Test Speaker' } },
    },
    callWS: async (msg) => {
      if (msg.type === 'jukebox_kiosk/capabilities') return { ma_entry_id: 'entry_placeholder', features: {} };
      calls.push({ cmd: msg.command, ...msg.args });
      if (hasError) throw error;
      return null;
    },
    callService: async (domain, service, data, target) => {
      calls.push({ cmd: domain + '.' + service, entity: target.entity_id });
      if (failPlay) throw new Error('play failed');
    },
  };
  const backend = new KioskBackend(() => hass);
  await backend.ready;
  const store = {
    backend,
    loaded: true,
    ids: new Map([[GROUP, GID], [SPEAKER, SID]]),
    players: new Map([
      [GID, { provider: 'sync_group', type: 'group' }],
      [SID, { provider: 'test_provider', type: 'player' }],
    ]),
    live: { ready: true, activeQueue: (id) => queue ? id : null, queues: new Map([[GID, {}], [SID, {}]]) },
  };
  warnings.length = 0;
  let thrown = undefined, rejected = false;
  try { await playEntity(hass, store, entity); } catch (e) { rejected = true; thrown = e; }
  return { calls, rejected, thrown, warnings: [...warnings] };
}

const resume = { cmd: 'player_queues/resume', queue_id: GID };
const play = (entity = GROUP) => ({ cmd: 'media_player.media_play', entity });

{
  const r = await run();
  check('Test Group: successful resume sends only the resume', !r.rejected && J(r.calls) === J([resume]), J(r.calls));
}
for (const code of ['resume_failed', 'ma_unavailable', 'not_allowed', 'unsupported', 'unknown_command', 'not_configured']) {
  const r = await run({ hasError: true, error: { code, message: 'The resume did not run' } });
  check('Test Group: ' + code + ' falls back to one media_play', !r.rejected && J(r.calls) === J([resume, play()]), J(r.calls));
  check('Test Group: ' + code + ' logs the fallback', r.warnings.some((w) => w.includes('sending play instead')));
}
const uncertain = [
  ['timeout', { code: 'timeout', message: 'Music Assistant did not answer player_queues/resume' }],
  ['lost Music Assistant connection', { code: 'ma_error', message: 'player_queues/resume: Connection was closed.' }],
  ['lost Home Assistant connection', 3],
  ['Home Assistant error', { code: 'home_assistant_error', message: 'Failed' }],
  ['unknown error', { code: 'unknown_error', message: 'Unexpected error' }],
  ['network error', new Error('Network error')],
  ['unauthorized', { code: 'unauthorized', message: 'Not allowed for this user' }],
  ['null rejection', null],
];
for (const [name, error] of uncertain) {
  const r = await run({ hasError: true, error });
  check('Test Group: ' + name + ' raises the error and sends no second play', r.rejected && J(r.calls) === J([resume]), J(r.calls));
  if (name === 'unauthorized') check('Test Group: unauthorized remains unauthorized', r.thrown?.code === 'unauthorized');
  else {
    check('Test Group: ' + name + ' passes on the original error', r.thrown === error);
    check('Test Group: ' + name + ' logs that no second play is sent', r.warnings.some((w) => w.includes('not sending play again')));
  }
}
{
  const r = await run({ hasError: true, error: { code: 'resume_failed', message: 'Refused' }, failPlay: true });
  check('Test Group: a failed fallback play still raises its error', r.rejected && r.thrown?.message === 'play failed' && J(r.calls) === J([resume, play()]));
}
{
  const r = await run({ entity: SPEAKER });
  check('Test Speaker: paused single speaker still gets media_play', !r.rejected && J(r.calls) === J([play(SPEAKER)]));
}
{
  const r = await run({ queue: false });
  check('Test Group: no active queue gets media_play', !r.rejected && J(r.calls) === J([play()]));
}

console.warn = originalWarn;
console.log((total - failures) + '/' + total + ' passed');
process.exit(failures ? 1 : 0);
