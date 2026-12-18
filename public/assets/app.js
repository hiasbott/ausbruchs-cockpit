/* Ausbruchs-Cockpit – Oberfläche. Alle Daten kommen vom Server; Rechte prüft der Server.
   Klarnamen: nur über eine lokal geladene Zuordnungsdatei, die nie an den Server geht. */
"use strict";
/* Bereiche, Einrichtung und Vorgang kommen aus der Server-Konfiguration (S.einr) */
let BEREICHE = [], UEB = '', E = {};
const PALETTE = ['#0091A7', '#E0A100', '#8E5BB5', '#3F6B1A', '#2F5D8A', '#9C6644', '#5A6B6E', '#C75B12'];   // Reihenfolge = Stapelreihenfolge in den Grafiken
let BCOL = {};
/* Ein einziger Status je Person (Version 2.0). Ältere Datensätze ohne diesen Status werden aus den Einzelfeldern abgeleitet. */
const STATI = ['Kontaktperson', 'Verdacht', 'Fall bestätigt', 'Verdacht ausgeschlossen', 'Skabiesfrei (Attest)'];
const STATUS_HILFE = {'Kontaktperson': 'enger Kontakt, keine Symptome', 'Verdacht': 'Symptome, ärztlich noch nicht bestätigt', 'Fall bestätigt': 'ärztlich bestätigte Skabies',
  'Verdacht ausgeschlossen': 'ärztlich abgeklärt, keine Skabies', 'Skabiesfrei (Attest)': 'Attest auf Skabiesfreiheit liegt vor'};
const AMP = {'Fall bestätigt': 'a-rot', 'Verdacht': 'a-gelb', 'Kontaktperson': 'a-tk', 'Verdacht ausgeschlossen': 'a-grau', 'Skabiesfrei (Attest)': 'a-gruen'};
const statusOf = p => STATI.includes(p.status) ? p.status : p.attest ? 'Skabiesfrei (Attest)' : p.fall === 'bestätigt' ? 'Fall bestätigt' : p.fall === 'Verdacht' ? 'Verdacht' : 'Kontaktperson';
const gaOffen = p => (!!p.fall && !p.inFallliste) || !!p.nachmeldung;     // Meldung ans Gesundheitsamt steht noch aus
const PRIO = {Rot: 'a-rot', Gelb: 'a-gelb', 'Grün': 'a-gruen'};
const ROLLEN = ['Bewohner', 'Mitarbeitende', 'Angehörige'];
const CSRF = document.querySelector('meta[name=csrf]').content;

let S = null, tab = 'lage', filt = {q: '', rolle: '', bereich: '', status: ''}, tbFilt = {q: '', wichtig: false};
let MAP = null, mapDirty = false, pending = false;

/* ---------- Hilfen ---------- */
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const pad = n => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
const stamp = () => { const d = new Date(); return today() + '_' + pad(d.getHours()) + pad(d.getMinutes()); };
const de = iso => { if (!iso) return ''; const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso); return m ? m[3] + '.' + m[2] + '.' + m[1] : iso; };
const deZeit = z => z && z.length > 10 ? de(z.slice(0, 10)) + ' ' + z.slice(11, 16) : de(z);
const can = r => !!S && S.me.rights.includes(r);
const byId = id => S.persons.find(p => p.id === id);
const klar = id => MAP && MAP[id] ? MAP[id] : null;
const pname = p => { const k = klar(p.id); return k ? k.name + ', ' + k.vorname + ' [' + p.id + ']' : p.id + ' ' + (p.vorname || '') + (p.zimmer ? ' (' + p.zimmer + ')' : ''); };
const pshort = p => { const k = klar(p.id); return k ? k.name : p.id; };
const klarText = t => MAP ? String(t).replace(/\b([BMA]\d{2,3})\b/g, c => MAP[c] ? MAP[c].name + ' [' + c + ']' : c) : t;
function toast(t, ms) { const e = $('toast'); e.textContent = t; e.classList.add('on'); clearTimeout(e._t); e._t = setTimeout(() => e.classList.remove('on'), ms || 2600); }
function amp(status) { return '<span class="amp ' + (AMP[status] || 'a-grau') + '">' + esc(status) + '</span>'; }
const isMobil = () => matchMedia('(max-width:700px)').matches;
const opts = (arr, cur) => arr.map(a => '<option' + (a === cur ? ' selected' : '') + '>' + esc(a) + '</option>').join('');
let armed = {};
function twice(key, msg) { // Bestätigung ohne Browser-Dialog: zweiter Klick innerhalb von 4 s
  if (Date.now() - (armed[key] || 0) < 4000) { armed[key] = 0; return true; }
  armed[key] = Date.now(); toast(msg || 'Zum Bestätigen innerhalb von 4 Sekunden erneut klicken'); return false;
}

/* ---------- Server ---------- */
async function api(action, body) {
  const r = await fetch('api.php?a=' + action, {
    method: body ? 'POST' : 'GET', credentials: 'same-origin',
    headers: body ? {'Content-Type': 'application/json', 'X-CSRF-Token': CSRF} : {}, body: body ? JSON.stringify(body) : undefined});
  let j = {};
  try { j = await r.json(); } catch (e) { /* leer */ }
  if (r.status === 401) { location.href = 'login.php'; throw new Error('abgemeldet'); }
  if (!r.ok) { const e = new Error(j.fehler || 'Fehler ' + r.status); e.konflikt = !!j.konflikt; throw e; }
  return j;
}
async function loadState() {
  const st = await api('state');
  S = st; pending = false; $('banner').hidden = true;
  E = st.einr; UEB = E.uebergreifend;
  // Bereiche aus der Konfiguration; Bereiche, die nur noch bei Personen stehen (z. B. nach Umbenennung), gehen nicht verloren
  BEREICHE = E.bereiche.concat([...new Set(st.persons.map(p => p.bereich).filter(b => b && !E.bereiche.includes(b)))]);
  BCOL = {}; BEREICHE.forEach((b, i) => BCOL[b] = PALETTE[i % PALETTE.length]);
  $('me').textContent = st.me.name + ' · ' + st.me.roleLabel;
  render();
}
async function write(action, body, okMsg) {
  try { const r = await api(action, body); dirty = false; if (okMsg) toast(okMsg); await loadState(); return r; }
  catch (e) { toast(e.message, 6000); if (e.konflikt) { closeModal(true); await loadState(); } return null; }
}
setInterval(async () => {
  if (!S) return;
  try {
    const r = await api('rev');
    if (r.rev !== S.rev) {
      if ($('modal').classList.contains('on')) { pending = true; showBanner('Andere haben inzwischen Änderungen gespeichert. Die Ansicht wird nach dem Schließen des Fensters aktualisiert.'); }
      else { const y = scrollY; await loadState(); scrollTo(0, y); }
    }
  } catch (e) { /* bei Netzproblemen beim nächsten Mal erneut */ }
}, 20000);
function showBanner(t, btn) { const b = $('banner'); b.innerHTML = '<span>' + esc(t) + '</span>' + (btn || ''); b.hidden = false; }
let dirty = false;   // ungespeicherte Eingaben im offenen Fenster
function openModal(html) {
  dirty = false; $('dlg').innerHTML = html; $('modal').classList.add('on'); document.body.classList.add('modal-auf');
  $('dlg').querySelectorAll('input,select,textarea').forEach(x => { x.addEventListener('input', markDirty); x.addEventListener('change', markDirty); });
}
function markDirty(e) {
  if (e && e.target && e.target.dataset.nodirty !== undefined) return;
  dirty = true; const h = $('dlg').querySelector('.unsaved'); if (h) h.hidden = false;
}
function closeModal(force) {
  if (dirty && force !== true && !twice('close', 'Es gibt ungespeicherte Änderungen. Zum Verwerfen erneut klicken – oder „Speichern“ wählen.')) return;
  dirty = false; $('modal').classList.remove('on'); document.body.classList.remove('modal-auf'); if (pending) loadState();
}
const unsavedHint = '<span class="unsaved" hidden>Noch nicht gespeichert</span>';

/* ---------- Kennzahlen und Tabs ---------- */
function kz() {
  const P = S.persons;
  const f = P.filter(p => p.fall === 'bestätigt'), v = P.filter(p => p.fall === 'Verdacht'), a = P.filter(p => p.aktiv), kp = P.filter(p => p.kp);
  const ber = new Set(f.concat(v).map(p => p.bereich).filter(b => b !== UEB));
  return {f, v, a, kp, ber, kpMA: kp.filter(p => p.rolle === 'Mitarbeitende').length, kpBew: kp.filter(p => p.rolle === 'Bewohner').length, kpAng: kp.filter(p => p.rolle === 'Angehörige').length};
}
/* Reiter je Rolle: Wohnbereich und Ärzte sehen nur, was sie brauchen */
function tabs() {
  const alle = [['lage', 'Lage'], ['personen', 'Personen'], ['massnahmen', 'Maßnahmen'], ['termine', 'Termine'], ['tagebuch', 'Tagebuch'], ['verlauf', 'Verlauf'], ['export', 'GA-Export']];
  const nur = {wohnbereich: ['lage', 'personen', 'termine', 'tagebuch'], arzt: ['lage', 'personen', 'termine', 'tagebuch', 'verlauf'], ga: ['lage', 'personen', 'massnahmen', 'verlauf', 'export']}[S.me.role];
  const t = nur ? alle.filter(x => nur.includes(x[0])) : alle;
  if (can('users')) t.push(['verwaltung', 'Verwaltung']);
  return t;
}
function renderTabs() {
  const offen = S.massnahmen.filter(m => m.status !== 'erledigt' && m.prio === 'Rot').length;
  $('tabs').innerHTML = tabs().map(([k, l]) => '<button data-t="' + k + '" class="' + (k === tab ? 'on' : '') + '">' + l +
    (k === 'massnahmen' && offen ? '<span class="cnt">' + offen + '</span>' : '') + '</button>').join('');
  document.querySelectorAll('#tabs button').forEach(b => b.onclick = () => { tab = b.dataset.t; try { sessionStorage.setItem('cockpit_tab', tab); } catch (e) {} render(); scrollTo(0, 0); });
  document.querySelectorAll('main section').forEach(s => s.classList.toggle('on', s.id === 't-' + tab));
}
function render() {
  if (!tabs().some(t => t[0] === tab)) tab = 'lage';
  document.body.classList.toggle('ro', !can('write'));
  $('klar').hidden = !MAP;
  renderTabs();
  ({lage: rLage, verlauf: rVerlauf, personen: rPersonen, massnahmen: rMass, termine: rTermine, tagebuch: rTagebuch, export: rExport, verwaltung: rVerwaltung})[tab]();
}

/* ---------- 1 Lage ---------- */
function rLage() {
  const k = kz();
  const tile = (z, l, s, lead) => '<div class="tile' + (lead ? ' lead' : '') + '"><div class="z">' + z + '</div><div class="l">' + l + '</div><div class="s">' + s + '</div></div>';
  const schnell = can('journal') || can('treat') ? '<div class="schnell">' +
    (can('journal') ? '<button class="sk" id="q-meld"><b>Auffälligkeit melden</b><span>Juckreiz, Hautveränderung, neuer Verdacht</span></button>' +
      '<button class="sk" id="q-haut"><b>Hautkontrolle erledigt</b><span>Bereich kontrolliert – mit oder ohne Befund</span></button>' : '') +
    (can('treat') ? '<button class="sk" id="q-beh"><b>Behandlung eintragen</b><span>eine oder mehrere Personen auf einmal</span></button>' : '') + '</div>' : '';
  const grenze = new Date(Date.now() - 3 * DAY), gz = grenze.getFullYear() + '-' + pad(grenze.getMonth() + 1) + '-' + pad(grenze.getDate()) + ' ' + pad(grenze.getHours()) + ':' + pad(grenze.getMinutes());
  const meld = S.journal.filter(e => (e.quelle === 'Meldung' || e.quelle === 'Hautkontrolle') && e.zeit >= gz);
  const meldBox = meld.length ? '<div class="info meld"><h3>Meldungen aus den Bereichen (letzte 3 Tage)</h3>' +
    meld.map(e => '<div class="e' + (+e.wichtig ? ' r' : '') + '"><span class="when">' + deZeit(e.zeit) + '</span> <span class="tag">' + esc(e.wer) + '</span><div>' + esc(klarText(e.text)) + '</div></div>').join('') + '</div>' : '';
  let h = schnell + meldBox + '<h2>Lage auf einen Blick</h2><div class="tiles">' +
    tile(k.a.length, 'aktuell auffällig', 'Befund oder neuer Verdacht: ' + (k.a.map(p => esc(pshort(p))).join(', ') || '–'), true) +
    tile(k.f.length, 'bestätigte Fälle', k.f.filter(p => p.rolle === 'Bewohner').length + ' Bewohner, ' + k.f.filter(p => p.rolle === 'Mitarbeitende').length + ' Mitarbeitende') +
    tile(k.v.length, 'Verdachtsfälle', 'noch nicht ärztlich bestätigt oder ausgeschlossen') +
    tile(k.ber.size, 'betroffene Bereiche', [...k.ber].map(esc).join(' · ')) +
    tile(k.kp.length, 'enge Kontaktpersonen', k.kpMA + ' Mitarbeitende · ' + k.kpBew + ' Bewohner · ' + k.kpAng + ' Angehörige') + '</div>';
  let b = '<div class="ber"><div class="hd">Bereich</div><div class="hd n">Fälle</div><div class="hd n">Verdacht</div><div class="hd n">aktuell auffällig</div><div class="hd n">Kontakt­personen</div>';
  BEREICHE.forEach(be => {
    const P = S.persons.filter(p => p.bereich === be);
    const a = P.filter(p => p.aktiv).length, f = P.filter(p => p.fall === 'bestätigt').length, v = P.filter(p => p.fall === 'Verdacht').length;
    const cls = a ? 'a-rot' : (f + v ? 'a-gelb' : 'a-gruen'), word = a ? 'Rot' : (f + v ? 'Gelb' : 'Grün');
    b += '<div><span class="amp ' + cls + '">' + word + '</span> ' + esc(be) + '</div><div class="n">' + f + '</div><div class="n">' + v + '</div><div class="n">' + a + '</div><div class="n">' + P.filter(p => p.kp).length + '</div>';
  });
  b += '</div><p class="muted">Ampel: Rot = mindestens eine Person aktuell auffällig · Gelb = Fälle/Verdacht ohne aktuellen Befund · Grün = keine Fälle.</p>';
  const nm = S.persons.filter(gaOffen);
  const box = '<div class="info"><h3>Noch ans Gesundheitsamt zu melden</h3>' + (nm.length ? '<ul>' +
    nm.map(p => '<li><b>' + esc(pname(p)) + '</b> – ' + esc(statusOf(p)) + (p.nachmeldung ? ' · ' + esc(p.nachmeldung) : '') + '</li>').join('') + '</ul>' : '<p>nichts offen</p>') +
    '<div class="muted" style="color:var(--info-t)">Erledigt, sobald bei der Person „ans GA gemeldet“ angehakt ist.</div></div>';
  const PR = {Rot: 0, Gelb: 1, 'Grün': 2};   // dringende zuerst, dann nach Frist (ohne Datum zuletzt)
  const offen = S.massnahmen.filter(m => m.status !== 'erledigt').sort((a, b) => (PR[a.prio] - PR[b.prio]) || ((a.frist || '9') < (b.frist || '9') ? -1 : (a.frist || '9') > (b.frist || '9') ? 1 : 0)).slice(0, 6);
  const mbox = '<div class="box" style="margin-top:14px"><h3 style="margin-top:0">Nächste Maßnahmen</h3>' + (offen.length ? '<table class="cards">' +
    offen.map(m => '<tr><td data-label="Priorität"><span class="amp ' + PRIO[m.prio] + '">' + m.prio + '</span></td><td data-label="Maßnahme">' + esc(klarText(m.text)) + '</td><td class="muted" data-label="Wer">' + esc(m.wer) + '</td><td data-label="Frist">' + (m.frist ? de(m.frist) : esc(m.fristText)) + '</td></tr>').join('') + '</table>' : '<p class="muted">keine offenen Maßnahmen</p>') + '</div>';
  const last = S.journal.slice(0, 5).map(e => '<div class="e' + (+e.wichtig ? ' r' : '') + '"><span class="when">' + deZeit(e.zeit) + '</span><span class="tag">' + esc(e.wer) + '</span><div>' + esc(klarText(e.text)) + '</div></div>').join('');
  h += '<div class="grid2"><div><h3>Ampel je Bereich</h3>' + b + mbox + '</div><div><h3 class="desk">&nbsp;</h3>' + box +
    '<h3>Letzte Einträge im Tagebuch</h3><div class="tl">' + last + '</div></div></div>';
  $('t-lage').innerHTML = h;
  if ($('q-meld')) { $('q-meld').onclick = meldenDialog; $('q-haut').onclick = hautDialog; }
  if ($('q-beh')) $('q-beh').onclick = () => behandlungDialog();
}

