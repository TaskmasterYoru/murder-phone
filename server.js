// Murder Phone en ligne : serveur Node.js sans dépendance (HTTP + Server-Sent Events)
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const PAGE = fs.readFileSync(path.join(__dirname, 'index.html'));
const R = new Map();
const rid = () => crypto.randomBytes(8).toString('hex');
const sh = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
const p1 = a => a[Math.random() * a.length | 0];
const NAMES = ['Bureau', 'Salle de bain', 'Cuisine', 'Séjour', 'Chambre', 'Salle de jeu'];
// [minutes de fouille, joueurs requis] ; null = pièce condamnée
const R56 = [[10, 2], [10, 3], [10, 3], [5, 2], [5, 3], [5, 4]], R78 = [[10, 3], [10, 3], [10, 5], [5, 4], [5, 4], [5, 5]], R910 = [[10, 3], [10, 4], [10, 4], [5, 4], [5, 4], [5, 5]];
const ROLES = { 4: [2, 1], 5: [3, 1], 6: [3, 2], 7: [4, 2], 8: [5, 2], 9: [5, 3], 10: [6, 3] }; // [amis, complices] (+1 Drama Queen)
const cfg = n => ({ keys: n === 4 ? 3 : 4, time: n === 4 ? 45 : 60, rooms: n === 4 ? [[5, 2], [5, 2], [5, 3], [5, 3], [5, 3], null] : n <= 6 ? R56 : n <= 8 ? R78 : R910 });

function mk() {
  let c; do c = Array.from({ length: 4 }, () => 'ABCDEFGHJKMNPQRSTUVWXYZ'[Math.random() * 23 | 0]).join(''); while (R.has(c));
  const g = { code: c, P: [], phase: 'lobby', sse: new Set(), votes: {}, picks: {}, ev: {}, fv: {}, t: Date.now() };
  R.set(c, g); return g;
}
const add = (g, name) => { const p = { id: rid().slice(0, 6), tok: rid(), name: String(name || '').trim().slice(0, 16) || 'Joueur ' + (g.P.length + 1) }; g.P.push(p); return p; };
const alive = g => g.P.filter(q => q.alive);
const nm = (g, id) => (g.P.find(q => q.id === id) || {}).name;
function nextLeader(g) { let i = g.P.findIndex(q => q.id === g.leader); do i = (i + 1) % g.P.length; while (!g.P[i].alive); g.leader = g.P[i].id; }
const avail = g => g.C.rooms.map((r, i) => r && !g.rs[i].done && r[1] <= alive(g).length ? i : -1).filter(i => i >= 0);
const tally = v => { const c = {}; Object.values(v).forEach(t => c[t] = (c[t] || 0) + 1); const m = Math.max(...Object.values(c)); const top = Object.keys(c).filter(k => c[k] === m); return top.length === 1 ? top[0] : null; };

function view(g, p) {
  const play = g.phase !== 'lobby', end = g.phase === 'end', c = g.C;
  const done = q => ({ vote: q.id in g.votes, mission: q.id in g.picks, elim: q.id in g.ev, final: q.id in g.fv })[g.phase] || false;
  return {
    code: g.code, me: p.id, host: g.P[0].id, phase: g.phase, leader: g.leader, time: g.time, keys: g.keys, need: c && c.keys,
    rooms: c && c.rooms.map((r, i) => r && { n: NAMES[i], min: r[0], size: r[1], st: g.rs[i].done ? (g.rs[i].key ? 'key' : 'fail') : '', ok: !g.rs[i].done && r[1] <= alive(g).length }),
    blocked: g.blocked, team: g.team, room: g.room, lastVotes: g.lastVotes, res: g.res, note: g.note, ev: g.ev_txt, win: g.win, why: g.why, champ: g.champ,
    players: g.P.map(q => ({ id: q.id, name: q.name, alive: q.alive !== false, done: done(q), role: end ? q.r : undefined })),
    r: play ? p.r : undefined, mates: play ? p.mates : [], msg: p.msg, dead: play && p.alive === false
  };
}
const send = (c, g) => c.res.write('data:' + JSON.stringify(view(g, c.p)) + '\n\n');
const push = g => g.sse.forEach(c => send(c, g));
const finish = (g, win, why) => { g.win = win; g.why = why; g.phase = 'end'; };

