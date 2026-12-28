'use strict';
// ---------- Hilfen ----------
const $ = s => document.querySelector(s);
function el(tag, attr = {}, ...kinder) {
  const [t, ...kl] = tag.split('.'); const e = document.createElement(t || 'div'); if (kl.length) e.className = kl.join(' ');
  for (const [k, v] of Object.entries(attr)) { if (v == null || v === false) continue; if (k === 'value') e.value = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k in e && typeof v !== 'string') e[k] = v; else e.setAttribute(k, v === true ? '' : v); }
  e.append(...kinder.flat(9).filter(k => k != null && k !== false)); return e;
}
const MONATE = ['Jänner', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
function datum(d) {
  let m; if (!d) return 'unbekannt';
  if ((m = d.match(/^(\d{4})-(\d\d)-(\d\d)$/))) return `${+m[3]}. ${MONATE[m[2] - 1]} ${m[1]}`;
  if ((m = d.match(/^(\d{4})-(\d\d)$/))) return `${MONATE[m[2] - 1]} ${m[1]}`;
  if ((m = d.match(/^(\d{4})-Q(\d)$/))) return `${m[2]}. Quartal ${m[1]}`;
  return d;
}
const tag = (plus = 0) => { const d = new Date(); d.setDate(d.getDate() + plus); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const norm = s => (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss');
const neueId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const zahl = n => n.toLocaleString('de-AT');

// ---------- Speicher (IndexedDB, alles bleibt am Gerät) ----------
let db;
const oeffnen = () => new Promise((ok, no) => { const r = indexedDB.open('ltb-regal', 1); r.onupgradeneeded = () => { r.result.createObjectStore('exemplare', { keyPath: 'id' }); r.result.createObjectStore('werte'); }; r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const tun = (laden, modus, f) => new Promise((ok, no) => { const t = db.transaction(laden, modus), r = f(t.objectStore(laden)); t.oncomplete = () => ok(r && r.result); t.onerror = t.onabort = () => no(t.error); });
const wert = { hol: k => tun('werte', 'readonly', s => s.get(k)), setz: (k, v) => tun('werte', 'readwrite', s => s.put(v, k)) };

// ---------- Zustand ----------
let K, exemplare = new Map(), abo = { aktiv: false, reihe: 'LTB', ab: 1 }, sicherung = {}, offline = false;
const reihen = new Map(), ausgabe = new Map(), codes = new Map();   // Kürzel→Reihe, Ausgaben-ID→{r,b,a}, Geschichte→Ausgaben
let besitz = new Map();                                             // Ausgaben-ID→[Exemplare]
let ansicht = 'regal', reihe = 'LTB', filter = 'alle', suchwort = '', nurMeine = false, eingabe = '', eingabeReihe = '';

function indexieren() {
  for (const r of K.reihen) {
    r.nr = new Map(); reihen.set(r.k, r);
    for (const b of r.b) { r.nr.set(b[0], b); for (const a of b[1]) { ausgabe.set(a[0], { r, b, a }); for (const g of a[5]) if (g[5] && g[1] > 1) { let c = codes.get(g[5]); if (!c) codes.set(g[5], c = []); c.push(a[0]); } } }
  }
}
function zaehlen() { besitz = new Map(); for (const x of exemplare.values()) if (x.e) { if (!besitz.has(x.e)) besitz.set(x.e, []); besitz.get(x.e).push(x); } }
const meine = b => b[1].flatMap(a => besitz.get(a[0]) || []);
const erschienen = b => b[1].some(a => !a[3] || a[3] <= tag());
const kurz = r => r.k === 'LTB' ? 'LTB' : r.n;
const bname = (r, b) => `${kurz(r)} ${b[0]}`;
const btitel = b => (b[1].find(a => a[2]) || [])[2] || '';
function aboOffen() {
  if (!abo.aktiv) return [];
  const r = reihen.get(abo.reihe); if (!r) return [];
  return r.b.filter(b => +b[0] >= abo.ab && !meine(b).length && b[1][0][3] <= tag(7));
}
function lage(r, b) {
  if (meine(b).length) return 'da';
  if (!erschienen(b)) return 'kommt';
  return abo.aktiv && r.k === abo.reihe && +b[0] >= abo.ab ? 'kommt' : 'weg';
}

async function dazu(e, quelle, extra = {}) {
  const x = { id: neueId(), e, quelle, gelesen: false, zustand: '', notiz: '', seit: tag(), ...extra };
  await tun('exemplare', 'readwrite', s => s.put(x)); exemplare.set(x.id, x); await geaendert(); return x;
}
async function sichern(x) { await tun('exemplare', 'readwrite', s => s.put(x)); exemplare.set(x.id, x); await geaendert(); }
async function weg(x) { await tun('exemplare', 'readwrite', s => s.delete(x.id)); exemplare.delete(x.id); await geaendert(); }
async function geaendert() { zaehlen(); sicherung.offen = (sicherung.offen || 0) + 1; await wert.setz('sicherung', sicherung); }

let uhr;
function melde(text, knopf, aktion) {
  const m = $('#meldung'); m.replaceChildren(el('span', {}, text)); if (knopf) m.append(el('button', { onclick: () => { m.classList.remove('an'); aktion(); } }, knopf));
  m.classList.add('an'); clearTimeout(uhr); uhr = setTimeout(() => m.classList.remove('an'), 6000);
}
async function habIch(r, b, a, quelle) {
  try { const x = await dazu(a[0], quelle); male(); melde(`${bname(r, b)} steht jetzt im Regal.`, 'Rückgängig', async () => { await weg(x); male(); if ($('#buch').open) zeigBuch(r, b, a[0]); }); return x; }
  catch (f) { melde('Das hat nicht geklappt. Ist der Speicher am iPad voll?'); }
}

// ---------- Regal ----------
function reihenwahl(id, wert, neu, mitLeer) {
  const da = new Set([...besitz.keys()].map(i => ausgabe.get(i)?.r.k)); da.add('LTB');
  const o = r => el('option', { value: r.k, selected: r.k === wert }, r.n);
  return el('select.feld', { id, 'aria-label': 'Reihe', onchange: ev => neu(ev.target.value) }, mitLeer && el('option', { value: '' }, 'Alle Reihen'),
    el('optgroup', { label: 'In deinem Regal' }, K.reihen.filter(r => da.has(r.k)).map(o)), el('optgroup', { label: 'Weitere Reihen' }, K.reihen.filter(r => !da.has(r.k)).map(o)));
}
function ruecken(r, b) {
  const l = lage(r, b), m = meine(b), nurNeu = m.length && m.every(x => ausgabe.get(x.e).a[1] === 'Neuauflage');
  const unten = m.length > 1 ? `${m.length}×` : nurNeu ? 'N ✓' : m.length ? '✓' : '';
  return el('button.ruecken.' + l + (b[0].length > 4 ? '.lang' : ''), { 'aria-label': `${bname(r, b)}, ${{ da: 'vorhanden', weg: 'fehlt', kommt: 'wird erwartet' }[l]}`, onclick: () => zeigBuch(r, b) }, b[0], el('small', {}, unten));
}
function seiteRegal() {
  const r = reihen.get(reihe), da = r.b.filter(b => meine(b).length).length, alle = r.b.filter(b => erschienen(b) || meine(b).length).length;
  const passt = b => filter === 'alle' || (filter === 'da') === (lage(r, b) === 'da');
  const faecher = []; for (const b of r.b) { const n = +b[0], h = n > 0 && n < 5000 ? Math.floor((n - 1) / 100) : -1; let f = faecher.at(-1); if (!f || f.h !== h) faecher.push(f = { h, b: [] }); f.b.push(b); }
  const fname = f => f.h < 0 ? 'Weitere Ausgaben' : `${f.h * 100 + 1} bis ${Math.min(f.h * 100 + 100, +f.b.at(-1)[0])}`;
  const sichtbar = faecher.map(f => ({ ...f, z: f.b.filter(passt) })).filter(f => f.z.length);
  const pruefen = [...exemplare.values()].filter(x => x.pruefen && ausgabe.has(x.e)), sonst = [...exemplare.values()].filter(x => !x.e);
  return [
    aboKarte(), erinnerung(),
    pruefen.length ? el('.hinweis', {}, el('b', {}, 'Bitte einmal nachschauen: '), 'Von diesen Büchern gibt es mehrere Ausgaben. Tippe darauf und wähle deine aus.', el('.reihe', { style: 'margin-top:10px' }, pruefen.map(x => { const { r, b } = ausgabe.get(x.e); return el('button.knopf', { onclick: () => zeigBuch(r, b, x.e) }, bname(r, b)); }))) : null,
    exemplare.size ? null : el('.karte', {}, el('h2', {}, 'Dein Regal ist noch leer'), el('p', {}, 'Lade zuerst den Startbestand oder eine Sicherung. Oder leg gleich mit dem ersten Buch los.'), el('.reihe', { style: 'margin-top:14px' }, ladeKnopf('Startbestand laden', '.haupt'), el('button.knopf', { onclick: () => geh('neu') }, 'Neues Buch'))),
    el('.kopf', { style: 'margin-top:18px' }, el('div', {}, el('h1', {}, 'Mein Regal'), el('p.stand', { style: 'margin-top:6px' }, `${zahl(da)} von ${zahl(alle)} Bänden`)), reihenwahl('reihe', reihe, v => { reihe = v; male(); })),
    el('.balken', { 'aria-hidden': 'true' }, el('i', { style: `width:${alle ? da / alle * 100 : 0}%` })),
    el('.wahl', { role: 'group', 'aria-label': 'Anzeigen' }, [['alle', 'Alle'], ['da', 'Hab ich'], ['weg', 'Fehlt']].map(([w, t]) => el('button', { 'aria-pressed': String(filter === w), onclick: () => { filter = w; male(); } }, t))),
    sichtbar.length > 1 ? el('.spruenge', {}, sichtbar.map((f, i) => el('button', { 'aria-label': 'Zu ' + fname(f), onclick: () => $('#fach' + i).scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }) }, f.h < 0 ? '…' : f.h * 100 + 1))) : null,
    sichtbar.length ? sichtbar.map((f, i) => el('section.fach', { id: 'fach' + i }, el('h3', {}, el('span', {}, fname(f)), el('span', {}, `${f.b.filter(b => meine(b).length).length} von ${f.b.length}`)), el('.bretter', {}, f.z.map(b => ruecken(r, b))))) : el('p.karte', {}, filter === 'da' ? 'Aus dieser Reihe hast du noch kein Buch.' : 'Hier fehlt dir nichts mehr. Gratuliere!'),
    el('.legende', {}, el('span', {}, el('i.da'), 'hab ich'), el('span', {}, el('i'), 'fehlt'), el('span', {}, el('i.kommt'), 'kommt noch'), el('span', {}, 'N = Neuauflage')),
    sonst.length ? el('.karte', {}, el('h2', {}, 'Bücher ohne Katalogeintrag'), el('ul.treffer', {}, sonst.map(x => el('li', {}, el('.auf', {}, el('span', {}, el('b', {}, x.frei))), el('button.knopf', { onclick: async () => { await weg(x); male(); melde(`„${x.frei}“ entfernt.`, 'Rückgängig', async () => { await sichern(x); male(); }); } }, 'Entfernen'))))) : null
  ];
}
function aboKarte() {
  const o = aboOffen(); if (!o.length) return null; const r = reihen.get(abo.reihe);
  const da = o.filter(b => b[1][0][3] <= tag()), eins = o.length === 1;
  return el('section.karte.abo', {}, el('h2', {}, eins ? (da.length ? 'Ist dein neues Buch schon da?' : 'Dein neues Buch ist unterwegs') : `${o.length} Abo-Bände zum Abhaken`),
    da.length > 1 ? el('button.knopf', { style: 'margin-top:12px', onclick: async () => { const neu = []; for (const b of da) neu.push(await dazu(b[1][0][0], 'Abo')); male(); melde(`${neu.length} Bände stehen jetzt im Regal.`, 'Rückgängig', async () => { for (const x of neu) await weg(x); male(); }); } }, `Alle ${da.length} erschienenen sind da`) : null,
    o.length > 3 ? el('details', { style: 'margin-top:12px' }, el('summary', {}, 'Einzeln abhaken'), el('ul', {}, o.slice().reverse().map(b => el('li', {}, el('span', {}, el('b', {}, bname(r, b)), ` ${btitel(b)}`, el('br'), el('span.klein', {}, `${b[1][0][3] <= tag() ? 'erschienen am' : 'erscheint am'} ${datum(b[1][0][3])}`)), el('button.knopf.haupt', { 'aria-label': `${bname(r, b)} ist da`, onclick: () => habIch(r, b, b[1][0], 'Abo') }, 'Ist da!'))))) : el('ul', {}, o.slice().reverse().map(b => el('li', {}, el('span', {}, el('b', {}, bname(r, b)), ` ${btitel(b)}`, el('br'), el('span.klein', {}, `${b[1][0][3] <= tag() ? 'erschienen am' : 'erscheint am'} ${datum(b[1][0][3])}`)), el('button.knopf.haupt', { 'aria-label': `${bname(r, b)} ist da`, onclick: () => habIch(r, b, b[1][0], 'Abo') }, 'Ist da!')))));
}
function erinnerung() {
  if (!sicherung.offen || exemplare.size < 5) return null; const l = sicherung.am; if (l && l > tag(-30)) return null; if (sicherung.spaeter && sicherung.spaeter > tag()) return null;
  return el('.hinweis', {}, el('b', {}, l ? 'Zeit für eine Sicherung. ' : 'Deine Sammlung ist noch nicht gesichert. '), 'Dann geht nichts verloren, wenn die App gelöscht wird.', el('.reihe', { style: 'margin-top:10px' }, el('button.knopf.blau', { onclick: exportieren }, 'Jetzt sichern'), el('button.knopf', { onclick: async () => { sicherung.spaeter = tag(7); await wert.setz('sicherung', sicherung); male(); } }, 'Später')));
}

// ---------- Link zur Coverquelle (Duckipedia) ----------
const DUCKI = {"LTB": "LTB", "LTBE": "LTB Enten-Edition", "LTBM": "LTB Maus-Edition", "LTBSP": "LTB Spezial", "LTBPR": "LTB Premium", "LTBX": "LTB Extra", "LTBAT": "LTB Abenteuer", "LTBSO": "LTB Sommer", "LTBSB": "LTB Weihnachten", "BCLTB": "Disneys beste Comics", "LTBAV": "LTB Advent", "LTBCE": "LTB Classic Edition", "LTBCO": "LTB Collection", "LTBCL": "LTB Collectors Edition", "LTBCR": "LTB Crime", "DDCO": "Donald Duck & Co", "LTBDT": "LTB DuckTales", "LTBENG": "LTB English Edition", "LTBEHS": "LTB Entenhausen Stars", "LTBER": "LTB Europareise", "LTBEX": "LTB Exklusiv", "LTBFY": "LTB Fantasy", "LTBFYE": "LTB Fantasy Entenhausen", "LTBGA": "LTB Galaxy", "LTBG": "LTB Geschenk", "LTBHA": "LTB Halloween", "LTBHI": "LTB History", "MMCS": "Micky Maus Comic-Spaß", "MMT": "Micky Maus Taschenbuch", "LTBMP": "LTB Mini Pocket", "LTBMU": "LTB Mundart", "LTBMY": "LTB Mystery", "LTBNL": "LTB Nikolaus", "LTBOS": "LTB Ostern", "LTBPC": "LTB Phantomias Collection", "LTBPRP": "LTB Premium +", "LTBRW": "LTB Rewe Sammel-Edition", "LTBRO": "LTB Royal", "LTBSS": "LTB Sommerspiele", "LTBSC": "LTB Space", "LTBUP": "LTB Ultimate", "LTBWR": "LTB Weltreise", "LTBW": "LTB Winter", "LTBYC": "LTB Young Comics", "LTBPS": "LTB präsentiert"};
const DUCKI_REIHE = { JC: 'Jumbo-Comics', MC: 'Mammut Comics' };
function coverLink(r, b) {
  let s = null, reihe = false;
  if (r.k === 'LTBBA') s = 'LTB ' + btitel(b);
  else if (r.k === 'BCLTB' && +b[0] < 3) { s = 'Disneys beste Comics'; reihe = true; }
  else if (DUCKI[r.k] && /^\d+$/.test(b[0])) s = DUCKI[r.k] + ' ' + b[0];
  else if (DUCKI_REIHE[r.k]) { s = DUCKI_REIHE[r.k]; reihe = true; }
  return s && el('a.knopf', { href: 'https://de.duckipedia.org/' + encodeURIComponent(s.replace(/ /g, '_')), target: '_blank', rel: 'noopener' }, reihe ? 'Reihe auf Duckipedia' : 'Cover ansehen');
}

// ---------- Buch ----------
const QUELLEN = ['Abo', 'Flohmarkt', 'Geschenk', 'Gekauft', 'Schon länger da'], ZUSTAND = ['', 'Wie neu', 'Gut', 'Gelesen', 'Zerlesen'];
const namen = l => l.map(i => K.personen[i]).join(', ');
function geschichten(a) {
  if (!a[5].length) return el('p.leise', { style: 'margin-top:8px' }, 'Die Geschichten sind noch nicht eingetragen. Sie kommen meist rund um das Erscheinen dazu.');
  const hier = ausgabe.get(a[0]).b;
  return el('ol.inhalt', {}, a[5].map(g => {
    const z = []; if (g[2].length) z.push('Text: ' + namen(g[2])); if (g[3].length) z.push('Zeichnungen: ' + namen(g[3])); const tu = g[4].filter(i => !g[3].includes(i)); if (tu.length) z.push('Tusche: ' + namen(tu));
    const auch = [...new Set((codes.get(g[5]) || []).filter(i => besitz.has(i) && ausgabe.get(i).b !== hier).map(i => bname(ausgabe.get(i).r, ausgabe.get(i).b)))];
    return el('li', {}, el('div', {}, el('b', {}, g[0] || 'Ohne Titel'), z.length ? el('p', {}, z.join(' · ')) : null, auch.length ? el('p.auch', {}, 'Hast du auch in: ' + auch.slice(0, 4).join(', ')) : null), el('span.klein.leise', {}, g[1] ? g[1] + ' S.' : ''));
  }));
}
function zeigBuch(r, b, id) {
  const d = $('#buch'), m = meine(b); id = id || m[0]?.e || b[1][0][0]; const { a } = ausgabe.get(id), hab = besitz.get(id) || [], x = hab[0], l = hab.length ? 'da' : lage(r, b) === 'kommt' ? 'kommt' : 'weg';
  const neu = i => zeigBuch(r, b, i || id), aendern = async f => { f(x); await sichern(x); male(); };
  const cover = x?.foto ? el('img.cover', { src: x.foto, alt: 'Cover von ' + bname(r, b) }) : el('.cover.' + l, {}, el('strong', {}, b[0].length > 5 ? '' : b[0]), el('span', {}, a[2] || r.n));
  const fotoWahl = el('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async ev => { const f = ev.target.files[0]; if (!f) return; try { x.foto = await verkleinern(f); await sichern(x); neu(); } catch { melde('Dieses Foto lässt sich nicht öffnen.'); } } });
  d.replaceChildren(
    el('.dkopf', {}, el('h2', {}, bname(r, b)), el('button.knopf', { onclick: () => d.close() }, 'Schließen')),
    el('.dinhalt', {},
      el('.oben', {}, cover, el('.daten', {}, el('h1', {}, a[2] || bname(r, b)),
        b[1].length > 1 ? el('div', {}, el('label', { for: 'ausg' }, 'Ausgabe'), el('br'), el('select.feld', { id: 'ausg', onchange: async ev => { const n = ev.target.value; if (x?.pruefen) { x.e = n; await sichern(x); male(); } neu(n); } }, b[1].map(v => el('option', { value: v[0], selected: v[0] === id }, [v[1] || 'Erstausgabe', v[3]?.slice(0, 4), v[2] && v[2] !== a[2] ? v[2] : ''].filter(Boolean).join(' · ') + (besitz.has(v[0]) ? ' ✓' : ''))))) : null,
        x?.pruefen ? el('.hinweis', { style: 'margin:0' }, 'Vergleiche Titel und Geschichten mit deinem Buch und wähle oben die passende Ausgabe.', el('br'), el('button.knopf.haupt', { style: 'margin-top:10px', onclick: async () => { await aendern(y => delete y.pruefen); neu(); } }, 'Das ist meine')) : null,
        el('p', {}, `${!a[3] || a[3] <= tag() ? 'Erschienen' : 'Erscheint'}: ${datum(a[3])}`, a[4] ? ` · ${a[4]} Seiten` : '', a[5].length ? ` · ${a[5].length} Geschichten` : ''),
        el('.reihe', {}, hab.length ? el('button.knopf', { onclick: () => fotoWahl.click() }, x.foto ? 'Anderes Foto' : 'Cover fotografieren') : el('button.knopf.haupt', { onclick: async () => { await habIch(r, b, a, abo.aktiv && r.k === abo.reihe && +b[0] >= abo.ab ? 'Abo' : 'Gekauft'); neu(); } }, 'Hab ich!'),
          coverLink(r, b), hab.length ? el('button.knopf', { onclick: async () => { await dazu(id, 'Gekauft'); male(); neu(); } }, 'Hab ich doppelt') : null, fotoWahl))),
      x ? el('.karte', {}, el('h2', {}, hab.length > 1 ? `Dein Exemplar (${hab.length} Stück)` : 'Dein Exemplar'),
        el('label.hak', {}, el('input', { type: 'checkbox', checked: !!x.gelesen, onchange: ev => aendern(y => { y.gelesen = ev.target.checked; }) }), 'Schon gelesen'),
        el('.zwei', {}, el('label', {}, 'Woher?', el('select.feld', { onchange: ev => aendern(y => { y.quelle = ev.target.value; }) }, QUELLEN.map(q => el('option', { selected: q === x.quelle }, q)))),
          el('label', {}, 'Zustand', el('select.feld', { onchange: ev => aendern(y => { y.zustand = ev.target.value; }) }, ZUSTAND.map(q => el('option', { value: q, selected: q === x.zustand }, q || 'Keine Angabe')))),
          el('label', {}, 'Notiz', el('input.feld', { value: x.notiz || '', maxLength: 200, onchange: ev => aendern(y => { y.notiz = ev.target.value; }) }))),
        el('button.knopf', { style: 'margin-top:14px', onclick: async () => { const y = hab.at(-1); await weg(y); male(); neu(); melde(`${bname(r, b)} aus dem Regal genommen.`, 'Rückgängig', async () => { await sichern(y); male(); if (d.open) neu(); }); } }, hab.length > 1 ? 'Ein Stück entfernen' : 'Aus dem Regal nehmen')) : null,
      el('section', { style: 'margin-top:24px' }, el('h2', {}, 'Inhaltsverzeichnis'), geschichten(a))));
  if (!d.open) d.showModal(); d.scrollTop = 0;
}
async function verkleinern(f) {
  const u = URL.createObjectURL(f); try { const i = new Image(); i.src = u; await i.decode(); const s = Math.min(1, 900 / Math.max(i.naturalWidth, i.naturalHeight)), c = document.createElement('canvas'); c.width = i.naturalWidth * s; c.height = i.naturalHeight * s; c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', .8); } finally { URL.revokeObjectURL(u); }
}

// ---------- Neues Buch ----------
const FUELL = new Set(['lustiges', 'lustige', 'taschenbuch', 'taschenbucher', 'walt', 'disney', 'disneys', 'band', 'ltb', 'nr', 'hauptreihe', 'und', 'aus', 'the', 'in', 'der', 'die', 'das', 'serie', 'hardcover', 'comics', 'erste', 'zweite']);
const ZUSATZ = { LTBSO: 'sommer', LTBSB: 'weihnachten', LTBBA: 'klettern fahrrad fitness camping wandern', LTBOS: 'ostern', LTBW: 'winter', LTBE: 'enten', LTBM: 'maus', JC: 'jumbo', MC: 'mammut', BCLTB: 'besten beste', MMCS: 'spass' };
function erkennen(text, nurReihe) {
  const t = norm(text), zahlen = [...new Set((t.match(/\d{1,4}/g) || []).map(z => String(+z)))], worte = t.split(/[^a-z0-9]+/).filter(w => w.length > 2 && !/^\d+$/.test(w) && !FUELL.has(w)), ganz = t.split(/[^a-z0-9]+/).filter(Boolean).join(' '), aus = [];
  for (const r of K.reihen) {
    if (nurReihe && r.k !== nurReihe) continue;
    const rname = norm(r.n).split(/[^a-z0-9]+/);
    const eigen = new Set(norm(r.n + ' ' + (ZUSATZ[r.k] || '')).split(/[^a-z0-9]+/).filter(w => w.length > 2 && !FUELL.has(w)));
    const gemeint = worte.filter(w => eigen.has(w)).length;
    if (gemeint || r.k === 'LTB' || nurReihe) for (const z of zahlen) { const b = r.nr.get(z); if (b) aus.push([gemeint * 20 + (r.k === 'LTB' ? 5 : 0), r, b, b[1][0]]); }
    if (worte.length || ganz.length > 3) for (const b of r.b) for (const a of b[1]) { const ti = norm(a[2]).split(/[^a-z0-9]+/); if (!a[2]) continue; const n = worte.filter(w => ti.includes(w) && !rname.includes(w)).length, genau = ganz.length > 3 && ti.join(' ').trim() === ganz; if (genau || n && n >= Math.min(2, worte.length)) aus.push([n * 8 + (genau ? 50 : 0) + (zahlen.includes(b[0]) ? 30 : 0), r, b, a]); }
  }
  if (!nurReihe && !worte.length) for (const k of ['LTBE', 'LTBSP', 'LTBM', 'LTBPR', 'LTBX', 'LTBAT']) for (const z of zahlen.slice(0, 1)) { const b = reihen.get(k)?.nr.get(z); if (b) aus.push([1, reihen.get(k), b, b[1][0]]); }
  const gesehen = new Set(); return aus.sort((x, y) => y[0] - x[0]).filter(x => !gesehen.has(x[2]) && gesehen.add(x[2])).slice(0, 60);
}
function zeile(r, b, a, knopf) {
  const l = lage(r, b);
  return el('li', {}, el('button.auf', { onclick: () => zeigBuch(r, b, a?.[0]) }, el('.marke.' + l, { 'aria-hidden': 'true' }, b[0].slice(0, 5)), el('span', {}, el('b', {}, a?.[2] || btitel(b) || bname(r, b)), el('span', {}, `${bname(r, b)} · ${datum((a || b[1][0])[3])}`))),
    knopf ? (l === 'da' ? el('b', { style: 'color:var(--da-tief)' }, 'Hast du ✓') : el('button.knopf.haupt', { 'aria-label': `${bname(r, b)} hinzufügen`, onclick: () => habIch(r, b, a || b[1][0], 'Gekauft') }, 'Hab ich!')) : null);
}
function neuTreffer() {
  const z = $('#neuliste'); if (!z) return; if (!eingabe.trim()) return z.replaceChildren();
  const t = erkennen(eingabe, eingabeReihe), frei = eingabe.trim().slice(0, 80);
  z.replaceChildren(t.length ? el('ul.treffer', {}, t.map(x => zeile(x[1], x[2], x[3], true))) : el('p.karte', {}, 'Dazu finde ich kein Buch. Stimmt die Reihe?'),
    el('button.knopf', { style: 'margin-top:14px', onclick: async () => { const x = { id: neueId(), e: null, frei, seit: tag() }; await sichern(x); eingabe = ''; male(); melde(`„${frei}“ ist eingetragen.`, 'Rückgängig', async () => { await weg(x); male(); }); } }, 'Nichts davon: ohne Katalog eintragen'));
}
function seiteNeu() {
  const bild = el('div'), wahl = el('input', { type: 'file', accept: 'image/*', hidden: true, onchange: ev => { const f = ev.target.files[0]; if (!f) return; bild.replaceChildren(el('img.foto', { src: URL.createObjectURL(f), alt: 'Dein Foto' }), el('p.leise.klein', { style: 'margin-top:8px' }, 'Halte den Finger auf eine Nummer im Foto, kopiere sie und füge sie oben ein.')); } });
  setTimeout(neuTreffer);
  return [el('h1', {}, 'Neues Buch'), el('.karte', { style: 'display:grid;gap:12px' }, el('label', { for: 'ein' }, 'Nummer oder Titel'),
    el('textarea.feld', { id: 'ein', rows: 2, value: eingabe, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: 'Zum Beispiel: Enten-Edition 95', oninput: ev => { eingabe = ev.target.value; neuTreffer(); } }),
    el('.reihe', {}, reihenwahl('neureihe', eingabeReihe, v => { eingabeReihe = v; neuTreffer(); }, true), el('button.knopf', { onclick: () => { eingabe = ''; $('#ein').value = ''; neuTreffer(); $('#ein').focus(); } }, 'Leeren'), el('button.knopf', { onclick: () => wahl.click() }, 'Foto öffnen'), wahl),
    el('p.leise.klein', {}, 'Mit der Kamera: Tippe zweimal ins Feld, wähle „Text scannen“ und halte das iPad auf den Buchrücken.'), bild), el('div', { id: 'neuliste' })];
}

// ---------- Suche ----------
let vorrat;
function suchTreffer() {
  const z = $('#suchliste'); if (!z) return; const w = norm(suchwort).split(/\s+/).filter(Boolean); if (w.join('').length < 3) return z.replaceChildren(el('p.leise', { style: 'margin-top:14px' }, 'Gib mindestens drei Buchstaben ein.'));
  if (!vorrat) { const pn = K.personen.map(norm); vorrat = []; for (const r of K.reihen) for (const b of r.b) for (const a of b[1]) { vorrat.push([norm(a[2] + ' ' + bname(r, b)), r, b, a, null]); for (const g of a[5]) vorrat.push([norm(g[0]) + ' ' + [...g[2], ...g[3]].map(i => pn[i]).join(' '), r, b, a, g]); } }
  const aus = new Map(); let mehr = false;
  for (const v of vorrat) { if (nurMeine && !besitz.has(v[3][0])) continue; if (!w.every(x => v[0].includes(x))) continue; let e = aus.get(v[2]); if (!e) { if (aus.size >= 80) { mehr = true; break; } aus.set(v[2], e = { v, g: [] }); } if (v[4]) e.g.push(v[4][0] || 'Ohne Titel'); }
  z.replaceChildren(aus.size ? el('ul.treffer', {}, [...aus.values()].map(({ v, g }) => { const li = zeile(v[1], v[2], v[3]); const u = [...new Set(g)]; if (u.length) li.querySelector('.auf>span:last-child').append(el('span', {}, 'Darin: ' + u.slice(0, 3).join(' · ') + (u.length > 3 ? ` und ${u.length - 3} weitere` : ''))); return li; })) : el('p.karte', {}, nurMeine ? 'In deinem Regal ist dazu nichts. Schalte „Nur meine“ aus, um überall zu suchen.' : 'Dazu gibt es keinen Treffer.'), mehr ? el('p.leise', { style: 'margin-top:12px' }, 'Es gibt noch mehr Treffer. Mach die Suche genauer.') : '');
}
let st;
function seiteSuche() {
  setTimeout(suchTreffer);
  return [el('h1', {}, 'Suche'), el('.karte', {}, el('label', { for: 'such' }, 'Titel, Geschichte, Autor oder Zeichnerin'), el('input.feld', { id: 'such', type: 'search', value: suchwort, style: 'margin-top:6px', autocomplete: 'off', oninput: ev => { suchwort = ev.target.value; clearTimeout(st); st = setTimeout(suchTreffer, 200); } }),
    el('label.hak', {}, el('input', { type: 'checkbox', checked: nurMeine, onchange: ev => { nurMeine = ev.target.checked; suchTreffer(); } }), 'Nur meine Bücher')), el('div', { id: 'suchliste' })];
}

// ---------- Flohmarkt ----------
function bereiche(l) { const a = []; for (const n of l) { const x = a.at(-1); if (x && x[1] === n - 1) x[1] = n; else a.push([n, n]); } return a.map(([v, b]) => v === b ? `${v}` : b === v + 1 ? `${v}, ${b}` : `${v}–${b}`).join(', '); }
function seiteFloh() {
  const r = reihen.get(reihe), f = r.b.filter(b => lage(r, b) === 'weg'), txt = bereiche(f.filter(b => /^\d+$/.test(b[0])).map(b => +b[0])), sonst = f.filter(b => !/^\d+$/.test(b[0])).map(b => b[0]).join(', '), alles = [txt, sonst].filter(Boolean).join(', ');
  const ant = el('div', { 'aria-live': 'polite' });
  return [el('.kopf', {}, el('h1', {}, 'Flohmarkt'), reihenwahl('reihe', reihe, v => { reihe = v; male(); })),
    el('.karte', {}, el('label', { for: 'floh' }, 'Hab ich diese Nummer schon?'), el('input.feld', { id: 'floh', inputmode: 'numeric', autocomplete: 'off', style: 'margin-top:6px;font-size:24px;font-weight:700', oninput: ev => {
      const n = ev.target.value.trim(), b = r.nr.get(/^\d+$/.test(n) ? String(+n) : n); if (!n) return ant.replaceChildren(); if (!b) return ant.replaceChildren(el('p', { style: 'margin-top:12px' }, 'Diese Nummer gibt es in der Reihe nicht.'));
      const h = meine(b).length; ant.replaceChildren(el('.antwort.' + (h ? 'da' : 'weg'), {}, h ? `Ja, ${bname(r, b)} hast du schon.` : lage(r, b) === 'kommt' ? `${bname(r, b)} kommt mit dem Abo.` : `Nein, ${bname(r, b)} fehlt dir noch.`, btitel(b) ? el('div', { style: 'font-size:16px;font-weight:600;margin-top:4px' }, btitel(b)) : null));
    } }), ant),
    el('.karte', {}, el('h2', {}, `Dir fehlen ${zahl(f.length)} Bände`), el('p.nummern', {}, alles || 'Nichts, die Reihe ist vollständig!'), alles ? el('button.knopf', { style: 'margin-top:12px', onclick: () => teilen({ text: `${r.n}, mir fehlen: ${alles}` }) }, 'Liste teilen') : null)];
}
async function teilen(d) { try { if (navigator.share) await navigator.share(d); else { await navigator.clipboard.writeText(d.text); melde('Liste kopiert.'); } } catch (f) { if (f.name !== 'AbortError') melde('Teilen hat nicht geklappt. Halte den Finger auf die Liste, um sie zu kopieren.'); } }

// ---------- Mehr ----------
async function exportieren() {
  const d = { format: 'ltb-regal', version: 1, erstellt: new Date().toISOString(), abo, exemplare: [...exemplare.values()] }, name = `${tag().replace(/-/g, '')}_LTB-Regal-Sicherung.json`, blob = new Blob([JSON.stringify(d)], { type: 'application/json' });
  const datei = new File([blob], name, { type: 'application/json' });
  try { if (navigator.canShare?.({ files: [datei] }) && /iPad|iPhone|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1) await navigator.share({ files: [datei] }); else { const a = el('a', { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); a.remove(); } }
  catch (f) { if (f.name !== 'AbortError') melde('Die Sicherung hat nicht geklappt. Bitte noch einmal versuchen.'); return; }
  sicherung = { am: tag(), offen: 0 }; await wert.setz('sicherung', sicherung); male(); melde('Sicherung erstellt.');
}
function ladeKnopf(text, art = '') {
  const w = el('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: ev => { const f = ev.target.files[0]; ev.target.value = ''; if (f) importieren(f); } });
  return el('span', {}, el('button.knopf' + art, { onclick: () => w.click() }, text), w);
}
function frage(n) {
  return new Promise(ok => {
    const d = $('#buch'); let wahl = null; const w = v => () => { wahl = v; d.close(); };
    d.replaceChildren(el('.dinhalt', {}, el('h2', {}, 'Datei laden'), el('p', { style: 'margin-top:10px' }, `In der Datei sind ${zahl(n)} Bücher, in deinem Regal stehen schon ${zahl(exemplare.size)}. Was soll passieren?`),
      el('p.leise.klein', { style: 'margin-top:8px' }, '„Alles ersetzen“ löscht auch Fotos, Notizen und Häkchen in der jetzigen Sammlung.'),
      el('.reihe', { style: 'margin-top:16px' }, el('button.knopf.blau', { onclick: w(true) }, 'Alles ersetzen'), el('button.knopf', { onclick: w(false) }, 'Nur ergänzen'), el('button.knopf', { onclick: w(null) }, 'Abbrechen'))));
    d.addEventListener('close', () => ok(wahl), { once: true }); d.showModal();
  });
}
async function importieren(f) {
  let d; try { d = JSON.parse(await f.text()); } catch { return melde('Diese Datei kann ich nicht lesen.'); }
  if (d?.format !== 'ltb-regal' || !Array.isArray(d.exemplare)) return melde('Das ist keine Sicherung vom LTB-Regal.');
  const ersetzen = exemplare.size ? await frage(d.exemplare.length) : false; if (ersetzen === null) return;
  let n = 0; const gut = d.exemplare.filter(x => x && typeof x.id === 'string' && (typeof x.e === 'string' || typeof x.frei === 'string') && (!x.foto || String(x.foto).startsWith('data:image/')));
  try { await tun('exemplare', 'readwrite', s => { if (ersetzen) { s.clear(); exemplare.clear(); } for (const x of gut) { if (!exemplare.has(x.id)) n++; s.put(x); } }); } catch { return melde('Laden hat nicht geklappt. Ist der Speicher am iPad voll?'); }
  for (const x of gut) exemplare.set(x.id, x);
  if (d.abo && reihen.has(d.abo.reihe)) { abo = { aktiv: !!d.abo.aktiv, reihe: d.abo.reihe, ab: +d.abo.ab || 1 }; await wert.setz('abo', abo); }
  await geaendert(); geh('regal'); melde(`${zahl(n)} Bücher geladen.`);
}
async function offlineSetzen(an) {
  if (!('serviceWorker' in navigator)) return melde('Das geht auf diesem Gerät nicht.');
  try { if (an) { await navigator.serviceWorker.register('sw.js'); await navigator.serviceWorker.ready; } else { for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister(); for (const k of await caches.keys()) await caches.delete(k); } offline = an; melde(an ? 'Offline-Modus ist an.' : 'Offline-Modus ist aus.'); }
  catch { melde('Der Offline-Modus lässt sich hier nicht einschalten.'); } male();
}
function seiteMehr() {
  const x = [...exemplare.values()], g = x.filter(y => y.gelesen).length, gs = new Set(); for (const i of besitz.keys()) for (const s of ausgabe.get(i)?.a[5] || []) if (s[5]) gs.add(s[5]);
  const doppelt = []; for (const r of K.reihen) for (const b of r.b) if (b[1].some(a => (besitz.get(a[0]) || []).length > 1)) doppelt.push([r, b]);
  const setAbo = async f => { f(); await wert.setz('abo', abo); male(); };
  return [el('h1', {}, 'Mehr'),
    el('.karte', {}, el('h2', {}, 'Meine Sammlung'), el('p', {}, `${zahl(x.length)} Bücher, davon ${zahl(g)} gelesen. Darin stecken ${zahl(gs.size)} verschiedene Geschichten.`), doppelt.length ? el('div', { style: 'margin-top:12px' }, el('b', {}, 'Doppelt, zum Tauschen:'), el('ul.treffer', {}, doppelt.map(([r, b]) => zeile(r, b)))) : null),
    el('.karte', {}, el('h2', {}, 'Sichern und Laden'), el('p', {}, sicherung.am ? `Letzte Sicherung: ${datum(sicherung.am)}.` : 'Es gibt noch keine Sicherung.', ' Speichere die Datei in „Dateien“ in der iCloud.'), el('.reihe', { style: 'margin-top:14px' }, el('button.knopf.blau', { onclick: exportieren }, 'Sammlung sichern'), ladeKnopf('Sicherung laden')), el('p.leise.klein', { style: 'margin-top:12px' }, 'Achtung: Löschst du die App vom Home-Bildschirm, ist auch die Sammlung am iPad weg.')),
    el('.karte', {}, el('h2', {}, 'Abo'), el('label.hak', {}, el('input', { type: 'checkbox', checked: abo.aktiv, onchange: ev => setAbo(() => { abo.aktiv = ev.target.checked; }) }), 'Neue Bände zum Abhaken anzeigen'),
      el('.zwei', {}, el('label', {}, 'Reihe', reihenwahl('aboreihe', abo.reihe, v => setAbo(() => { abo.reihe = v; const l = reihen.get(v).b.filter(erschienen).at(-1); abo.ab = +l?.[0] || 1; }))), el('label', {}, 'Erster Band im Abo', el('input.feld', { type: 'number', min: 1, inputmode: 'numeric', value: String(abo.ab), onchange: ev => setAbo(() => { abo.ab = Math.max(1, +ev.target.value || 1); }) })))),
    el('.karte', {}, el('h2', {}, 'Ohne Internet verwenden'), el('label.hak', {}, el('input', { type: 'checkbox', checked: offline, onchange: ev => offlineSetzen(ev.target.checked) }), 'Offline-Modus'), el('p.leise.klein', {}, 'Bitte mit einem Elternteil einschalten und die App danach ganz schließen und neu öffnen. Bleibt sie weiß, muss der Website-Filter kurz ausgeschaltet und der Offline-Modus hier wieder abgedreht werden.')),
    el('.karte', {}, el('h2', {}, 'Über die App'), el('p.klein', {}, `Katalog vom ${datum(K.stand)}. ${K.quelle} Cover-Links führen zu Duckipedia. Privates Sammelprojekt ohne Verbindung zu Disney oder Egmont. Die Sammlung wird nur auf diesem Gerät gespeichert.`))];
}

// ---------- Rahmen ----------
const BEREICHE = [['regal', 'Regal', 'M4 4v16M9 4v16M14 5l5 14M4 20h16', seiteRegal], ['neu', 'Neues Buch', 'M12 5v14M5 12h14', seiteNeu], ['suche', 'Suche', 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l5 5', seiteSuche], ['floh', 'Flohmarkt', 'M5 8h14l-1 12H6zM9 8a3 3 0 0 1 6 0', seiteFloh], ['mehr', 'Mehr', 'M5 12h.01M12 12h.01M19 12h.01', seiteMehr]];
function geh(a) { ansicht = a; male(); scrollTo(0, 0); }
function male() {
  const y = scrollY; $('#seite').replaceChildren(...BEREICHE.find(b => b[0] === ansicht)[3]().flat(9).filter(Boolean)); scrollTo(0, y);
  $('#leiste').replaceChildren(...BEREICHE.map(([k, t, p]) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); const w = document.createElementNS(s.namespaceURI, 'path'); w.setAttribute('d', p); s.append(w); return el('button', { 'aria-current': k === ansicht ? 'page' : null, onclick: () => geh(k) }, s, t); }));
}
async function start() {
  try {
    db = await oeffnen(); const [l, a, s] = await Promise.all([tun('exemplare', 'readonly', s => s.getAll()), wert.hol('abo'), wert.hol('sicherung')]);
    for (const x of l) exemplare.set(x.id, x); if (a) abo = a; if (s) sicherung = s;
  } catch { $('#seite').replaceChildren(el('.karte', {}, el('h2', {}, 'Der Speicher ist gesperrt'), el('p', {}, 'Öffne die App über das Symbol am Home-Bildschirm und nicht in einem privaten Tab.'))); return; }
  try { const r = await fetch('katalog.json', { cache: 'no-cache' }); if (!r.ok) throw 0; K = await r.json(); }
  catch { $('#seite').replaceChildren(el('.karte', {}, el('h2', {}, 'Der Katalog lädt nicht'), el('p', {}, 'Bist du mit dem Internet verbunden? Deine Sammlung ist sicher gespeichert.'), el('button.knopf.blau', { style: 'margin-top:14px', onclick: () => location.reload() }, 'Noch einmal versuchen'))); return; }
  indexieren(); zaehlen(); navigator.storage?.persist?.().catch(() => {});
  try { offline = !!(await navigator.serviceWorker?.getRegistration()); } catch { }
  $('#buch').addEventListener('click', e => { if (e.target === e.currentTarget) e.currentTarget.close(); });
  let zuletzt = tag(); document.addEventListener('visibilitychange', () => { if (!document.hidden && tag() !== zuletzt) { zuletzt = tag(); if (!$('#buch').open) male(); } });
  male();
}
start();
