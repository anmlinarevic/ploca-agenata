/* Zajednička bočna navigacija ploče tvrtke (po odjelima) i popis agenata s odjelima.
 * Uključuje se na svakoj stranici; skriva staru gornju navigaciju (.zaglavlje .tabovi). */
(function () {
  'use strict';
  var IK = {
    pregled: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/>',
    prodaja: '<path d="M3 12V4h8l10 10-8 8L3 12z"/><circle cx="7.5" cy="8.5" r="1.3"/>',
    proizvodnja: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M8.2 7.8L20 18M8.2 16.2L20 6"/>',
    mreze: '<circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8.3 10.9l7.4-3.8M8.3 13.1l7.4 3.8"/>',
    financije: '<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v6c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6"/>',
    web: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z"/>',
    upiti: '<rect x="3.5" y="5.5" width="17" height="13" rx="2"/><path d="M4 7l8 6 8-6"/>',
    kalendar: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
    zadaci: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="M3.5 6l1.5 1.5L7.5 5M3.5 12l1.5 1.5 2.5-2.5M3.5 18l1.5 1.5 2.5-2.5"/>',
    agenti: '<rect x="5" y="7" width="14" height="12" rx="3"/><path d="M12 3v4M9 12h.01M15 12h.01M9.5 16h5"/>',
    izvori: '<path d="M9 7V3M15 7V3M7 7h10v4a5 5 0 0 1-10 0V7zM12 16v5"/>',
    razgovor: '<path d="M4 5h16v11H10l-5 4v-4H4z"/><path d="M8 9.5h8M8 12.5h5"/>'
  };
  function ikona(ime, v) { v = v || 18; return '<svg width="' + v + '" height="' + v + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (IK[ime] || '') + '</svg>'; }

  var ODJELI = [
    { id: 'prodaja', naziv: 'Prodaja', href: '/prodaja.html' },
    { id: 'proizvodnja', naziv: 'Proizvodnja', href: '/skladiste.html' },
    { id: 'mreze', naziv: 'Mreže i marketing', href: '/mreze.html' },
    { id: 'financije', naziv: 'Financije', href: '/financije.html' },
    { id: 'web', naziv: 'Web', href: '/web.html' }
  ];
  var NAZIV_ODJELA = { uprava: 'Uprava' };
  ODJELI.forEach(function (o) { NAZIV_ODJELA[o.id] = o.naziv; });

  /* Agenti: postojeći (rade preko izvršitelja) i planirani. `vrsta`: 'ai' (Claude), 'pravila' (izračun ploče bez AI-ja), 'planiran'. */
  var AGENTI = [
    { id: 'koordinator', kod: 'KO', naziv: 'Koordinator', odjeli: ['uprava'], vrsta: 'ai', opis: 'Jedini sugovornik: primi tvoju poruku, da posao agentu koji ga može napraviti i javi rezultat. Piše i tjedni sažetak za upravu.' },
    { id: 'konkurencija', kod: 'KN', naziv: 'Konkurencija', odjeli: ['prodaja', 'mreze'], vrsta: 'ai', opis: 'Cijene i ponuda drugih. Način traženja konkurencije se redefinira.' },
    { id: 'seo', kod: 'SE', naziv: 'SEO', odjeli: ['mreze', 'web'], vrsta: 'ai', opis: 'Ključne riječi i Google.' },
    { id: 'ai', kod: 'AI', naziv: 'AI vidljivost', odjeli: ['mreze'], vrsta: 'ai', opis: 'Spominju li nas AI asistenti.' },
    { id: 'sadrzaj', kod: 'SA', naziv: 'Sadržaj', odjeli: ['mreze'], vrsta: 'ai', opis: 'Objave, vodiči i tekstovi.' },
    { id: 'lokalno', kod: 'LO', naziv: 'Lokalno', odjeli: ['mreze', 'prodaja'], vrsta: 'ai', opis: 'Recenzije, partneri i lokalni imenici.' },
    { id: 'materijal', kod: 'NA', naziv: 'Nabava', odjeli: ['proizvodnja', 'financije'], vrsta: 'ai', opis: 'Svaki dan pogleda stranice dobavljača koje pratiš: nova tkanina, popust. Ne naručuje i ne plaća.' },
    { id: 'oglasi', kod: 'OG', naziv: 'Oglasi', odjeli: ['mreze'], vrsta: 'ai', opis: 'Predlaže plaćene kampanje; strop odobravaš ti.' },
    { id: 'marketing', kod: 'VM', naziv: 'Voditelj marketinga', odjeli: ['mreze', 'uprava'], vrsta: 'ai', opis: 'Vodi marketing: plan, gdje ide nova stranica, mjerenje, kampanje; daje posao ostalima.' },
    { id: 'claude', kod: 'CL', naziv: 'Opći zadatak', odjeli: ['web'], vrsta: 'ai', opis: 'Opći zadatak; koordinator ga daje agentu koji ga može napraviti.' },
    { id: 'planer', kod: 'PL', naziv: 'Planer narudžbi', odjeli: ['prodaja', 'proizvodnja'], vrsta: 'pravila', opis: 'Kalendar, kapacitet šivanja i upozorenja na rokove i naplatu. Izračun ploče, bez troška.' },
    { id: 'skladiste', kod: 'SK', naziv: 'Stanje skladišta', odjeli: ['proizvodnja'], vrsta: 'pravila', opis: 'Stanje tkanina i materijala prema tvojim upisima, s upozorenjem kad je pri dnu. Izračun ploče, bez troška.' },
    { id: 'analiticar', kod: 'AM', naziv: 'Analitičar mreža', odjeli: ['mreze'], vrsta: 'ai', opis: 'Tjedno: što se na Instagramu i Facebooku promijenilo, zašto i što isprobati. Radi samo s brojkama s ploče.' },
    { id: 'upiti', kod: 'UP', naziv: 'Upiti', odjeli: ['prodaja'], vrsta: 'ai', opis: 'Priprema nacrte odgovora na upite (mail i poruke s mreža). Šalješ ih ti.' },
    { id: 'trendovi', kod: 'TR', naziv: 'Trendovi', odjeli: ['mreze'], vrsta: 'ai', opis: 'Mjesečno: sezonske teme i formati koje vrijedi isprobati.' },
    { id: 'kreator', kod: 'KS', naziv: 'Kreator objava', odjeli: ['mreze'], vrsta: 'planiran', opis: 'Claude u zakazanim sesijama izrađuje tjedni plan i objave za TikTok; ti ih odobravaš na stranici Objave.' },
    { id: 'financije', kod: 'FI', naziv: 'Financije', odjeli: ['financije', 'uprava'], vrsta: 'ai', opis: 'Mjesečna analiza prihoda, troškova, praga i rokova. Ne pomiče novac.' },
    { id: 'web', kod: 'RS', naziv: 'Razvoj stranice', odjeli: ['web'], vrsta: 'ai', opis: 'Izmjene stranice kao pull request; spajaš ih ti.' },
    { id: 'propisi', kod: 'PR', naziv: 'Propisi i obveze', odjeli: ['financije', 'uprava'], vrsta: 'ai', opis: 'Mjesečna provjera rokova i pragova iz službenih izvora.' }
  ];
  var AG = {}; AGENTI.forEach(function (a) { AG[a.id] = a; });
  function odjelAgenta(id) { return (AG[id] && AG[id].odjeli[0]) || 'uprava'; }

  function aktivno() {
    var p = location.pathname.replace(/\/index\.html$/, '/'), h = location.hash.slice(1);
    if (p === '/') {
      if (['svi', 'odluke', 'zadaci'].indexOf(h) >= 0) return 'svi';
      if (h === 'agenti') return 'agenti';
      if (h === 'brojke' || h === 'konkurencija') return 'prodaja';
      if (h === 'napredak') return 'mreze';
      return 'pregled';
    }
    var m = { '/leadovi.html': 'leadovi', '/cjenik.html': 'cjenik', '/kampanje.html': 'kampanje', '/objave.html': 'objave', '/knjiznica.html': 'knjiznica',
      '/zakazano.html': 'zakazano', '/propisi.html': 'propisi', '/konekcije.html': 'konekcije', '/izvjestaji.html': 'izvjestaji', '/prodaja.html': 'prodaja', '/skladiste.html': 'proizvodnja', '/mreze.html': 'mreze', '/financije.html': 'financije', '/web.html': 'web', '/kalendar.html': 'kalendar', '/izvori.html': 'izvori', '/upiti.html': 'upiti' };
    return m[p] || m[p + '.html'] || ''; // hosting skida .html (/mreze.html → /mreze)
  }
  /* Tri odjela kao u prototipu: svaki ima traku s karticama (stranice odjela). */
  var IK2 = {
    pregled: '<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>',
    izvjestaji: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h7"/>',
    prodaja: '<path d="M17 6.5A7 7 0 1 0 17 17.5"/><path d="M4 10h9M4 14h8"/>',
    marketing: '<path d="M3 10v4h4l8 4V6l-8 4H3z"/><path d="M18 9a4 4 0 0 1 0 6M8 15l1 5h3"/>',
    operations: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2"/>',
    konekcije: '<path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4"/>'
  };
  function ik2(n) { return '<svg class="ik" viewBox="0 0 24 24" aria-hidden="true">' + IK2[n] + '</svg>'; }
  var NAV = [
    { id: 'prodaja', naziv: 'Prodaja i financije', ton: '#2f6a4c', opis: 'Upiti iz svih kanala, leadovi od prvog klika do uplate, cjenik i novac.',
      s: [['upiti', 'Upiti', '/upiti.html'], ['leadovi', 'Leadovi', '/leadovi.html'], ['prodaja', 'Prodaja', '/prodaja.html'], ['cjenik', 'Cjenik', '/cjenik.html'], ['financije', 'Financije', '/financije.html']] },
    { id: 'marketing', naziv: 'Marketing', ton: '#a33a6b', opis: 'Mreže, kampanje, objave, knjižnica materijala i web stranice.',
      s: [['mreze', 'Mreže', '/mreze.html'], ['kampanje', 'Kampanje', '/kampanje.html'], ['objave', 'Objave', '/objave.html'], ['knjiznica', 'Knjižnica', '/knjiznica.html'], ['web', 'Web', '/web.html']] },
    { id: 'operations', naziv: 'Operations', ton: '#2f5f8f', opis: 'Zadaci i odluke, zakazano, narudžbe, proizvodnja, propisi i agenti.',
      s: [['svi', 'Zadaci i odluke', '/#svi'], ['zakazano', 'Zakazano', '/zakazano.html'], ['kalendar', 'Kalendar narudžbi', '/kalendar.html'], ['proizvodnja', 'Proizvodnja', '/skladiste.html'], ['propisi', 'Propisi i obveze', '/propisi.html'], ['agenti', 'Agenti', '/#agenti']] }
  ];
  var BROJEVI = {};
  function odjelZa(a) { for (var i = 0; i < NAV.length; i++) for (var j = 0; j < NAV[i].s.length; j++) if (NAV[i].s[j][0] === a) return NAV[i]; return null; }
  function crtaj() {
    var a = aktivno(), od = odjelZa(a);
    function gumb(id, naziv, href, ik, a) { return '<a class="nav" href="' + href + '"' + (a === id ? ' aria-current="page"' : '') + '>' + ik2(ik) + '<span class="t">' + naziv + '</span></a>'; }
    var el = document.getElementById('bocna-nav');
    if (!el) return;
    el.innerHTML = '<div class="vrhnav">' + gumb('pregled', 'Pregled', '/', 'pregled', a) + gumb('izvjestaji', 'Izvještaji', '/izvjestaji.html', 'izvjestaji', a) + '</div>' +
      NAV.map(function (o) {
        var br = BROJEVI[o.id] ? '<span class="br">' + BROJEVI[o.id] + '</span>' : '';
        return '<a class="nav nav-odjel" style="--ton:' + o.ton + '" href="' + o.s[0][2] + '"' + (od === o ? ' aria-current="page"' : '') + '>' + ik2(o.id) + '<span class="t">' + o.naziv + '</span>' + br + '</a>';
      }).join('') +
      '<div class="koordgumb">' + gumb('konekcije', 'Konekcije', '/konekcije.html', 'konekcije', a) + gumb('izvori', 'Izvori i pravila', '/izvori.html', 'konekcije', a) + '</div>';
    crtajKartice(a, od);
  }
  /* Zaglavlje kao u prototipu: ime odjela, opis i traka kartica. Sve ostalo uz naslov (gumbi, stanje veze, podnaslov)
   * seli ispod zaglavlja, da traka kartica na svakoj stranici bude na istoj visini. Pregled koristi vlastitu traku (#u-tabovi). */
  function crtajKartice(a, od) {
    var stara = document.getElementById('kartice-odjela'); if (stara) stara.remove();
    var staraOpis = document.getElementById('opis-odjela'); if (staraOpis) staraOpis.remove();
    var h1 = document.querySelector('.zaglavlje h1'), zag = document.querySelector('.zaglavlje'), traka = document.getElementById('u-tabovi');
    var pregled = !od && (a === 'pregled' || a === 'izvjestaji') && !!traka;
    if (traka) traka.hidden = !pregled;
    if (!h1 || !zag || (!od && !pregled)) { if (zag) { zag.classList.remove('s-tabovima'); zag.style.minHeight = ''; } uskladiVisinu(); return; }
    var nad = document.querySelector('.zaglavlje .nadnaslov');
    if (od) {
      var stranica = od.s.filter(function (t) { return t[0] === a; })[0];
      if (nad && nad.firstChild && nad.firstChild.nodeType === 3 && !nad.getAttribute('data-n')) { nad.firstChild.nodeValue = stranica[1] + ' · '; nad.setAttribute('data-n', '1'); }
      h1.textContent = od.naziv;
    }
    var p = document.createElement('p'); p.id = 'opis-odjela'; p.className = 'opis-odjela';
    var mo = document.querySelector('meta[name="opis-stranice"]');
    p.textContent = mo ? mo.content : od ? od.opis : a === 'izvjestaji' ? 'Zaključci tjedna i mjeseca.' : 'Brojke, što čeka tebe i što su agenti napravili.'; h1.parentNode.appendChild(p);
    var omot = zag.querySelector('.omot');
    if (od) {
      var t = document.createElement('div'); t.id = 'kartice-odjela'; t.className = 'tabbar'; t.setAttribute('role', 'tablist');
      t.innerHTML = od.s.map(function (x) { return '<a class="tabb" role="tab" href="' + x[2] + '" aria-selected="' + (x[0] === a) + '">' + x[1] + '</a>'; }).join('');
      omot.appendChild(t);
      // Mobitel: kartice su u jednom redu koji se pomiče vodoravno; otvorena kartica mora biti na ekranu.
      var akt = t.querySelector('[aria-selected="true"]'); if (akt && t.scrollWidth > t.clientWidth) t.scrollLeft = akt.offsetLeft - t.offsetLeft - 16;
    }
    var glavni = document.querySelector('main'), red = zag.querySelector('.red-zaglavlja');
    if (glavni && red) {
      var kut = document.getElementById('akcije-stranice');
      if (!kut) { kut = document.createElement('div'); kut.id = 'akcije-stranice'; kut.className = 'akcije-stranice'; glavni.insertBefore(kut, glavni.firstChild); }
      var naslovni = red.firstElementChild;
      Array.prototype.slice.call(naslovni.children).forEach(function (el) { if (el !== h1 && el.id !== 'opis-odjela' && !el.classList.contains('nadnaslov')) kut.appendChild(el); });
      Array.prototype.slice.call(red.children).forEach(function (el) { if (el !== naslovni) kut.appendChild(el); });
      Array.prototype.slice.call(omot.children).forEach(function (el) {
        if (el !== red && !el.classList.contains('tabbar') && !el.classList.contains('mtabovi') && !el.classList.contains('tabovi')) kut.appendChild(el);
      });
    }
    zag.classList.add('s-tabovima');
    uskladiVisinu();
  }
  /* Traka kartica završava na istoj visini kao crta ispod „Pregled / Izvještaji” u izborniku lijevo. */
  function uskladiVisinu() {
    var z = document.querySelector('.zaglavlje');
    if (z) requestAnimationFrame(function () {
      // Na mobitelu ostaje vidljiv samo red kartica: zaglavlje se podigne za visinu naslova i opisa.
      var kartice = [].filter.call(z.querySelectorAll('.tabbar'), function (k) { return k.offsetHeight > 0; })[0], odmak = window.innerWidth <= 640 && kartice ? kartice.offsetTop : 0;
      document.documentElement.style.setProperty('--odmak-zaglavlja', odmak + 'px');
      document.documentElement.style.setProperty('--visina-zaglavlja', (z.offsetHeight - odmak) + 'px');
    });
    var zag = document.querySelector('.zaglavlje.s-tabovima'), v = document.querySelector('.bocna-nav .vrhnav');
    if (!zag || !v) return;
    zag.style.minHeight = window.innerWidth > 900 ? Math.round(v.getBoundingClientRect().bottom + (document.querySelector('.bocna') ? document.querySelector('.bocna').scrollTop : 0)) + 'px' : '';
  }
  window.addEventListener('resize', uskladiVisinu);
  function brojevi() {
    fetch('/api/upiti', { headers: { accept: 'application/json' } }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      if (!d || !d.upiti) return;
      BROJEVI.prodaja = d.upiti.filter(function (u) { return u.stanje === 'ceka_odgovor' || u.podsjetnik; }).length || '';
      crtaj();
    }).catch(function () {});
  }
  function umetni() {
    if (document.getElementById('bocna')) return;
    var as = document.createElement('aside');
    as.className = 'bocna'; as.id = 'bocna'; as.setAttribute('aria-label', 'Odjeli');
    as.innerHTML = '<a class="marka" href="/"><img src="/logo.webp" alt="" width="56" height="56"><span><b>Piccolini Play</b><span>Ploča tvrtke</span></span></a><nav class="bocna-nav" id="bocna-nav"></nav>';
    document.body.insertBefore(as, document.body.firstChild);
    crtaj();
    brojevi();
  }
  document.documentElement.classList.add('ima-bocnu');
  if (document.body) umetni(); else document.addEventListener('DOMContentLoaded', umetni);
  window.addEventListener('hashchange', crtaj);

  /* ── Razgovor s koordinatorom: gumb i ladica na svakoj stranici ──
   * Vlasnik piše samo koordinatoru; koordinator daje posao agentima, a obavijesti o gotovom poslu stižu ovdje. */
  var TEN = null;
  try { TEN = localStorage.getItem('tenant'); } catch (e) {}
  function api(metoda, put, tijelo) {
    var h = {};
    if (tijelo !== undefined) h['content-type'] = 'application/json';
    if (TEN) h['x-tenant'] = TEN;
    return fetch(put, { method: metoda, headers: h, credentials: 'same-origin', body: tijelo !== undefined ? JSON.stringify(tijelo) : undefined })
      .then(function (r) {
        return r.text().then(function (t) {
          var d = {}; try { d = JSON.parse(t); } catch (e) {}
          if (!r.ok) throw new Error(d.greska || (r.status === 401 || r.status === 403 ? 'Nemaš pristup. Osvježi stranicu i prijavi se ponovno.' : 'Greška ' + r.status));
          return d;
        });
      });
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  /* Tekst koordinatora: bez HTML-a; **masno** postaje podebljano, oznake naslova (##) se skidaju, retci ostaju. */
  function oblik(t) { return esc(t).replace(/^#+\s*/gm, '').replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>').replace(/`([^`\n]+)`/g, '$1'); }
  function kad(k) { var d = new Date(k); return isNaN(d) ? '' : d.getDate() + '. ' + (d.getMonth() + 1) + '. ' + d.getHours() + ':' + (d.getMinutes() < 10 ? '0' : '') + d.getMinutes(); }
  function agenataRadi(n) { return n === 1 ? 'Jedan agent radi' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? n + ' agenta rade' : n + ' agenata radi'; }

  var KO = { otvoren: false, poruke: null, radi: false, agenti: 0, timer: null, salje: false, fokus: null, dolje: true, snimka: null, prepisuje: false };
  // Diktiranje: preglednik samo snima, a govor u tekst pretvara Whisper na Cloudflareu (/api/diktat). Ne ovisi o
  // ugrađenom prepoznavanju govora u pregledniku, koje u Edgeu, Braveu i na tvrtkinim računalima često ne radi.
  var MOZE_SNIMATI = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder && (window.AudioContext || window.webkitAudioContext));
  var MAX_SNIMKA_S = 120;

  function umetniKoordinatora() {
    if (document.getElementById('koord')) return;
    var g = document.createElement('button');
    g.type = 'button'; g.className = 'koord-gumb'; g.id = 'koord-gumb'; g.setAttribute('data-koordinator', '');
    g.innerHTML = ikona('razgovor', 18) + '<span>Koordinator</span><i class="koord-tocka" hidden title="Koordinator ili agent radi"></i>';
    var pr = document.createElement('div'); pr.className = 'koord-prekrivac'; pr.id = 'koord-prekrivac'; pr.hidden = true;
    var as = document.createElement('aside');
    as.className = 'koord'; as.id = 'koord'; as.hidden = true;
    as.setAttribute('role', 'dialog'); as.setAttribute('aria-modal', 'true'); as.setAttribute('aria-labelledby', 'koord-naslov');
    as.innerHTML = '<div class="koord-glava"><div class="red"><h2 id="koord-naslov">Koordinator</h2><button class="btn malo" type="button" id="koord-zatvori">Zatvori</button></div>' +
      '<span class="sitno">Napiši što treba napraviti. Koordinator daje posao agentu koji to može, a kad je gotovo, javlja se ovdje. Ništa se ne objavljuje ni ne šalje bez tebe.</span></div>' +
      '<div class="koord-poruke" id="koord-poruke"></div>' +
      '<form class="koord-unos" id="koord-forma" novalidate><label class="sitno" for="koord-tekst">Poruka koordinatoru</label>' +
      '<textarea id="koord-tekst" placeholder="Npr. Napiši nacrt vodiča o poklonu za krštenje i javi mi kad je gotov."></textarea>' +
      '<div class="koord-dno"><span class="poruka" id="koord-status" aria-live="polite"></span><span class="kontrole">' +
      (MOZE_SNIMATI ? '<button class="btn" type="button" id="koord-govor" aria-pressed="false" title="Snimi govor; tekst se upiše u polje, a šalješ ga ti">Diktiraj</button>' : '') +
      '<button class="btn glavni" type="submit" id="koord-posalji">Pošalji</button></span></div></form>';
    document.body.appendChild(g); document.body.appendChild(pr); document.body.appendChild(as);
    document.getElementById('koord-forma').addEventListener('submit', function (e) { e.preventDefault(); posalji(); });
    document.getElementById('koord-tekst').addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); posalji(); }
    });
    document.getElementById('koord-zatvori').addEventListener('click', zatvoriKoordinatora);
    pr.addEventListener('click', zatvoriKoordinatora);
    if (MOZE_SNIMATI) document.getElementById('koord-govor').addEventListener('click', diktiraj);
    ucitajRazgovor();
  }
  function status(t, vrsta) { var el = document.getElementById('koord-status'); if (el) { el.textContent = t || ''; el.className = 'poruka' + (vrsta ? ' ' + vrsta : ''); } }

  function crtajRazgovor() {
    var t = document.querySelector('#koord-gumb .koord-tocka');
    if (t) t.hidden = !(KO.radi || KO.agenti);
    var el = document.getElementById('koord-poruke');
    if (!el || !KO.otvoren) return;
    var h = KO.poruke === null ? '<p class="prazno">Učitavam razgovor…</p>' : KO.poruke.length ? KO.poruke.map(function (m) {
      var tko = m.tko === 'koordinator' ? 'Koordinator · ' : m.tko === 'ploca' ? 'Ploča · ' : '';
      return '<div class="koord-poruka ' + esc(m.tko) + '">' + oblik(m.tekst) + '<span class="kad">' + tko + esc(kad(m.kad)) + '</span></div>';
    }).join('') : '<p class="prazno">Još nema poruka. Napiši što treba napraviti; ne moraš znati koji agent to radi.</p>';
    if (KO.radi) h += '<p class="koord-pise">Koordinator radi…</p>';
    else if (KO.agenti) h += '<p class="koord-pise">' + agenataRadi(KO.agenti) + ' na tvom zadatku. Javit će se ovdje.</p>';
    var naDnu = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    el.innerHTML = h;
    if (naDnu || KO.dolje) { el.scrollTop = el.scrollHeight; KO.dolje = false; }
  }
  function planiraj() {
    clearTimeout(KO.timer);
    var ms = KO.radi ? 3000 : KO.agenti ? (KO.otvoren ? 8000 : 20000) : KO.otvoren ? 30000 : 0;
    if (ms) KO.timer = setTimeout(function () { if (!document.hidden) ucitajRazgovor(); else planiraj(); }, ms);
  }
  function ucitajRazgovor() {
    return api('GET', '/api/razgovor').then(function (d) {
      var bilo = KO.poruke ? KO.poruke.length : -1;
      KO.poruke = d.poruke || []; KO.radi = !!d.koordinatorRadi; KO.agenti = d.agentiRade || 0;
      if (KO.poruke.length !== bilo) KO.dolje = true;
      crtajRazgovor(); planiraj();
      if (bilo >= 0 && KO.poruke.length !== bilo) document.dispatchEvent(new CustomEvent('ploca:razgovor'));
    }).catch(function (e) { status(e.message || 'Razgovor se ne može učitati.', 'greska'); planiraj(); });
  }
  function otvoriKoordinatora(tekst) {
    umetniKoordinatora();
    KO.otvoren = true; KO.dolje = true; KO.fokus = document.activeElement;
    document.getElementById('koord').hidden = false; document.getElementById('koord-prekrivac').hidden = false;
    document.documentElement.classList.add('koord-otvoren');
    var ta = document.getElementById('koord-tekst');
    if (tekst) ta.value = tekst;
    crtajRazgovor(); ucitajRazgovor();
    ta.focus();
  }
  function zatvoriKoordinatora() {
    var as = document.getElementById('koord');
    if (!as || as.hidden) return;
    zaustaviSnimanje(true);
    KO.otvoren = false; as.hidden = true; document.getElementById('koord-prekrivac').hidden = true;
    document.documentElement.classList.remove('koord-otvoren');
    planiraj();
    if (KO.fokus && KO.fokus.focus) KO.fokus.focus();
  }
  function posalji() {
    var ta = document.getElementById('koord-tekst'), gumb = document.getElementById('koord-posalji'), t = ta.value.trim();
    if (KO.salje) return;
    if (KO.snimka || KO.prepisuje) { status('Prvo klikni „Gotovo” i pričekaj da se tekst upiše.', 'greska'); return; }
    if (!t) { status('Napiši poruku.', 'greska'); ta.focus(); return; }
    KO.salje = true; gumb.disabled = true; status('Šaljem…');
    api('POST', '/api/razgovor', { tekst: t.slice(0, 4000) }).then(function (d) {
      ta.value = ''; status(d.greska || '', d.greska ? 'greska' : ''); KO.dolje = true;
      return ucitajRazgovor();
    }).catch(function (e) { status(e.message || 'Poruka nije poslana. Pokušaj ponovno.', 'greska'); })
      .then(function () { KO.salje = false; gumb.disabled = false; });
  }
  /* Diktiranje u tri koraka: snimi (MediaRecorder) → pretvori u WAV 16 kHz mono (Whisper ga sigurno čita) → /api/diktat.
   * Tekst se dopisuje u polje; poruku šalješ ti, tek na „Pošalji”. */
  function gumbGovor(tekst, pritisnut, iskljucen) {
    var g = document.getElementById('koord-govor');
    if (!g) return;
    g.textContent = tekst; g.setAttribute('aria-pressed', pritisnut ? 'true' : 'false'); g.disabled = !!iskljucen;
  }
  function diktiraj() {
    if (KO.snimka) { zaustaviSnimanje(false); return; }
    if (KO.prepisuje) return;
    status('Otvaram mikrofon…');
    navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }).then(function (tok) {
      var dijelovi = [], rec = new MediaRecorder(tok), pocetak = Date.now();
      var s = { rec: rec, tok: tok, odbaci: false };
      s.sat = setInterval(function () {
        var sek = Math.round((Date.now() - pocetak) / 1000);
        status('Snimam ' + Math.floor(sek / 60) + ':' + ('0' + sek % 60).slice(-2) + ' · pričaj, pa klikni „Gotovo”.');
        if (sek >= MAX_SNIMKA_S) zaustaviSnimanje(false);
      }, 500);
      rec.ondataavailable = function (e) { if (e.data && e.data.size) dijelovi.push(e.data); };
      rec.onstop = function () {
        tok.getTracks().forEach(function (t) { t.stop(); });
        if (!s.odbaci) prepisi(new Blob(dijelovi, { type: rec.mimeType || 'audio/webm' }));
      };
      KO.snimka = s;
      rec.start(1000);
      gumbGovor('Gotovo', true, false);
      status('Snimam 0:00 · pričaj, pa klikni „Gotovo”.');
    }).catch(function (e) {
      status(e && e.name === 'NotAllowedError' ? 'Preglednik nema dopuštenje za mikrofon. Dopusti ga kod ikone lokota u adresnoj traci.'
        : e && e.name === 'NotFoundError' ? 'Preglednik ne vidi nijedan mikrofon.' : 'Mikrofon se ne može otvoriti: ' + ((e && e.message) || 'nepoznata greška') + '.', 'greska');
    });
  }
  /* odbaci = true kad se ladica zatvori usred snimanja: snimka se ne šalje. */
  function zaustaviSnimanje(odbaci) {
    var s = KO.snimka;
    if (!s) return;
    KO.snimka = null; s.odbaci = !!odbaci; clearInterval(s.sat);
    if (s.rec.state !== 'inactive') s.rec.stop(); else s.tok.getTracks().forEach(function (t) { t.stop(); });
    gumbGovor('Diktiraj', false, !odbaci);
    if (odbaci) status('');
  }
  function prepisi(blob) {
    var ta = document.getElementById('koord-tekst'), Ctx = window.AudioContext || window.webkitAudioContext, ctx = new Ctx();
    KO.prepisuje = true; gumbGovor('Diktiraj', false, true); status('Pretvaram govor u tekst…');
    var BEZ_ZVUKA = 'Snimka nema zvuka: mikrofon ne daje signal. Provjeri koji je mikrofon odabran u pregledniku (ikona lokota u adresnoj traci) ili u Windowsima.';
    (blob.size < 500 ? Promise.reject(new Error(BEZ_ZVUKA)) : blob.arrayBuffer())
      .then(function (buf) { return ctx.decodeAudioData(buf).catch(function () { throw new Error(BEZ_ZVUKA); }); })
      .then(function (zvuk) { ctx.close(); return uWav(zvuk); })
      .then(function (wav) {
        if (wav.tiho) throw new Error(BEZ_ZVUKA);
        if (wav.sekundi < 0.6) throw new Error('Snimka je prekratka. Klikni „Diktiraj”, pričaj, pa „Gotovo”.');
        return api('POST', '/api/diktat', { audio: wav.base64 });
      })
      .then(function (d) {
        var t = (d.tekst || '').trim();
        if (!t) { status('Nisam razumio ništa. Pokušaj ponovno, malo bliže mikrofonu.', 'greska'); return; }
        ta.value = (ta.value.trim() ? ta.value.replace(/\s*$/, ' ') : '') + t;
        status('Tekst je upisan. Provjeri ga i klikni „Pošalji”.', 'ok');
        ta.focus();
      })
      .catch(function (e) { try { ctx.close(); } catch (x) { /* već zatvoren */ } status((e && e.message) || 'Diktiranje nije uspjelo.', 'greska'); })
      .then(function () { KO.prepisuje = false; gumbGovor('Diktiraj', false, false); });
  }
  /* Zvuk preglednika → mono 16 kHz, 16-bitni PCM WAV u base64. Javlja i je li snimka tiha (krivi mikrofon). */
  function uWav(zvuk) {
    var HZ = 16000, n = Math.max(1, Math.ceil(zvuk.duration * HZ));
    var Off = window.OfflineAudioContext || window.webkitOfflineAudioContext, off = new Off(1, n, HZ);
    var izvor = off.createBufferSource(); izvor.buffer = zvuk; izvor.connect(off.destination); izvor.start(0);
    return off.startRendering().then(function (r) {
      var uz = r.getChannelData(0), vrh = 0, i;
      var bajtovi = new Uint8Array(44 + uz.length * 2), dv = new DataView(bajtovi.buffer);
      function pisi(o, s) { for (var k = 0; k < s.length; k++) dv.setUint8(o + k, s.charCodeAt(k)); }
      pisi(0, 'RIFF'); dv.setUint32(4, 36 + uz.length * 2, true); pisi(8, 'WAVE'); pisi(12, 'fmt ');
      dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, HZ, true);
      dv.setUint32(28, HZ * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); pisi(36, 'data'); dv.setUint32(40, uz.length * 2, true);
      for (i = 0; i < uz.length; i++) {
        var v = Math.max(-1, Math.min(1, uz[i])); if (Math.abs(v) > vrh) vrh = Math.abs(v);
        dv.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true);
      }
      var bin = '';
      for (i = 0; i < bajtovi.length; i += 0x8000) bin += String.fromCharCode.apply(null, bajtovi.subarray(i, i + 0x8000));
      return { base64: btoa(bin), sekundi: uz.length / HZ, tiho: vrh < 0.01 };
    });
  }
  document.addEventListener('click', function (e) {
    var k = e.target.closest && e.target.closest('[data-koordinator]');
    if (k) { e.preventDefault(); otvoriKoordinatora(k.getAttribute('data-koordinator') || ''); }
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && KO.otvoren) zatvoriKoordinatora(); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden && (KO.otvoren || KO.radi || KO.agenti)) ucitajRazgovor(); });
  if (document.body) umetniKoordinatora(); else document.addEventListener('DOMContentLoaded', umetniKoordinatora);

  window.PL = { osvjeziZaglavlje: function () { if (document.getElementById('bocna-nav')) crtaj(); }, ODJELI: ODJELI, NAZIV_ODJELA: NAZIV_ODJELA, AGENTI: AGENTI, AG: AG, odjelAgenta: odjelAgenta, ikona: ikona, otvoriKoordinatora: otvoriKoordinatora };
})();

