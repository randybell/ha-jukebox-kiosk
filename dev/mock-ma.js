// Mock Music Assistant players for the 0.5.0 Speakers panel (dev harness only; every id is a placeholder).
// Reached through the kiosk mock's ma_command (logged in __calls as ma.send_command) (players/all, players/cmd/set_members, players/cmd/stop, player_queues/transfer).
// Topology: Test Group = STATIC sync group (garage, living, kitchen; leader garage), Indoor = DYNAMIC (preset living, kitchen),
// Outdoor = DYNAMIC (preset garage). Speakers are WiiM-like players (provider 'wiim', hide_in_ui) that MA exposes to HA as the room entities.
// Rules modelled on MA 2.10 (see the 0.5.0 plan): groups can't nest; groups may overlap and the newest one to start takes
// the speakers; set_members moves a speaker between playing groups (each keeps its own queue); moving a group's leader stops
// it and it re-forms after a gap; moving its last speaker dissolves it; a member of a playing STATIC group can't be taken
// alone: the whole static group stops; a speaker leading a playing native group is refused by set_members; a dynamic group
// powering on (transfer / play) takes its preset speakers from wherever they are, and if its would-be leader leads another
// group that whole group is hijacked. can_group_with is empty while another group holds a speaker.
// Live MA 2.10.9 (measured, see the plan §17): config/players/get gives a dynamic group's default members
// (values.group_members, dynamic_members); players/all lists an idle dynamic group's members too; set_members on an idle
// dynamic group answers 200 and the group stays idle; on a static group it is a 500 "Player X does not support group commands";
// dropping the leader keeps the group 'playing' while the next member re-forms it after ~5.9 s of silence; a transfer is
// ~4.7 s of silence and stops the source; player_queues/get has index_in_buffer (move_item at or before it: 500
// "<n> is already played/buffered"; delete_item there: 200, ignored). HA entities carry mass_player_id null.
// URL params: ma=split (Indoor plays living+kitchen with its own queue, Garage plays a radio station alone, Test Group idle),
// ma=busy (Test Group plays, Indoor idle: the default), grp=fail|slow|timeout (set_members), xfer=fail|slow|timeout (transfer),
// grp=slowlead (MA 2.10.13: removing a group's leader answers only after the old leader stopped and the group dissolved:
// the change lands, then the answer, after leaddelay=<ms>, default 9000; other set_members answer at once),
// reform=fail (MA 2.10.13: the restart after a leader re-form fails and the group goes idle, queue kept),
// gap=<ms> (leader re-form gap, default 1200), malat=<ms> (players/* latency, default 40), xgap=<ms> (transfer silence,
// default 0), live=1 (live timings: gap 5900 with the group left 'playing' and the new leader silent, xgap 4700, set_members
// ~1 s, idle groups report a stale active_queue), qbuf=1 (MA buffered the next track: index_in_buffer = current + 1),
// macfg=deny (config/players/get refused, like a token without the config read scope),
// ma=many (more than one player and queue): ma=split, plus four single players that Music Assistant shows (not hidden), each
// on its own queue: two playing, two paused. With Indoor that is five players playing or paused at once.
// every=dyn (0.6.3, live shape): Test Group is a DYNAMIC sync group ("Enable dynamic members") playing on garage (leader),
// living, kitchen; its HA entity reports group_members: [] while it plays (only the room entities list the members).
// ma=dynout (jad25): Test Group (dynamic) plays on Office only; Kitchen, a configured member, plays alone; Living Room, a configured member, is a member of Indoor (Guest Room leads). Group volume_set on a playing group applies only to its live members.
// ma=rooms (many-rooms mock, shared by JAD-18 status lines and JAD-19 Clear queue): Test Group (dynamic sync group, playing)
// is led by Office with Living Room and Kitchen; Master Bedroom leads a native sync with Garage and plays its own queue;
// Guest Room plays its own queue alone; Indoor (Office + Guest Room) and Outdoor (Garage) are idle. Entities media_player.office
// / master_bedroom / guest_room. Music Assistant shows Master Bedroom and Guest Room (pills); their playing-alone titles are the screenshot tracks, with queue lengths 3 and 2.
// player_queues/clear(queue_id, skip_stop=False) is MA's own: it empties the queue, resets its position and, unless the queue is
// idle or skip_stop is set, stops it (controllers/player_queues _clear -> stop(queue_id)); a group queue stops the whole group.
// Native sync led by a plain speaker (MA 2.10.14 controllers/players.py cmd_set_members / _handle_set_members): set_members on a
// speaker that supports it syncs the added speakers to it (the leader lists [itself, ...followers] in group_members, each
// follower has synced_to = the leader and an empty can_group_with). An added speaker not in the leader's can_group_with is
// skipped; one synced to another leader is ungrouped from it first; a target speaker held by a group is redirected to that
// group; a target speaker synced to another leader is ungrouped first; removing the leader from itself dissolves its sync.
// A group that takes a speaker ends its native sync. Test hook: __ma.sync(leader, [followers]).
export function createMa({ params, st, setState, commit, sleep, QS, syncNowPlaying, EVERY, libTracks, qItem }) {
  const INDOOR = 'media_player.indoor', OUTDOOR = 'media_player.outdoor';
  const ROOMS = params.get('ma') === 'rooms';
  // ma=dynout (jad25): Test Group is a dynamic group playing on Office only; Kitchen (a configured member) plays alone;
  // Living Room (a configured member) is synced to Indoor with Guest Room. Used by test/dynamic-members.e2e.mjs.
  const DYNOUT = params.get('ma') === 'dynout';
  const EXTRA = ROOMS || DYNOUT;
  const SP = { living: 'wiim_mock_living', kitchen: 'wiim_mock_kitchen', garage: 'wiim_mock_garage', ...(EXTRA ? { office: 'wiim_mock_office', master: 'wiim_mock_master', guest: 'wiim_mock_guest' } : {}) };
  const ROOM_OF = { [SP.living]: 'media_player.living_room', [SP.kitchen]: 'media_player.kitchen', [SP.garage]: 'media_player.garage',
    ...(EXTRA ? { [SP.office]: 'media_player.office', [SP.master]: 'media_player.master_bedroom', [SP.guest]: 'media_player.guest_room' } : {}) };
  const NAME = { [SP.living]: 'Living Room Speaker', [SP.kitchen]: 'Kitchen Speaker', [SP.garage]: 'Garage Speaker',
    ...(EXTRA ? { [SP.office]: 'Office Speaker', [SP.master]: 'Master Bedroom Speaker', [SP.guest]: 'Guest Room Speaker' } : {}) };
  const EVMEM = EXTRA ? [SP.office, SP.living, SP.kitchen] : [SP.garage, SP.living, SP.kitchen]; // rooms / dynout: Office leads Test Group
  const G = {
    syncgroup_test_group: { entity: EVERY, name: 'Test Group', kind: 'static', preset: [...EVMEM], members: [...EVMEM] },
    syncgroup_mock_indoor: { entity: INDOOR, name: 'Indoor', kind: 'dynamic', preset: ROOMS ? [SP.office, SP.guest] : DYNOUT ? [SP.guest, SP.living] : [SP.living, SP.kitchen], members: [] },
    syncgroup_mock_outdoor: { entity: OUTDOOR, name: 'Outdoor', kind: 'dynamic', preset: [SP.garage], members: [] },
  };
  const EVDYN = params.get('every') === 'dyn' || ROOMS || DYNOUT;
  if (EVDYN) G.syncgroup_test_group.kind = 'dynamic';
  const gidOf = (entity) => Object.keys(G).find((k) => G[k].entity === entity);
  // #99: HA's entity registry ties each MA entity to its MA player id (unique_id); the kiosk mock's player_ids answers from it.
  // Names differ on purpose ("Kitchen Speaker" in MA, media_player.kitchen in HA): nothing is matched by name.
  window.__uniqueIds = { ...(window.__uniqueIds ?? {}), ...Object.fromEntries(Object.entries(G).map(([g, d]) => [d.entity, g])),
    ...Object.fromEntries(Object.entries(ROOM_OF).map(([pid, e]) => [e, pid])) };
  const solo = {}; // speaker -> {state, title}
  const SYNC = {}; // native sync led by a plain speaker: leader -> followers
  const syncLeadOf = (s) => Object.keys(SYNC).find((l) => SYNC[l].includes(s));
  /** s leaves its native sync; a leader's whole sync ends (its followers go quiet) */
  function unsync(s, why) {
    const l = syncLeadOf(s);
    if (l) { SYNC[l] = SYNC[l].filter((x) => x !== s); if (!SYNC[l].length) delete SYNC[l]; events.push({ ev: 'unsync', speaker: s, leader: l, why }); }
    if (SYNC[s]) { delete SYNC[s]; events.push({ ev: 'sync-dissolve', leader: s, why }); }
  }
  // jad30: ag=none: a group's members report active_group null (Music Assistant's server sets it only while the group player
  // is powered or has an active session); gsync=none: they report synced_to null too (a group that plays its members without
  // a native sync). The group player still lists them in group_members.
  const AGNONE = params.get('ag') === 'none', GNOSYNC = params.get('gsync') === 'none';
  const SHOWN = new Set(); // ma=many: single players Music Assistant shows (hide_in_ui false)
  const log = (window.__maLog = []);
  const events = (window.__maEvents = []);
  const LIVE = params.get('live') === '1';
  const GAP = Number(params.get('gap') ?? (LIVE ? 5900 : 1200));
  const XGAP = Number(params.get('xgap') ?? (LIVE ? 4700 : 0));
  const JOIN = LIVE ? 1000 : 0;
  const STALEAQ = LIVE || params.get('staleaq') === '1';
  const silent = {}; // group -> until (live re-form: the group says 'playing', its new leader is silent)
  const isSilent = (g) => (silent[g] ?? 0) > Date.now();
  const MALAT = Number(params.get('malat') ?? 40);
  const GRP = params.get('grp') ?? '', XFER = params.get('xfer') ?? '';
  const REFORM_FAIL = params.get('reform') === 'fail';

  const playOverride = {}; // player_id -> playback_state, when Home Assistant's entity has fallen behind
  const gState = (g) => playOverride[g] ?? st(G[g].entity)?.state ?? 'idle';
  const active = (g) => ['playing', 'paused', 'buffering'].includes(gState(g));
  const membersNow = (g) => (G[g].kind === 'static' ? (active(g) ? G[g].members : []) : active(g) ? G[g].members : []);
  const holder = (s, except) => Object.keys(G).find((g) => g !== except && active(g) && membersNow(g).includes(s));
  const leader = (g) => membersNow(g)[0];

  function players() {
    const out = [];
    for (const s of Object.values(SP)) {
      const h = holder(s);
      const isLead = h && leader(h) === s;
      const ms = h ? membersNow(h) : [];
      const free = Object.values(SP).filter((x) => x !== s && !holder(x));
      const vol = st(ROOM_OF[s])?.attributes?.volume_level ?? 0.5;
      // native sync (no group holds it): a follower plays its leader's audio; the leader lists itself and its followers
      const nl = h ? undefined : syncLeadOf(s);
      const lead = !h && SYNC[s] ? [s, ...SYNC[s]] : null;
      out.push({
        player_id: s, provider: 'wiim', type: 'player', name: NAME[s], available: true, powered: true, hide_in_ui: !SHOWN.has(s), expose_to_ha: true,
        playback_state: h ? (isSilent(h) && isLead ? 'idle' : gState(h)) : nl ? solo[nl]?.state ?? 'idle' : solo[s]?.state ?? 'idle',
        group_members: isLead && !GNOSYNC ? [...ms] : lead ? lead : [], static_group_members: [],
        can_group_with: (h && !isLead) || nl ? [] : free, synced_to: h && !isLead ? (GNOSYNC ? null : leader(h)) : nl ?? null, active_group: AGNONE ? null : h ?? null,
        // #100: MA's final active_source: the group's (or the sync leader's) for a member, else its own queue (MA's fallback)
        active_source: h ?? nl ?? s,
        supported_features: ['volume_set', 'volume_mute', 'pause', 'set_members'], volume_level: vol,
        current_media: h ? { title: st(G[h].entity)?.attributes?.media_title ?? null } : nl ? (solo[nl] ? { title: solo[nl].title } : null) : solo[s] ? { title: solo[s].title } : null,
      });
    }
    for (const [g, d] of Object.entries(G)) {
      out.push({
        player_id: g, provider: 'sync_group', type: 'group', name: d.name, available: true, powered: active(g), hide_in_ui: false, expose_to_ha: true,
        playback_state: active(g) ? gState(g) : 'idle',
        // live: an idle dynamic group still lists its (default / last set) members
        group_members: d.kind === 'static' ? [...d.members] : active(g) ? [...d.members] : [...(d.idle ?? d.preset)],
        static_group_members: d.kind === 'static' ? [...d.preset] : [], can_group_with: [], synced_to: null, active_group: null, active_source: g,
        supported_features: d.kind === 'static' ? ['volume_set', 'volume_mute', 'pause'] : ['volume_set', 'volume_mute', 'pause', 'set_members'],
        volume_level: st(d.entity)?.attributes?.volume_level ?? 0.5,
        current_media: active(g) ? { title: st(d.entity)?.attributes?.media_title ?? null } : null,
      });
    }
    return out;
  }
  /** HA side: group + room entities follow MA */
  function syncHa() {
    for (const [g, d] of Object.entries(G)) if (d.kind === 'dynamic') setState(d.entity, null, { group_members: EVDYN && d.entity === EVERY ? [] : membersNow(g).map((s) => ROOM_OF[s]),
      // live: an idle MA group entity reports another group's queue as active_queue
      active_queue: STALEAQ && !active(g) ? 'syncgroup_test_group' : g });
    for (const s of Object.values(SP)) {
      const h = holder(s), room = ROOM_OF[s];
      // live HA: a speaker in a group reports the group's item (media_content_id) and the group's queue as active_queue
      if (h) setState(room, gState(h), { media_title: st(G[h].entity).attributes.media_title, media_artist: st(G[h].entity).attributes.media_artist, media_content_id: st(G[h].entity).attributes.media_content_id, active_queue: h, group_members: membersNow(h).map((x) => ROOM_OF[x]) });
      else if (syncLeadOf(s) || SYNC[s]) {
        const l = syncLeadOf(s) ?? s, so = solo[l], g = [l, ...SYNC[l]].map((x) => ROOM_OF[x]);
        setState(room, so?.state ?? 'idle', { media_title: so?.title, media_artist: so?.artist ?? '', media_content_id: so ? so.uri ?? `library://track/solo-${l}` : undefined, active_queue: l, group_members: g });
      }
      else if (solo[s]?.state === 'playing' || (SHOWN.has(s) && solo[s]?.state === 'paused')) setState(room, solo[s].state, { media_title: solo[s].title, media_artist: solo[s].artist ?? '', media_content_id: solo[s].uri ?? `library://track/solo-${s}`, active_queue: s, group_members: [] });
      else setState(room, 'idle', { media_title: undefined, media_artist: undefined, media_content_id: undefined, active_queue: undefined, group_members: [] });
    }
  }
  function stopGroup(g, why) {
    setState(G[g].entity, 'idle');
    if (G[g].kind === 'dynamic') G[g].members = [];
    events.push({ ev: 'stop', group: g, why });
  }
  /** take speaker s out of whatever holds it (not `except`) */
  function release(s, except, how) {
    unsync(s, how);
    const h = holder(s, except);
    if (h) {
      if (G[h].kind === 'static') { stopGroup(h, `static member ${s} taken (${how})`); return; }
      const wasLead = leader(h) === s;
      G[h].members = G[h].members.filter((x) => x !== s);
      if (!G[h].members.length) { stopGroup(h, `last speaker ${s} left`); events.push({ ev: 'dissolve', group: h }); return; }
      if (wasLead) reform(h);
      return;
    }
    if (solo[s]?.state === 'playing') { solo[s] = { ...solo[s], state: 'idle' }; events.push({ ev: 'solo-stop', speaker: s }); }
  }
  function reform(g) {
    const ent = G[g].entity;
    events.push({ ev: 'reform', group: g, leader: G[g].members[0] });
    if (LIVE) {
      // live 2.10.9: the group stays 'playing'; the next member leads after ~5.9 s of silence
      silent[g] = Date.now() + GAP; syncHa();
      setTimeout(() => { delete silent[g]; events.push({ ev: 'reformed', group: g }); syncHa(); commit(); }, GAP);
      return;
    }
    setState(ent, 'buffering'); syncHa();
    setTimeout(() => {
      if (st(ent).state !== 'buffering') return;
      // reform=fail: MA 2.10.13's restart fails ("Can not resolve stream URL: Invalid PlayerMedia data"): the group goes
      // idle with its queue kept; a play starts it again on the same speakers
      if (REFORM_FAIL) { G[g].idle = [...G[g].members]; stopGroup(g, 'reform failed'); events.push({ ev: 'reform-failed', group: g }); syncHa(); commit(); return; }
      setState(ent, 'playing'); events.push({ ev: 'reformed', group: g }); syncHa(); commit();
    }, GAP);
  }
  /** a group powers on with its preset (dynamic) or fixed list (static): takes the speakers, hijacks a group its leader leads */
  function powerOn(g) {
    const want = [...(G[g].idle ?? G[g].preset)];
    delete G[g].idle;
    const lead = want[0];
    const h = lead && holder(lead, g);
    if (h && leader(h) === lead) {
      // leader keeps its native group: everything it leads now plays this group (hijack)
      for (const s of membersNow(h)) if (!want.includes(s)) want.push(s);
      events.push({ ev: 'hijack', group: h, by: g });
      setState(G[h].entity, 'idle'); if (G[h].kind === 'dynamic') G[h].members = [];
    }
    for (const s of want) release(s, g, `power-on ${g}`);
    G[g].members = want;
  }
  const failMode = async (mode, what) => {
    if (mode === 'fail') { await sleep(150); throw new Error(`${what}: player unavailable`); }
    if (mode === 'timeout') await new Promise(() => {});
    if (mode === 'slow') await sleep(1500);
  };

  const strict = (d, keys) => { for (const k of Object.keys(d)) if (!keys.includes(k)) throw new Error(`unexpected argument ${k}`); if (!d.queue_id) throw new Error('queue_id required'); };
  /** MA index_in_buffer: Q.buf when set, else current (+1 with ?qbuf=1) */
  const bufOf = (Q) => (typeof Q.buf === 'number' ? Q.buf : Q.index + (params.get('qbuf') === '1' ? 1 : 0));
  const boundary = (Q) => Math.max(Q.index, bufOf(Q));
  const qEnt = (qid) => { if (G[qid] && QS[G[qid].entity]) return G[qid].entity; const e = Object.keys(QS).find((x) => window.__uniqueIds?.[x] === qid) ?? Object.keys(QS).find((x) => st(x)?.attributes?.active_queue === qid); if (!e) throw new Error(`PlayerUnavailableError: queue ${qid}`); return e; };
  // players/sleep_timer/* — server-side expiry (unix seconds). Survives screen sleep like live MA.
  const sleepTimers = (window.__sleepTimers = new Map()); // player_id -> expires_at
  const sleepTask = new Map(); // player_id -> timeout id
  function notifySleep(pid, expires) {
    if (typeof window.__onSleepTimer === 'function') window.__onSleepTimer(pid, expires);
  }
  function clearSleep(pid) {
    const t = sleepTask.get(pid); if (t) clearTimeout(t); sleepTask.delete(pid); sleepTimers.delete(pid);
    notifySleep(pid, null);
  }
  function armSleep(pid, seconds) {
    const t = sleepTask.get(pid); if (t) clearTimeout(t); sleepTask.delete(pid); sleepTimers.delete(pid);
    const expires = Date.now() / 1000 + seconds;
    sleepTimers.set(pid, expires);
    sleepTask.set(pid, setTimeout(() => {
      sleepTask.delete(pid); sleepTimers.delete(pid);
      notifySleep(pid, null);
      // live MA stops the player; mirror with players/cmd/stop semantics (cmd_stop)
      try {
        if (G[pid]) stopGroup(pid, 'sleep_timer');
        else if (NAME[pid]) release(pid, undefined, 'sleep_timer');
        else {
          // HA entity whose active_queue is this player
          const e = Object.keys(QS).find((x) => st(x)?.attributes?.active_queue === pid) ?? EVERY;
          setState(e, 'paused');
        }
        syncHa(); commit();
      } catch (err) { console.warn('mock sleep expire', err); }
    }, seconds * 1000));
    notifySleep(pid, expires);
    return expires;
  }

  async function command(cmd, d) {
    log.push({ t: Math.round(performance.now()), command: cmd, data: structuredClone(d) });
    if (cmd !== 'players/all' && cmd !== 'config/players/get' && cmd !== 'player_queues/get' && cmd !== 'players/sleep_timer/get') window.__calls.push({ t: Math.round(performance.now()), domain: 'ma', service: 'send_command', data: { command: cmd, data: structuredClone(d) } });
    await sleep(MALAT);
    switch (cmd) {
      case 'players/all': return players();
      // config/players/get (scope CONFIG_PLAYERS_READ: guest / user / service tokens have it). ?macfg=deny: refused
      case 'config/players/get': {
        if (params.get('macfg') === 'deny') throw new Error('Unauthorized: insufficient scope');
        const d0 = G[d.player_id];
        if (!d0 && !NAME[d.player_id]) throw new Error(`Player ${d.player_id} not found`);
        return { player_id: d.player_id, provider: d0 ? 'sync_group' : 'wiim', name: d0?.name ?? NAME[d.player_id],
          values: d0 ? { group_members: { key: 'group_members', value: [...d0.preset] }, dynamic_members: { key: 'dynamic_members', value: d0.kind === 'dynamic' } } : {} };
      }
      // player_queues/get(queue_id) -> PlayerQueue (index_in_buffer is MA's, HA's get_queue doesn't carry it)
      case 'player_queues/get': {
        const e = qEnt(d.queue_id), Q = QS[e];
        return { queue_id: d.queue_id, active: true, items: Q.items.length, current_index: Q.index < 0 ? null : Q.index,
          index_in_buffer: Q.index < 0 ? null : bufOf(Q), current_item: Q.items[Q.index] ? { queue_item_id: Q.items[Q.index].queue_item_id } : null };
      }
      case 'players/cmd/set_members': {
        await failMode(GRP, 'set_members');
        let g = d.target_player;
        const add = d.player_ids_to_add ?? [], rem = d.player_ids_to_remove ?? [];
        // MA: a speaker that is in an active group passes the command to that group
        if (!G[g] && NAME[g] && holder(g)) g = holder(g);
        if (!G[g] && NAME[g]) {
          for (const s of [...add, ...rem]) { if (G[s]) throw new Error('Nesting groups is not allowed'); if (!NAME[s]) throw new Error(`Unknown player ${s}`); }
          if (JOIN) await sleep(JOIN);
          const lead = players().find((p) => p.player_id === g);
          if (rem.includes(g)) { unsync(g, `set_members ${g} removes itself`); syncHa(); commit(); return null; }
          if (syncLeadOf(g)) unsync(g, `set_members on ${g}`); // MA: the target is ungrouped from its own leader first
          for (const s of add) {
            if (s === g || SYNC[g]?.includes(s)) continue;
            if (!lead.can_group_with.includes(s)) { events.push({ ev: 'skip', speaker: s, why: `can not be grouped with ${g}` }); continue; }
            unsync(s, `joining ${g}`);
            if (solo[s]) delete solo[s];
            (SYNC[g] ??= []).push(s);
            events.push({ ev: 'sync', speaker: s, leader: g });
          }
          for (const s of rem) if (SYNC[g]?.includes(s)) unsync(s, `set_members ${g}`);
          syncHa(); commit();
          return null;
        }
        if (!G[g]) throw new Error(`Player ${g} does not support group commands`);
        if (G[g].kind === 'static') throw new Error(`Player ${G[g].name} does not support group commands`); // live: 500
        for (const s of add) if (G[s]) throw new Error('Nesting groups is not allowed');
        for (const s of [...add, ...rem]) if (!NAME[s]) throw new Error(`Unknown player ${s}`);
        if (JOIN) await sleep(JOIN);
        if (GRP === 'slowlead' && active(g) && rem.includes(leader(g))) await sleep(Number(params.get('leaddelay') ?? 9000));
        if (!active(g)) {
          // live: 200, the group stays idle with the new member list (it takes the speakers when it starts)
          const cur = [...(G[g].idle ?? G[g].preset)];
          G[g].idle = [...cur.filter((x) => !rem.includes(x)), ...add.filter((x) => !cur.includes(x))];
          events.push({ ev: 'idle-members', group: g, members: [...G[g].idle] });
          commit();
          return null;
        }
        for (const s of add) {
          const h = holder(s, g);
          if (h && G[h].kind === 'static' && leader(h) === s && gState(h) === 'playing') throw new Error(`${NAME[s]} leads a playing group`);
        }
        for (const s of add) { if (G[g].members.includes(s)) continue; release(s, g, `set_members ${g}`); G[g].members.push(s); }
        for (const s of rem) {
          if (!G[g].members.includes(s)) continue;
          const wasLead = leader(g) === s;
          G[g].members = G[g].members.filter((x) => x !== s);
          if (!G[g].members.length) { stopGroup(g, `last speaker ${s} removed`); events.push({ ev: 'dissolve', group: g }); }
          else if (wasLead) reform(g);
        }
        syncHa(); commit();
        return null;
      }
      // player_queues/resume(queue_id): MA resumes the queue; the player it belongs to plays again
      case 'player_queues/resume': {
        const ent = qEnt(d.queue_id);
        if (!ent) throw new Error(`Queue ${d.queue_id} not found`);
        if (window.__resumeFail) throw Object.assign(new Error('mock resume failure'), { code: typeof window.__resumeFail === 'string' ? window.__resumeFail : 'resume_failed' });
        const e = st(ent);
        setState(ent, 'playing', { media_position: (e.attributes.media_position ?? 0), media_position_updated_at: new Date().toISOString() });
        commit();
        return null;
      }
      // MA 2.10.9 controllers/player_queues: play_index(queue_id, index: int | queue_item_id, seek_position=0, fade_in=False)
      case 'player_queues/play_index': {
        strict(d, ['queue_id', 'index', 'seek_position', 'fade_in']);
        const e = qEnt(d.queue_id), Q = QS[e];
        const i = typeof d.index === 'number' ? d.index : Q.items.findIndex((x) => x.queue_item_id === d.index);
        if (i < 0 || i >= Q.items.length) throw new Error(`IndexError: ${d.index} not in queue`);
        Q.index = i; syncNowPlaying(true, e); setState(e, 'playing'); commit();
        return null;
      }
      // move_item(queue_id, queue_item_id, pos_shift=1): + down, - up, 0 = next. Played / buffered items raise;
      // a target before the buffer or past the end returns silently (?qbuf=1 models "next track already buffered")
      case 'player_queues/move_item': {
        strict(d, ['queue_id', 'queue_item_id', 'pos_shift']);
        const e = qEnt(d.queue_id), Q = QS[e];
        const i = Q.items.findIndex((x) => x.queue_item_id === d.queue_item_id);
        if (i < 0) throw new Error(`KeyError: ${d.queue_item_id}`);
        const buf = boundary(Q);
        if (i <= buf) throw new Error(`${i} is already played/buffered`); // live 2.10.9: 500
        const ps = d.pos_shift ?? 1;
        const ni = ps === 0 ? buf + 1 : i + ps;
        if (ni <= buf || ni > Q.items.length - 1) return null;
        const [x] = Q.items.splice(i, 1); Q.items.splice(ni, 0, x); commit();
        return null;
      }
      // delete_item(queue_id, item_id_or_index: int | str): an unknown id raises InvalidDataError; an item at or before
      // the buffer is ignored silently (MA logs a warning). ?qbuf=1 = next track already buffered.
      case 'player_queues/delete_item': {
        strict(d, ['queue_id', 'item_id_or_index']);
        const e = qEnt(d.queue_id), Q = QS[e];
        const i = typeof d.item_id_or_index === 'number' ? d.item_id_or_index : Q.items.findIndex((x) => x.queue_item_id === d.item_id_or_index);
        if (i < 0 || i >= Q.items.length) throw new Error(`InvalidDataError: Item ${d.item_id_or_index} not found in queue`);
        if (i <= boundary(Q)) return null; // live: 200, ignored
        Q.items.splice(i, 1); commit();
        return null;
      }
      // play_media(queue_id, media: item(s) | uri(s), option: 'play'|'replace'|'next'|'replace_next'|'add', radio_mode, start_item, ...)
      // option add appends (new queue_item_id). ?qadd=fail makes it raise.
      case 'player_queues/play_media': {
        strict(d, ['queue_id', 'media', 'option', 'radio_mode', 'start_item']);
        if (params.get('qadd') === 'fail') throw new Error('MusicAssistantError: play_media failed');
        const e = qEnt(d.queue_id), Q = QS[e];
        const uris = Array.isArray(d.media) ? d.media : [d.media];
        const ts = uris.map((u) => libTracks.find((t) => t.uri === (typeof u === 'string' ? u : u?.uri)));
        if (ts.some((t) => !t)) throw new Error('MediaNotFoundError: no playable items');
        if (d.option !== 'add') throw new Error(`mock: only option add is modelled (got ${d.option})`);
        Q.items.push(...ts.map(qItem)); commit();
        return null;
      }
      // items(queue_id, limit=500, offset=0) -> QueueItem dicts (media_item.uri); ?qitems=fail makes it raise
      case 'player_queues/items': {
        strict(d, ['queue_id', 'limit', 'offset']);
        if (params.get('qitems') === 'fail') throw new Error('mock: items failed');
        const ent = G[d.queue_id] && QS[G[d.queue_id].entity] ? G[d.queue_id].entity : Object.keys(QS).find((k) => st(k)?.attributes?.active_queue === d.queue_id);
        if (!ent) return [];
        const off = d.offset ?? 0, lim = d.limit ?? 500;
        return QS[ent].items.slice(off, off + lim).map((x) => ({ queue_id: d.queue_id, queue_item_id: x.queue_item_id, name: x._t.name, media_item: { uri: x._t.uri, name: x._t.name } }));
      }
      // MA player_queues/clear(queue_id, skip_stop=False) (controller.py clear -> _clear, then _reset_shuffle): drops the items and
      // the position; a queue that is not idle is stopped (stop(queue_id)) unless skip_stop. A group's queue stops the whole group.
      case 'player_queues/clear': {
        strict(d, ['queue_id', 'skip_stop']);
        const e = qEnt(d.queue_id), Q = QS[e];
        const q = d.queue_id;
        const running = G[q] ? active(q) : solo[q]?.state === 'playing' || solo[q]?.state === 'paused';
        Q.items = []; Q.index = -1; Q.buf = undefined;
        syncNowPlaying(true, e);
        if (running && !d.skip_stop) {
          if (G[q]) stopGroup(q, 'queue cleared');
          else { solo[q] = { ...solo[q], state: 'idle' }; events.push({ ev: 'solo-stop', speaker: q, why: 'queue cleared' }); }
        }
        events.push({ ev: 'clear', queue: q, stopped: running && !d.skip_stop });
        syncHa(); commit();
        return null;
      }
      case 'player_queues/transfer': {
        await failMode(XFER, 'transfer');
        const a = d.source_queue_id, b = d.target_queue_id;
        if (!G[a] || !G[b]) throw new Error(`Queue ${G[a] ? b : a} not found`);
        if (a === b) throw new Error('Source and target are the same queue');
        const qa = QS[G[a].entity], qb = QS[G[b].entity];
        qb.items = qa.items.map((it) => qItem(it._t)); qb.index = qa.index;
        const pos = st(G[a].entity).attributes.media_position ?? 0;
        stopGroup(a, `transferred to ${b}`);
        if (d.auto_play !== false) {
          powerOn(b); syncNowPlaying(true, G[b].entity);
          const go = () => { setState(G[b].entity, 'playing', { media_position: pos, media_position_updated_at: new Date().toISOString() }); syncHa(); commit(); };
          // live: ~4.7 s of silence on the target (the source already stopped)
          if (XGAP) { setState(G[b].entity, 'buffering'); setTimeout(() => { if (st(G[b].entity).state === 'buffering') { events.push({ ev: 'transferred', group: b }); go(); } }, XGAP); }
          else go();
        }
        syncHa(); commit();
        return null;
      }
      case 'players/cmd/stop': {
        const p = d.player_id;
        if (G[p]) stopGroup(p, 'stop');
        // MA players/cmd/stop (controllers/players/playback.py cmd_stop): a speaker's stop goes to the queue it plays (get_active_queue):
        // a group member stops the group's queue (every speaker in it), a native-sync member its leader's, a speaker alone its own.
        // Nothing is cleared and nobody leaves the group.
        else if (NAME[p]) {
          const h = holder(p);
          if (h) stopGroup(h, `stop on ${p}`);
          else { const l = syncLeadOf(p) ?? p; if (solo[l]) solo[l] = { ...solo[l], state: 'idle' }; events.push({ ev: 'solo-stop', speaker: l, why: `stop on ${p}` }); }
        }
        else throw new Error(`Unknown player ${p}`);
        syncHa(); commit();
        return null;
      }
      case 'players/sleep_timer/get': {
        if (!d.player_id) throw new Error('player_id required');
        return sleepTimers.has(d.player_id) ? sleepTimers.get(d.player_id) : null;
      }
      case 'players/sleep_timer/set': {
        if (!d.player_id) throw new Error('player_id required');
        const sec = Number(d.seconds);
        if (!(sec > 0)) throw new Error('Sleep timer duration must be greater than zero seconds');
        return armSleep(d.player_id, sec);
      }
      case 'players/sleep_timer/clear': {
        if (!d.player_id) throw new Error('player_id required');
        clearSleep(d.player_id);
        return null;
      }
      default: throw new Error(`mock-ma: unhandled ${cmd}`);
    }
  }
  /** HA media_play / play_media on a group entity: an idle group powers on first */
  function willPlay(entity) {
    const g = gidOf(entity);
    if (!g || active(g)) return false;
    const n = events.length;
    powerOn(g);
    return events.length > n || G[g].kind === 'dynamic';
  }
  function afterHa() { syncHa(); }
  /** a group entity changed state: refresh its live active_queue (own queue while it plays, a stale one when idle) */
  function groupStateChanged(entity) {
    const g = gidOf(entity);
    if (!g || G[g].kind !== 'dynamic' || !STALEAQ) return;
    const aq = active(g) ? g : 'syncgroup_test_group';
    if (st(entity).attributes.active_queue !== aq) setState(entity, null, { active_queue: aq });
  }

  // HA entities for the dynamic test groups (sf 8320575 = MA group with GROUPING)
  for (const [g, d] of Object.entries(G)) {
    if (d.entity === EVERY) continue;
    QS[d.entity] = { items: [], index: -1 };
    setState(d.entity, 'idle', { friendly_name: d.name, group_members: [], app_id: 'music_assistant', active_queue: STALEAQ ? 'syncgroup_test_group' : g, mass_player_id: null, volume_level: 0.5, is_volume_muted: false,
      shuffle: false, repeat: 'off', supported_features: 8320575, mass_player_type: 'group' });
  }
  if (params.get('ma') === 'split' || params.get('ma') === 'many') {
    setState(EVERY, 'idle');
    G.syncgroup_mock_indoor.members = [SP.kitchen, SP.living];
    const qi = QS[INDOOR]; qi.items = ['Teardrop', 'Porcelain', 'Angel'].map((n) => qItem(libTracks.find((t) => t.name === n))); qi.index = 0;
    syncNowPlaying(true, INDOOR); setState(INDOOR, 'playing');
    solo[SP.garage] = { state: 'playing', title: 'Mock Radio FM', artist: '' };
    syncHa();
  }
  if (params.get('ma') === 'many') {
    const ZONES = [['zone_a', 'Zone A', 'playing', ['So What', 'Dreams']], ['zone_b', 'Zone B', 'playing', ['Get Lucky', 'Yellow']],
      ['zone_c', 'Zone C', 'paused', ['The Chain', 'Come Together']], ['zone_d', 'Zone D', 'paused', ['Hotel California', 'Instant Crush']]];
    for (const [key, name, state, songs] of ZONES) {
      const ma = 'mock_solo_' + key, entity = 'media_player.' + key;
      SP[key] = ma; ROOM_OF[ma] = entity; NAME[ma] = name; SHOWN.add(ma);
      window.__uniqueIds = { ...(window.__uniqueIds ?? {}), [entity]: ma };
      const items = songs.map((n) => qItem(libTracks.find((t) => (t._orig ?? t.name) === n)));
      QS[entity] = { items, index: 0 };
      solo[ma] = { state, title: items[0]._t.name, artist: (items[0]._t.artists ?? []).map((a) => a.name).join(', '), uri: items[0]._t.uri };
      setState(entity, state, { friendly_name: name + ' (HA)', volume_level: 0.4, is_volume_muted: false, source: 'Music Assistant', supported_features: 152463,
        mass_player_id: null, mass_player_type: 'player', app_id: 'music_assistant', shuffle: false, repeat: 'off' });
    }
    syncHa();
  }
  if (ROOMS) {
    // Many-rooms mock. Test Group (mock-hass's playing group and its shared queue) is led by Office with Living Room and Kitchen;
    // Master Bedroom leads a native sync with Garage and plays its own queue; Guest Room plays its own queue alone.
    for (const [key, name, vol] of [['office', 'Office', 0.4], ['master', 'Master Bedroom', 0.35], ['guest', 'Guest Room', 0.3]]) {
      const entity = ROOM_OF[SP[key]];
      window.__uniqueIds = { ...(window.__uniqueIds ?? {}), [entity]: SP[key] };
      setState(entity, 'idle', { friendly_name: name, volume_level: vol, is_volume_muted: false, source: 'Music Assistant', supported_features: 152463,
        mass_player_id: null, mass_player_type: 'player', app_id: 'music_assistant', shuffle: false, repeat: 'off' });
    }
    const own = (key, songs) => {
      const entity = ROOM_OF[SP[key]], items = songs.map((n) => qItem(libTracks.find((t) => (t._orig ?? t.name) === n)));
      QS[entity] = { items, index: 0 };
      solo[SP[key]] = { state: 'playing', title: items[0]._t.name, artist: (items[0]._t.artists ?? []).map((a) => a.name).join(', '), uri: items[0]._t.uri };
    };
    own('master', ['Hotel California', 'The Chain', 'Come Together']);
    own('guest', ['Yellow', 'Angel']);
    // status lines (JAD-18): Music Assistant shows Master Bedroom and Guest Room as players (pills), under the names the card
    // already uses; the playing-alone titles match the screenshot tracks. Queue lengths stay as above (Clear Queue K0: 3 and 2).
    NAME[SP.office] = 'Office'; NAME[SP.master] = 'Master Bedroom'; NAME[SP.guest] = 'Guest Room';
    SHOWN.add(SP.master); SHOWN.add(SP.guest);
    solo[SP.master] = { ...solo[SP.master], title: 'Riding With Private Malone', artist: 'George Strait' };
    solo[SP.guest] = { ...solo[SP.guest], title: 'Florida Somewhere', artist: '' };
    SYNC[SP.master] = [SP.garage];
    syncHa();
  }
  if (DYNOUT) {
    // Office / Guest Room entities (same extras as ma=rooms); Master Bedroom is present but unused in this topology.
    for (const [key, name, vol] of [['office', 'Office', 0.4], ['master', 'Master Bedroom', 0.35], ['guest', 'Guest Room', 0.35]]) {
      const entity = ROOM_OF[SP[key]];
      window.__uniqueIds = { ...(window.__uniqueIds ?? {}), [entity]: SP[key] };
      setState(entity, 'idle', { friendly_name: name, volume_level: vol, is_volume_muted: false, source: 'Music Assistant', supported_features: 152463,
        mass_player_id: null, mass_player_type: 'player', app_id: 'music_assistant', shuffle: false, repeat: 'off' });
    }
    // Distinct starting volumes so a group-slider change is easy to see.
    setState(EVERY, 'playing', { volume_level: 0.5 });
    setState(ROOM_OF[SP.office], 'playing', { volume_level: 0.4, is_volume_muted: false });
    setState(ROOM_OF[SP.kitchen], 'playing', { volume_level: 0.7, is_volume_muted: false });
    setState(ROOM_OF[SP.living], 'playing', { volume_level: 0.25, is_volume_muted: false });
    setState(ROOM_OF[SP.garage], 'idle', { volume_level: 0.6, is_volume_muted: false });
    G.syncgroup_test_group.members = [SP.office];
    solo[SP.kitchen] = { state: 'playing', title: 'Teardrop', artist: 'Massive Attack', uri: (libTracks.find((t) => t.name === 'Teardrop') ?? {}).uri };
    const qi = QS[INDOOR];
    qi.items = ['Dreams'].map((n) => qItem(libTracks.find((t) => t.name === n)));
    qi.index = 0;
    G.syncgroup_mock_indoor.members = [SP.guest, SP.living];
    syncNowPlaying(true, INDOOR);
    setState(INDOOR, 'playing', { volume_level: 0.45 });
    syncHa();
  }
  if (EVDYN) syncHa();
  /** test hook: force a group's state (and dynamic members), e.g. an overlap MA can reach but the mock flows don't */
  function force(g, state, members) { if (members && G[g].kind === 'dynamic') G[g].members = [...members]; setState(G[g].entity, state); syncHa(); commit(); }
  /** test hook: Home Assistant's group entity stays at haState while this group's Music Assistant player keeps maState */
  function desyncHa(entity, haState, maState) {
    const g = gidOf(entity);
    if (!g) return false;
    if (maState == null) delete playOverride[g];
    else playOverride[g] = maState;
    if (haState != null) setState(entity, haState);
    syncHa(); commit();
    return true;
  }
  function clearPlayOverride(entity) {
    const g = gidOf(entity);
    if (!g || playOverride[g] == null) return false;
    delete playOverride[g];
    return true;
  }
  /** test-only: add extra room speakers so layout shots can use 4–16 rooms. Does not change card code. */
  function addMaRooms(rooms) {
    for (const r of rooms) {
      if (Object.values(ROOM_OF).includes(r.entity)) continue;
      const key = r.entity.replace(/^media_player\./, '');
      const ma = r.ma || ('wiim_mock_' + key);
      SP[key] = ma;
      ROOM_OF[ma] = r.entity;
      NAME[ma] = r.name;
      window.__uniqueIds = { ...(window.__uniqueIds ?? {}), [r.entity]: ma };
      setState(r.entity, r.state ?? 'idle', {
        friendly_name: r.name, volume_level: r.volume ?? 0.4, is_volume_muted: false,
        source: 'Music Assistant', supported_features: 152463, mass_player_id: null,
      });
      if (r.solo) solo[ma] = { state: r.solo.state ?? 'playing', title: r.solo.title ?? 'Playing alone', artist: r.solo.artist ?? '' };
    }
    syncHa();
    commit();
  }
  window.__addMaRooms = addMaRooms;
  /** test hook: a native sync led by a plain speaker, as MA's set_members on that speaker makes it */
  function sync(l, fs) { for (const f of fs) { unsync(f, 'test'); if (solo[f]) delete solo[f]; } SYNC[l] = [...fs]; syncHa(); commit(); }
  function setSolo(id, state) { if (!solo[id]) return false; solo[id] = { ...solo[id], state }; syncHa(); commit(); return true; }
  /** When a group's HA entity gets volume_set, apply it only to speakers currently in that group (MA does this).
   *  Speakers playing alone or in another group are left alone. Scoped to ma=dynout so other tests keep their old volumes. */
  function applyGroupVolume(entity, v) {
    if (!DYNOUT) return;
    const g = gidOf(entity);
    if (!g || !active(g)) return;
    const n = Math.max(0, Math.min(1, +v));
    for (const s of membersNow(g)) setState(ROOM_OF[s], null, { volume_level: n });
  }
  window.__ma = { G, SP, SYNC, sync, solo, players, events, force, silent, desyncHa, clearPlayOverride, playOverride, addMaRooms, setSolo, applyGroupVolume };
  return { command, willPlay, afterHa, groupStateChanged, isGroup: (e) => !!gidOf(e), desyncHa, clearPlayOverride, applyGroupVolume, INDOOR, OUTDOOR };
}