/* ---------- Schnell erfassen (für alle mit Tagebuch- bzw. Behandlungsrecht) ---------- */
const personOpts = (filter, leer) => (leer ? '<option value="">' + leer + '</option>' : '') +
  S.persons.filter(filter || (() => true)).sort((a, b) => a.bereich.localeCompare(b.bereich) || a.id.localeCompare(b.id))
    .map(p => '<option value="' + esc(p.id) + '">' + esc(pname(p)) + ' · ' + esc(p.bereich) + '</option>').join('');
function meldenDialog() {
  openModal('<div class="hd"><span>Auffälligkeit melden</span><button id="x" title="Schließen">×</button></div><div class="bd">' +
    '<p class="muted">Die Meldung erscheint sofort bei der Koordination (Lage und Tagebuch, rot markiert). Keine Namen – nur Kennung oder Zimmer.</p><div class="form">' +
    '<label>Bereich</label><select id="m-ber">' + opts(BEREICHE, '') + '</select>' +
    '<label>Person</label><select id="m-p">' + personOpts(null, 'neue Person / noch ohne Kennung') + '</select>' +
    '<label>Zimmer</label><input id="m-zi" placeholder="nur bei neuer Person, z. B. 112">' +
    '<label>Was ist aufgefallen?</label><textarea id="m-t" placeholder="z. B. starker Juckreiz nachts, Pusteln an den Händen"></textarea>' +
    '</div></div><div class="ft">' + unsavedHint + '<button class="btn ghost" id="m-c">Abbrechen</button><button class="btn cta" id="m-s">Meldung speichern</button></div>');
  $('x').onclick = closeModal; $('m-c').onclick = closeModal;
  $('m-p').onchange = () => { const p = byId($('m-p').value); if (p) $('m-ber').value = p.bereich; };
  $('m-s').onclick = async () => {
    const t = $('m-t').value.trim(); if (!t) { toast('Bitte kurz beschreiben, was aufgefallen ist'); return; }
    const p = byId($('m-p').value);
    const wer = p ? pname(p).replace(/^.*\[(\w+)\]$/, '$1') : 'neue Person' + ($('m-zi').value.trim() ? ' (Zi. ' + $('m-zi').value.trim() + ')' : '');
    $('m-s').disabled = true;
    const r = await write('journal', {text: 'Auffälligkeit ' + $('m-ber').value + ' – ' + (p ? p.id : wer) + ': ' + t, quelle: 'Meldung', wichtig: true}, 'Meldung gespeichert – die Koordination sieht sie sofort');
    if (r) closeModal(true); else if ($('m-s')) $('m-s').disabled = false;
  };
}
function hautDialog() {
  openModal('<div class="hd"><span>Hautkontrolle erledigt</span><button id="x" title="Schließen">×</button></div><div class="bd"><div class="form">' +
    '<label>Bereich</label><select id="h-ber">' + opts(BEREICHE, '') + '</select>' +
    '<label>Datum</label><input type="date" id="h-d" value="' + today() + '">' +
    '<label>Ergebnis</label><div class="seg"><label><input type="radio" name="h-e" value="ok" checked> alle unauffällig</label><label><input type="radio" name="h-e" value="auff"> Auffälligkeiten</label></div>' +
    '<label class="h-auff" hidden>Welche?</label><textarea id="h-t" class="h-auff" hidden placeholder="Kennungen und Befund, z. B. B07: Pusteln Handgelenk"></textarea>' +
    '</div></div><div class="ft">' + unsavedHint + '<button class="btn ghost" id="h-c">Abbrechen</button><button class="btn cta" id="h-s">Speichern</button></div>');
  $('x').onclick = closeModal; $('h-c').onclick = closeModal;
  document.querySelectorAll('[name=h-e]').forEach(r => r.onchange = () => { const a = document.querySelector('[name=h-e]:checked').value === 'auff'; document.querySelectorAll('.h-auff').forEach(x => x.hidden = !a); });
  $('h-s').onclick = async () => {
    const auff = document.querySelector('[name=h-e]:checked').value === 'auff', t = $('h-t').value.trim();
    if (auff && !t) { toast('Bitte die Auffälligkeiten kurz beschreiben'); return; }
    $('h-s').disabled = true;
    const r = await write('journal', {text: 'Hautkontrolle ' + $('h-ber').value + ' am ' + de($('h-d').value) + ': ' + (auff ? 'Auffälligkeiten – ' + t : 'alle unauffällig'), quelle: 'Hautkontrolle', wichtig: auff}, 'Hautkontrolle gespeichert');
    if (r) closeModal(true); else if ($('h-s')) $('h-s').disabled = false;
  };
}
function behandlungDialog(vorauswahl) {
  const P = S.persons.slice().sort((a, b) => a.bereich.localeCompare(b.bereich) || a.id.localeCompare(b.id));
  const sel = new Set(vorauswahl || []);
  const liste = () => P.filter(p => !$('b-fb') || !$('b-fb').value || p.bereich === $('b-fb').value)
    .map(p => '<label class="pick"><input type="checkbox" value="' + esc(p.id) + '"' + (sel.has(p.id) ? ' checked' : '') + '><span><b>' + esc(pname(p)) + '</b> <span class="muted">' + esc(p.bereich) + ' · ' + esc(statusOf(p)) + '</span></span></label>').join('') || '<p class="muted">keine Personen in diesem Bereich</p>';
  openModal('<div class="hd"><span>Behandlung eintragen</span><button id="x" title="Schließen">×</button></div><div class="bd">' +
    '<p class="muted">Für einen gemeinsamen Behandlungstag einfach alle behandelten Personen ankreuzen. Erst mit „Speichern“ wird eingetragen.</p><div class="form">' +
    '<label>Datum</label><input type="date" id="b-d" value="' + today() + '">' +
    '<label>Mittel</label><input id="b-m" list="b-ml" placeholder="z. B. Permethrin 5 %"><datalist id="b-ml"><option>Permethrin 5 %</option><option>Ivermectin</option><option>Permethrin 5 % + Ivermectin</option></datalist>' +
    '<label>Bereich</label><select id="b-fb" data-nodirty><option value="">alle Bereiche</option>' + opts(BEREICHE, '') + '</select>' +
    '<label>Personen <span class="muted" id="b-n"></span></label><div><div class="bar" style="margin:0 0 6px"><button class="btn sm ghost" id="b-all">alle angezeigten wählen</button><button class="btn sm ghost" id="b-none">keine</button></div><div class="picks" id="b-l"></div></div>' +
    '</div></div><div class="ft">' + unsavedHint + '<button class="btn ghost" id="b-c">Abbrechen</button><button class="btn cta" id="b-s">Speichern</button></div>');
  const zaehl = () => { $('b-n').textContent = '(' + sel.size + ' gewählt)'; };
  const zeichne = () => {
    $('b-l').innerHTML = liste(); zaehl();
    $('b-l').querySelectorAll('input').forEach(c => c.onchange = () => { c.checked ? sel.add(c.value) : sel.delete(c.value); zaehl(); markDirty(); });
  };
  zeichne();
  $('b-fb').onchange = zeichne;
  $('b-all').onclick = () => { $('b-l').querySelectorAll('input').forEach(c => sel.add(c.value)); zeichne(); markDirty(); };
  $('b-none').onclick = () => { sel.clear(); zeichne(); markDirty(); };
  $('x').onclick = closeModal; $('b-c').onclick = closeModal;
  $('b-s').onclick = async () => {
    if (!$('b-d').value || !sel.size) { toast('Bitte Datum und mindestens eine Person wählen'); return; }
    $('b-s').disabled = true;
    const r = await write('behandlung', {datum: $('b-d').value, mittel: $('b-m').value.trim(), ids: [...sel]});
    if (r) { toast(r.eingetragen + ' Behandlung(en) gespeichert' + (r.schonVorhanden ? ' · ' + r.schonVorhanden + ' waren schon eingetragen' : ''), 4000); closeModal(true); }
    else if ($('b-s')) $('b-s').disabled = false;
  };
}

