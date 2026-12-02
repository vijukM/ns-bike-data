/* Strana „Praznici i događaji“ (javna, bez lozinke): kalendar praznika, Kritičnih masa i važnih dana od 2021.

   Podaci: data/dogadjaji.json (python -m sajt.dogadjaji: praznici se računaju, Kritične mase iz objava NSBI, vreme
   Open-Meteo po danu) + istorija/grad_dnevno.json (biciklisti po brojaču tog dana).
   Prikazi: Mesec (mreža dana) · Godina (12 malih meseci) · Spisak (po godinama i mesecima). Filteri po vrsti i pretraga.
   Klik na dan: detalji — svi događaji tog dana, vreme (WMO šifra → ikonica), biciklisti prema običnom istom danu, .ics.
   „+ Dodaj“: događaj ili praznik se čuva SAMO u ovom pregledaču (localStorage „ns-dogadjaji“), dok nema baze. */
"use strict";

(async () => {
  const main = document.getElementById("sadrzaj");
  let D, G;
  try {
    [D, G] = await Promise.all([NS.json("dogadjaji.json", "data/"), NS.json("grad_dnevno.json").catch(() => null)]);
  } catch (e) { NS.greska(main, e); return; }

  const esc = NS.esc;
  // jezik: tekst podataka (naziv, opis, mesto, ruta) ima i engleski oblik (x.en); ne ide kroz rečnik (translate="no")
  const EN = typeof PREVOD !== "undefined" && PREVOD.en;
  const T = (s) => (EN ? PREVOD.t(s) : s);
  const tx = (x, k) => (EN && x.en && x.en[k] != null ? x.en[k] : x[k]);
  const god = (g) => (EN ? String(g) : `${g}.`);                          // „2025.“ na srpskom, „2025“ na engleskom
  const pod = (x, k) => `<span translate="no">${esc(tx(x, k))}</span>`;
  const ik = LJ.ik;
  const danasIso = () => new Date().toLocaleDateString("sv-SE", { timeZone: NS.TZ });
  const DANAS = danasIso();
  const KLJUC = "ns-dogadjaji", KLJUC_PRIKAZ = "ns-dogadjaji-prikaz", KLJUC_AUTOR = "ns-dogadjaji-autor";

  // ---------------------------------------------------------------- vrste događaja
  const TIPOVI = {
    drzavni: { t: "Državni praznik", b: "var(--danger)", ik: "star" },
    verski: { t: "Verski praznik", b: "var(--orange)", ik: "star" },
    kriticna_masa: { t: "Kritična masa", b: "var(--success)", ik: "bike" },
    biciklisticki: { t: "Biciklistički događaj", b: "var(--teal)", ik: "bike" },
    medjunarodni: { t: "Međunarodni dan", b: "var(--purple)", ik: "globe" },
    grad: { t: "Gradski događaj", b: "var(--primary)", ik: "pin" },
    podaci: { t: "Napomena o podacima", b: "var(--t-light)", ik: "alert" },
    vreme: { t: "Promena vremena", b: "var(--warning)", ik: "clock" },
  };
  // šta se može dodati (+ Dodaj) i koja polja ima
  const VRSTE_DODAVANJA = [
    ["kriticna_masa", "Kritična masa", "vožnja: datum, vreme okupljanja, mesto, tema i ruta"],
    ["biciklisticki", "Biciklistički događaj", "tribina, vožnja, bici bioskop, konferencija…"],
    ["grad", "Gradski događaj", "festival, zatvaranje ulice, blokada, manifestacija…"],
    ["drzavni", "Praznik", "državni ili verski praznik, neradni dan"],
    ["podaci", "Napomena o podacima", "kvar brojača, radovi, rupa u podacima…"],
  ];

  // ---------------------------------------------------------------- lokalni događaji (bez baze)
  const lokalni = () => { try { const x = JSON.parse(localStorage.getItem(KLJUC) || "[]"); return Array.isArray(x) ? x : []; } catch (e) { return []; } };
  const sacuvajLokalne = (l) => { try { localStorage.setItem(KLJUC, JSON.stringify(l)); return true; } catch (e) { return false; } };

  // ---------------------------------------------------------------- datumi
  const dodaj = NS.dodajDane;
  const iso2 = (g, m, d) => `${g}-${NS.dvaMesta(m)}-${NS.dvaMesta(d)}`;
  const danUN = (iso) => (NS.danUNedelji(iso) + 6) % 7;                          // pon = 0 … ned = 6
  const MES = NS.MESECI.map((m) => m[0].toUpperCase() + m.slice(1));
  const DANI_K = ["pon", "uto", "sre", "čet", "pet", "sub", "ned"];
  const razlika = (a, b) => NS.razlikaDana(a, b);
  /** Poslednji petak u mesecu (pravilo Kritične mase). */
  const poslednjiPetak = (g, m) => { let t = iso2(g, m, new Date(Date.UTC(g, m, 0)).getUTCDate()); while (NS.danUNedelji(t) !== 5) t = dodaj(t, -1); return t; };

  // ---------------------------------------------------------------- svi događaji → po danu
  function sviDogadjaji() {
    const lok = lokalni();
    const out = [...D.dogadjaji];
    for (const x of lok) {
      out.push({ ...x, lokalno: true });
      if (x.ponavlja) for (let g = 2021; g <= +DANAS.slice(0, 4) + 1; g++) {         // praznik svake godine
        if (g === +x.datum.slice(0, 4)) continue;
        out.push({ ...x, id: `${x.id}-${g}`, datum: `${g}${x.datum.slice(4)}`, do: x.do ? `${g}${x.do.slice(4)}` : undefined, lokalno: true, kopija: x.id });
      }
    }
    return out;
  }
  let SVI = sviDogadjaji();
  let poDanu = new Map();
  function rasporedi() {
    poDanu = new Map();
    for (const x of SVI) {
      const kraj = x.do || (x.do === null ? DANAS : x.datum);                       // do: null = traje i danas
      for (let t = x.datum, i = 0; t <= kraj && i < 400; t = dodaj(t, 1), i++) {
        if (!poDanu.has(t)) poDanu.set(t, []);
        poDanu.get(t).push(x);
      }
    }
    // u danu: prvo praznici, pa po vremenu (bez vremena na kraju)
    const red = Object.keys(TIPOVI);
    for (const l of poDanu.values()) l.sort((a, b) => (a.neradni ? 0 : 1) - (b.neradni ? 0 : 1) || (a.vreme || "99").localeCompare(b.vreme || "99") || red.indexOf(a.tip) - red.indexOf(b.tip));
  }
  rasporedi();

  // ---------------------------------------------------------------- vreme po danu (WMO šifra)
  const V = D.vreme;
  function vreme(iso) {
    if (!V) return null;
    const i = razlika(V.od, iso);
    const r = i >= 0 && i < V.dani.length ? V.dani[i] : null;
    if (!r) return null;
    const [sifra, tmax, tmin, pad, sneg, obl, sunce, vetar] = r;
    return { sifra, tmax, tmin, pad, sneg, obl, sunce, vetar, prognoza: iso >= V.prognoza_od };
  }
  const SVG = {
    sunce: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
    delimicno: '<path d="M12 2v2M4.93 4.93l1.41 1.41M20 12h2M19.07 4.93l-1.41 1.41M15.95 12.65a4 4 0 0 0-5.93-4.13"/><path d="M13 22H7a5 5 0 1 1 4.9-6H13a3 3 0 0 1 0 6Z"/>',
    oblak: '<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/>',
    magla: '<path d="M4 14.9A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.24"/><path d="M16 17H7M17 21H9"/>',
    rosulja: '<path d="M4 14.9A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.24"/><path d="M8 19v1M8 14v1M16 19v1M16 14v1M12 21v1M12 16v1"/>',
    kisa: '<path d="M4 14.9A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.24"/><path d="M16 14v6M8 14v6M12 16v6"/>',
    sneg: '<path d="M4 14.9A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.24"/><path d="M8 15h.01M8 19h.01M12 17h.01M12 21h.01M16 15h.01M16 19h.01"/>',
    grom: '<path d="M6 16.33A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 .5 8.97"/><path d="m13 12-3 5h4l-3 5"/>',
  };
  /** WMO šifra → [ikonica, opis, klasa boje]. */
  function opisVremena(s) {
    if (s == null) return null;
    if (s === 0) return ["sunce", "vedro", "v-sunce"];
    if (s === 1) return ["sunce", "pretežno vedro", "v-sunce"];
    if (s === 2) return ["delimicno", "delimično oblačno", "v-delimicno"];
    if (s === 3) return ["oblak", "oblačno", "v-oblak"];
    if (s === 45 || s === 48) return ["magla", "magla", "v-oblak"];
    if (s >= 51 && s <= 57) return ["rosulja", s >= 56 ? "ledena rosulja" : "rosulja", "v-kisa"];
    if (s === 61 || s === 80) return ["kisa", "slaba kiša", "v-kisa"];
    if (s === 63 || s === 81) return ["kisa", "kiša", "v-kisa"];
    if (s === 65 || s === 82) return ["kisa", "jaka kiša", "v-kisa"];
    if (s === 66 || s === 67) return ["kisa", "ledena kiša", "v-kisa"];
    if (s >= 71 && s <= 77 || s === 85 || s === 86) return ["sneg", s === 75 || s === 86 ? "jak sneg" : s === 71 ? "slab sneg" : "sneg", "v-sneg"];
    if (s >= 95) return ["grom", s > 95 ? "grmljavina sa gradom" : "grmljavina", "v-grom"];
    return ["oblak", "oblačno", "v-oblak"];
  }
  const ikonaVremena = (v, mala = true) => {
    const o = v && opisVremena(v.sifra);
    if (!o) return "";
    return `<span class="dg-vreme ${o[2]}${mala ? "" : " velika"}" title="${o[1]}${v.prognoza ? " · prognoza" : ""}" aria-label="${o[1]}">
      <svg class="ik" viewBox="0 0 24 24" aria-hidden="true">${SVG[o[0]]}</svg></span>`;
  };

  // ---------------------------------------------------------------- biciklisti po brojaču tog dana
  const indeksGrada = (iso) => (G ? razlika(G.od, iso) : -1);
  const praznikG = new Set(G ? G.praznik : []);
  function biciklisti(iso) {
    const i = indeksGrada(iso);
    if (!G || i < 0 || i >= G.v.length || G.v[i] == null || !G.n[i]) return null;
    const po = G.v[i] / G.n[i];
    // uobičajeno: isti dan u nedelji, isti mesec iste godine, bez praznika (prosek po brojaču)
    const w = NS.danUNedelji(iso), ym = iso.slice(0, 7);
    let z = 0, k = 0;
    for (let t = `${ym}-01`; t.slice(0, 7) === ym; t = dodaj(t, 1)) {
      const j = indeksGrada(t);
      if (t === iso || NS.danUNedelji(t) !== w || j < 0 || j >= G.v.length || G.v[j] == null || !G.n[j] || praznikG.has(j)) continue;
      z += G.v[j] / G.n[j]; k++;
    }
    return { po, ukupno: G.v[i], brojaca: G.n[i], obicno: k ? z / k : null, odnos: k ? (po / (z / k) - 1) * 100 : null };
  }

  // ---------------------------------------------------------------- stanje prikaza
  const st = (() => {
    let z = {};
    try { z = JSON.parse(localStorage.getItem(KLJUC_PRIKAZ) || "{}") || {}; } catch (e) { /* */ }
    const q = new URLSearchParams(location.search);
    const dan = /^\d{4}-\d{2}-\d{2}$/.test(q.get("dan") || "") ? q.get("dan") : null;
    const pocetak = dan || DANAS;
    return {
      prikaz: ["mesec", "godina", "spisak"].includes(q.get("prikaz")) ? q.get("prikaz") : ["mesec", "godina", "spisak"].includes(z.prikaz) ? z.prikaz : "mesec",
      g: +pocetak.slice(0, 4), m: +pocetak.slice(5, 7),
      tipovi: new Set(Array.isArray(z.tipovi) && z.tipovi.length ? z.tipovi.filter((t) => TIPOVI[t]) : Object.keys(TIPOVI)),
      upit: "", dan,
    };
  })();
  const pamti = () => { try { localStorage.setItem(KLJUC_PRIKAZ, JSON.stringify({ prikaz: st.prikaz, tipovi: [...st.tipovi] })); } catch (e) { /* */ } };
  const bez = (x) => String(x || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "dj");
  const tekstZaPretragu = (x) => [x, x.en || {}].map((y) => `${y.naziv || ""} ${y.opis || ""} ${y.mesto || ""} ${y.ruta || ""}`).join(" ");
  const vidljiv = (x) => st.tipovi.has(x.tip) && (!st.upit || bez(tekstZaPretragu(x)).includes(bez(st.upit)));
  const naDan = (iso) => (poDanu.get(iso) || []).filter(vidljiv);
  const neradan = (iso) => (poDanu.get(iso) || []).some((x) => x.neradni);
  const MIN_G = 2021, MAX_G = +DANAS.slice(0, 4) + 1;

  // ---------------------------------------------------------------- ukratko (KPI)
  function kpi() {
    const sledeci = SVI.filter((x) => x.neradni && x.datum >= DANAS).sort((a, b) => a.datum.localeCompare(b.datum))[0];
    const km = SVI.filter((x) => x.tip === "kriticna_masa" && !x.lokalno);
    const odrzane = km.filter((x) => x.status !== "otkazano" && x.datum <= DANAS);
    const otkazane = km.filter((x) => x.status === "otkazano");
    let slKm = SVI.filter((x) => x.tip === "kriticna_masa" && x.datum >= DANAS && x.status !== "otkazano").sort((a, b) => a.datum.localeCompare(b.datum))[0];
    let poPravilu = false;
    if (!slKm) {
      const [g, m] = [+DANAS.slice(0, 4), +DANAS.slice(5, 7)];
      let p = poslednjiPetak(g, m);
      if (p < DANAS) p = m === 12 ? poslednjiPetak(g + 1, 1) : poslednjiPetak(g, m + 1);
      slKm = { datum: p, naziv: "Kritična masa" }; poPravilu = true;
    }
    const g = +DANAS.slice(0, 4);
    const nerGod = new Set();
    for (const [t, l] of poDanu) if (t.startsWith(`${g}-`) && l.some((x) => x.neradni && !x.lokalno)) nerGod.add(t);
    const radnim = [...nerGod].filter((t) => danUN(t) < 5).length;
    const zaDana = (t) => { const n = razlika(DANAS, t); return n === 0 ? "danas" : n === 1 ? "sutra" : `za ${n} dana`; };
    const kartica = (boja, ikona, naslov, vrednost, opis, dan) => `<button type="button" class="kartica dg-kpi-k" ${dan ? `data-dan="${dan}"` : "disabled"} style="--kpi-boja:${boja}">
      <span class="dg-kpi-ik">${ik(ikona)}</span><span class="eyebrow">${naslov}</span><b>${vrednost}</b><small>${opis}</small></button>`;
    document.getElementById("dg-kpi").innerHTML =
      kartica("var(--danger)", "star", "Sledeći neradni dan", sledeci ? pod(sledeci, "naziv") : "—", sledeci ? `${NS.datumDug(sledeci.datum)} · ${zaDana(sledeci.datum)}` : "", sledeci && sledeci.datum) +
      kartica("var(--success)", "bike", "Sledeća Kritična masa", NS.datumDug(slKm.datum), poPravilu ? `po pravilu (poslednji petak) · ${zaDana(slKm.datum)} · potvrda na NSBI` : `${zaDana(slKm.datum)}${slKm.vreme ? ` · ${slKm.vreme}` : ""}`, slKm.datum) +
      kartica("var(--teal)", "trophy", "Kritičnih masa od 2021.", NS.broj(odrzane.length), `prema objavama NSBI · otkazano ${otkazane.length}`, null) +
      kartica("var(--purple)", "calendar", `Neradnih dana ${g}.`, NS.broj(nerGod.size), `${radnim} radnim danom (pon–pet)`, null);
    document.querySelectorAll("#dg-kpi [data-dan]").forEach((b) => b.addEventListener("click", () => otvoriDan(b.dataset.dan)));
  }

  // ---------------------------------------------------------------- alati (prikaz, navigacija, filteri, pretraga)
  function alati() {
    const el = document.getElementById("dg-alati");
    const broj = (t) => SVI.filter((x) => x.tip === t).length;
    el.innerHTML = `<div class="dg-red">
        <div class="segment" role="group" aria-label="Prikaz">${[["mesec", "Mesec"], ["godina", "Godina"], ["spisak", "Spisak"]]
          .map(([v, t]) => `<button type="button" data-prikaz="${v}" aria-pressed="${st.prikaz === v}">${t}</button>`).join("")}</div>
        <div class="dg-nav">
          <button type="button" class="ikonica-dugme" data-pomeri="-1" aria-label="Prethodno">${ik("chevron", "levo")}</button>
          <b class="dg-period" id="dg-period"></b>
          <button type="button" class="ikonica-dugme" data-pomeri="1" aria-label="Sledeće">${ik("chevron")}</button>
          <button type="button" class="dugme malo" data-danas>Danas</button>
        </div>
        <label class="dg-pretraga">${ik("search")}<input type="search" id="dg-upit" placeholder="Pretraži događaje (npr. most, nasip, Uskrs)…" aria-label="Pretraga događaja" value="${esc(st.upit)}"></label>
      </div>
      <div class="dg-red dg-filteri" role="group" aria-label="Vrste događaja">${Object.entries(TIPOVI).map(([k, x]) =>
        `<button type="button" class="cip" data-tip="${k}" style="--boja:${x.b}" aria-pressed="${st.tipovi.has(k)}"><i></i>${x.t}<span class="broj">${broj(k)}</span></button>`).join("")}
        <button type="button" class="dugme malo dg-svi" data-svi>${st.tipovi.size === Object.keys(TIPOVI).length ? "Samo praznici" : "Sve vrste"}</button></div>`;
    el.querySelectorAll("[data-prikaz]").forEach((b) => b.addEventListener("click", () => { st.prikaz = b.dataset.prikaz; pamti(); alati(); crtaj(); }));
    el.querySelectorAll("[data-pomeri]").forEach((b) => b.addEventListener("click", () => pomeri(+b.dataset.pomeri)));
    el.querySelector("[data-danas]").addEventListener("click", () => { st.g = +DANAS.slice(0, 4); st.m = +DANAS.slice(5, 7); crtaj(); });
    el.querySelectorAll("[data-tip]").forEach((b) => b.addEventListener("click", () => {
      const t = b.dataset.tip;
      if (st.tipovi.has(t)) st.tipovi.delete(t); else st.tipovi.add(t);
      if (!st.tipovi.size) st.tipovi.add(t);
      pamti(); alati(); crtaj();
    }));
    el.querySelector("[data-svi]").addEventListener("click", () => {
      st.tipovi = st.tipovi.size === Object.keys(TIPOVI).length ? new Set(["drzavni", "verski"]) : new Set(Object.keys(TIPOVI));
      pamti(); alati(); crtaj();
    });
    let tajmer;
    el.querySelector("#dg-upit").addEventListener("input", (e) => {
      clearTimeout(tajmer);
      tajmer = setTimeout(() => { st.upit = e.target.value.trim(); if (st.upit && st.prikaz !== "spisak") { st.prikaz = "spisak"; alati(); document.getElementById("dg-upit").focus(); } crtaj(); }, 200);
    });
  }
  function pomeri(k) {
    if (st.prikaz === "mesec") { st.m += k; if (st.m < 1) { st.m = 12; st.g--; } if (st.m > 12) { st.m = 1; st.g++; } } else st.g += k;
    st.g = Math.min(MAX_G, Math.max(MIN_G, st.g));
    crtaj();
  }

  // ---------------------------------------------------------------- prikazi
  const tacka = (x) => `<i class="dg-tacka" style="--c:${TIPOVI[x.tip] ? TIPOVI[x.tip].b : "var(--t-light)"}"></i>`;
  const oznakaDog = (x) => `<span class="dg-dog${x.status === "otkazano" ? " otkazano" : ""}${x.lokalno ? " lokalno" : ""}" translate="no" style="--c:${TIPOVI[x.tip] ? TIPOVI[x.tip].b : "var(--t-light)"}" title="${esc(tx(x, "naziv"))}">${esc(tx(x, "naziv"))}</span>`;

  function mesec() {
    const { g, m } = st;
    document.getElementById("dg-period").textContent = `${MES[m - 1]} ${g}.`;
    const prvi = iso2(g, m, 1), dana = new Date(Date.UTC(g, m, 0)).getUTCDate(), pomak = danUN(prvi);
    let html = `<div class="dg-mesec" role="grid" aria-label="${MES[m - 1]} ${g}.">${DANI_K.map((d, i) => `<div class="dg-dan-naslov${i >= 5 ? " vikend" : ""}" role="columnheader">${d}</div>`).join("")}`;
    for (let i = 0; i < pomak; i++) html += `<div class="dg-polje prazno" aria-hidden="true"></div>`;
    for (let d = 1; d <= dana; d++) {
      const t = iso2(g, m, d), l = naDan(t), v = vreme(t), b = biciklisti(t);
      const kl = ["dg-polje", danUN(t) >= 5 ? "vikend" : "", neradan(t) ? "neradni" : "", t === DANAS ? "danas" : "", t > DANAS ? "buduce" : "", l.length ? "ima" : ""].filter(Boolean).join(" ");
      html += `<button type="button" class="${kl}" data-dan="${t}" data-ne-prevodi="aria-label" aria-label="${esc(T(NS.datumDug(t)))}${l.length ? `: ${esc(l.map((x) => tx(x, "naziv")).join(", "))}` : ""}">
        <span class="dg-glava"><span class="dg-broj">${d}</span>${ikonaVremena(v)}${v && v.tmax != null ? `<span class="dg-temp">${Math.round(v.tmax)}°</span>` : ""}</span>
        <span class="dg-lista">${l.slice(0, 3).map(oznakaDog).join("")}${l.length > 3 ? `<span class="dg-jos">+${l.length - 3}</span>` : ""}</span>
        ${b ? `<span class="dg-bic" title="biciklista po brojaču tog dana">${ik("bike")}${NS.broj(Math.round(b.po))}</span>` : ""}</button>`;
    }
    html += "</div>";
    // događaji ovog meseca, ispod mreže (i na telefonu, gde se nazivi u poljima ne vide)
    const ovde = [];
    for (let d = 1; d <= dana; d++) for (const x of naDan(iso2(g, m, d))) if (x.datum === iso2(g, m, d) || d === 1) ovde.push([iso2(g, m, d), x]);
    html += `<div class="dg-ispod"><span class="eyebrow">${MES[m - 1]} ${g}. · ${ovde.length ? `${ovde.length} ${ovde.length === 1 ? "događaj" : "događaja"}` : "nema događaja za izabrane vrste"}</span>
      ${ovde.length ? `<ul class="dg-spisak-mali">${ovde.map(([t, x]) => redSpiska(t, x, true)).join("")}</ul>` : ""}</div>`;
    return html;
  }

  function godina() {
    const g = st.g;
    document.getElementById("dg-period").textContent = god(g);
    let html = `<div class="dg-godina">`;
    for (let m = 1; m <= 12; m++) {
      const prvi = iso2(g, m, 1), dana = new Date(Date.UTC(g, m, 0)).getUTCDate();
      let n = 0;
      let polja = Array.from({ length: danUN(prvi) }, () => `<i class="dg-mp prazno"></i>`).join("");
      for (let d = 1; d <= dana; d++) {
        const t = iso2(g, m, d), l = naDan(t);
        n += l.filter((x) => x.datum === t).length;
        polja += `<i class="dg-mp${neradan(t) ? " neradni" : ""}${t === DANAS ? " danas" : ""}${l.length ? " ima" : ""}" ${l.length ? `style="--c:${TIPOVI[l[0].tip] ? TIPOVI[l[0].tip].b : "var(--t-light)"}"` : ""} data-ne-prevodi="title" title="${esc(T(NS.datum(t)))}${l.length ? ` · ${esc(l.map((x) => tx(x, "naziv")).join(", "))}` : ""}">${d}</i>`;
      }
      html += `<button type="button" class="dg-mali-mesec" data-mesec="${m}"><span class="dg-mm-glava"><b>${MES[m - 1]}</b><small>${n ? `${n} ${n === 1 ? "događaj" : "događaja"}` : "—"}</small></span>
        <span class="dg-mm-dani">${["Po", "Ut", "Sr", "Če", "Pe", "Su", "Ne"].map((x) => `<i class="dg-mp naslov">${x}</i>`).join("")}${polja}</span></button>`;
    }
    return html + "</div>";
  }

  function redSpiska(t, x, kratko = false) {
    const v = vreme(t), b = biciklisti(t), o = v && opisVremena(v.sifra);
    const tip = TIPOVI[x.tip] || { t: "Događaj", b: "var(--t-light)" };
    const trajanje = x.do && x.do !== x.datum ? ` · do ${NS.datum(x.do)}` : x.do === null ? " · i dalje" : "";
    return `<li><button type="button" class="dg-red-spiska${x.status === "otkazano" ? " otkazano" : ""}" data-dan="${t}">
      <span class="dg-datum"><b>${+t.slice(8, 10)}.</b><small>${DANI_K[danUN(t)]}</small></span>
      <span class="dg-telo"><span class="dg-naziv">${tacka(x)}${pod(x, "naziv")}${x.status === "otkazano" ? ' <span class="znacka z-ne_radi">otkazano</span>' : ""}${x.lokalno ? ' <span class="znacka">lokalno</span>' : ""}${x.datum_procena ? ' <span class="znacka" title="objava ne navodi dan; uzet poslednji petak u mesecu">datum po pravilu</span>' : ""}</span>
        <small><span>${tip.t}</span>${trajanje ? `<span>${trajanje}</span>` : ""}${x.vreme ? `<span> · ${x.vreme}</span>` : ""}${x.mesto ? ` · ${pod(x, "mesto")}` : ""}</small>
        ${!kratko && x.opis ? `<small class="dg-opis">${pod(x, "opis")}</small>` : ""}</span>
      <span class="dg-desno">${o ? `${ikonaVremena(v)}<small>${v.tmax != null ? `${Math.round(v.tmax)}°` : ""}</small>` : ""}
        ${b && b.odnos != null ? `<small class="dg-odnos ${b.odnos >= 0 ? "plus" : "minus"}" title="biciklista po brojaču prema običnom istom danu u nedelji tog meseca">${NS.procenat(b.odnos)}</small>` : ""}</span></button></li>`;
  }

  function spisak() {
    document.getElementById("dg-period").textContent = st.upit ? "Pretraga" : god(st.g);
    const svi = [];
    for (const [t, l] of poDanu) for (const x of l) if (x.datum === t && vidljiv(x) && (st.upit || t.startsWith(`${st.g}-`))) svi.push([t, x]);
    svi.sort((a, b) => a[0].localeCompare(b[0]) || a[1].naziv.localeCompare(b[1].naziv));
    if (!svi.length) return `<p class="sitno dg-prazno">${st.upit ? `Nema događaja za „<span translate="no">${esc(st.upit)}</span>“.` : "Nema događaja za izabrane vrste u ovoj godini."}</p>`;
    let html = "", gm = "";
    for (const [t, x] of svi) {
      const k = t.slice(0, 7);
      if (k !== gm) { html += `${gm ? "</ul>" : ""}<h3 class="dg-mesec-naslov">${MES[+k.slice(5, 7) - 1]} ${k.slice(0, 4)}.</h3><ul class="dg-spisak">`; gm = k; }
      html += redSpiska(t, x);
    }
    return html + "</ul>";
  }

  function crtaj() {
    const el = document.getElementById("dg-prikaz");
    el.innerHTML = st.prikaz === "mesec" ? mesec() : st.prikaz === "godina" ? godina() : spisak();
    el.querySelectorAll("[data-dan]").forEach((b) => b.addEventListener("click", () => otvoriDan(b.dataset.dan)));
    el.querySelectorAll("[data-mesec]").forEach((b) => b.addEventListener("click", () => { st.m = +b.dataset.mesec; st.prikaz = "mesec"; pamti(); alati(); crtaj(); }));
    const u = new URL(location.href);
    u.searchParams.set("prikaz", st.prikaz);
    history.replaceState(null, "", u.pathname + u.search);
  }

  // ---------------------------------------------------------------- detalji dana
  let dlgDan = null;
  function otvoriDan(t) {
    if (!dlgDan) {
      dlgDan = document.createElement("dialog");
      dlgDan.className = "prijava dg-dijalog";
      dlgDan.setAttribute("aria-labelledby", "dg-dan-naslov");
      document.body.append(dlgDan);
      dlgDan.addEventListener("click", (e) => { if (e.target === dlgDan || e.target.closest("[data-zatvori]")) dlgDan.close(); });
    }
    const l = poDanu.get(t) || [], v = vreme(t), b = biciklisti(t), o = v && opisVremena(v.sifra);
    const dug = T(NS.datumDug(t));                                   // na engleskom: „Friday, 28 Mar 2025“
    const [danIme, datum] = dug.split(", ");
    const daniDo = razlika(DANAS, t);
    dlgDan.innerHTML = `<div class="prijava-glava"><div><span class="eyebrow"><span translate="no">${danIme}</span>${neradan(t) ? " · neradni dan" : ""}${daniDo > 0 ? ` · za ${daniDo} ${daniDo === 1 ? "dan" : "dana"}` : daniDo === 0 ? " · danas" : ""}</span><h2 id="dg-dan-naslov" translate="no">${datum}</h2></div>
        <button type="button" class="ikonica-dugme" data-zatvori aria-label="Zatvori">${ik("x")}</button></div>
      ${l.length ? `<ul class="dg-detalji">${l.map((x) => {
        const tip = TIPOVI[x.tip] || { t: "Događaj", b: "var(--t-light)" };
        return `<li style="--c:${tip.b}"><span class="eyebrow">${tip.t}${x.status === "otkazano" ? " · otkazano" : ""}${x.lokalno ? " · lokalno (samo u ovom pregledaču)" : ""}</span>
          <b>${pod(x, "naziv")}</b>
          ${x.do !== undefined && x.do !== x.datum ? `<small>${NS.datum(x.datum)} – ${x.do ? NS.datum(x.do) : "i dalje"}</small>` : ""}
          ${x.vreme || x.mesto ? `<small>${x.vreme ? `${ik("clock")}${x.vreme}${x.vreme_do ? `–${x.vreme_do}` : ""}` : ""}${x.mesto ? ` ${ik("pin")}${pod(x, "mesto")}` : ""}</small>` : ""}
          ${x.opis ? `<p>${pod(x, "opis")}</p>` : ""}
          ${x.ruta ? `<p class="sitno"><b>Ruta:</b> ${pod(x, "ruta")}</p>` : ""}
          ${x.ucesnika ? `<p class="sitno"><b>Učesnika:</b> ${esc(x.ucesnika)}</p>` : ""}
          ${x.datum_procena ? `<p class="sitno upozorenje-tekst"><span>Tačan dan nije naveden u objavi.</span> ${tx(x, "napomena_datuma") ? pod(x, "napomena_datuma") : "<span>Uzet je poslednji petak u mesecu, po pravilu Kritične mase.</span>"}</p>` : ""}
          ${x.kreirao ? `<p class="sitno"><span>Dodao/la:</span> <span translate="no">${esc(x.kreirao)}</span>${x.kreirano ? ` · ${NS.datum(x.kreirano.slice(0, 10))}` : ""}</p>` : ""}
          <span class="dg-akcije">${x.url ? `<a class="dugme malo" href="${esc(x.url)}" target="_blank" rel="noopener">${ik("external")}Izvor</a>` : ""}
            <button type="button" class="dugme malo" data-ics="${esc(x.id)}">${ik("calendar")}Dodaj u kalendar</button>
            ${x.lokalno ? `<button type="button" class="dugme malo" data-izmeni="${esc(x.kopija || x.id)}">${ik("olovka")}Izmeni</button>
              <button type="button" class="dugme malo opasno" data-obrisi="${esc(x.kopija || x.id)}">${ik("kanta")}Obriši</button>` : ""}</span></li>`;
      }).join("")}</ul>` : `<p class="sitno">Za ovaj dan nema praznika ni događaja.</p>`}
      <div class="dg-dan-podaci">
        <div><span class="eyebrow">${v && v.prognoza ? "Vreme · prognoza" : "Vreme"}</span>
          ${o ? `<div class="dg-vreme-red">${ikonaVremena(v, false)}<div><b>${o[1][0].toUpperCase() + o[1].slice(1)}</b>
            <small>${v.tmin != null ? `${NS.dec(v.tmin)} … ${NS.dec(v.tmax)} °C` : ""}${v.pad ? ` · ${NS.dec(v.pad)} mm` : ""}${v.sneg ? ` · sneg ${NS.dec(v.sneg)} cm` : ""}</small>
            <small>${v.sunce != null ? `sunce ${NS.dec(v.sunce)} h` : ""}${v.obl != null ? ` · oblačnost ${v.obl} %` : ""}${v.vetar != null ? ` · vetar do ${Math.round(v.vetar)} km/h` : ""}</small></div></div>`
            : `<p class="sitno">Nema podataka o vremenu za ovaj dan.</p>`}</div>
        <div><span class="eyebrow">Biciklisti</span>
          ${b ? `<div class="dg-bic-red"><b>${NS.broj(Math.round(b.po))}</b><small>po brojaču · ukupno ${NS.broj(b.ukupno)} na ${b.brojaca} ${b.brojaca === 1 ? "brojaču" : "brojača"}</small>
            ${b.odnos != null ? `<small class="dg-odnos ${b.odnos >= 0 ? "plus" : "minus"}">${NS.procenat(b.odnos)} prema običnom istom danu (${NS.broj(Math.round(b.obicno))})</small>` : ""}</div>`
            : `<p class="sitno">${t > DANAS ? "Dan još nije došao." : t === DANAS ? "Današnji broj je na strani Danas uživo." : "Za ovaj dan nema kompletnih podataka."}</p>`}
          <a class="sitno" href="${t === DANAS ? "danas" : `kalendar?dan=${t}`}">${t === DANAS ? "Danas uživo →" : "Otvori dan u kalendaru biciklista →"}</a></div>
      </div>
      <div class="prijava-dugmad"><button type="button" class="dugme" data-dodaj-dan="${t}">+ Dodaj događaj za ovaj dan</button></div>`;
    dlgDan.querySelectorAll("[data-ics]").forEach((x) => x.addEventListener("click", () => { const e = SVI.find((y) => y.id === x.dataset.ics); if (e) preuzmiIcs([e], `${e.id}.ics`); }));
    dlgDan.querySelectorAll("[data-izmeni]").forEach((x) => x.addEventListener("click", () => { dlgDan.close(); otvoriDodavanje({ izmena: lokalni().find((y) => y.id === x.dataset.izmeni) }); }));
    dlgDan.querySelectorAll("[data-obrisi]").forEach((x) => x.addEventListener("click", () => {
      if (!confirm(T("Obrisati ovaj događaj iz ovog pregledača?"))) return;
      sacuvajLokalne(lokalni().filter((y) => y.id !== x.dataset.obrisi));
      osvezi(); dlgDan.close(); LJ.tost("Događaj je obrisan.", "kanta");
    }));
    dlgDan.querySelector("[data-dodaj-dan]").addEventListener("click", () => { dlgDan.close(); otvoriDodavanje({ datum: t }); });
    if (!dlgDan.open) dlgDan.showModal();
    st.dan = t;
  }

  // ---------------------------------------------------------------- dodavanje (lokalno)
  const KM_POCETAK = EN ? "Critical Mass: " : "Kritična masa: ";
  let dlgDod = null;
  function otvoriDodavanje({ datum = null, izmena = null } = {}) {
    if (!dlgDod) {
      dlgDod = document.createElement("dialog");
      dlgDod.className = "prijava dg-dijalog";
      dlgDod.setAttribute("aria-labelledby", "dg-dod-naslov");
      document.body.append(dlgDod);
      dlgDod.addEventListener("click", (e) => { if (e.target === dlgDod || e.target.closest("[data-zatvori]")) dlgDod.close(); });
    }
    const korak1 = () => {
      dlgDod.innerHTML = `<div class="prijava-glava"><div><span class="eyebrow">Novi unos · korak 1 od 2</span><h2 id="dg-dod-naslov">Šta dodaješ?</h2></div>
          <button type="button" class="ikonica-dugme" data-zatvori aria-label="Zatvori">${ik("x")}</button></div>
        <div class="dg-vrste">${VRSTE_DODAVANJA.map(([k, t, o]) => `<button type="button" class="dg-vrsta" data-vrsta="${k}" style="--c:${TIPOVI[k].b}">
          <span class="dg-vrsta-ik">${ik(TIPOVI[k].ik)}</span><b>${t}</b><small>${o}</small></button>`).join("")}</div>
        <p class="sitno dg-napomena">${ik("info")}Za sada se unos čuva samo u ovom pregledaču (nema baze) — drugi ga ne vide.</p>`;
      dlgDod.querySelectorAll("[data-vrsta]").forEach((b) => b.addEventListener("click", () => korak2(b.dataset.vrsta)));
    };
    const korak2 = (vrsta, x = {}) => {
      const km = vrsta === "kriticna_masa", praznik = vrsta === "drzavni" || vrsta === "verski";
      let autor = ""; try { autor = localStorage.getItem(KLJUC_AUTOR) || ""; } catch (e) { /* */ }
      const pocetni = x.datum || datum || (km ? (() => { const p = poslednjiPetak(+DANAS.slice(0, 4), +DANAS.slice(5, 7)); return p >= DANAS ? p : DANAS; })() : DANAS);
      dlgDod.innerHTML = `<div class="prijava-glava"><div><span class="eyebrow">${izmena ? "Izmena" : "Novi unos · korak 2 od 2"} · ${(VRSTE_DODAVANJA.find((v) => v[0] === vrsta) || [, TIPOVI[vrsta].t])[1]}</span>
          <h2 id="dg-dod-naslov">${izmena ? "Izmeni događaj" : "Podaci o događaju"}</h2></div>
          <button type="button" class="ikonica-dugme" data-zatvori aria-label="Zatvori">${ik("x")}</button></div>
        <form class="prijava-forma dg-forma" novalidate>
          <label class="ceo">Naziv *<input name="naziv" required maxlength="120" value="${esc(x.naziv || (km ? KM_POCETAK : ""))}" placeholder="${km ? "Kritična masa: tema vožnje" : praznik ? "npr. Dan grada" : "npr. Bici bioskop na Štrandu"}"></label>
          ${praznik ? `<div class="segment dg-seg ceo" role="group" aria-label="Vrsta praznika">${[["drzavni", "Državni"], ["verski", "Verski"]].map(([k, t]) =>
            `<button type="button" data-pv="${k}" aria-pressed="${(x.tip || vrsta) === k}">${t}</button>`).join("")}</div>` : ""}
          <label>Datum *<input type="date" name="datum" required min="2021-01-01" max="${MAX_G}-12-31" value="${esc(pocetni)}"></label>
          <label><span>Do datuma <small>(ako traje više dana)</small></span><input type="date" name="do" min="2021-01-01" max="${MAX_G}-12-31" value="${esc(x.do || "")}"></label>
          <label class="dg-cek ceo"><input type="checkbox" name="celodnevni" ${x.vreme ? "" : praznik ? "checked" : ""}> Ceo dan (bez vremena)</label>
          <label class="dg-vreme-polje">${km ? "Okupljanje / polazak" : "Početak"}<input type="time" name="vreme" value="${esc(x.vreme || (km ? "17:00" : ""))}"></label>
          <label class="dg-vreme-polje"><span>Kraj <small>(opciono)</small></span><input type="time" name="vreme_do" value="${esc(x.vreme_do || "")}"></label>
          <label class="ceo"><span>Mesto${km ? "" : " <small>(opciono)</small>"}</span><input name="mesto" maxlength="120" value="${esc(x.mesto || (km ? (EN && D.kriticna_masa.mesto_en) || D.kriticna_masa.mesto : ""))}"></label>
          ${km ? `<label class="ceo"><span>Ruta <small>(opciono)</small></span><input name="ruta" maxlength="300" value="${esc(x.ruta || "")}" placeholder="ulice kojima prolazi vožnja"></label>` : ""}
          <label class="ceo"><span>${vrsta === "podaci" ? "Šta se desilo sa podacima" : "Opis / napomena"} <small>(opciono)</small></span><textarea name="opis" rows="3" maxlength="600">${esc(x.opis || "")}</textarea></label>
          <label class="ceo"><span>Link ka izvoru <small>(opciono)</small></span><input type="url" name="url" maxlength="300" value="${esc(x.url || "")}" placeholder="https://…"></label>
          ${praznik ? `<label class="dg-cek ceo"><input type="checkbox" name="ponavlja" ${x.ponavlja ? "checked" : ""}> Ponavlja se svake godine istog datuma</label>
            <label class="dg-cek ceo"><input type="checkbox" name="neradni" ${x.neradni ? "checked" : ""}> Neradni dan</label>` : ""}
          ${km ? `<label class="dg-cek ceo"><input type="checkbox" name="otkazano" ${x.status === "otkazano" ? "checked" : ""}> Vožnja je otkazana</label>` : ""}
          <label class="ceo">Ko unosi *<input name="kreirao" required maxlength="60" value="${esc(x.kreirao || autor)}" placeholder="ime ili nadimak"></label>
          <p class="sitno dg-greska ceo" role="alert"></p>
          <div class="prijava-dugmad ceo">${izmena ? "" : `<button type="button" class="dugme" data-nazad>${ik("chevron", "levo")}Nazad</button>`}
            <button type="submit" class="dugme primarno">${ik("check")}${izmena ? "Sačuvaj izmene" : "Sačuvaj"}</button></div>
          <p class="sitno dg-napomena ceo">${ik("info")}Čuva se samo u ovom pregledaču (nema baze); vidi se odmah u kalendaru, oznaka „lokalno“.</p>
        </form>`;
      const f = dlgDod.querySelector("form");
      let tip = x.tip || vrsta;
      dlgDod.querySelectorAll("[data-pv]").forEach((b) => b.addEventListener("click", () => {
        tip = b.dataset.pv;
        dlgDod.querySelectorAll("[data-pv]").forEach((y) => y.setAttribute("aria-pressed", String(y === b)));
      }));
      const vremePolja = () => dlgDod.querySelectorAll(".dg-vreme-polje").forEach((p) => { p.hidden = f.celodnevni.checked; });
      f.celodnevni.addEventListener("change", vremePolja); vremePolja();
      const nazad = dlgDod.querySelector("[data-nazad]");
      if (nazad) nazad.addEventListener("click", korak1);
      f.addEventListener("submit", (e) => {
        e.preventDefault();
        const gr = dlgDod.querySelector(".dg-greska");
        const naziv = f.naziv.value.trim(), dat = f.datum.value, doDat = f.do.value, kreirao = f.kreirao.value.trim();
        gr.textContent = !naziv || (km && naziv === KM_POCETAK.trim()) ? "Upiši naziv." : !dat ? "Izaberi datum." : doDat && doDat < dat ? "„Do datuma“ ne može biti pre početka." : !kreirao ? "Upiši ko unosi događaj." : f.url.value && !/^https?:\/\//.test(f.url.value) ? "Link mora da počinje sa http:// ili https://." : "";
        if (gr.textContent) return;
        const zapis = {
          id: izmena ? izmena.id : `lok-${Date.now().toString(36)}`, datum: dat, ...(doDat && doDat !== dat ? { do: doDat } : {}), tip,
          naziv, ...(f.opis.value.trim() ? { opis: f.opis.value.trim() } : {}), ...(f.mesto.value.trim() ? { mesto: f.mesto.value.trim() } : {}),
          ...(!f.celodnevni.checked && f.vreme.value ? { vreme: f.vreme.value } : {}), ...(!f.celodnevni.checked && f.vreme_do.value ? { vreme_do: f.vreme_do.value } : {}),
          ...(f.ruta && f.ruta.value.trim() ? { ruta: f.ruta.value.trim() } : {}), ...(f.url.value.trim() ? { url: f.url.value.trim() } : {}),
          ...(f.ponavlja && f.ponavlja.checked ? { ponavlja: true } : {}), ...(f.neradni && f.neradni.checked ? { neradni: true } : {}),
          ...(f.otkazano && f.otkazano.checked ? { status: "otkazano" } : {}),
          kreirao, kreirano: izmena ? izmena.kreirano : new Date().toISOString(), ...(izmena ? { izmenjeno: new Date().toISOString() } : {}),
        };
        const l = lokalni().filter((y) => y.id !== zapis.id);
        l.push(zapis);
        if (!sacuvajLokalne(l)) { gr.textContent = "Pregledač ne dozvoljava čuvanje (privatni prozor?)."; return; }
        try { localStorage.setItem(KLJUC_AUTOR, kreirao); } catch (x2) { /* */ }
        dlgDod.close();
        st.tipovi.add(tip); st.g = +dat.slice(0, 4); st.m = +dat.slice(5, 7);
        osvezi();
        LJ.tost(izmena ? "Izmene su sačuvane." : "Događaj je dodat (lokalno, u ovom pregledaču).", "check");
        otvoriDan(dat);
      });
      setTimeout(() => f.naziv.focus(), 30);
    };
    if (izmena) korak2(izmena.tip, izmena); else korak1();
    if (!dlgDod.open) dlgDod.showModal();
  }
  function osvezi() { SVI = sviDogadjaji(); rasporedi(); kpi(); alati(); crtaj(); }

  // ---------------------------------------------------------------- .ics (kalendar na telefonu / Google / Outlook)
  function preuzmiIcs(lista, ime) {
    const t = (s) => String(s || "").replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\n/g, "\\n");
    const dan = (iso) => iso.replace(/-/g, "");
    const r = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//NaSicu//Praznici i dogadjaji//SR", "CALSCALE:GREGORIAN"];
    const sada = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
    for (const x of lista) {
      r.push("BEGIN:VEVENT", `UID:${t(x.id)}@nasicu.rs`, `DTSTAMP:${sada}`);
      if (x.vreme) {
        r.push(`DTSTART;TZID=Europe/Belgrade:${dan(x.datum)}T${x.vreme.replace(":", "")}00`);
        const kraj = x.vreme_do || `${NS.dvaMesta(Math.min(23, +x.vreme.slice(0, 2) + 2))}:${x.vreme.slice(3, 5)}`;
        r.push(`DTEND;TZID=Europe/Belgrade:${dan(x.do || x.datum)}T${kraj.replace(":", "")}00`);
      } else {
        r.push(`DTSTART;VALUE=DATE:${dan(x.datum)}`, `DTEND;VALUE=DATE:${dan(dodaj(x.do || x.datum, 1))}`);
      }
      r.push(`SUMMARY:${t(tx(x, "naziv"))}${x.status === "otkazano" ? ` (${T("otkazano")})` : ""}`);
      if (x.mesto) r.push(`LOCATION:${t(tx(x, "mesto"))}, Novi Sad`);
      const opis = [tx(x, "opis"), x.ruta && `${T("Ruta")}: ${tx(x, "ruta")}`, x.url].filter(Boolean).join("\n");
      if (opis) r.push(`DESCRIPTION:${t(opis)}`);
      if (x.url) r.push(`URL:${x.url}`);
      r.push("END:VEVENT");
    }
    r.push("END:VCALENDAR");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([r.join("\r\n")], { type: "text/calendar;charset=utf-8" }));
    a.download = ime;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  document.getElementById("dg-ics").addEventListener("click", () => {
    const l = SVI.filter((x) => vidljiv(x) && !x.kopija && (st.prikaz === "spisak" && st.upit ? true : x.datum.startsWith(`${st.g}-`)));
    if (!l.length) { LJ.tost("Nema događaja za izabrane vrste.", "info"); return; }
    preuzmiIcs(l, `nasicu-dogadjaji-${st.g}.ics`);
    LJ.tost(`Preuzeto: ${l.length} ${l.length === 1 ? "događaj" : "događaja"} (${st.g}.).`, "download");
  });
  document.getElementById("dg-dodaj").addEventListener("click", () => otvoriDodavanje());

  // ---------------------------------------------------------------- Kritična masa i zanimljivosti
  function karticaKm() {
    const K = D.kriticna_masa;
    const km = D.dogadjaji.filter((x) => x.tip === "kriticna_masa");
    const poGod = {};
    for (const x of km) { const g = x.datum.slice(0, 4); (poGod[g] ||= [0, 0])[x.status === "otkazano" ? 1 : 0]++; }
    document.getElementById("dg-km").innerHTML = `<div class="kartica-glava"><div><span class="eyebrow">Kritična masa · NSBI</span><h2>Svakog poslednjeg petka u mesecu</h2></div></div>
      <p class="sitno">Mesečna vožnja Novosadske biciklističke inicijative za bezbedniji grad za bicikliste. Polazak: <b translate="no">${esc((EN && K.mesto_en) || K.mesto)}</b><span>; svaka vožnja ima svoju temu.</span></p>
      <div class="dg-km-brojke">
        <div><b>${esc(K.vozni_do_sada)}</b><small>vožnji od ${NS.datum(K.prva)}</small></div>
        <div><b>${esc(K.prosek_ucesnika)}</b><small>biciklista u proseku</small></div>
        <div><b>${esc(K.rekord_ucesnika)}</b><small>na najvećoj vožnji</small></div>
        <div><b>~${K.prosecna_ruta_km} km</b><small>prosečna ruta · ${K.prosecna_brzina_kmh} km/h</small></div>
      </div>
      <div class="dg-km-god">${Object.entries(poGod).map(([g, [o, x]]) => `<button type="button" class="dg-km-g" data-godina="${g}"><b>${god(g)}</b><span>${o} ${o === 1 ? "vožnja" : o < 5 ? "vožnje" : "vožnji"}</span>${x ? `<small>otkazano ${x}</small>` : ""}</button>`).join("")}</div>
      <p class="sitno">Spisak sadrži vožnje za koje postoji objava NSBI (od 2021). <a href="${esc(K.url)}" target="_blank" rel="noopener">Novosadska kritična masa na sajtu NSBI ↗</a></p>`;
    document.querySelectorAll("#dg-km [data-godina]").forEach((b) => b.addEventListener("click", () => {
      st.prikaz = "spisak"; st.g = +b.dataset.godina; st.tipovi = new Set(["kriticna_masa"]); st.upit = ""; pamti(); alati(); crtaj();
      document.getElementById("dg-alati").scrollIntoView({ behavior: "smooth", block: "start" });
    }));
  }
  function zanimljivo() {
    const f = [];
    // praznici i biciklisti: neradni radni dani prema običnom istom danu
    const odnosi = [];
    for (const [t, l] of poDanu) if (l.some((x) => x.neradni && !x.lokalno) && danUN(t) < 5) { const b = biciklisti(t); if (b && b.odnos != null) odnosi.push(b.odnos); }
    if (odnosi.length) {
      const p = odnosi.reduce((a, x) => a + x, 0) / odnosi.length;
      f.push(["star", "var(--danger)", `${NS.procenat(p)}`, `biciklista na neradne dane (pon–pet) prema običnom istom danu u nedelji tog meseca — ${odnosi.length} dana od 2021.`]);
    }
    // Kritične mase i vreme
    const km = D.dogadjaji.filter((x) => x.tip === "kriticna_masa" && x.status !== "otkazano" && x.datum <= DANAS).map((x) => [x, vreme(x.datum)]).filter(([, v]) => v);
    if (km.length) {
      const kisa = km.filter(([, v]) => v.pad >= 1).length;
      const top = km.reduce((a, b) => (b[1].tmax > a[1].tmax ? b : a));
      const hl = km.reduce((a, b) => (b[1].tmax < a[1].tmax ? b : a));
      f.push(["rain", "var(--primary)", `${kisa} / ${km.length}`, "Kritičnih masa vozilo se po kiši (≥ 1 mm tog dana); ostale po suvom."]);
      f.push(["thermo", "var(--orange)", `${NS.dec(top[1].tmax)} °C`, `<span>najtoplija vožnja:</span> ${pod(top[0], "naziv")} <span>(${NS.datum(top[0].datum)}); najhladnija ${NS.dec(hl[1].tmax)} °C (${NS.datum(hl[0].datum)}).</span>`]);
    }
    // Kritična masa: dan u nedelji
    const petkom = D.dogadjaji.filter((x) => x.tip === "kriticna_masa" && x.status !== "otkazano" && NS.danUNedelji(x.datum) === 5).length;
    const ukupnoKm = D.dogadjaji.filter((x) => x.tip === "kriticna_masa" && x.status !== "otkazano").length;
    f.push(["calendar", "var(--success)", `${petkom} / ${ukupnoKm}`, "Kritičnih masa bilo je petkom; ostale su vožene na posebne dane (Dan bez automobila, Svetski dan bicikla, Dan planete Zemlje…)."]);
    // praznici koji padaju vikendom
    const g = +DANAS.slice(0, 4) + 1;
    const sl = D.dogadjaji.filter((x) => x.neradni && x.datum.startsWith(`${g}-`) && !/neradni dan$/.test(x.naziv));
    const vik = sl.filter((x) => danUN(x.datum) >= 5).length;
    f.push(["star", "var(--purple)", `${sl.length}`, `državnih praznika u ${g}. godini; ${vik} ${vik === 1 ? "počinje" : "počinju"} vikendom.`]);
    document.getElementById("dg-zanimljivo").innerHTML = `<div class="kartica-glava"><div><span class="eyebrow">Zanimljivo</span><h2>Praznici, vožnje i vreme</h2></div></div>
      <ul class="dg-cinjenice">${f.map(([i, b, v, o]) => `<li style="--c:${b}"><span class="dg-c-ik">${ik(i)}</span><div><b>${v}</b><small>${o}</small></div></li>`).join("")}</ul>
      <p class="sitno">Vreme: Open-Meteo (ERA5 i prognoza za narednih 10 dana). Biciklisti: prosek po brojaču koji je radio ceo dan.</p>`;
  }

  kpi(); alati(); crtaj(); karticaKm(); zanimljivo();
  if (st.dan) otvoriDan(st.dan);
})();