function act(b) {
  const code = String(b.code || '').toUpperCase().trim();
  if (b.a === 'create') { const g = mk(), p = add(g, b.name); return { code: g.code, tok: p.tok }; }
  const g = R.get(code);
  if (!g) return { err: 'Partie introuvable.' };
  g.t = Date.now();
  if (b.a === 'join') {
    if (g.phase !== 'lobby') return { err: 'La partie a déjà commencé.' };
    if (g.P.length >= 10) return { err: 'La cabane est pleine (10 joueurs).' };
    const p = add(g, b.name); push(g); return { code, tok: p.tok };
  }
  const p = g.P.find(q => q.tok === b.tok);
  if (!p) return { err: 'Joueur inconnu.' };
  const n = g.P.length, me = p.id, ok = x => x || null;
  const live = p.alive !== false;
  switch (b.a) {
    case 'start': {
      if (me !== g.P[0].id || g.phase !== 'lobby') return { err: 'Seul l’hôte peut lancer.' };
      if (n < 4) return { err: 'Il faut au moins 4 joueurs.' };
      const [am, co] = ROLES[n], r = sh([...Array(am).fill('ami'), ...Array(co).fill('complice'), 'dq']);
      g.P.forEach((q, i) => { q.r = r[i]; q.alive = true; q.msg = null; q.mates = []; });
      const cs = g.P.filter(q => q.r === 'complice');
      if (cs.length > 1) cs.forEach((q, i) => q.mates = [cs[(i + 1) % cs.length].name]);
      const ns = sh([1, 2, 3]); g.callAt = Math.random() < .5 ? ns[0] : null; g.elimAt = Math.random() < .5 ? ns[1] : null; // événements aléatoires : parfois aucun, parfois un, parfois les deux
      g.C = cfg(n); g.time = g.C.time; g.keys = 0; g.fouilles = 0; g.rs = g.C.rooms.map(() => ({ done: false }));
      Object.assign(g, { leader: p1(g.P).id, blocked: null, team: [], room: null, lastVotes: null, res: null, ev_txt: null, win: null, over: null, final: false, pendEl: false, note: null, ev: {}, fv: {}, champ: null, why: null });
      g.phase = 'pick'; break;
    }
    case 'pick': {
      const t = [...new Set(b.team || [])], r = g.C && g.C.rooms[b.room];
      if (g.phase !== 'pick' || me !== g.leader) return { err: 'Ce n’est pas ton tour.' };
      if (!r || g.rs[b.room].done || r[1] > alive(g).length) return { err: 'Pièce indisponible.' };
      if (t.length !== r[1] || !t.every(i => g.P.some(q => q.id === i && q.alive))) return { err: 'Équipe invalide.' };
      if (g.blocked && t.includes(g.blocked)) return { err: nm(g, g.blocked) + ' ne peut pas fouiller juste après sa dernière fouille.' };
      Object.assign(g, { team: t, room: b.room, phase: 'vote', votes: {} }); break;
    }
    case 'vote': {
      if (g.phase !== 'vote' || !live || me in g.votes) return { err: 'Vote impossible.' };
      g.votes[me] = !!b.ok;
      const av = alive(g); if (!av.every(q => q.id in g.votes)) break;
      g.lastVotes = { ...g.votes };
      if (Object.values(g.votes).filter(Boolean).length * 2 > av.length) { g.phase = 'mission'; g.picks = {}; break; }
      g.time -= 5; g.blocked = null; nextLeader(g); g.ev_txt = null;
      g.res = { t: 'Équipe refusée', b: 'Pas de majorité : 5 minutes de perdues. Un nouveau meneur prend la main.' };
      if (g.time < 0) g.over = 'Le temps est écoulé.';
      g.phase = 'res'; break;
    }
    case 'mission': {
      if (g.phase !== 'mission' || !g.team.includes(me) || me in g.picks || !'SDE'.includes(b.c || 'x')) return { err: 'Action impossible.' };
      g.picks[me] = b.c;
      if (Object.keys(g.picks).length < g.team.length) break;
      const v = Object.values(g.picks), key = !v.includes('E'), dl = v.filter(x => x === 'D').length;
      g.time -= g.C.rooms[g.room][0] + 5 * dl; g.rs[g.room] = { done: true, key }; if (key) g.keys++;
      g.fouilles++; g.blocked = g.leader; nextLeader(g); g.lastVotes = null; g.ev_txt = null; alive(g).forEach(q => q.msg = null);
      g.res = { t: key ? 'Une clé trouvée !' : 'La fouille a échoué', b: (key ? 'Une clé est posée sur ' : 'Aucune clé dans ') + NAMES[g.room].toLowerCase() + '.', key };
      if (g.time < 0) g.over = 'Le temps est écoulé avant la fin de la fouille.';
      else if (g.keys >= g.C.keys) g.final = true;
      else if (!avail(g).length) g.over = 'Il n’y a plus de pièce à fouiller.';
      else if (g.fouilles === g.callAt) { // Appel de Casey
        const t = p1(alive(g)), cs = g.P.filter(q => q.r === 'complice' && q.alive);
        g.ev_txt = 'Casey a réussi à appeler ' + t.name + ' en privé…';
        if (t.r === 'complice') { const f = p1(alive(g).filter(q => q.r !== 'complice' && q.id !== t.id)); t.msg = f ? 'Le tueur te souffle : « Accuse ' + f.name + '. Personne ne te soupçonnera. »' : 'Le tueur ricane : « Raconte ce que tu veux. »'; }
        else { const k = sh(cs).slice(0, 1 + (Math.random() < .5 && cs.length > 1 ? 1 : 0)); t.msg = k.length ? 'Casey chuchote : « Méfie-toi de ' + k.map(q => q.name).join(' et de ') + '… »' : 'Casey chuchote : « Je n’ai rien appris. »'; }
      } else if (g.fouilles === g.elimAt) g.pendEl = true;
      g.phase = 'res'; break;
    }
    case 'next': {
      if (g.phase !== 'res') return { err: 'Rien à continuer.' };
      if (!g.over && !g.final && !g.pendEl && !avail(g).length) g.over = 'Il n’y a plus de pièce à fouiller.';
      if (g.over) finish(g, 'complices', g.over + ' Les complices gagnent.');
      else if (g.pendEl) { g.pendEl = false; g.phase = 'elim'; g.ev = {}; g.ev_txt = 'Le tueur exige un sacrifice : qui éliminer ?'; }
      else if (g.final) { g.final = false; g.phase = 'final'; g.fv = {}; g.note = null; }
      else { g.phase = 'pick'; g.team = []; g.room = null; g.ev_txt = null; }
      break;
    }
    case 'elim': {
      if (g.phase !== 'elim' || !live || me in g.ev) return { err: 'Vote impossible.' };
      const t = g.P.find(q => q.id === b.t && q.alive && q.id !== me); if (!t) return { err: 'Cible invalide.' };
      g.ev[me] = t.id; if (!alive(g).every(q => q.id in g.ev)) break;
      const cnt = {}; Object.values(g.ev).forEach(t => cnt[t] = (cnt[t] || 0) + 1);
      const k = Object.keys(cnt).find(t => cnt[t] * 2 > alive(g).length), v = k && g.P.find(q => q.id === k); // majorité absolue
      if (v) { v.alive = false; if (g.leader === v.id) nextLeader(g); if (g.blocked === v.id) g.blocked = null; }
      g.res = v ? { t: v.name + ' est éliminé(e)', b: 'Une fin tragique… Il ou elle ne parlera plus et ne révélera pas son rôle avant la fin.' } : { t: 'Pas de majorité', b: 'Personne n’est éliminé. La partie continue.' };
      g.ev_txt = null; g.phase = 'res'; break;
    }
    case 'final': {
      if (g.phase !== 'final' || !live || me in g.fv) return { err: 'Vote impossible.' };
      if (!g.P.some(q => q.id === b.t && q.alive)) return { err: 'Cible invalide.' };
      g.fv[me] = b.t; if (!alive(g).every(q => q.id in g.fv)) break;
      const k = tally(g.fv);
      if (!k) { g.time -= 5; if (g.time < 0) { finish(g, 'complices', 'Égalité au vote final et plus de temps. Les complices gagnent.'); break; } g.fv = {}; g.note = 'Égalité : 5 minutes de perdues. Revotez, c’est la dernière chance.'; break; }
      const c = g.P.find(q => q.id === k); g.champ = c.name;
      if (c.r === 'ami') finish(g, 'amis', c.name + ' est un(e) ami(e) : Casey est sauvée !');
      else if (c.r === 'complice') finish(g, 'complices', c.name + ' était complice du tueur.');
      else if (g.time <= 10) finish(g, 'dq', c.name + ' était la Drama Queen, élue dans la zone de Drama Ultime !');
      else finish(g, 'complices', c.name + ' était la Drama Queen, élue trop tôt : les complices gagnent.');
      break;
    }
    case 'again':
      if (me !== g.P[0].id || g.phase !== 'end') return { err: 'Seul l’hôte peut rejouer.' };
      g.phase = 'lobby'; break;
    default: return { err: 'Action inconnue.' };
  }
  push(g); return { ok: true };
}