/* Zajednički dropdown (BIRAC): isti izgled za razdoblje, račun, mrežu, filtere. Opcije su gumbi s istim data-atributima kao
 * nekadašnji gumbi, pa postojeći rukovatelji klikova rade bez izmjene. */
(function () {
  'use strict';
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var CSS = '.birac-red{display:inline-flex;flex-wrap:wrap;gap:8px;align-items:center}' +
    '.birac-red .plbl{font-size:11.5px;font-weight:600;letter-spacing:.1em;text-transform:uppercase;color:var(--ink-soft)}' +
    'details.birac{position:relative;border:0;padding:0}' +
    '.birac summary{list-style:none;cursor:pointer;border:1px solid var(--line-strong);border-radius:3px;background:var(--white);color:var(--ink);padding:6px 12px;font-size:14px;min-width:200px;min-height:36px;display:flex;justify-content:space-between;align-items:center;gap:10px;box-sizing:border-box}' +
    '.birac summary::-webkit-details-marker{display:none}.birac summary:hover{background:var(--accent-soft)}' +
    '.birac summary:focus-visible{outline:2px solid var(--accent);outline-offset:2px}' +
    '.birac .popis{position:absolute;left:0;top:calc(100% + 4px);width:max(100%,260px);max-width:min(340px,86vw);background:var(--white);border:1px solid var(--line-strong);border-radius:4px;box-shadow:0 10px 28px rgba(31,27,36,.18);padding:8px;display:grid;gap:6px;z-index:40}' +
    '.birac input[type=search]{-webkit-appearance:none;appearance:none;font:inherit;color:var(--ink);background:var(--white);padding:7px 10px;border:1px solid var(--line);border-radius:3px;width:100%;box-sizing:border-box}' +
    '.birac input[type=search]:focus{outline:none;border-color:var(--line-strong);box-shadow:0 0 0 3px var(--accent-soft)}' +
    '.birac .opcije{display:grid;max-height:260px;overflow-y:auto}' +
    '.birac .opcije button{display:flex;align-items:center;justify-content:flex-start;box-sizing:border-box;width:100%;background:none;border:0;text-align:left;padding:0 10px;min-height:36px;line-height:1.2;border-radius:3px;cursor:pointer;font:inherit;font-size:14px;color:var(--ink);letter-spacing:0;text-transform:none;font-weight:400}' +
    '.birac .opcije button:hover:not(:disabled){background:var(--accent-soft)}' +
    '.birac .opcije button[aria-current="true"]{font-weight:600;background:var(--accent-soft)}' +
    '.birac .opcije button:disabled{opacity:.45;cursor:not-allowed}' +
    '.birac .nema{margin:4px 8px;font-size:13px;color:var(--ink-soft)}';
  var st = document.createElement('style'); st.id = 'birac-css'; st.textContent = CSS; document.head.appendChild(st);
  window.BIRAC = {
    /* o: { naslov, trenutno (neobavezno), opcije: [{ attr: 'data-x="y"', tekst, aktivno, disabled, title }], trazi (od koliko opcija se prikazuje tražilica, zadano 7) } */
    html: function (o) {
      var op = o.opcije || [], akt = op.filter(function (x) { return x.aktivno; })[0] || op[0] || { tekst: '' };
      var gumbi = op.map(function (x) {
        return '<button type="button" ' + (x.attr || '') + (x.aktivno ? ' aria-current="true"' : '') + (x.disabled ? ' disabled' : '') + (x.title ? ' title="' + esc(x.title) + '"' : '') + '>' + esc(x.tekst) + '</button>';
      }).join('');
      var trazi = op.length > (o.trazi || 7) ? '<input type="search" placeholder="Traži…" aria-label="Traži" autocomplete="off">' : '';
      return '<span class="birac-red">' + (o.naslov ? '<span class="plbl">' + esc(o.naslov) + '</span>' : '') + '<details class="birac"><summary>' + esc(o.trenutno != null ? o.trenutno : akt.tekst) + ' <span aria-hidden="true">▾</span></summary>' +
        '<div class="popis">' + trazi + '<div class="opcije">' + gumbi + '</div><p class="nema" hidden>Nema rezultata.</p></div></details></span>';
    }
  };
  document.addEventListener('click', function (e) {
    var opt = e.target.closest('.birac .opcije button');
    document.querySelectorAll('details.birac[open]').forEach(function (d) { if (opt ? d.contains(opt) : !d.contains(e.target)) d.open = false; });
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    var d = document.querySelector('details.birac[open]'); if (d) { d.open = false; var s = d.querySelector('summary'); if (s) s.focus(); }
  });
  document.addEventListener('input', function (e) {
    if (!e.target.matches || !e.target.matches('.birac input[type=search]')) return;
    var q = e.target.value.toLowerCase(), ima = false, p = e.target.closest('.popis');
    p.querySelectorAll('.opcije button').forEach(function (b) { var ok = b.textContent.toLowerCase().indexOf(q) >= 0; b.hidden = !ok; if (ok) ima = true; });
    p.querySelector('.nema').hidden = ima;
  });
  document.addEventListener('toggle', function (e) { if (e.target.classList && e.target.classList.contains('birac') && e.target.open) { var i = e.target.querySelector('input[type=search]'); if (i) i.focus(); } }, true);
})();
