/* Snimanje klipa i snimak ekrana kamere (Admin → Kamere uživo, u fokusu). Učitava se tek na prvi klik (LJ.ucitajSkript).
   Slika kamere + ono što je nacrtano preko nje (region, linije, okviri brojanja) + natpis (kamera, datum i vreme) crta se
   na pomoćno platno u punoj veličini kadra (bez zuma); klip pravi MediaRecorder iz tog platna, a snimak ekrana je PNG.
   Ništa se ne šalje na server: fajl se preuzme u pregledaču.
   Ako pregledač ne da da se slika kamere prepiše na platno (npr. Safari sa ugrađenim HLS-om — slika sa drugog servera),
   koristi se snimanje ekrana (getDisplayMedia): pregledač tada traži dozvolu, a snima se samo okvir kamere gde to ume
   (Region Capture, Chrome/Edge), inače ono što korisnik izabere. */
"use strict";

window.KM_SNIMAK = (() => {
  const FPS = 25;                     // sličica u sekundi u klipu
  const MAX_SIRINA = 1920;            // veći kadar se smanji (veličina fajla)
  const BITA_U_S = 4_000_000;         // ≈ 30 MB po minuti
  const MAX_MIN = 15;                 // klip se sam završi (i preuzme) posle ovoliko minuta
  const TIPOVI = ["video/mp4;codecs=avc1.42E01E", "video/mp4", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];

  const dd = (n) => String(n).padStart(2, "0");
  const ime = (id, ext, d = new Date()) =>
    `nasicu-kamera-${id}-${d.getFullYear()}-${dd(d.getMonth() + 1)}-${dd(d.getDate())}_${dd(d.getHours())}-${dd(d.getMinutes())}-${dd(d.getSeconds())}.${ext}`;
  const vremeTekst = (d = new Date()) =>
    `${d.getDate()}. ${d.getMonth() + 1}. ${d.getFullYear()}. ${dd(d.getHours())}:${dd(d.getMinutes())}:${dd(d.getSeconds())}`;
  function preuzmi(blob, naziv) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = naziv; a.style.display = "none";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  const tipKlipa = () => (window.MediaRecorder && MediaRecorder.isTypeSupported ? TIPOVI.find((t) => MediaRecorder.isTypeSupported(t)) : "") || "";
  const ekst = (tip) => (/mp4/.test(tip) ? "mp4" : "webm");
  const moze = () => !!window.MediaRecorder;

  /** Platno u veličini kadra + funkcija koja na njega nacrta trenutnu sliku (video, oznake sa platna, natpis). */
  function sastav(video, platno, naziv) {
    const vw = video.videoWidth, vh = video.videoHeight;
    if (!vw || !vh) throw new Error("slika kamere još nije stigla");
    const k = Math.min(1, MAX_SIRINA / vw), W = Math.round(vw * k / 2) * 2, H = Math.round(vh * k / 2) * 2;
    const c = document.createElement("canvas"); c.width = W; c.height = H;
    const ctx = c.getContext("2d");
    const f = Math.max(12, Math.round(H * 0.026));
    function crtaj() {
      ctx.drawImage(video, 0, 0, W, H);
      // oznake: platno je u veličini elementa (CSS px), a kadar je u njemu centriran (letterbox) → isti isečak
      if (platno && !platno.hidden && platno.width && platno.height) {
        const w = platno.width, h = platno.height, sk = Math.min(w / vw, h / vh), dx = (w - vw * sk) / 2, dy = (h - vh * sk) / 2;
        try { ctx.drawImage(platno, dx, dy, vw * sk, vh * sk, 0, 0, W, H); } catch (e) { /* */ }
      }
      const t = `NaSicu · ${naziv} · ${vremeTekst()}`;
      ctx.font = `600 ${f}px Inter, system-ui, sans-serif`; ctx.textBaseline = "middle";
      const tw = ctx.measureText(t).width, p = f * 0.5;
      ctx.fillStyle = "rgba(2,14,34,.72)"; ctx.fillRect(p, H - f * 2 - p, tw + p * 2, f * 2);
      ctx.fillStyle = "#fff"; ctx.fillText(t, p * 2, H - f - p);
    }
    crtaj();
    let cisto = true;                  // slika sa drugog servera bez CORS-a „zaprlja“ platno: ne može da se pročita
    try { ctx.getImageData(0, 0, 1, 1); } catch (e) { cisto = false; }
    return { c, crtaj, cisto };
  }

  /** Snimanje ekrana (traži dozvolu); gde ume, ograniči se na element (Region Capture). */
  async function zaslon(el) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) throw new Error("ovaj pregledač ne može da snimi kameru");
    const s = await navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: "browser", frameRate: FPS }, audio: false,
      preferCurrentTab: true, selfBrowserSurface: "include" });
    const tr = s.getVideoTracks()[0];
    try { if (el && window.CropTarget && tr && tr.cropTo) await tr.cropTo(await CropTarget.fromElement(el)); } catch (e) { /* ceo tab */ }
    return s;
  }
  function kraj(s) { if (s) s.getTracks().forEach((t) => t.stop()); }

  /** Snimak ekrana (PNG) trenutne slike kamere. */
  async function slika({ video, platno, naziv, id, okvir }) {
    let blob = null;
    const s = sastav(video, platno, naziv);
    if (s.cisto) blob = await new Promise((ok) => s.c.toBlob(ok, "image/png"));
    else {
      const st = await zaslon(okvir);
      try {
        const v = document.createElement("video"); v.muted = true; v.srcObject = st;
        await v.play(); await new Promise((ok) => setTimeout(ok, 250));
        const c = document.createElement("canvas"); c.width = v.videoWidth; c.height = v.videoHeight;
        c.getContext("2d").drawImage(v, 0, 0);
        blob = await new Promise((ok) => c.toBlob(ok, "image/png"));
      } finally { kraj(st); }
    }
    if (!blob) throw new Error("snimak ekrana nije napravljen");
    preuzmi(blob, ime(id, "png"));
  }

  /** Počinje snimanje klipa; vraća { stop(): Promise, pauza(bool), pocetak, zaslon }. naKraj se zove kad klip sam stane
      (istek MAX_MIN ili `doMs` — kraj zakazanog snimanja — ili korisnik prekine deljenje ekrana). `deo` = broj dela
      zakazanog snimanja (dodaje se u naziv fajla). */
  async function snimi({ video, platno, naziv, id, okvir, naKraj, doMs, deo }) {
    if (!moze()) throw new Error("ovaj pregledač ne ume da snima video (MediaRecorder)");
    const tip = tipKlipa();
    let stream, tik = 0, ekran = null;
    const s = sastav(video, platno, naziv);
    if (s.cisto && s.c.captureStream) {
      stream = s.c.captureStream(FPS);
      tik = setInterval(s.crtaj, 1000 / FPS);
    } else {
      ekran = await zaslon(okvir);
      stream = ekran;
    }
    const delovi = [];
    const rec = new MediaRecorder(stream, { ...(tip ? { mimeType: tip } : {}), videoBitsPerSecond: BITA_U_S });
    rec.ondataavailable = (e) => { if (e.data && e.data.size) delovi.push(e.data); };
    let gotovo = null;
    const stop = () => gotovo || (gotovo = new Promise((ok) => {
      clearInterval(tik); clearTimeout(rok);
      rec.onstop = () => {
        kraj(stream); kraj(ekran);
        const t = rec.mimeType || tip || "video/webm";
        if (delovi.length) preuzmi(new Blob(delovi, { type: t }), ime(deo ? `${id}-deo${deo}` : id, ekst(t), new Date(pocetak)));
        ok(delovi.length > 0);
      };
      if (rec.state !== "inactive") rec.stop(); else rec.onstop();
    }));
    const samKraj = () => { stop().then(() => naKraj && naKraj()); };
    const pocetak = Date.now();
    const rok = setTimeout(samKraj, Math.max(1000, Math.min(MAX_MIN * 60000, doMs ? doMs - pocetak : Infinity)));
    if (ekran) ekran.getVideoTracks().forEach((t) => { t.onended = samKraj; });   // „Prekini deljenje“ u pregledaču
    rec.start(1000);
    return {
      stop, pocetak, zaslon: !!ekran,
      pauza(p) { try { if (p && rec.state === "recording") rec.pause(); else if (!p && rec.state === "paused") rec.resume(); } catch (e) { /* */ } },
    };
  }

  return { slika, snimi, moze, MAX_MIN };
})();