http.createServer((q, s) => {
  const u = new URL(q.url, 'http://x');
  if (u.pathname === '/events') {
    const g = R.get((u.searchParams.get('code') || '').toUpperCase()), p = g && g.P.find(x => x.tok === u.searchParams.get('tok'));
    if (!p) { s.writeHead(404); return s.end(); }
    s.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    const c = { res: s, p }; g.sse.add(c); s.write('retry: 2000\n\n'); send(c, g);
    const hb = setInterval(() => s.write(':\n\n'), 20000);
    q.on('close', () => { g.sse.delete(c); clearInterval(hb); });
    return;
  }
  if (u.pathname === '/api' && q.method === 'POST') {
    let d = ''; q.on('data', x => { d += x; if (d.length > 5000) q.destroy(); });
    q.on('end', () => { let r; try { r = act(JSON.parse(d)); } catch (e) { console.error(e); r = { err: 'Requête invalide.' }; } s.writeHead(200, { 'Content-Type': 'application/json' }); s.end(JSON.stringify(r)); });
    return;
  }
  s.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); s.end(PAGE);
}).listen(process.env.PORT || 3000, () => console.log('Murder Phone en ligne : port ' + (process.env.PORT || 3000)));
setInterval(() => { for (const [c, g] of R) if (Date.now() - g.t > 6 * 3600e3 && !g.sse.size) R.delete(c); }, 600e3);