/* ---------- 1b Verlauf (Grafiken) ---------- */
const DAY = 86400000;
function datum(s) {   // erstes Datum aus Freitext oder ISO, als UTC-Zeitstempel
  s = String(s || '');
  let m = /(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return Date.UTC(+m[1], m[2] - 1, +m[3]);
  m = /(\d{1,2})\.(\d{1,2})\.(\d{2,4})/.exec(s);
  if (!m) return null;
  const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
  return y > 2000 ? Date.UTC(y, m[2] - 1, +m[1]) : null;
}
const montag = t => t - ((new Date(t).getUTCDay() + 6) % 7) * DAY;
function kw(t) { const d = new Date(t + (3 - (new Date(t).getUTCDay() + 6) % 7) * DAY), j = Date.UTC(d.getUTCFullYear(), 0, 4); return 1 + Math.round((d - montag(j)) / (7 * DAY)); }
const tm = t => { const d = new Date(t); return pad(d.getUTCDate()) + '.' + pad(d.getUTCMonth() + 1) + '.'; };
const svgT = (x, y, t, a) => '<text x="' + x + '" y="' + y + '"' + (a ? ' ' + a : '') + '>' + esc(t) + '</text>';
function balken(x, y, w, h, col, oben) {   // Segment; das oberste bekommt abgerundete Kanten (4 px)
  if (h <= 0) return '';
  const r = oben ? Math.min(4, w / 2, h) : 0;
  return '<path fill="' + col + '" d="M' + x + ',' + (y + h) + 'V' + (y + r) + (r ? 'q0,-' + r + ' ' + r + ',-' + r : '') + 'H' + (x + w - r) + (r ? 'q' + r + ',0 ' + r + ',' + r : '') + 'V' + (y + h) + 'Z"';
}
function stapel(x, yBase, w, scale, teile, titel) {   // teile: [{bereich, ids}] in BEREICHE-Reihenfolge, 2 px Lücke zwischen Segmenten
  let y = yBase, h = '';
  const sichtbar = teile.filter(t => t.ids.length);
  sichtbar.forEach((t, i) => {
    const hh = t.ids.length * scale, gap = i ? Math.min(2, hh / 2) : 0;
    y -= hh;
    const seg = balken(x, y, w, hh - gap, BCOL[t.bereich], i === sichtbar.length - 1);
    if (seg) h += seg + '><title>' + esc(titel + '\n' + t.bereich + ': ' + t.ids.length + ' – ' + t.ids.join(', ')) + '</title></path>';
  });
  return h;
}
function legende() {
  return '<div class="leg">' + BEREICHE.map(b => '<span><i style="background:' + BCOL[b] + '"></i>' + esc(b) + '</span>').join('') + '</div>';
}
function rVerlauf() {
  const heute = datum(today()), P = S.persons;
  // --- Fälle nach Symptombeginn (ersatzweise Diagnosedatum) ---
  const faelle = P.filter(p => p.fall === 'bestätigt' || p.fall === 'Verdacht').map(p => {
    const s = datum(p.symptome), d = datum(p.diagnose);
    return {p, t: s ?? d, quelle: s != null ? (/\?/.test(p.symptome) ? 'Symptombeginn unsicher' : 'Symptombeginn') : d != null ? 'Diagnosedatum' : ''};
  });
  const mitDatum = faelle.filter(f => f.t != null), ohne = faelle.filter(f => f.t == null);
  // --- Behandlungen pro Tag ---
  const tage = {};
  P.forEach(p => p.behandlungen.forEach(b => { const t = datum(b.datum); if (t == null) return; (tage[t] = tage[t] || []).push(p); }));
  // --- Zeitachse: Wochen von der ersten Erfassung bis Ende KW 47 bzw. heute ---
  const kp = P.filter(p => p.kp), fristen = kp.map(p => datum(p.attestFrist)).filter(t => t != null);
  const ende = Math.max(heute, ...fristen), start = montag(Math.min(...mitDatum.map(f => f.t), ...Object.keys(tage).map(Number), heute));
  const wochen = Math.ceil((montag(ende) + 7 * DAY - start) / (7 * DAY));
  const W = 960, L = 40, R = 12, plotW = W - L - R, dayW = plotW / (wochen * 7), X = t => L + (t - start) / DAY * dayW;
  // Panel 1: Epidemiekurve
  const proWoche = [];
  for (let i = 0; i < wochen; i++) {
    const w0 = start + i * 7 * DAY, f = mitDatum.filter(x => x.t >= w0 && x.t < w0 + 7 * DAY);
    proWoche.push({w0, n: f.length, teile: BEREICHE.map(b => ({bereich: b, ids: f.filter(x => x.p.bereich === b).map(x => pshort(x.p) + (x.quelle !== 'Symptombeginn' ? ' (' + x.quelle + ')' : ''))}))});
  }
  const maxN = Math.max(2, ...proWoche.map(w => w.n)), step1 = maxN > 10 ? 2 : 1;
  const H1 = 230, T1 = 22, B1 = T1 + H1, sc1 = H1 / (Math.ceil((maxN + 1) / step1) * step1);   // eine Stufe Luft für die Zahl über dem höchsten Balken
  // Panel 2: Behandlungen pro Tag
  const maxB = Math.max(1, ...Object.values(tage).map(a => a.length)), step2 = maxB > 40 ? 20 : maxB > 16 ? 10 : 5;
  const T2 = B1 + 58, H2 = 110, B2 = T2 + H2, sc2 = H2 / (Math.ceil((maxB * 1.15) / step2) * step2), Htot = B2 + 30;
  let s = '<svg class="chart" viewBox="0 0 ' + W + ' ' + Htot + '" role="img" aria-label="Epidemiekurve und Behandlungstage">';
  // Raster und Achsen
  for (let v = 0; v * sc1 <= H1 + 0.1; v += step1) s += '<line class="grid" x1="' + L + '" x2="' + (W - R) + '" y1="' + (B1 - v * sc1) + '" y2="' + (B1 - v * sc1) + '"/>' + svgT(L - 6, B1 - v * sc1 + 4, v, 'class="ax" text-anchor="end"');
  for (let v = 0; v * sc2 <= H2 + 0.1; v += step2) s += '<line class="grid" x1="' + L + '" x2="' + (W - R) + '" y1="' + (B2 - v * sc2) + '" y2="' + (B2 - v * sc2) + '"/>' + svgT(L - 6, B2 - v * sc2 + 4, v, 'class="ax" text-anchor="end"');
  s += svgT(L, 12, 'Neue Fälle und Verdachtsfälle je Kalenderwoche (nach Symptombeginn)', 'class="ptitle"') + svgT(L, T2 - 12, 'Behandelte Personen je Tag (Fälle und Kontaktpersonen)', 'class="ptitle"');
  // Wochenbalken + Beschriftung der Wochen
  proWoche.forEach(w => {
    const x = X(w.w0) + 3, bw = 7 * dayW - 6, titel = 'KW ' + kw(w.w0) + ' (' + tm(w.w0) + '–' + tm(w.w0 + 6 * DAY) + '): ' + w.n + ' neu';
    s += stapel(x, B1, bw, sc1, w.teile, titel);
    if (w.n) s += svgT(x + bw / 2, B1 - w.n * sc1 - 5, w.n, 'class="val" text-anchor="middle"');
    s += svgT(X(w.w0) + 3.5 * dayW, B1 + 15, 'KW ' + kw(w.w0), 'class="ax" text-anchor="middle"') + svgT(X(w.w0) + 3.5 * dayW, B1 + 28, tm(w.w0), 'class="ax sm" text-anchor="middle"');
  });
  // Tagesbalken Behandlungen
  const tl = Object.keys(tage).map(Number).sort((a, b) => a - b);
  tl.forEach(t => {
    const ps = tage[t], bw = Math.max(3, dayW - 2), x = X(t) + (dayW - bw) / 2;
    s += stapel(x, B2, bw, sc2, BEREICHE.map(b => ({bereich: b, ids: ps.filter(p => p.bereich === b).map(pshort)})), 'Behandlung am ' + de(new Date(t).toISOString()) + ': ' + ps.length + ' Personen');
    // Datum nur am Gipfel einer Behandlungsrunde (größter Tag innerhalb von ±4 Tagen), damit sich Beschriftungen nicht überlappen
    const gipfel = tl.every(u => Math.abs(u - t) > 4 * DAY || u === t || tage[u].length < ps.length || (tage[u].length === ps.length && u > t));
    if (ps.length >= 5 && gipfel) s += svgT(x + bw / 2, B2 - ps.length * sc2 - 5, tm(t), 'class="val sm" text-anchor="middle"');
  });
  // Bezugslinien über beide Panels: heute und Ende der Attest-Frist KW 47
  const linie = (t, txt, cls) => t >= start && t <= start + wochen * 7 * DAY ? '<line class="' + cls + '" x1="' + X(t) + '" x2="' + X(t) + '" y1="' + (T1 + 4) + '" y2="' + B2 + '"/>' + svgT(X(t) - 4, T1 + 14, txt, 'class="ref" text-anchor="end"') : '';
  const fristEnde = fristen.length ? Math.max(...fristen) : null;
  s += linie(heute + DAY / 2, 'heute', 'today');
  if (fristEnde && fristEnde > heute) s += linie(fristEnde, 'Attest-Frist KW ' + kw(fristEnde), 'ref');
  s += '</svg>';
  // --- Grafik 3: Stand der Kontaktpersonen ---
  const KAT = [['fall', 'selbst Fall oder Verdacht geworden'], ['frist', 'Attest auf Skabiesfreiheit noch fällig'], ['attest', 'Freiheitsattest liegt vor'], ['beh', 'behandelt, kein Attest gefordert'], ['beo', 'nur Beobachtung / Schutzkleidung']];
  const frist = p => datum(p.attestFrist);   // Frist ohne Attest = fällig/überfällig; Frist in der Zukunft trotz Attest = erneutes Attest gefordert
  const kat = p => p.fall ? 'fall' : (frist(p) != null && (!p.attest || frist(p) >= heute)) ? 'frist' : (p.attest || statusOf(p) === 'Skabiesfrei (Attest)') ? 'attest' : p.behandlungen.length ? 'beh' : 'beo';
  const rows = KAT.map(([k, l]) => ({l, ps: kp.filter(p => kat(p) === k)}));
  const maxK = Math.max(1, ...rows.map(r => r.ps.length)), L3 = 270, W3 = 960, bw3 = W3 - L3 - 50, rh = 30, H3 = rows.length * rh + 26;
  let k3 = '<svg class="chart" viewBox="0 0 ' + W3 + ' ' + H3 + '" role="img" aria-label="Stand der engen Kontaktpersonen">';
  rows.forEach((r, i) => {
    const y = 6 + i * rh; let x = L3;
    k3 += svgT(L3 - 10, y + 15, r.l, 'class="lab" text-anchor="end"');
    const teile = BEREICHE.map(b => ({bereich: b, ids: r.ps.filter(p => p.bereich === b).map(pshort)})).filter(t => t.ids.length);
    teile.forEach((t, j) => {
      const w = t.ids.length / maxK * bw3, last = j === teile.length - 1, gap = j ? 2 : 0, rr = last ? Math.min(4, w) : 0;
      k3 += '<path fill="' + BCOL[t.bereich] + '" d="M' + (x + gap) + ',' + y + 'H' + (x + w - rr) + (rr ? 'q' + rr + ',0 ' + rr + ',' + rr : '') + 'V' + (y + 20 - rr) + (rr ? 'q0,' + rr + ' -' + rr + ',' + rr : '') + 'H' + (x + gap) + 'Z"><title>' +
        esc(r.l + '\n' + t.bereich + ': ' + t.ids.length + ' – ' + t.ids.join(', ')) + '</title></path>';
      x += w;
    });
    k3 += svgT(x + 6, y + 15, r.ps.length, 'class="val"');
  });
  k3 += '<line class="axl" x1="' + L3 + '" x2="' + L3 + '" y1="0" y2="' + (H3 - 20) + '"/></svg>';
  // --- Tabellenansicht ---
  const tabW = '<table><thead><tr><th>Woche</th>' + BEREICHE.map(b => '<th>' + esc(b) + '</th>').join('') + '<th>gesamt</th></tr></thead><tbody>' +
    proWoche.filter(w => w.n).map(w => '<tr><td>KW ' + kw(w.w0) + ' (ab ' + tm(w.w0) + ')</td>' + w.teile.map(t => '<td>' + (t.ids.length ? t.ids.length + ' <span class="muted">' + esc(t.ids.join(', ')) + '</span>' : '') + '</td>').join('') + '<td><b>' + w.n + '</b></td></tr>').join('') + '</tbody></table>';
  const tabK = '<table><thead><tr><th>Stand</th><th>Anzahl</th><th>Personen</th></tr></thead><tbody>' + rows.map(r => '<tr><td>' + esc(r.l) + '</td><td>' + r.ps.length + '</td><td class="muted">' + esc(r.ps.map(pshort).join(', ')) + '</td></tr>').join('') + '</tbody></table>';
  $('t-verlauf').innerHTML = '<h2>Verlauf des Ausbruchs</h2>' + legende() +
    '<div class="box chartbox"><h3>Epidemiekurve und Behandlungstage</h3><div class="svgscroll">' + s + '</div>' +
    '<p class="muted">Jeder Balken oben zeigt, wie viele Personen in dieser Woche neu erkrankt sind (Symptombeginn; fehlt er, zählt das Datum der ärztlichen Diagnose). Unten: an welchen Tagen wie viele Personen behandelt wurden – so ist zu sehen, ob nach einer Behandlungsrunde noch neue Fälle hinzukamen. Maus auf einen Balken zeigt die Kennungen.' +
    (ohne.length ? ' <b>Ohne Datum, nicht in der Kurve:</b> ' + esc(ohne.map(f => pshort(f.p)).join(', ')) + '.' : '') +
    (mitDatum.some(f => f.quelle !== 'Symptombeginn') ? ' <b>Nur Diagnosedatum oder unsicherer Symptombeginn:</b> ' + esc(mitDatum.filter(f => f.quelle !== 'Symptombeginn').map(f => pshort(f.p)).join(', ')) + '.' : '') + '</p></div>' +
    '<div class="box chartbox"><h3>Stand der engen Kontaktpersonen (' + kp.length + ')</h3><div class="svgscroll">' + k3 + '</div>' +
    '<p class="muted">Jede Kontaktperson steht in genau einer Zeile, in dieser Rangfolge: Fall/Verdacht vor fälligem Attest vor vorliegendem Attest vor Behandlung.</p></div>' +
    '<details class="box"><summary>Daten als Tabelle anzeigen</summary><h3>Neue Fälle je Woche</h3><div class="tscroll">' + tabW + '</div><h3>Kontaktpersonen</h3><div class="tscroll">' + tabK + '</div></details>';
}

/* ---------- 2 Personen ---------- */
function rPersonen() {
  const sel = (arr, cur, all) => '<option value="">' + all + '</option>' + opts(arr, cur);
  const q = filt.q.toLowerCase();
  const list = S.persons.filter(p => (!filt.rolle || p.rolle === filt.rolle) && (!filt.bereich || p.bereich === filt.bereich) && (!filt.status || statusOf(p) === filt.status) &&
    (!q || (pname(p) + ' ' + p.zimmer + ' ' + p.arzt + ' ' + p.bemerkung).toLowerCase().includes(q)));
  const rank = p => p.aktiv ? 0 : p.fall === 'bestätigt' ? 1 : p.fall === 'Verdacht' ? 2 : 3;
  list.sort((a, b) => rank(a) - rank(b) || a.bereich.localeCompare(b.bereich) || a.id.localeCompare(b.id));
  let h = '<h2>Personen – Fälle und Kontaktpersonen</h2><div class="bar">' +
    '<input type="search" id="fq" placeholder="Suche: Kennung, Zimmer, Arzt …" value="' + esc(filt.q) + '">' +
    '<select id="fr">' + sel(ROLLEN, filt.rolle, 'alle Rollen') + '</select><select id="fb">' + sel(BEREICHE, filt.bereich, 'alle Bereiche') + '</select>' +
    '<select id="fs">' + sel(STATI, filt.status, 'alle Status') + '</select>' +
    '<span class="muted">' + list.length + ' von ' + S.persons.length + ' Personen · antippen zum Öffnen</span>' +
    '<span style="margin-left:auto;display:flex;gap:8px;flex-wrap:wrap">' + (can('treat') ? '<button class="btn ghost" id="p-beh">Behandlung eintragen</button>' : '') +
    '<button class="btn cta edit-only" id="p-neu">+ Neue Person</button></span></div>';
  h += '<div class="tscroll"><table class="cards"><thead><tr><th>Person</th><th>Rolle</th><th>Bereich / Zi.</th><th>Status</th><th>Behandlungen</th><th>Attest</th><th>Hinweise</th></tr></thead><tbody>' +
    list.map(p => {
      const last = p.behandlungen.length ? de(p.behandlungen[p.behandlungen.length - 1].datum) : '–';
      const tags = (p.aktiv ? '<span class="tag warn">aktuell Symptome</span>' : '') + (p.kp && statusOf(p) !== 'Kontaktperson' ? '<span class="tag">auch Kontaktperson</span>' : '') +
        (gaOffen(p) ? '<span class="tag warn">noch ans GA melden</span>' : '') +
        (p.gaRueckfrage || []).filter(g => !/4 Wochen/.test(g)).map(g => '<span class="tag ga">GA: ' + esc(g.slice(0, 40)) + '</span>').join('');
      return '<tr class="click" data-id="' + esc(p.id) + '"><td data-label="Person" class="kopf"><b class="' + (klar(p.id) ? 'klarname' : '') + '">' + esc(pname(p)) + '</b></td><td data-label="Rolle">' + esc(p.rolle) + '</td><td data-label="Bereich">' + esc(p.bereich) + (p.zimmer ? ' / ' + esc(p.zimmer) : '') + '</td><td data-label="Status">' + amp(statusOf(p)) + '</td><td data-label="Behandlungen">' + p.behandlungen.length + '× · zuletzt ' + last + '</td><td data-label="Attest">' +
        (p.attest ? (p.attest === 'liegt vor' ? 'liegt vor' : de(p.attest)) : (p.attestFrist ? '<span class="muted">fällig ' + de(p.attestFrist) + '</span>' : '–')) + '</td><td data-label="Hinweise" class="' + (tags ? '' : 'leer') + '">' + tags + '</td></tr>';
    }).join('') + '</tbody></table></div>';
  $('t-personen').innerHTML = h;
  $('fq').oninput = e => { filt.q = e.target.value; rPersonen(); const f = $('fq'); f.focus(); f.setSelectionRange(f.value.length, f.value.length); };
  $('fr').onchange = e => { filt.rolle = e.target.value; rPersonen(); };
  $('fb').onchange = e => { filt.bereich = e.target.value; rPersonen(); };
  $('fs').onchange = e => { filt.status = e.target.value; rPersonen(); };
  $('p-neu').onclick = () => personDialog(null);
  if ($('p-beh')) $('p-beh').onclick = () => behandlungDialog(list.map(p => p.id).length === 1 ? [list[0].id] : []);
  document.querySelectorAll('#t-personen tr.click').forEach(tr => tr.onclick = () => personDialog(tr.dataset.id));
}
function klarFelder(id) {
  if (!MAP) return '';
  const k = (id && MAP[id]) || {name: '', vorname: '', geb: '', anschrift: ''};
  return '<label>Klarname (nur lokal)</label><div class="inl wrapm"><input id="k-name" placeholder="Nachname" value="' + esc(k.name) + '"><input id="k-vor" placeholder="Vorname" value="' + esc(k.vorname) + '"><input id="k-geb" placeholder="Geburtsdatum" value="' + esc(k.geb) + '" style="max-width:130px"></div>' +
    '<label>Anschrift (nur lokal)</label><input id="k-ans" placeholder="nur Mitarbeitende/Angehörige: Straße Nr, PLZ Ort" value="' + esc(k.anschrift || '') + '">';
}
function klarUebernehmen(id) {
  if (!MAP || !$('k-name')) return;
  const n = {name: $('k-name').value.trim(), vorname: $('k-vor').value.trim(), geb: $('k-geb').value.trim(), anschrift: $('k-ans').value.trim()};
  const alt = MAP[id] || {name: '', vorname: '', geb: '', anschrift: ''};
  if (['name', 'vorname', 'geb', 'anschrift'].some(f => (n[f] || '') !== (alt[f] || ''))) { if (n.name) MAP[id] = n; else delete MAP[id]; mapDirty = true; mapBanner(); }
}
function personDialog(id) {
  const neu = !id;
  const p = neu ? {id: '', rolle: 'Bewohner', bereich: BEREICHE[0] || '', zimmer: '', vorname: '', status: 'Verdacht', fall: 'Verdacht', aktiv: true, arzt: '', attest: '', nachmeldung: '',
    inFallliste: false, kp: false, bemerkung: '', symptome: '', letzterKontakt: '', behandlungen: [], gaRueckfrage: []} : byId(id);
  const W = can('write'), dis = W ? '' : ' disabled', st0 = statusOf(p);
  const iso = v => /^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : '';
  let beh = (p.behandlungen || []).slice();
  const behList = () => (beh.map((b, i) => '<li>' + de(b.datum) + ' – ' + esc(b.mittel || '') + (W ? ' <button class="btn sm ghost" data-del="' + i + '" title="Eintrag entfernen">×</button>' : '') + '</li>').join('') || '<li class="muted">keine dokumentiert</li>');
  const stWahl = STATI.map(s => '<label class="stopt"><input type="radio" name="e-st" value="' + esc(s) + '"' + (s === st0 ? ' checked' : '') + dis + '>' +
    '<span class="amp ' + AMP[s] + '">' + esc(s) + '</span><small>' + esc(STATUS_HILFE[s]) + '</small></label>').join('');
  // Symptombeginn: Datum; ältere Freitexte (z. B. „24.09.?“) bleiben als Text erhalten
  const symFeld = iso(p.symptome) || !p.symptome ? '<input type="date" id="e-sym" value="' + iso(p.symptome) + '"' + dis + '>' : '<input id="e-sym" value="' + esc(p.symptome) + '"' + dis + '>';
  openModal('<div class="hd"><span>' + (neu ? 'Neue Person' : esc(pname(p))) + '</span><button id="x" title="Schließen">×</button></div><div class="bd">' +
    (neu ? '<p class="muted">Die Kennung (B/M/A + Nummer) vergibt der Server. Keine Namen in Freitexte schreiben – nur Kennungen.</p>' :
      '<p class="muted">' + esc(p.rolle) + ' · ' + esc(p.bereich) + (p.zimmer ? ' · Zimmer ' + esc(p.zimmer) : '') + ' · zuletzt geändert ' + esc(deZeit(p._at)) + ' von ' + esc(p._by) + '</p>') +
    '<div class="form">' + klarFelder(p.id) +
    (neu ? '<label>Rolle</label><select id="e-rolle">' + opts(ROLLEN, p.rolle) + '</select>' : '') +
    '<label>Bereich / Zimmer</label><div class="inl"><select id="e-ber"' + dis + '>' + opts(BEREICHE, p.bereich) + '</select><input id="e-zi" value="' + esc(p.zimmer) + '" placeholder="Zimmer" style="max-width:120px"' + dis + '></div>' +
    '<label>Initialen</label><input id="e-ini" maxlength="8" value="' + esc(p.vorname) + '" placeholder="z. B. U.J."' + dis + '>' +
    '<label>Status</label><div class="stwahl">' + stWahl + '</div>' +
    '<label></label><label class="chk"><input type="checkbox" id="e-aktiv"' + (p.aktiv ? ' checked' : '') + dis + '> aktuell Symptome oder neuer Befund</label>' +
    '<label class="r-sym">Symptombeginn</label><div class="r-sym">' + symFeld + '</div>' +
    '<label class="r-att">Attest Skabiesfreiheit</label><div class="r-att"><input type="date" id="e-attest" value="' + iso(p.attest) + '"' + dis + '>' +
      (p.attest && !iso(p.attest) ? ' <span class="muted">bisher: ' + esc(p.attest) + '</span>' : '') + '</div>' +
    '<label>Behandlungen</label><div><ul id="e-beh" style="margin:4px 0 8px;padding-left:18px">' + behList() + '</ul>' +
    '<div class="inl edit-only wrapm"><input type="date" id="e-bd" style="max-width:170px" data-nodirty><input id="e-bm" list="e-bml" placeholder="Mittel, z. B. Permethrin 5 %" data-nodirty>' +
    '<datalist id="e-bml"><option>Permethrin 5 %</option><option>Ivermectin</option><option>Permethrin 5 % + Ivermectin</option></datalist><button class="btn sm" id="e-badd">Hinzufügen</button></div></div>' +
    '<label>Bemerkung</label><textarea id="e-bem"' + dis + ' placeholder="Keine Namen – nur Kennungen verwenden">' + esc(klarText(p.bemerkung)) + '</textarea>' +
    '</div>' +
    '<details class="mehr"' + (gaOffen(p) ? ' open' : '') + '><summary>Weitere Angaben (Meldung GA, Arzt, Kontakt)</summary><div class="form">' +
    '<label>Meldung ans GA</label><div><label class="chk"><input type="checkbox" id="e-ifl"' + (p.inFallliste ? ' checked' : '') + dis + '> ans Gesundheitsamt gemeldet (steht in der GA-Fallliste)</label>' +
    '<label class="chk"><input type="checkbox" id="e-kp"' + (p.kp ? ' checked' : '') + dis + '> steht auf der Liste der engen Kontaktpersonen</label></div>' +
    (p.nachmeldung ? '<label>Hinweis Meldung</label><input id="e-nm" value="' + esc(p.nachmeldung) + '" placeholder="leer = nichts offen"' + dis + '>' : '') +
    '<label>Arzt / Praxis</label><input id="e-arzt" value="' + esc(p.arzt) + '"' + dis + '>' +
    '<label>Kontaktperson von</label><input id="e-kpv" value="' + esc(p.kpVon || '') + '" placeholder="Kennung(en) des Falls, z. B. B04"' + dis + '>' +
    '<label>letzter Kontakt</label><input id="e-lk" value="' + esc(p.letzterKontakt || '') + '" placeholder="nur bei Kontaktpersonen, z. B. 01.12.2026"' + dis + '>' +
    (!neu && (p.gaRueckfrage || []).length ? '<label>GA-Rückfragen</label><div>' + p.gaRueckfrage.map(g => '<span class="tag ga">' + esc(g) + '</span>').join(' ') + '</div>' : '') +
    '</div></details>' +
    '</div><div class="ft">' + (!neu && can('restore') ? '<button class="btn ghost" id="e-hist" style="margin-right:auto">Verlauf</button>' : '') + unsavedHint +
    '<button class="btn ghost" id="e-cancel">' + (W || MAP ? 'Abbrechen' : 'Schließen') + '</button>' + (W || MAP ? '<button class="btn cta" id="e-save">Speichern</button>' : '') + '</div>');
  const st = () => (document.querySelector('[name=e-st]:checked') || {}).value || st0;
  const zeigen = () => {
    const s = st();
    document.querySelectorAll('.r-sym').forEach(x => x.hidden = !(s === 'Verdacht' || s === 'Fall bestätigt' || (p.symptome && s !== 'Kontaktperson')));
    document.querySelectorAll('.r-att').forEach(x => x.hidden = !(s === 'Skabiesfrei (Attest)' || p.attest));
  };
  zeigen();
  document.querySelectorAll('[name=e-st]').forEach(r => r.addEventListener('change', () => { if (st() === 'Kontaktperson' && $('e-kp')) $('e-kp').checked = true; zeigen(); }));
  $('x').onclick = closeModal; $('e-cancel').onclick = closeModal;
  if ($('e-hist')) $('e-hist').onclick = () => { if (dirty && !twice('hist', 'Ungespeicherte Änderungen gehen verloren – erneut klicken')) return; dirty = false; verlauf('person', p.id); };
  // Bemerkung mit Klarnamen anzeigen ist bequem, darf aber nicht so zurückgespeichert werden
  if (MAP && W) { $('e-bem').value = p.bemerkung || ''; }
  const bindDel = () => document.querySelectorAll('#e-beh [data-del]').forEach(b => b.onclick = () => { beh.splice(+b.dataset.del, 1); $('e-beh').innerHTML = behList(); bindDel(); markDirty(); });
  bindDel();
  if ($('e-badd')) $('e-badd').onclick = () => {
    const d = $('e-bd').value, m = $('e-bm').value.trim();
    if (!d) { toast('Bitte Datum wählen'); return; }
    beh.push({datum: d, mittel: m}); beh.sort((a, b) => a.datum < b.datum ? -1 : 1);
    $('e-beh').innerHTML = behList(); bindDel(); $('e-bd').value = ''; markDirty();
    toast('Behandlung vorgemerkt – mit „Speichern“ übernehmen');
  };
  if (!$('e-save')) return;
  $('e-save').onclick = async () => {
    if (!W) { klarUebernehmen(p.id); closeModal(true); render(); return; }
    if ($('e-bd') && $('e-bd').value && !beh.some(b => b.datum === $('e-bd').value) && !twice('beh', 'Datum einer Behandlung steht im Feld, wurde aber nicht mit „Hinzufügen“ übernommen. Erneut klicken = ohne diese Behandlung speichern')) return;
    const s = st();
    const fall = s === 'Fall bestätigt' ? 'bestätigt' : s === 'Verdacht' ? 'Verdacht' : s === 'Skabiesfrei (Attest)' ? (p.fall || '') : '';
    const attFeld = $('e-attest').value;
    const attest = attFeld || (s === 'Skabiesfrei (Attest)' ? (p.attest || 'liegt vor') : (iso(p.attest) ? '' : p.attest || ''));
    const ifl = $('e-ifl').checked;
    const data = Object.assign({}, p, {
      bereich: $('e-ber').value, zimmer: $('e-zi').value.trim(), vorname: $('e-ini').value.trim(), status: s, fall, attest,
      aktiv: $('e-aktiv').checked, arzt: $('e-arzt').value.trim(), symptome: $('e-sym').value.trim(), letzterKontakt: $('e-lk').value.trim(), kpVon: $('e-kpv').value.trim().toUpperCase(),
      nachmeldung: ifl ? '' : ($('e-nm') ? $('e-nm').value.trim() : ''), inFallliste: ifl, kp: $('e-kp').checked || s === 'Kontaktperson',
      bemerkung: $('e-bem').value.trim(), behandlungen: beh});
    if (neu) data.rolle = $('e-rolle').value;
    if (MAP && /\b(Frau|Herr)\s+[A-ZÄÖÜ][a-zäöüß]+/.test(data.bemerkung) && !twice('bem', 'Die Bemerkung enthält vermutlich einen Namen. Bitte Kennung verwenden – oder erneut klicken, um trotzdem zu speichern')) return;
    $('e-save').disabled = true;
    const r = await write('save', {typ: 'person', id: neu ? '' : p.id, version: neu ? null : p._v, data}, neu ? 'Person angelegt' : 'Gespeichert – Tagebucheintrag erstellt');
    if (r) { klarUebernehmen(r.id); closeModal(true); if (r.unveraendert) toast('Keine Änderung'); }
    else if ($('e-save')) $('e-save').disabled = false;
  };
}

/* ---------- Verlauf und Wiederherstellung ---------- */
async function verlauf(typ, id) {
  let r;
  try { r = await api('history&typ=' + encodeURIComponent(typ) + '&id=' + encodeURIComponent(id)); } catch (e) { toast(e.message); return; }
  const sum = d => typ === 'person' ? [d.status, d.fall && 'Fall: ' + d.fall, d.aktiv ? 'auffällig' : '', (d.behandlungen || []).length + ' Behandlungen', d.attest && 'Attest ' + de(d.attest)].filter(Boolean).join(' · ')
    : typ === 'massnahme' ? [d.status, d.wer, d.frist && 'Frist ' + de(d.frist)].filter(Boolean).join(' · ') : [de(d.datum), d.text].join(' · ');
  openModal('<div class="hd"><span>Verlauf ' + esc(id) + '</span><button id="x">×</button></div><div class="bd"><p class="muted">Jede gespeicherte Fassung bleibt erhalten. „Wiederherstellen“ legt den alten Stand als neue Version an – nichts wird gelöscht.</p>' +
    '<div class="tscroll"><table class="ver"><thead><tr><th>Version</th><th>Zeit</th><th>Wer</th><th>Art</th><th>Stand</th><th></th></tr></thead><tbody>' +
    r.versionen.map((v, i) => '<tr><td>' + v.version + '</td><td>' + deZeit(v.changed_at) + '</td><td>' + esc(v.changed_by) + '</td><td>' + esc(v.action) + '</td><td>' + esc(sum(v.data)) + '</td><td>' +
      (i === 0 ? '<span class="muted">aktuell</span>' : '<button class="btn sm ghost" data-h="' + v.hid + '">Wiederherstellen</button>') + '</td></tr>').join('') +
    '</tbody></table></div></div><div class="ft"><button class="btn ghost" id="v-c">Schließen</button></div>');
  $('x').onclick = closeModal; $('v-c').onclick = closeModal;
  document.querySelectorAll('[data-h]').forEach(b => b.onclick = async () => {
    if (!twice('h' + b.dataset.h, 'Zum Wiederherstellen innerhalb von 4 Sekunden erneut klicken')) return;
    const ok = await write('restore', {hid: +b.dataset.h}, 'Stand wiederhergestellt – im Tagebuch vermerkt');
    if (ok) closeModal();
  });
}

/* ---------- 3 Maßnahmen ---------- */
function rMass() {
  const t = today(), W = can('write');
  let h = '<h2>Maßnahmen – wer macht was bis wann</h2><div class="bar edit-only"><button class="btn cta" id="m-neu">+ Neue Maßnahme</button>' +
    '<span class="muted">Status per Auswahl ändern, Zeile anklicken zum Bearbeiten – jede Änderung landet im Tagebuch.</span></div>';
  const erl = $('m-erl') ? $('m-erl').checked : false;
  if (W) h = h.replace('</div>', '<label class="chk"><input type="checkbox" id="m-erl"' + (erl ? ' checked' : '') + '> Erledigte anzeigen</label></div>');
  else h +='<div class="bar"><label class="chk"><input type="checkbox" id="m-erl"' + (erl ? ' checked' : '') + '> Erledigte anzeigen</label></div>';
  const ML = S.massnahmen.filter(m => erl || m.status !== 'erledigt');
  h += '<div class="tscroll"><table class="cards"><thead><tr><th>Nr</th><th>Priorität</th><th>Maßnahme</th><th>Verantwortlich</th><th>Frist</th><th>Status</th></tr></thead><tbody>' +
    ML.map(m => {
      const over = m.frist && m.frist < t && m.status !== 'erledigt';
      return '<tr class="' + (W ? 'click ' : '') + (m.status === 'erledigt' ? 'done' : '') + (over ? ' overdue' : '') + '" data-m="' + m.id + '"><td data-label="Nr" class="desk-td">' + m.id + '</td><td data-label="Priorität"><span class="amp ' + PRIO[m.prio] + '">' + m.prio + '</span></td><td data-label="Maßnahme" class="kopf">' + esc(klarText(m.text)) + (m.notiz ? '<div class="muted">' + esc(m.notiz) + '</div>' : '') + '</td><td data-label="Wer">' + esc(m.wer) + '</td><td data-label="Frist">' +
        (m.frist ? de(m.frist) : esc(m.fristText || '–')) + (over ? ' <span class="tag warn">überfällig</span>' : '') + '</td><td data-label="Status">' +
        (!W ? esc(m.status) : '<select data-s="' + m.id + '">' + opts(['offen', 'in Arbeit', 'erledigt'], m.status) + '</select>') + '</td></tr>';
    }).join('') + '</tbody></table></div>';
  $('t-massnahmen').innerHTML = h;
  document.querySelectorAll('#t-massnahmen select[data-s]').forEach(s => {
    s.onclick = e => e.stopPropagation();
    s.onchange = () => { const m = S.massnahmen.find(x => x.id === s.dataset.s); write('save', {typ: 'massnahme', id: m.id, version: m._v, data: Object.assign({}, m, {status: s.value})}, 'Status gespeichert'); };
  });
  if (W) document.querySelectorAll('#t-massnahmen tr.click').forEach(tr => tr.onclick = () => massDialog(S.massnahmen.find(x => x.id === tr.dataset.m)));
  const nb = $('m-neu'); if (nb) nb.onclick = () => massDialog(null);
  $('m-erl').onchange = rMass;
}
function massDialog(m) {
  const neu = !m; m = m || {text: '', wer: '', frist: '', fristText: '', prio: 'Gelb', status: 'offen', notiz: ''};
  openModal('<div class="hd"><span>' + (neu ? 'Neue Maßnahme' : 'Maßnahme ' + m.id) + '</span><button id="x">×</button></div><div class="bd"><div class="form">' +
    '<label>Maßnahme</label><textarea id="n-text">' + esc(m.text) + '</textarea><label>Verantwortlich</label><input id="n-wer" value="' + esc(m.wer) + '">' +
    '<label>Frist</label><div class="inl"><input type="date" id="n-frist" value="' + esc(m.frist) + '" style="max-width:170px"><input id="n-ft" placeholder="oder Text, z. B. laufend" value="' + esc(m.fristText) + '"></div>' +
    '<label>Priorität</label><select id="n-prio">' + opts(['Rot', 'Gelb', 'Grün'], m.prio) + '</select>' +
    '<label>Status</label><select id="n-st">' + opts(['offen', 'in Arbeit', 'erledigt'], m.status) + '</select>' +
    '<label>Notiz</label><input id="n-notiz" value="' + esc(m.notiz) + '"></div></div><div class="ft">' +
    (!neu && can('restore') ? '<button class="btn ghost" id="n-h" style="margin-right:auto">Verlauf</button>' : '') + unsavedHint +
    '<button class="btn ghost" id="n-c">Abbrechen</button><button class="btn cta" id="n-s">' + (neu ? 'Anlegen' : 'Speichern') + '</button></div>');
  $('x').onclick = closeModal; $('n-c').onclick = closeModal;
  if ($('n-h')) $('n-h').onclick = () => { if (dirty && !twice('hist', 'Ungespeicherte Änderungen gehen verloren – erneut klicken')) return; dirty = false; verlauf('massnahme', m.id); };
  $('n-s').onclick = async () => {
    const data = Object.assign({}, m, {text: $('n-text').value.trim(), wer: $('n-wer').value.trim(), frist: $('n-frist').value, fristText: $('n-ft').value.trim(), prio: $('n-prio').value, status: $('n-st').value, notiz: $('n-notiz').value.trim()});
    if (!data.text) { toast('Bitte Maßnahme eintragen'); return; }
    const r = await write('save', {typ: 'massnahme', id: neu ? '' : m.id, version: neu ? null : m._v, data}, neu ? 'Maßnahme angelegt' : 'Gespeichert');
    if (r) closeModal(true);
  };
}

/* ---------- 4 Termine ---------- */
function rTermine() {
  const t = today();
  const items = S.termine.map(x => {
    const p = x.personId ? byId(x.personId) : null;
    const over = x.typ.startsWith('Frist') && x.datum < t && p && statusOf(p) !== 'Skabiesfrei (Attest)' && !p.attest;
    return {d: x.datum, z: x.zeit || '', typ: x.typ, text: x.text, wer: p ? pname(p) : '', over, past: x.datum < t && !over};
  }).concat(S.persons.flatMap(p => p.behandlungen.map(b => ({d: b.datum, z: '', typ: 'Behandlung', text: 'Behandlung ' + (b.mittel || ''), wer: pname(p), over: false, past: b.datum < t}))))
    .concat(S.massnahmen.filter(m => m.frist).map(m => ({d: m.frist, z: '', typ: 'Maßnahme ' + m.id, text: klarText(m.text), wer: m.wer, over: m.frist < t && m.status !== 'erledigt', past: m.status === 'erledigt'})));
  items.sort((a, b) => (a.d + a.z) < (b.d + b.z) ? -1 : 1);
  const showPast = $('tp') ? $('tp').checked : false;
  const vis = items.filter(i => showPast || !i.past || i.over);
  let h = '<h2>Termine & Fristen</h2><div class="bar"><label class="chk"><input type="checkbox" id="tp"' + (showPast ? ' checked' : '') + '> Vergangenes anzeigen</label>' +
    '<span class="muted">' + items.filter(i => i.over).length + ' überfällige Fristen</span>' +
    '<span class="edit-only" style="margin-left:auto;display:flex;gap:6px;flex-wrap:wrap"><input type="date" id="tn-d"><input type="time" id="tn-z"><input id="tn-t" placeholder="Neuer Termin, z. B. synchroner Behandlungstag" style="min-width:260px"><button class="btn sm" id="tn-add">Hinzufügen</button></span></div>';
  h += '<div class="tscroll"><table class="cards"><thead><tr><th>Datum</th><th>Art</th><th>Was</th><th>Person / verantwortlich</th></tr></thead><tbody>' +
    vis.map(i => '<tr class="' + (i.over ? 'overdue' : '') + (i.past && !i.over ? ' done' : '') + '"><td data-label="Datum" class="kopf"><b>' + de(i.d) + '</b>' + (i.z ? ' ' + i.z : '') + '</td><td data-label="Art">' + esc(i.typ) + (i.over ? ' <span class="tag warn">überfällig</span>' : '') + '</td><td data-label="Was">' + esc(i.text) + '</td><td data-label="Wer">' + esc(i.wer) + '</td></tr>').join('') +
    '</tbody></table></div>';
  $('t-termine').innerHTML = h;
  $('tp').onchange = rTermine;
  const a = $('tn-add'); if (a) a.onclick = async () => {
    const d = $('tn-d').value, txt = $('tn-t').value.trim(); if (!d || !txt) { toast('Datum und Text angeben'); return; }
    await write('save', {typ: 'termin', id: '', version: null, data: {datum: d, zeit: $('tn-z').value, typ: 'Termin', text: txt, personId: ''}}, 'Termin angelegt');
  };
}

/* ---------- 5 Tagebuch ---------- */
function rTagebuch() {
  const q = tbFilt.q.toLowerCase();
  const list = S.journal.filter(e => (!tbFilt.wichtig || +e.wichtig) && (!q || (klarText(e.text) + ' ' + e.wer + ' ' + e.quelle).toLowerCase().includes(q)));
  let h = '<h2>Tagebuch – wer hat wann was gemeldet</h2>' +
    (can('journal') ? '<div class="bar"><input id="tb-t" style="flex:1;min-width:280px" placeholder="Neuer Eintrag, z. B. Visite Wohnbereich: keine neuen Befunde (Kennungen statt Namen)">' +
      '<input id="tb-q" placeholder="Quelle (Telefon, Visite, Mail …)" style="max-width:220px"><label class="chk"><input type="checkbox" id="tb-w"> wichtig</label><button class="btn cta" id="tb-add">Eintragen</button></div>' : '') +
    '<div class="bar"><input type="search" id="tb-s" placeholder="Tagebuch durchsuchen" value="' + esc(tbFilt.q) + '"><label class="chk"><input type="checkbox" id="tb-fw"' + (tbFilt.wichtig ? ' checked' : '') + '> nur wichtige</label>' +
    '<span class="muted">' + list.length + ' Einträge · Änderungen an Personen, Maßnahmen und Terminen werden automatisch eingetragen</span></div>' +
    '<div class="tl">' + list.map(e => '<div class="e' + (+e.wichtig ? ' r' : '') + '"><span class="when">' + deZeit(e.zeit) + '</span>' +
      (e.wer ? '<span class="tag">' + esc(e.wer) + '</span>' : '') + (e.quelle ? '<span class="tag" style="background:var(--grau-f);color:var(--hs-muted)">' + esc(e.quelle) + '</span>' : '') + '<div>' + esc(klarText(e.text)) + '</div></div>').join('') + '</div>';
  $('t-tagebuch').innerHTML = h;
  $('tb-s').oninput = e => { tbFilt.q = e.target.value; rTagebuch(); const f = $('tb-s'); f.focus(); f.setSelectionRange(f.value.length, f.value.length); };
  $('tb-fw').onchange = e => { tbFilt.wichtig = e.target.checked; rTagebuch(); };
  const a = $('tb-add'); if (a) a.onclick = async () => {
    const t = $('tb-t').value.trim(); if (!t) return;
    if (MAP && Object.values(MAP).some(k => k.name.length > 3 && t.includes(k.name)) && !twice('tb', 'Der Eintrag enthält einen Klarnamen. Bitte Kennung verwenden – oder erneut klicken, um trotzdem zu speichern')) return;
    a.disabled = true;
    await write('journal', {text: t, quelle: $('tb-q').value.trim(), wichtig: $('tb-w').checked}, 'Eingetragen');
  };
}

/* ---------- 6 GA-Export und Klarnamen ---------- */
function csvCell(v) { v = String(v ?? ''); return /[;"\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
function download(name, text, type) {
  const blob = new Blob([text], {type: type || 'text/csv;charset=utf-8'});
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
function behCol(p, idx, mittel) { const b = p.behandlungen.filter(x => (x.mittel || '').includes(mittel)); return b[idx] ? de(b[idx].datum) : ''; }
function nameCols(p) { const k = klar(p.id); return k ? [k.name, k.vorname, k.geb] : [p.id, p.vorname, '']; }
const exName = art => stamp() + '_' + E.vorgangKurz + '_' + art + (MAP ? '' : '_pseudonymisiert') + '.csv';
function exportFall() {
  const head = ['#', 'Name', 'Vorname', 'Geschlecht m / w / d', 'Geburtsdatum', 'Zuordnung Bewohner, Mitarbeiter, andere', 'Private Anschrift bei Mitarbeitenden / Angehörigen', 'Wohnbereich', 'Zimmer', 'Symptombeginn Datum', 'Ärztliche Skabiesdiagnose Datum', 'Skabiesform', 'Erste Behandlung Permethrin Datum', 'Erste Behandlung Ivermectin Datum', 'Zweite Behandlung Permethrin Datum', 'Zweite Behandlung Ivermectin Datum', 'Sonstige Behandlung Medikament', 'Sonstige Behandlung Datum', 'Ärztliche Untersuchung auf Skabiesfreiheit Datum', 'Bemerkungen'];
  // Fälle und Verdachtsfälle; wer schon gemeldet ist, bleibt in der Liste (auch bei „Verdacht ausgeschlossen“)
  const rows = S.persons.filter(p => p.fall || p.inFallliste).sort((a, b) => (a.inFallliste === b.inFallliste ? 0 : a.inFallliste ? -1 : 1));
  const lines = [head].concat(rows.map((p, i) => { const n = nameCols(p); return [i + 1, n[0], n[1], p.geschlecht, n[2], p.rolle, '(im Cockpit nicht geführt)', p.bereich, p.zimmer,
    /^\d{4}-/.test(p.symptome) ? de(p.symptome) : p.symptome, p.fall === 'bestätigt' ? (p.diagnose || 'bestätigt') : !p.fall ? 'Verdacht ausgeschlossen' : ('Verdacht ' + (p.diagnose && p.diagnose !== 'Verdacht' ? p.diagnose : '')).trim(), p.form || 'gewöhnlich',
    behCol(p, 0, 'Permethrin'), behCol(p, 0, 'Ivermectin'), behCol(p, 1, 'Permethrin'), behCol(p, 1, 'Ivermectin'), '', '',
    p.attest ? (p.attest === 'liegt vor' ? 'liegt vor' : de(p.attest)) : '', (gaOffen(p) ? 'NEU – NOCH NICHT GEMELDET' + (p.nachmeldung ? ': ' + p.nachmeldung : '') + ' | ' : '') + 'Status: ' + statusOf(p) + (p.aktiv ? ' (aktuell Symptome)' : '')]; }));
  download(exName('Fallliste'), '﻿' + lines.map(r => r.map(csvCell).join(';')).join('\r\n'));
  api('export_log', {art: 'Fallliste' + (MAP ? '' : ' (pseudonymisiert)'), anzahl: rows.length}).then(loadState).catch(() => {});
}
function exportKP() {
  const head = ['#', 'Name', 'Vorname', 'Geschlecht m / w / d', 'Geburtsdatum', 'Zuordnung (Bewohner, Mitarbeiter, andere)', 'Private Anschrift oder Telefonnummer bei Mitarbeitenden / Angehörigen', 'Wohnbereich', 'Zimmer', 'letzter Kontakt (Datum)', 'Maßnahme Therapie / Schutzkleidung / Beobachtung', 'Therapie Datum', 'Therapie verwendetes Antiskabiosum', 'Ärztliche Untersuchung auf Skabiesfreiheit Datum', 'Bemerkungen'];
  const rows = S.persons.filter(p => p.kp).sort((a, b) => (a.kpNr || 999) - (b.kpNr || 999));
  const lines = [head].concat(rows.map((p, i) => { const n = nameCols(p); return [i + 1, n[0], n[1], p.geschlecht, n[2], p.rolle, '(im Cockpit nicht geführt)', p.bereich, p.zimmer, p.letzterKontakt,
    p.massnahmeKP || (p.behandlungen.length ? 'Therapie' : 'Schutzkleidung'), p.behandlungen.map(b => de(b.datum)).join(', '), [...new Set(p.behandlungen.map(b => b.mittel).filter(Boolean))].join('; '),
    p.attest ? (p.attest === 'liegt vor' ? 'liegt vor' : de(p.attest)) : '', 'Status: ' + statusOf(p)]; }));
  download(exName('Kontaktpersonen'), '﻿' + lines.map(r => r.map(csvCell).join(';')).join('\r\n'));
  api('export_log', {art: 'Kontaktpersonen' + (MAP ? '' : ' (pseudonymisiert)'), anzahl: rows.length}).then(loadState).catch(() => {});
}
function exportAbgleich() {   // vollständiger Datenstand für das lokale Abgleich-Werkzeug (GA-Excel-Listen fortschreiben)
  if (!MAP) { toast('Bitte zuerst die Zuordnungsdatei laden – der Abgleich mit den GA-Listen braucht die Namen.', 6000); return; }
  const F = ['id', 'rolle', 'geschlecht', 'bereichRoh', 'bereich', 'zimmer', 'symptome', 'diagnose', 'form', 'fall', 'status', 'aktiv', 'kp', 'inFallliste',
    'letzterKontakt', 'massnahmeKP', 'kpTherapie', 'kpMittel', 'kpUnt', 'attest', 'attestFrist', 'arzt', 'bemerkung', 'behandlungen'];
  const persons = S.persons.map(p => { const o = {}; F.forEach(k => o[k] = p[k] ?? ''); const k = klar(p.id) || {}; o.name = k.name || ''; o.vorname = k.vorname || ''; o.geb = k.geb || ''; return o; });
  download(stamp() + '_' + E.vorgangKurz + '_Cockpit-Abgleich.json', JSON.stringify({art: 'Cockpit-Abgleich', stand: stamp(), version: S.version, persons}, null, 1), 'application/json');
  api('export_log', {art: 'Abgleich-Datei (mit Klarnamen, lokal)', anzahl: persons.length}).then(loadState).catch(() => {});
}
/* ---------- GA-Liste als Excel: die Vorlage des Gesundheitsamts wird im Browser befüllt (Namen verlassen den Rechner nicht) ---------- */
const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b) { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC_T[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
async function unzip(buf) {
  const v = new DataView(buf), u8 = new Uint8Array(buf), dec = new TextDecoder();
  let e = buf.byteLength - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('Die Vorlage ist keine gültige Excel-Datei.');
  const n = v.getUint16(e + 10, true), out = []; let p = v.getUint32(e + 16, true);
  for (let i = 0; i < n; i++) {
    const meth = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), off = v.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nl)), start = off + 30 + v.getUint16(off + 26, true) + v.getUint16(off + 28, true);
    let data = u8.slice(start, start + csize);
    if (meth === 8) data = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    else if (meth !== 0) throw new Error('Unbekanntes Format der Vorlage.');
    out.push({name, data}); p += 46 + nl + xl + cl;
  }
  return out;
}
function zipBlob(files) {   // ohne Kompression – Excel liest das problemlos
  const enc = new TextEncoder(), lok = [], zen = []; let off = 0;
  files.forEach(f => {
    const nm = enc.encode(f.name), crc = crc32(f.data), h = new DataView(new ArrayBuffer(30)), c = new DataView(new ArrayBuffer(46));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint32(14, crc, true); h.setUint32(18, f.data.length, true); h.setUint32(22, f.data.length, true); h.setUint16(26, nm.length, true);
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint32(16, crc, true); c.setUint32(20, f.data.length, true); c.setUint32(24, f.data.length, true); c.setUint16(28, nm.length, true); c.setUint32(42, off, true);
    lok.push(new Uint8Array(h.buffer), nm, f.data); zen.push(new Uint8Array(c.buffer), nm);
    off += 30 + nm.length + f.data.length;
  });
  const zl = zen.reduce((s, x) => s + x.length, 0), e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, zl, true); e.setUint32(16, off, true);
  return new Blob(lok.concat(zen, [new Uint8Array(e.buffer)]), {type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}
const spalte = i => String.fromCharCode(65 + i);
function zelle(ref, s, v) {
  const st = s ? ' s="' + s + '"' : '';
  if (v === '' || v == null) return '<c r="' + ref + '"' + st + '/>';
  if (typeof v === 'number') return '<c r="' + ref + '"' + st + '><v>' + v + '</v></c>';
  return '<c r="' + ref + '"' + st + ' t="inlineStr"><is><t xml:space="preserve">' + esc(v) + '</t></is></c>';
}
function setzeZelle(xml, ref, v) { return xml.replace(new RegExp('<c r="' + ref + '"(?: s="(\\d+)")?(?: t="\\w+")?(?:\\/>|>[\\s\\S]*?<\\/c>)'), (m, s) => zelle(ref, s, v)); }
function blattFuellen(xml, kopf, zeilen) {
  // Formate je Spalte aus Zeile 11 der Vorlage übernehmen (Zeile 10 ist dort rot hervorgehoben)
  const stil = r => { const m = new RegExp('<row r="' + r + '"[^>]*>([\\s\\S]*?)</row>').exec(xml), o = {}; if (m) m[1].replace(/<c r="([A-Z]+)\d+"(?: s="(\d+)")?/g, (x, c, s) => { o[c] = s || ''; return x; }); return o; };
  const s10 = stil(10), s11 = stil(11);
  const neu = zeilen.map((z, i) => { const r = 10 + i, st = Object.keys(s11).length ? s11 : s10; return '<row r="' + r + '">' + z.map((v, j) => zelle(spalte(j) + r, st[spalte(j)], v)).join('') + '</row>'; }).join('');
  xml = xml.replace(/<sheetData>([\s\S]*?)<\/sheetData>/, (all, inner) =>
    '<sheetData>' + inner.replace(/<row r="(\d+)"[^>]*?(?:\/>|>[\s\S]*?<\/row>)/g, (row, r) => +r >= 10 ? '' : row) + neu + '</sheetData>');
  kopf.forEach(([ref, v]) => { xml = setzeZelle(xml, ref, v); });
  return xml.replace(/<dimension ref="[^"]*"\/>/, '<dimension ref="A1:N' + Math.max(10, 9 + zeilen.length) + '"/>');
}
async function gaListeExcel() {
  if (!MAP && !twice('gaxl', 'Ohne Zuordnungsdatei stehen nur Kennungen in der Liste (für das GA vorher die Zuordnungsdatei laden). Erneut klicken = trotzdem erstellen')) return;
  const P = S.persons, iso = v => /^\d{4}-\d{2}-\d{2}$/.test(v || '');
  const rang = p => p.fall === 'bestätigt' ? 0 : p.fall === 'Verdacht' ? 1 : p.inFallliste ? 2 : 3;
  const sort = a => a.slice().sort((x, y) => rang(x) - rang(y) || x.bereich.localeCompare(y.bereich) || x.id.localeCompare(y.id));
  const symB = p => iso(p.symptome) ? de(p.symptome) : (p.symptome || '');
  const sym = p => ({'Fall bestätigt': 'Fall (bestätigt)', 'Skabiesfrei (Attest)': 'skabiesfrei'})[statusOf(p)] || statusOf(p);
  const b = (p, i) => p.behandlungen[i] || {};
  const kpv = t => String(t || '').replace(/\b([BMA]\d{2,3})\b/g, c => MAP && MAP[c] ? MAP[c].name + ', ' + MAP[c].vorname : c);   // fürs GA: „Name, Vorname“
  const bem = p => [p.aktiv ? 'aktuell Symptome' : '', p.rolle === 'Angehörige' ? 'Angehörige/r' : '', p.attest ? 'Attest Skabiesfreiheit ' + (iso(p.attest) ? de(p.attest) : p.attest) : '',
    p.letzterKontakt ? 'letzter Kontakt ' + p.letzterKontakt : '', klarText(p.bemerkung || '')].filter(Boolean).join(' | ');
  const bew = sort(P.filter(p => p.rolle !== 'Mitarbeitende')).map((p, i) => { const n = nameCols(p);
    return [i + 1, n[0], n[1], n[2], p.bereich + (p.zimmer ? ' / ' + p.zimmer : ''), symB(p), sym(p), de(b(p, 0).datum), b(p, 0).mittel || '', de(b(p, 1).datum), b(p, 1).mittel || '', p.arzt || '', kpv(p.kpVon), bem(p)]; });
  const pers = sort(P.filter(p => p.rolle === 'Mitarbeitende')).map((p, i) => { const n = nameCols(p), k = klar(p.id) || {}, beh = x => x.datum ? de(x.datum) + (x.mittel ? ' (' + x.mittel + ')' : '') : '';
    return [i + 1, n[0], n[1], n[2], k.anschrift || '', '', '', '', p.bereich, symB(p), sym(p), beh(b(p, 0)), beh(b(p, 1)), [p.kpVon ? 'Kontaktperson von ' + kpv(p.kpVon) : '', bem(p)].filter(Boolean).join(' | ')]; });
  const beginn = P.filter(p => p.fall || p.inFallliste).map(p => p.symptome).filter(iso).sort()[0];
  const kopf = [['B2', 'Ausbruchsliste: ' + E.einrichtung], ['C3', beginn ? de(beginn) : ''], ['C4', E.meldungGA ? de(E.meldungGA) : '']];
  try {
    const r = await fetch('assets/ga-vorlage.xlsx', {credentials: 'same-origin', cache: 'no-store'});
    if (!r.ok) throw new Error('Vorlage nicht gefunden.');
    const files = await unzip(await r.arrayBuffer()), te = new TextEncoder(), td = new TextDecoder();
    files.forEach(f => {
      if (f.name === 'xl/worksheets/sheet1.xml') f.data = te.encode(blattFuellen(td.decode(f.data), kopf, bew));
      if (f.name === 'xl/worksheets/sheet2.xml') f.data = te.encode(blattFuellen(td.decode(f.data), kopf, pers));
    });
    const a = document.createElement('a'); a.href = URL.createObjectURL(zipBlob(files));
    a.download = stamp() + '_' + E.vorgangKurz + '_GA-Ausbruchsliste' + (MAP ? '' : '_pseudonymisiert') + '.xlsx'; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    api('export_log', {art: 'GA-Ausbruchsliste Excel' + (MAP ? '' : ' (pseudonymisiert)'), anzahl: bew.length + pers.length}).then(loadState).catch(() => {});
  } catch (e) { toast('Excel-Liste konnte nicht erstellt werden: ' + e.message, 6000); }
}
/* ---------- Bericht für die Geschäftsleitung (eine A4-Seite, ohne Namen und Kennungen) ---------- */
const BERICHT = 'Bericht für die Geschäftsleitung Nr. ';
const anonym = t => String(t || '')
  .replace(/\b[BMA]\d{2,3}\b(?:\s*\([^)]*\))?(?:\s*(?:,|\/|und)\s*\b[BMA]\d{2,3}\b(?:\s*\([^)]*\))?)*/g, m => (m.match(/\b[BMA]\d{2,3}\b/g).length > 1 ? 'mehrere Personen' : 'eine Person'))
  .replace(/\b[A-ZÄÖÜ]\.[A-ZÄÖÜ]\.\s*/g, '').replace(/\s*\(E\d{2,3}\)/g, '').replace(/\s{2,}/g, ' ').trim();
function berichtDaten() {
  const P = S.persons, J = S.journal, jetzt = new Date();
  const frueher = J.filter(e => String(e.text).indexOf(BERICHT) === 0);
  const nr = frueher.length + 1;
  const seit = frueher.length ? frueher[0].zeit : (() => { const d = new Date(jetzt - 7 * DAY); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' 00:00:00'; })();
  const neu = J.filter(e => e.zeit > seit);
  const zaehle = re => neu.reduce((n, e) => n + (String(e.text).match(re) || []).length, 0);
  const fallWechsel = {};
  neu.forEach(e => { const m = /Fallstatus: „([^“]*)“ → „([^“]*)“/.exec(e.text); if (m) { const k = (m[1] === '–' ? 'kein Fall' : m[1]) + ' → ' + (m[2] === '–' ? 'kein Fall' : m[2]); fallWechsel[k] = (fallWechsel[k] || 0) + 1; } });
  const seitTag = datum(seit.slice(0, 10));
  const neueFaelle = P.filter(p => (p.fall === 'bestätigt' || p.fall === 'Verdacht') && ((datum(p.symptome) ?? datum(p.diagnose) ?? 0) >= seitTag));
  const erledigt = [];
  neu.forEach(e => { const m = /^Maßnahme (M\d+) „([^“]*)“ geändert – .*Status: „[^“]*“ → „erledigt“/.exec(e.text); if (m) { const ms = S.massnahmen.find(x => x.id === m[1]); erledigt.push(anonym(ms ? ms.text : m[2])); } });
  const heute = datum(today()), kp = P.filter(p => p.kp);
  return {
    nr, seit, neueFaelle, fallWechsel, erledigt,
    neuePersonen: neu.filter(e => /^Neue Person angelegt/.test(e.text)).length,
    behandlungen: zaehle(/Behandlung ergänzt/g),
    atteste: zaehle(/Attest Skabiesfreiheit: „[^“]*“ → „\d/g),
    kz: {f: P.filter(p => p.fall === 'bestätigt').length, v: P.filter(p => p.fall === 'Verdacht').length, a: P.filter(p => p.aktiv).length, kp: kp.length,
      attestDa: P.filter(p => p.attest).length, attestFaellig: kp.filter(p => !p.fall && datum(p.attestFrist) != null && (!p.attest || datum(p.attestFrist) >= heute)).length},
    letzterFall: P.filter(p => p.fall).map(p => datum(p.symptome) ?? datum(p.diagnose)).filter(t => t != null).reduce((a, b) => Math.max(a, b), 0),
    massnahmen: S.massnahmen.filter(m => m.status !== 'erledigt' && (m.prio === 'Rot' || (m.frist && datum(m.frist) < heute)))
      .sort((a, b) => (a.frist || '9') < (b.frist || '9') ? -1 : 1).slice(0, 8)
  };
}
function berichtGL() {
  const b = berichtDaten();
  rVerlauf();                                                // Grafik frisch zeichnen und übernehmen – ohne Tooltips (die enthalten Kennungen)
  const box = document.querySelector('#t-verlauf .chartbox svg');
  const kurve = box ? box.cloneNode(true) : null;
  if (kurve) kurve.querySelectorAll('title').forEach(t => t.remove());
  render();
  const w = open('', '_blank');
  if (!w) { toast('Bitte Pop-ups für das Cockpit erlauben – der Bericht öffnet sich in einem neuen Fenster.', 6000); return; }
  const basis = location.origin + location.pathname.replace(/[^/]*$/, '');
  const tagLetzter = b.letzterFall ? de(new Date(b.letzterFall).toISOString()) : '–';
  const wechsel = Object.entries(b.fallWechsel).map(([k, n]) => n + '× ' + k).join(', ');
  const ereignisse = [
    b.neueFaelle.length ? '<b>' + b.neueFaelle.length + ' neue(r) Fall/Verdachtsfall</b> mit Symptombeginn oder Diagnose seit dem letzten Bericht' : 'Keine neuen Fälle oder Verdachtsfälle seit dem letzten Bericht',
    wechsel ? 'Änderung der Einstufung: ' + esc(wechsel) : '',
    b.behandlungen ? b.behandlungen + ' Behandlung(en) dokumentiert' : '',
    b.atteste ? b.atteste + ' Attest(e) auf Skabiesfreiheit eingegangen' : '',
    b.neuePersonen ? b.neuePersonen + ' Person(en) neu erfasst' : '',
    b.erledigt.length ? 'Erledigte Maßnahmen: ' + b.erledigt.map(esc).join(' · ') : ''
  ].filter(Boolean);
  const massn = b.massnahmen.map(m => '<tr><td><span class="amp ' + PRIO[m.prio] + '">' + m.prio + '</span></td><td>' + esc(anonym(m.text)) + '</td><td>' + esc(m.wer) + '</td><td' + (m.frist && datum(m.frist) < datum(today()) ? ' class="ueber"' : '') + '>' + (m.frist ? de(m.frist) : esc(m.fristText || '–')) + '</td></tr>').join('');
  const tile = (z, l, lead) => '<div class="t' + (lead ? ' lead' : '') + '"><div class="z">' + z + '</div><div class="l">' + l + '</div></div>';
  w.document.write('<!doctype html><html lang="de"><head><meta charset="utf-8"><title>' + BERICHT + b.nr + '</title>' +
    '<link rel="stylesheet" href="' + basis + 'assets/fonts.css"><link rel="stylesheet" href="' + basis + 'assets/app.css">' +
    '<style>body{background:#fff;margin:0;font-family:var(--b);color:var(--hs-text);font-size:11.5px}main{max-width:820px;margin:0 auto;padding:14px 16px}' +
    '.top{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:6px}.top img{height:22px}.top .mitte{flex:1;text-align:right;font-size:10px;color:#6E7A7A}' +
    '.bar{display:flex;gap:8px;margin:0 0 10px}.bar button{font:inherit;padding:6px 12px;border:1px solid var(--hs-primary);background:var(--hs-primary);color:#fff;cursor:pointer}' +
    '.band{background:var(--hs-primary);color:#fff;padding:9px 14px}.band h1{margin:0;font-family:var(--h);font-size:20px}.band .s{font-size:11px;opacity:.95}.edge{height:5px;background:var(--hs-accent);margin-bottom:10px}' +
    '.tiles6{display:grid;grid-template-columns:repeat(6,1fr);gap:6px;margin-bottom:10px}.t{border:1px solid var(--hs-line);border-top:3px solid var(--hs-primary);padding:5px 7px}.t.lead{border-top-color:var(--hs-accent)}' +
    '.t .z{font-family:var(--h);font-weight:700;font-size:22px;line-height:1;color:var(--hs-primary-dark)}.t .l{font-size:10px;margin-top:2px}' +
    'h2{font-family:var(--h);color:var(--hs-primary);font-size:13.5px;margin:10px 0 4px}ul{margin:2px 0;padding-left:16px}li{margin:1px 0}' +
    '.zwei{display:grid;grid-template-columns:1fr 1fr;gap:14px}table{width:100%;border-collapse:collapse;font-size:10.5px}td{border-bottom:1px solid var(--hs-line);padding:3px 4px;vertical-align:top}td.ueber{color:var(--rot-t);font-weight:700}' +
    '.einsch{min-height:58px;border:1px dashed var(--hs-primary);padding:6px 8px;background:var(--hs-bg-tint);outline:none}.einsch:empty:before{content:"Einschätzung der Einrichtungsleitung – hier zwei, drei Sätze eintippen (erscheint im Ausdruck)";color:var(--hs-muted)}' +
    'svg.chart{width:100%;height:auto;display:block}.hinweis{font-size:9.5px;color:var(--hs-muted);margin-top:6px}' +
    '@page{size:A4;margin:10mm 11mm}@media print{.bar{display:none}main{padding:0;max-width:none}.einsch{border:0;background:none;padding:0;min-height:0}.einsch:empty{display:none}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}}</style></head><body><main>' +
    '<div class="bar"><button id="druck">Drucken / als PDF speichern</button><span style="align-self:center;color:#6E7A7A">Vorher die Einschätzung eintippen. Mit dem Drucken wird der Bericht als Nr. ' + b.nr + ' im Tagebuch vermerkt.</span></div>' +
    '<div class="top"><img src="' + basis + 'assets/logo.png" alt="Hygiene-System"><span class="mitte">' + esc(E.vorgang) + ' · ' + BERICHT + b.nr + '</span>' +
    (E.kundenLogo ? '<img src="' + basis + esc(E.kundenLogo) + '" alt="">' : '') + '</div>' +
    '<div class="band"><h1>Skabies-Geschehen ' + esc(E.einrichtung) + ' – Bericht für die Geschäftsleitung</h1><div class="s">Stand ' + deZeit(stamp().replace('_', ' ').replace(/(\d\d)(\d\d)$/, '$1:$2')) + ' Uhr · Bericht Nr. ' + b.nr + ' · neu seit ' + deZeit(b.seit) + ' Uhr</div></div><div class="edge"></div>' +
    '<div class="tiles6">' + tile(b.kz.a, 'aktuell auffällig', true) + tile(b.kz.f, 'bestätigte Fälle') + tile(b.kz.v, 'Verdachtsfälle') + tile(b.kz.kp, 'enge Kontaktpersonen') +
    tile(b.kz.attestDa, 'Freiheitsatteste liegen vor') + tile(b.kz.attestFaellig, 'Atteste Kontaktpersonen fällig') + '</div>' +
    '<div class="zwei"><div><h2>Neu seit dem letzten Bericht</h2><ul>' + ereignisse.map(x => '<li>' + x + '</li>').join('') + '</ul>' +
    '<p style="margin:4px 0 0">Letzter Fall mit Symptombeginn bzw. Diagnose: <b>' + tagLetzter + '</b></p>' +
    '<h2>Einschätzung der Einrichtungsleitung</h2><div class="einsch" id="einsch" contenteditable="true"></div></div>' +
    '<div><h2>Offene Maßnahmen mit Priorität bzw. überfällig</h2>' + (massn ? '<table>' + massn + '</table>' : '<p>keine</p>') + '</div></div>' +
    '<h2>Verlauf</h2>' + (kurve ? kurve.outerHTML : '') +
    '<div class="hinweis">Oben: neue Fälle und Verdachtsfälle je Kalenderwoche nach Symptombeginn · unten: behandelte Personen je Tag · rote Linie = heute, graue Linie = Frist der Atteste. ' +
    'Der Bericht enthält keine personenbezogenen Daten; Details stehen im Ausbruchs-Cockpit. Erstellt mit dem Ausbruchs-Cockpit, Hygienesystem M. Bott.</div></main></body></html>');
  w.document.close();
  const knopf = w.document.getElementById('druck');
  if (knopf) knopf.onclick = () => {
    if (!knopf.dataset.vermerkt) { knopf.dataset.vermerkt = '1'; api('export_log', {art: BERICHT + b.nr, anzahl: 0}).then(loadState).catch(() => {}); }
    w.focus(); w.print();
  };
}
function mapBanner() {
  if (mapDirty) showBanner('Die Klarnamen-Zuordnung wurde geändert. Bitte die Datei neu speichern, sonst gehen die Änderungen beim Schließen verloren.', '<button class="btn cta" id="b-map">Zuordnung speichern</button>');
  const b = $('b-map'); if (b) b.onclick = saveMap;
}
function saveMap() {
  download('Zuordnung_Pseudonyme_' + E.vorgangKurz + '_' + stamp() + '.json', JSON.stringify({hinweis: 'Klarnamen-Zuordnung. NUR LOKAL bei der Koordination – nie auf den Server laden.', stand: stamp(), zuordnung: MAP}, null, 1), 'application/json');
  mapDirty = false; $('banner').hidden = true; toast('Zuordnung gespeichert – alte Datei im Ordner durch die neue ersetzen');
}
function rExport() {
  const k = kz(), EX = can('export'), GX = !!E.gaListe;   // GX: Excel-Vorlage des Gesundheitsamts statt der zwei CSV-Listen
  const knopf = (id, txt, cls) => EX ? '<div style="margin-top:10px"><button class="btn ' + (cls || 'cta') + '" id="' + id + '">' + txt + '</button></div>' : '';
  $('t-export').innerHTML = '<h2>GA-Export – eine gültige Liste mit Zeitstempel</h2>' +
    '<div class="tiles" style="max-width:900px">' +
    (GX ? '<div class="tile lead"><div class="z">' + S.persons.length + '</div><div class="l">GA-Ausbruchsliste (Excel-Vorlage des Gesundheitsamts)</div><div class="s">' +
      S.persons.filter(p => p.rolle !== 'Mitarbeitende').length + ' Bewohner/Angehörige · ' + S.persons.filter(p => p.rolle === 'Mitarbeitende').length + ' Personal – Fälle und Kontaktpersonen auf einer Liste, wie vom Gesundheitsamt gewünscht</div>' + knopf('x-gaxl', 'Excel-Liste erstellen') + '</div>' :
      '<div class="tile"><div class="z">' + S.persons.filter(p => p.fall || p.inFallliste).length + '</div><div class="l">Einträge Fallliste</div><div class="s">davon ' + S.persons.filter(gaOffen).length + ' noch nicht gemeldet</div>' + knopf('x-fall', 'Fallliste exportieren') + '</div>' +
      '<div class="tile"><div class="z">' + k.kp.length + '</div><div class="l">Einträge Kontaktpersonen</div><div class="s">' + k.kpMA + ' MA · ' + k.kpBew + ' Bewohner · ' + k.kpAng + ' Angehörige</div>' + knopf('x-kp', 'Kontaktpersonen exportieren') + '</div>') +
    (EX ? '<div class="tile lead"><div class="z">GL</div><div class="l">Bericht für die Geschäftsleitung</div><div class="s">eine druckfertige A4-Seite mit Kennzahlen, Neuigkeiten seit dem letzten Bericht, offenen Maßnahmen und Verlauf – ohne Namen. Öffnet sich in einem neuen Fenster.</div>' + knopf('x-gl', 'Bericht erstellen') + '</div>' : '') +
    (EX && !GX ? '<div class="tile"><div class="z">' + S.persons.length + '</div><div class="l">Abgleich-Datei für die GA-Listen</div><div class="s">vollständiger Stand aller Personen inkl. aller Behandlungen – für das Abgleich-Werkzeug auf dem Rechner der Koordination. Nur mit geladener Zuordnungsdatei.</div>' + knopf('x-abgl', 'Abgleich-Datei exportieren', 'x') + '</div>' : '') + '</div>' +
    '<div class="box" style="margin-top:16px;max-width:900px"><b>So funktioniert es:</b> ' +
    (GX ? 'Klick auf „Excel-Liste erstellen“ füllt die Original-Vorlage des Gesundheitsamts aus und legt sie in Ihren Download-Ordner, z. B. <code>' + esc(stamp() + '_' + E.vorgangKurz + '_GA-Ausbruchsliste.xlsx') + '</code>. ' +
      'Blatt „Bewohner/Klienten“: Fälle zuerst, danach Kontaktpersonen mit „Kontaktperson von“; Blatt „Personal“: Mitarbeitende mit Anschrift aus der Zuordnungsdatei. Kurz prüfen, dann auf dem mit dem Gesundheitsamt vereinbarten Weg senden.'
      : 'Klick auf „exportieren“ legt eine Datei in Ihren Download-Ordner, z. B. <code>' + esc(exName('Fallliste')) + '</code>. Doppelklick öffnet sie in Excel; die Spalten stehen wie in der GA-Vorlage. Datei an die Mail ans Gesundheitsamt anhängen.') +
    ' Datum und Uhrzeit im Namen zeigen, welche Liste die neueste ist.' +
    (MAP ? '' : '<br><br><b>Ohne Zuordnungsdatei</b> enthält der Export nur Kennungen. Für das GA vorher unten die Zuordnungsdatei laden – dann werden Namen, Geburtsdaten und Anschriften nur hier im Browser eingesetzt.') + '</div>' +
    '<h3>Klarnamen (nur auf diesem Rechner)</h3><div class="box" style="max-width:900px">' +
    '<p>Auf dem Server stehen nur Kennungen (B = Bewohner, M = Mitarbeitende, A = Angehörige). Die Zuordnung zu den Namen liegt als Datei bei der Koordination. ' +
    'Wird sie hier geladen, zeigt das Cockpit Namen an und setzt sie in den Export ein. Die Datei wird <b>nicht</b> hochgeladen und ist nach dem Schließen des Browsers wieder weg.</p>' +
    '<div class="bar"><button class="btn" id="map-load">' + (MAP ? 'Andere Zuordnungsdatei laden' : 'Zuordnungsdatei laden') + '</button>' +
    (MAP ? '<button class="btn ghost" id="map-save">Zuordnung speichern</button><button class="btn ghost" id="map-off">Klarnamen ausblenden</button><span class="muted">' + Object.keys(MAP).length + ' Zuordnungen geladen</span>' : '') + '</div></div>';
  const bind = (id, f) => { if ($(id)) $(id).onclick = f; };
  bind('x-fall', exportFall); bind('x-kp', exportKP); bind('x-abgl', exportAbgleich); bind('x-gl', berichtGL); bind('x-gaxl', gaListeExcel);
  $('map-load').onclick = () => $('mapIn').click();
  if ($('map-save')) $('map-save').onclick = saveMap;
  if ($('map-off')) $('map-off').onclick = () => { if (mapDirty && !twice('off', 'Ungespeicherte Änderungen an der Zuordnung gehen verloren – erneut klicken zum Ausblenden')) return; MAP = null; mapDirty = false; $('banner').hidden = true; render(); };
}
$('mapIn').onchange = e => {
  const f = e.target.files[0]; if (!f) return;
  const r = new FileReader();
  r.onload = () => {
    try { const j = JSON.parse(r.result); if (!j.zuordnung || typeof j.zuordnung !== 'object') throw 0; MAP = j.zuordnung; mapDirty = false; render(); toast(Object.keys(MAP).length + ' Klarnamen geladen – nur auf diesem Rechner'); }
    catch (err) { toast('Das ist keine gültige Zuordnungsdatei.'); }
  };
  r.readAsText(f); e.target.value = '';
};
addEventListener('beforeunload', e => { if (mapDirty) { e.preventDefault(); e.returnValue = ''; } });

/* ---------- 7 Verwaltung (Administration) ---------- */
async function rVerwaltung() {
  const el = $('t-verwaltung');
  el.innerHTML = '<p class="muted">Lade …</p>';
  let r;
  try { r = await api('users'); } catch (e) { el.innerHTML = '<p>' + esc(e.message) + '</p>'; return; }
  const ro = (cur) => Object.entries(r.roles).map(([k, l]) => '<option value="' + k + '"' + (k === cur ? ' selected' : '') + '>' + esc(l) + '</option>').join('');
  el.innerHTML = '<h2>Verwaltung – Zugänge und Sicherungen</h2>' +
    '<h3>Neuer Zugang</h3><div class="bar"><input id="u-login" placeholder="Benutzername, z. B. m.muster"><input id="u-name" placeholder="Name, z. B. Maria Muster (EL)" style="min-width:260px">' +
    '<select id="u-role">' + ro('koordination') + '</select><button class="btn cta" id="u-add">Zugang anlegen</button></div>' +
    '<p class="muted">Rechte: Koordination = alles bearbeiten · Wohnbereich und Arzt/Ärztin = lesen, Auffälligkeiten melden, Behandlungen eintragen, Tagebuch schreiben · Gesundheitsamt = lesen und exportieren · Administration = zusätzlich Zugänge und Sicherungen.</p>' +
    '<div class="tscroll"><table><thead><tr><th>Benutzer</th><th>Name</th><th>Rolle</th><th>aktiv</th><th>Zweitfaktor</th><th>Letzte Anmeldung</th><th></th></tr></thead><tbody>' +
    r.users.map(u => '<tr data-u="' + u.id + '"><td>' + esc(u.login) + '</td><td><input class="u-n" value="' + esc(u.name) + '"></td><td><select class="u-r">' + ro(u.role) + '</select></td>' +
      '<td><input type="checkbox" class="u-a"' + (+u.active ? ' checked' : '') + '></td><td>' + (+u.totp ? 'eingerichtet' : '<span class="tag warn">noch nicht</span>') + (+u.must_change ? ' <span class="tag">Startpasswort</span>' : '') + '</td>' +
      '<td>' + esc(deZeit(u.last_login || '')) + '</td><td style="white-space:nowrap"><button class="btn sm u-s">Speichern</button> <button class="btn sm ghost u-x">Zurücksetzen</button></td></tr>').join('') +
    '</tbody></table></div>' +
    '<h3>Sicherungen</h3><p class="muted">Automatisch einmal täglich beim ersten Zugriff, aufbewahrt auf dem Server außerhalb des Webverzeichnisses. Zusätzlich speichert der Server jede einzelne Änderung als Version (siehe „Verlauf“ bei Personen und Maßnahmen).</p>' +
    '<div class="bar"><button class="btn" id="b-now">Jetzt sichern</button></div>' +
    '<div class="tscroll" style="max-height:30vh"><table><thead><tr><th>Datei</th><th>Zeit</th><th>Größe</th><th></th></tr></thead><tbody>' +
    r.backups.map(b => '<tr><td>' + esc(b.datei) + '</td><td>' + esc(b.zeit) + '</td><td>' + Math.round(b.groesse / 1024) + ' KB</td><td style="white-space:nowrap"><a class="btn sm ghost" href="api.php?a=backup_download&datei=' + encodeURIComponent(b.datei) + '">Herunterladen</a> <button class="btn sm ghost" data-b="' + esc(b.datei) + '">Diesen Stand wiederherstellen</button></td></tr>').join('') +
    '</tbody></table></div>' +
    '<h3>Anmeldeprotokoll (letzte 40)</h3><div class="tscroll" style="max-height:30vh"><table><thead><tr><th>Zeit</th><th>Benutzer</th><th>Ereignis</th><th>IP</th></tr></thead><tbody>' +
    r.log.map(l => '<tr><td>' + esc(deZeit(l.zeit)) + '</td><td>' + esc(l.login) + '</td><td>' + esc(l.event) + '</td><td class="muted">' + esc(l.ip) + '</td></tr>').join('') + '</tbody></table></div>';
  const pwInfo = (x, titel) => openModal('<div class="hd"><span>' + titel + '</span><button id="x">×</button></div><div class="bd"><p>Bitte diese Zugangsdaten persönlich oder telefonisch weitergeben – nicht per E-Mail zusammen mit der Adresse.</p>' +
    '<p>Adresse: <b>' + esc(location.origin + location.pathname.replace(/[^/]*$/, '')) + '</b><br>Benutzername: <b>' + esc(x.login) + '</b><br>Startpasswort: <span class="pw">' + esc(x.startpasswort) + '</span></p>' +
    '<p class="muted">Bei der ersten Anmeldung wird ein eigenes Passwort festgelegt und der Zweitfaktor (Authenticator-App auf dem Handy) eingerichtet. Das Startpasswort wird nur jetzt angezeigt.</p></div><div class="ft"><button class="btn cta" id="p-ok">Notiert</button></div>');
  $('u-add').onclick = async () => {
    try { const x = await api('user_save', {login: $('u-login').value.trim(), name: $('u-name').value.trim(), role: $('u-role').value}); pwInfo(x, 'Zugang angelegt'); $('x').onclick = $('p-ok').onclick = () => { closeModal(); rVerwaltung(); }; }
    catch (e) { toast(e.message, 5000); }
  };
  el.querySelectorAll('tr[data-u]').forEach(tr => {
    const id = +tr.dataset.u;
    tr.querySelector('.u-s').onclick = async () => {
      try { await api('user_save', {id, name: tr.querySelector('.u-n').value.trim(), role: tr.querySelector('.u-r').value, active: tr.querySelector('.u-a').checked}); toast('Zugang gespeichert'); rVerwaltung(); }
      catch (e) { toast(e.message, 5000); }
    };
    tr.querySelector('.u-x').onclick = async () => {
      if (!twice('u' + id, 'Neues Startpasswort und Zweitfaktor neu einrichten? Zum Bestätigen erneut klicken')) return;
      try { const x = await api('user_reset', {id}); pwInfo(x, 'Zugang zurückgesetzt'); $('x').onclick = $('p-ok').onclick = () => { closeModal(); rVerwaltung(); }; }
      catch (e) { toast(e.message, 5000); }
    };
  });
  $('b-now').onclick = async () => { try { const x = await api('backup_now', {}); toast('Gesichert: ' + x.datei); rVerwaltung(); } catch (e) { toast(e.message); } };
  el.querySelectorAll('[data-b]').forEach(b => b.onclick = async () => {
    if (!twice('b' + b.dataset.b, 'Alle Datensätze auf diesen Stand zurücksetzen? Der aktuelle Stand wird vorher gesichert. Zum Bestätigen erneut klicken')) return;
    try { const x = await api('backup_restore', {datei: b.dataset.b}); toast(x.zurueckgesetzt + ' Datensätze zurückgesetzt – im Tagebuch vermerkt', 5000); await loadState(); }
    catch (e) { toast(e.message, 5000); }
  });
}

/* ---------- Start ---------- */
try { if (localStorage.getItem('cockpit_gross') === '1') $('gross').checked = true; tab = sessionStorage.getItem('cockpit_tab') || 'lage'; } catch (e) {}
document.documentElement.classList.toggle('gross', $('gross').checked);
$('gross').onchange = e => { document.documentElement.classList.toggle('gross', e.target.checked); try { localStorage.setItem('cockpit_gross', e.target.checked ? '1' : '0'); } catch (x) {} };
$('modal').onclick = e => { if (e.target === $('modal')) closeModal(); };
loadState().catch(e => { $('t-lage').innerHTML = '<p>Daten konnten nicht geladen werden: ' + esc(e.message) + '</p>'; });
