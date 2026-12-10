/* Kapija: dok sajt nije gotov, sve strane traže lozinku. Učitava se u <head> svake strane, pre sadržaja.
   - Lozinka: PBKDF2-SHA256 (Web Crypto) prema SO i HES; lozinka se nigde ne čuva. Ulaz se pamti TRAJANJE_DANA dana.
   - Privremeni link (?pristup=…): ko zna lozinku pravi link koji važi nekoliko minuta (dugme u dnu menija).
     Link nosi vreme isteka potpisano ECDSA P-256 ključem; sajt ima samo JAVNI ključ, a TAJNI je šifrovan
     lozinkom (AES-GCM, PBKDF2 sa SO_K) — bez lozinke se link ne može napraviti ni produžiti.
   Ovo je zavesa za posetioce, ne zaštita podataka: JSON fajlovi i kod su i dalje javni.
   Nova lozinka (i novi ključevi): python -m sajt.kapija "nova lozinka" --upisi */
"use strict";

const KAPIJA = (() => {
  const SO = "3211c1a08f4c0352128a739f2d496a55";
  const HES = "f883d7d3843ab164a06e219207ca35bddb62e12bd99096d2b5746733e35c2bb2";
  const SO_K = "ef4c3deaeb50d4ab7e4c7b550a4b05ad";
  const JAVNI = "BNnNAxJbpuAw7JNjEQyCvMN0TGSbi+fre+8xIlyjPc9E0TgeEUI9t58yCckq0bRTUeofySrdZEQVLTJfZ0tPoCA=";
  const TAJNI = "jZKqaWF7UgI5cp9uAOc5cv22zvYcP/1imI4yl4IBN3HUxVWQS+gd/4zdIreWSp9/vgeCRc9sBfEohqb8tYekbjWsPQzbP80NUd6+CPPhyZoH1U1xGdVMREMjeEjIwdpRCM9SyzXQZH51wa+Cycf8fFktlAY+cgnrRVw9wYMgS6GI5agxslsarwwmXFn1ulxeEwoSKBJxmcHNwkJnhQcsFKzjuuOF2Q==";
  // admin provera (strane samo za upravljanje, npr. „Preuzimanje podataka“): posebna lozinka, isti PBKDF2
  const ADMIN_SO = "df96cc565462be35b0de891c0a54416a";
  const ADMIN_HES = "fd1f9fc44f341a01fc72d38f7bdea2b8fca8762f5687689e50c51b1c7934bead";
  const ADMIN_MIN = 30;                  // admin ulaz važi dok je tab otvoren, najviše toliko minuta
  const ADMIN_KLJUC = "ns-admin";
  const PONAVLJANJA = 300000;
  const TRAJANJE_DANA = 30;
  const KLJUC = "ns-kapija";
  const PORUKA = "nasicu-pristup:";
  const VER_K = (() => { try { return new URL(document.currentScript.src).searchParams.get("v") || ""; } catch (e) { return ""; } })();

  // ---------------------------------------------------------------- „oko“ za lozinku
  // Svako polje za lozinku na sajtu (kapija, admin, prijava, privremeni link…) dobija dugme koje prikaže/sakrije
  // unos. Dodaje se samo (MutationObserver), pa radi i za forme koje se iscrtaju kasnije.
  const OKO = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>`;
  const OKO_NE = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.6 5.1A10.4 10.4 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-2.4 3.3M6.6 6.6C3.8 8.4 2 12 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2M3 3l18 18"/></svg>`;
  function oko(inp) {
    if (inp.dataset.oko) return;
    inp.dataset.oko = "1";
    const omot = document.createElement("span");
    omot.className = "lozinka-omot";
    inp.parentNode.insertBefore(omot, inp);
    omot.appendChild(inp);
    const d = document.createElement("button");
    d.type = "button"; d.className = "lozinka-oko"; d.innerHTML = OKO;
    d.setAttribute("aria-label", "Prikaži lozinku"); d.setAttribute("aria-pressed", "false"); d.title = "Prikaži lozinku";
    d.addEventListener("click", () => {
      const vidi = inp.type === "password";
      inp.type = vidi ? "text" : "password";
      d.innerHTML = vidi ? OKO_NE : OKO;
      d.setAttribute("aria-pressed", vidi ? "true" : "false");
      d.title = vidi ? "Sakrij lozinku" : "Prikaži lozinku"; d.setAttribute("aria-label", d.title);
      inp.focus();
    });
    omot.appendChild(d);
  }
  const okoSvuda = (koren) => { if (koren.querySelectorAll) koren.querySelectorAll('input[type="password"]').forEach(oko); };
  const okoStil = document.createElement("style");
  okoStil.textContent = `.lozinka-omot{position:relative;display:block;flex:1;min-width:0}
    .lozinka-omot>input{width:100%;box-sizing:border-box;padding-right:44px!important}
    button.lozinka-oko,#kapija button.lozinka-oko{position:absolute;top:50%;right:6px;transform:translateY(-50%);width:32px;height:32px;margin:0;padding:0;
      display:grid;place-items:center;border:0;border-radius:8px;background:transparent;color:inherit;opacity:.65;cursor:pointer}
    button.lozinka-oko:hover,#kapija button.lozinka-oko:hover{opacity:1;background:rgb(127 127 127 / .14)}
    button.lozinka-oko:focus-visible{outline:2px solid #14A0F5;outline-offset:1px}`;
  document.head.appendChild(okoStil);
  new MutationObserver((zapisi) => zapisi.forEach((z) => z.addedNodes.forEach((n) => {
    if (n.nodeType !== 1) return;
    if (n.matches && n.matches('input[type="password"]')) oko(n); else okoSvuda(n);
  }))).observe(document.documentElement, { childList: true, subtree: true });

  // ---------------------------------------------------------------- čestice (pozadina dok se kuca lozinka)
  // particles.js 2.0.0 (Vincent Garreau, MIT) — assets/vendor/particles.min.js, učitava se samo na ekranima sa
  // lozinkom (kapija i admin). Boja prati temu; uz „manje pokreta“ čestice stoje i nema interakcije.
  const CESTICE_BRZINA = 4;
  const konfigCestica = () => {
    const svetla = document.documentElement.dataset.theme === "light";
    const boja = svetla ? "#1E4F8F" : "#FFFFFF", mirno = matchMedia("(prefers-reduced-motion: reduce)").matches;
    return {
      particles: {
        number: { value: 109, density: { enable: true, value_area: 788 } },
        color: { value: boja },
        shape: { type: "circle" },
        opacity: { value: svetla ? 0.45 : 0.5, random: false },
        size: { value: 3, random: true },
        line_linked: { enable: true, distance: 150, color: boja, opacity: svetla ? 0.3 : 0.4, width: 1 },
        move: { enable: !mirno, speed: CESTICE_BRZINA, direction: "none", random: false, straight: false, out_mode: "out", bounce: false },
      },
      interactivity: {
        detect_on: "window",
        events: { onhover: { enable: !mirno, mode: "repulse" }, onclick: { enable: !mirno, mode: "push" }, resize: true },
        modes: { repulse: { distance: 200, duration: 0.4 }, push: { particles_nb: 4 } },
      },
      retina_detect: true,
    };
  };
  let cesticeP = null;
  const ucitajCestice = () => (cesticeP ||= new Promise((ok, ne) => {
    if (window.particlesJS) return ok();
    const s = document.createElement("script");
    s.src = `assets/vendor/particles.min.js${VER_K ? `?v=${VER_K}` : ""}`;
    s.onload = ok; s.onerror = () => { cesticeP = null; ne(new Error("čestice nisu učitane")); };
    document.head.appendChild(s);
  }));
  /** Pravi pozadinu sa česticama u novom elementu (fixed, iza sadržaja); vraća funkciju koja je uklanja. */
  function cestice(id) {
    const el = document.createElement("div");
    el.id = id; el.className = "cestice"; el.setAttribute("aria-hidden", "true");
    document.body.prepend(el);
    ucitajCestice().then(() => { if (el.isConnected) particlesJS(id, konfigCestica()); }).catch(() => {});
    // promena teme dok su čestice na ekranu: nova boja tačaka i linija na mestu (bez ponovnog pokretanja)
    const rgb = (h) => ({ r: parseInt(h.slice(1, 3), 16), g: parseInt(h.slice(3, 5), 16), b: parseInt(h.slice(5, 7), 16) });
    const posmatrac = new MutationObserver(() => {
      try {
        const pj = (window.pJSDom || []).find((x) => x.pJS.canvas.el.parentNode === el);
        if (!pj) return;
        const k = konfigCestica().particles, P = pj.pJS.particles, boja = { value: k.color.value, rgb: rgb(k.color.value) };
        P.color = boja; P.opacity.value = k.opacity.value;
        Object.assign(P.line_linked, { color: k.line_linked.color, color_rgb_line: boja.rgb, opacity: k.line_linked.opacity });
        P.array.forEach((c) => { c.color = boja; c.opacity = k.opacity.value; });
      } catch (e) { /* */ }
    });
    posmatrac.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => {
      posmatrac.disconnect();
      try {
        const ostali = (window.pJSDom || []).filter((x) => x.pJS.canvas.el.parentNode !== el);
        (window.pJSDom || []).filter((x) => !ostali.includes(x)).forEach((x) => x.pJS.fn.vendors.destroypJS());
        window.pJSDom = ostali;            // destroypJS() postavlja pJSDom na null
      } catch (e) { /* */ }
      el.remove();
    };
  }

  const ulaz = () => { try { return JSON.parse(localStorage.getItem(KLJUC) || "null"); } catch (e) { return null; } };
  const otvorena = () => { const z = ulaz(); return !!z && z.h === HES && z.do > Date.now(); };
  const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
  const izHex = (h) => new Uint8Array(h.match(/../g).map((x) => parseInt(x, 16)));
  const izB64 = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  const uB64url = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const tekst = (s) => new TextEncoder().encode(s);

  async function pbkdf2(lozinka, so) {
    const k = await crypto.subtle.importKey("raw", tekst(lozinka), "PBKDF2", false, ["deriveBits"]);
    return crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: izHex(so), iterations: PONAVLJANJA }, k, 256);
  }
  const proveri = async (lozinka) => hex(await pbkdf2(lozinka, SO)) === HES;
  function zapamti(doKada, privremen) {
    try { localStorage.setItem(KLJUC, JSON.stringify({ h: HES, do: doKada, ...(privremen ? { p: 1 } : {}) })); } catch (e) { /* */ }
  }

  /** Link koji važi `minuta` minuta (samo uz tačnu lozinku). */
  async function napraviLink(lozinka, minuta) {
    if (!(await proveri(lozinka))) throw new Error("Pogrešna lozinka.");
    const sif = izB64(TAJNI);
    const aes = await crypto.subtle.importKey("raw", await pbkdf2(lozinka, SO_K), "AES-GCM", false, ["decrypt"]);
    const pkcs8 = await crypto.subtle.decrypt({ name: "AES-GCM", iv: sif.slice(0, 12) }, aes, sif.slice(12));
    const tajni = await crypto.subtle.importKey("pkcs8", pkcs8, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
    const istek = (Math.ceil(Date.now() / 60000) + minuta).toString(36);
    const potpis = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, tajni, tekst(PORUKA + istek));
    return { link: `${location.origin}/?pristup=${istek}.${uB64url(potpis)}`, istice: parseInt(istek, 36) * 60000 };
  }
  /** Vreme isteka (ms) ako je potpis linka ispravan, inače null. */
  async function proveriLink(kod) {
    const [istek, potpis] = String(kod).split(".");
    if (!istek || !potpis) return null;
    const javni = await crypto.subtle.importKey("raw", izB64(JAVNI), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    const ok = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, javni, izB64(potpis), tekst(PORUKA + istek));
    return ok ? parseInt(istek, 36) * 60000 : null;
  }
  function zakljucaj() {
    try { localStorage.removeItem(KLJUC); } catch (e) { /* */ }
    location.reload();
  }
  const privremen = () => { const z = ulaz(); return otvorena() && !!z.p; };
  // ---------------------------------------------------------------- admin provera
  // Druga lozinka za strane samo za upravljanje — i kad je sajt već otključan (npr. laptop ostao upaljen 30 dana).
  // Pamti se samo u sessionStorage (do zatvaranja taba) i najviše ADMIN_MIN minuta.
  const adminOtvoren = () => {
    try { const z = JSON.parse(sessionStorage.getItem(ADMIN_KLJUC) || "null"); return !!z && z.h === ADMIN_HES && z.do > Date.now(); } catch (e) { return false; }
  };
  const proveriAdmin = async (lozinka) => hex(await pbkdf2(lozinka, ADMIN_SO)) === ADMIN_HES;
  /** Prikazuje formu za admin lozinku u `el`; vraća Promise koji se ispuni kad je provera prošla. */
  function trazAdmina(el) {
    if (adminOtvoren()) return Promise.resolve();
    return new Promise((gotovo) => {
      el.innerHTML = `<form class="admin-kapija kartica" autocomplete="off">
          <span class="eyebrow">Samo za administratora</span><h1>Potrebna je admin lozinka</h1>
          <p class="sitno">Ova strana je za upravljanje sajtom. I kad je sajt otključan, ovde se lozinka traži ponovo; važi dok je tab otvoren, najviše ${ADMIN_MIN} minuta.</p>
          <label for="admin-lozinka" style="position:absolute;left:-9999px">Admin lozinka</label>
          <div class="admin-red"><input id="admin-lozinka" type="password" placeholder="Admin lozinka" required><button class="dugme primarno" type="submit">Proveri</button></div>
          <div class="admin-greska sitno" role="alert"></div></form>`;
      const forma = el.querySelector("form"), polje = forma.querySelector("input"), dugme = forma.querySelector("button[type=submit]"), gr = forma.querySelector(".admin-greska");
      okoSvuda(forma);
      const skloniCestice = cestice("admin-cestice");
      document.body.classList.add("ima-cestice");
      polje.focus();
      forma.addEventListener("submit", async (e) => {
        e.preventDefault();
        dugme.disabled = true; gr.textContent = "";
        let ok = false;
        try { ok = await proveriAdmin(polje.value); } catch (x) { gr.textContent = "Pregledač ne podržava proveru (potreban je https)."; }
        dugme.disabled = false;
        if (!ok) { if (!gr.textContent) gr.textContent = "Pogrešna lozinka."; polje.select(); return; }
        try { sessionStorage.setItem(ADMIN_KLJUC, JSON.stringify({ h: ADMIN_HES, do: Date.now() + ADMIN_MIN * 60000 })); } catch (x) { /* */ }
        skloniCestice(); document.body.classList.remove("ima-cestice");
        gotovo();
      });
    });
  }
  const odjaviAdmina = () => { try { sessionStorage.removeItem(ADMIN_KLJUC); } catch (e) { /* */ } };

  const javno = { zakljucaj, napraviLink, privremen, istice: () => (otvorena() ? ulaz().do : null), trazAdmina, adminOtvoren, odjaviAdmina };

  const adresa = new URL(location.href);
  const kod = adresa.searchParams.get("pristup");
  const bezKoda = () => { adresa.searchParams.delete("pristup"); return adresa.pathname + adresa.search + adresa.hash; };
  // privremeni ulaz se zatvara čim istekne, i na otvorenoj strani
  if (privremen()) setTimeout(() => location.reload(), Math.min(ulaz().do - Date.now() + 1000, 2 ** 31 - 1));
  if (!kod && otvorena()) return javno;
  // javne strane (bez lozinke i pre nego što ceo sajt postane javan): „Praznici i događaji“
  const JAVNE = ["praznici"];
  if (!kod && JAVNE.includes(location.pathname.replace(/\.html$/, "").split("/").pop())) return javno;
  if (kod && otvorena() && !privremen()) { history.replaceState(null, "", bezKoda()); return javno; }

  // sadržaj strane se ne prikazuje dok se ne unese lozinka (ili ne proveri link)
  const d = document.documentElement;
  d.classList.add("kapija");
  document.write(`<style id="kapija-stil">
    html.kapija body > :not(#kapija):not(.cestice) { display: none !important; }
    html.kapija .cestice { position: fixed; inset: 0; z-index: 0; pointer-events: none; }
    #kapija { position: relative; z-index: 1; }
    html.kapija body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px 16px; box-sizing: border-box;
      background: radial-gradient(120% 80% at 45% 0%, #0B2A52 0%, #04162F 55%, #020E22 100%) fixed; color: #F1F5F9; font: 15px/1.6 Inter, system-ui, sans-serif; }
    html.kapija[data-theme="light"] body { background: linear-gradient(180deg, #F0F5FB, #E2ECF7); color: #0B1630; }
    #kapija { width: min(480px, 100%); text-align: center; }
    @media (min-width: 520px) { #kapija .k-kartica p { white-space: nowrap; } }   /* uvod u jednom redu na računaru */
    #kapija .k-logo { width: 170px; height: 194px; margin: 0 auto 18px; }
    #kapija .k-logo-ceka > img { visibility: hidden; }
    #kapija .k-logo-svg { display: block; width: 170px; height: 194px; overflow: visible; }
    #kapija .k-znak { width: 150px; height: 150px; display: block; margin: 0 auto 6px; }
    #kapija .k-natpis { width: 170px; height: 38px; display: block; margin: 0 auto; }
    #kapija .k-kartica { padding: 24px; border-radius: 16px; border: 1px solid #1C3558; background: #0B1F3D; text-align: left; box-shadow: 0 24px 60px rgb(0 0 0 / .35); }
    html.kapija[data-theme="light"] #kapija .k-kartica { border-color: #D5E0EE; background: #fff; box-shadow: 0 18px 40px rgb(15 23 42 / .1); }
    #kapija h1 { font: 700 19px/1.3 "Inter Tight", Inter, sans-serif; margin: 0 0 4px; }
    #kapija p { margin: 0 0 16px; font-size: 13.5px; color: #9FB3CC; }
    html.kapija[data-theme="light"] #kapija p { color: #4A5D78; }
    #kapija input { width: 100%; box-sizing: border-box; height: 44px; padding: 0 14px; border-radius: 10px; border: 1px solid #1C3558; background: #04162F; color: inherit; font: inherit; }
    html.kapija[data-theme="light"] #kapija input { border-color: #D5E0EE; background: #F7FAFD; }
    #kapija input:focus { outline: 2px solid #14A0F5; outline-offset: 1px; }
    #kapija button { width: 100%; height: 44px; margin-top: 12px; border: 0; border-radius: 10px; font: 600 14.5px Inter, sans-serif; cursor: pointer;
      background: linear-gradient(135deg, #3AD0FF, #14A0F5); color: #04162F; }
    #kapija button:disabled { opacity: .6; cursor: wait; }
    #kapija .k-greska { min-height: 20px; margin-top: 10px; font-size: 13px; color: #FF7550; }
    #kapija .k-kontakt { margin: 16px 0 0; font-size: 13px; text-align: center; }
    #kapija .k-kontakt a { color: #3AD0FF; text-decoration: none; font-weight: 600; }
    #kapija .k-kontakt a:hover { text-decoration: underline; }
    html.kapija[data-theme="light"] #kapija .k-kontakt a { color: #0B7CC4; }
  </style>`);

  /** Znak se iscrtava deo po deo (assets/kapija-logo.js, učitava se samo ovde); ako nešto ne uspe — gotov znak. */
  function animirajZnak(mesto, gotov) {
    const vrati = () => { mesto.innerHTML = gotov; mesto.classList.remove("k-logo-ceka"); };
    const s = document.createElement("script");
    s.src = `assets/kapija-logo.js${VER_K ? `?v=${VER_K}` : ""}`;
    s.onload = () => { if (!window.KAPIJA_LOGO) return vrati(); KAPIJA_LOGO.pokreni(mesto, d.dataset.theme).catch((e) => { console.warn("znak:", e); vrati(); }); };
    s.onerror = vrati;
    document.head.appendChild(s);
  }

  async function prikazi() {
    let poruka = "";
    if (kod) {
      let istek = null;
      try { istek = await proveriLink(kod); } catch (e) { /* neispravan kod */ }
      if (istek && istek > Date.now()) { zapamti(istek, true); location.replace(bezKoda()); return; }
      poruka = istek ? "Link za pristup je istekao. Zatraži novi ili unesi lozinku." : "Link za pristup nije ispravan.";
      history.replaceState(null, "", bezKoda());
    }
    const z = ulaz();
    if (!poruka && z && z.p && z.h === HES) poruka = "Privremeni pristup je istekao.";
    const k = document.createElement("main");
    k.id = "kapija";
    const znak = `<img class="k-znak" src="assets/slike/brend/NaSicu_ikonica_bicikl.svg" alt="">
      <img class="k-natpis" src="assets/slike/brend/natpis-${d.dataset.theme !== "light" ? "tamna" : "svetla"}.svg" alt="NaSicu">`;
    const animacija = !matchMedia("(prefers-reduced-motion: reduce)").matches;
    k.innerHTML = `<div class="k-logo${animacija ? " k-logo-ceka" : ""}">${znak}</div>
      <form class="k-kartica" autocomplete="off">
        <h1>Sajt je u izradi</h1>
        <p>Za sada je otvoren samo za tim. Unesi lozinku za pristup.</p>
        <label for="k-lozinka" style="position:absolute;left:-9999px">Lozinka</label>
        <input id="k-lozinka" type="password" placeholder="Lozinka" required>
        <button type="submit">Uđi</button>
        <div class="k-greska" role="alert">${poruka}</div>
      </form>
      <p class="k-kontakt">Za više informacija: <a href="mailto:info@nasicu.rs">info@nasicu.rs</a></p>`;
    document.body.prepend(k);
    const forma = k.querySelector("form"), polje = k.querySelector("input"), dugme = k.querySelector("button[type=submit]"), greska = k.querySelector(".k-greska");
    okoSvuda(forma);
    cestice("k-cestice");
    if (animacija) animirajZnak(k.querySelector(".k-logo"), znak);
    polje.focus();
    forma.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!polje.value) return;
      dugme.disabled = true; greska.textContent = "";
      let ok = false;
      try { ok = await proveri(polje.value); } catch (x) { greska.textContent = "Pregledač ne podržava proveru (potreban je https)."; }
      if (ok) { zapamti(Date.now() + TRAJANJE_DANA * 864e5, false); location.reload(); return; }
      dugme.disabled = false;
      if (!greska.textContent) greska.textContent = "Pogrešna lozinka.";
      polje.select();
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", prikazi); else prikazi();
  return javno;
})();
