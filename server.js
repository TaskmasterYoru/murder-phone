// Murder Phone en ligne : serveur Node.js sans dépendance (HTTP + Server-Sent Events)
// Lancer : node server.js  (puis ouvrir http://localhost:3000)
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const PAGE = fs.readFileSync(path.join(__dirname, 'index.html'));
const R = new Map();
const rid = () => crypto.randomBytes(8).toString('hex');
const sh = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
const tc = n => n <= 4 ? 1 : n <= 6 ? 2 : n <= 9 ? 3 : 4, ts = n => n <= 5 ? 2 : n <= 8 ? 3 : 4;
const ROOMS = ['le salon', 'la cuisine', 'la cave', 'le grenier', 'la chambre', 'le garage', 'la salle de bain', 'l’atelier'];
const SAFE = ['Une clé brille sous une latte du plancher.', 'Vous la tenez. Le téléphone grésille de colère.', 'Une clé de plus. Casey tousse derrière la porte.'];
const BAD = ['Le téléphone ricane : une main a glissé dans l’ombre.', 'Rien dans la pièce… et pourtant quelqu’un le savait.', 'La clé a disparu. L’un de vous travaille pour lui.'];
const pick1 = a => a[Math.random() * a.length | 0];

function mk() {
  let c; do c = Array.from({ length: 4 }, () => 'ABCDEFGHJKMNPQRSTUVWXYZ'[Math.random() * 23 | 0]).join(''); while (R.has(c));
  const g = { code: c, P: [], phase: 'lobby', sse: new Set(), votes: {}, picks: {}, team: [], keys: 0, fails: 0, rej: 0, round: 1, t: Date.now() };
  R.set(c, g); return g;
}
const add = (g, name) => { const p = { id: rid().slice(0, 6), tok: rid(), name: String(name || '').trim().slice(0, 16) || 'Joueur ' + (g.P.length + 1) }; g.P.push(p); return p; };
const nextLeader = g => { g.leader = g.P[(g.P.findIndex(q => q.id === g.leader) + 1) % g.P.length].id; };
const newRoom = g => { g.team = []; g.room = pick1(ROOMS); };

function view(g, p) {
  const play = g.phase !== 'lobby', end = g.phase === 'end';
  return {
    code: g.code, me: p.id, host: g.P[0].id, phase: g.phase, leader: g.leader, keys: g.keys, fails: g.fails, rej: g.rej,
    round: g.round, room: g.room, team: g.team, size: ts(g.P.length), lastVotes: g.lastVotes, res: g.res,
    players: g.P.map(q => ({ id: q.id, name: q.name, done: g.phase === 'vote' ? q.id in g.votes : g.phase === 'mission' ? q.id in g.picks : false, role: end ? q.t : undefined })),
    t: play ? p.t : undefined, mates: play && p.t ? g.P.filter(q => q.t && q.id !== p.id).map(q => q.name) : []
  };
}
const send = (c, g) => c.res.write('data:' + JSON.stringify(view(g, c.p)) + '\n\n');
const push = g => g.sse.forEach(c => send(c, g));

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
  const n = g.P.length;
  switch (b.a) {
    case 'start': {
      if (p.id !== g.P[0].id || g.phase !== 'lobby') return { err: 'Seul l’hôte peut lancer.' };
      if (n < 4) return { err: 'Il faut au moins 4 joueurs.' };
      const r = sh([...Array(tc(n)).fill(true), ...Array(n - tc(n)).fill(false)]);
      g.P.forEach((q, i) => q.t = r[i]);
      Object.assign(g, { phase: 'pick', keys: 0, fails: 0, rej: 0, round: 1, leader: pick1(g.P).id, lastVotes: null, res: null }); newRoom(g); break;
    }
    case 'pick': {
      const t = [...new Set(b.team)];
      if (g.phase !== 'pick' || p.id !== g.leader) return { err: 'Ce n’est pas ton tour.' };
      if (t.length !== ts(n) || !t.every(i => g.P.some(q => q.id === i))) return { err: 'Équipe invalide.' };
      Object.assign(g, { team: t, phase: 'vote', votes: {} }); break;
    }
    case 'vote': {
      if (g.phase !== 'vote' || p.id in g.votes) return { err: 'Vote impossible.' };
      g.votes[p.id] = !!b.ok;
      if (Object.keys(g.votes).length < n) break;
      g.lastVotes = { ...g.votes };
      if (Object.values(g.votes).filter(Boolean).length * 2 > n) { g.phase = 'mission'; g.picks = {}; break; }
      g.rej++; let m = 'L’équipe est refusée. Le prochain meneur prend la main.';
      if (g.rej >= 3) { g.rej = 0; g.fails++; m = 'Trois refus d’affilée : le tueur gagne du temps. Un échec s’ajoute.'; }
      nextLeader(g); g.res = { t: 'Équipe refusée', b: m }; g.phase = 'res'; break;
    }
    case 'mission': {
      if (g.phase !== 'mission' || !g.team.includes(p.id) || p.id in g.picks) return { err: 'Action impossible.' };
      g.picks[p.id] = !!b.ok || !p.t;
      if (Object.keys(g.picks).length < g.team.length) break;
      const sab = Object.values(g.picks).filter(x => !x).length;
      sab ? g.fails++ : g.keys++;
      g.res = { t: sab ? 'Fouille ratée' : 'Fouille réussie : une clé !', b: pick1(sab ? BAD : SAFE) + (sab ? ` (${sab} saboteur${sab > 1 ? 's' : ''})` : ''), win: !sab };
      g.rej = 0; g.round++; nextLeader(g); g.phase = 'res'; break;
    }
    case 'next':
      if (g.phase !== 'res') return { err: 'Rien à continuer.' };
      if (g.keys >= 4 || g.fails >= 3) g.phase = 'end'; else { g.phase = 'pick'; newRoom(g); }
      break;
    case 'again':
      if (p.id !== g.P[0].id || g.phase !== 'end') return { err: 'Seul l’hôte peut rejouer.' };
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
    q.on('end', () => { let r; try { r = act(JSON.parse(d)); } catch (e) { r = { err: 'Requête invalide.' }; } s.writeHead(200, { 'Content-Type': 'application/json' }); s.end(JSON.stringify(r)); });
    return;
  }
  s.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); s.end(PAGE);
}).listen(process.env.PORT || 3000, () => console.log('Murder Phone en ligne : port ' + (process.env.PORT || 3000)));

setInterval(() => { for (const [c, g] of R) if (Date.now() - g.t > 6 * 3600e3 && !g.sse.size) R.delete(c); }, 600e3);
