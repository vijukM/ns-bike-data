"""SAJT — „Praznici i događaji“: praznici, Kritične mase, važni dani i vreme po danu → docs/data/dogadjaji.json.

    python -m sajt.dogadjaji                 # sve, uz preuzimanje vremena (Open-Meteo arhiva + prognoza)
    python -m sajt.dogadjaji --bez-mreze     # bez preuzimanja: vreme ostaje iz postojećeg docs/data/dogadjaji.json

Izvori:
  - praznici Srbije (Zakon o državnim i drugim praznicima): računaju se za svaku godinu — neradni državni (Nova godina,
    Božić, Sretenje, Vaskrs od Velikog petka do ponedeljka, Praznik rada, Dan primirja; ako padne u nedelju, ne radi se
    prvog narednog radnog dana) i verski (Badnji dan, katolički Uskrs i Božić),
  - važni dani koji se ponavljaju (Dan grada, Svetski dan bicikla, Evropska nedelja mobilnosti, Dan bez automobila…)
    i promena vremena (poslednja nedelja marta i oktobra),
  - sajt/podaci/dogadjaji.json: Kritične mase (objave NSBI), ostali biciklistički i gradski događaji, napomene o podacima,
  - vreme po danu: Open-Meteo (ERA5 arhiva do pre ~5 dana, zatim prognoza 10 dana): WMO šifra, temperatura, padavine,
    sneg, oblačnost, sati sunca, vetar.
"""
from __future__ import annotations

import argparse
import json
import logging
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

KOREN = Path(__file__).resolve().parents[1]
IZVOR = KOREN / "sajt" / "podaci" / "dogadjaji.json"
IZLAZ = KOREN / "docs" / "data" / "dogadjaji.json"
OD = date(2021, 1, 1)
LAT, LON = 45.25, 19.85                                   # Novi Sad (centar)
ARHIVA = "https://archive-api.open-meteo.com/v1/archive"
PROGNOZA = "https://api.open-meteo.com/v1/forecast"
DNEVNO = ["weather_code", "temperature_2m_max", "temperature_2m_min", "precipitation_sum", "snowfall_sum",
          "cloud_cover_mean", "sunshine_duration", "wind_speed_10m_max"]
log = logging.getLogger(__name__)


# ---------------------------------------------------------------- praznici
# engleski naziv i opis (strana prikazuje jezik posetioca; tekst podataka ne ide kroz rečnik)
EN = {
    "nova-godina": ("New Year", "Public holiday, days off."),
    "bozic": ("Christmas (Orthodox)", "First day of Orthodox Christmas, a day off."),
    "sretenje": ("Statehood Day of Serbia (Sretenje)", "Public holiday, days off."),
    "vaskrs": ("Easter (Orthodox)", "From Good Friday to Easter Monday, days off."),
    "praznik-rada": ("Labour Day", "Public holiday, days off."),
    "dan-primirja": ("Armistice Day (World War I)", "Public holiday, a day off."),
    "badnji-dan": ("Christmas Eve (Orthodox)", "Religious holiday."),
    "uskrs-katolicki": ("Easter (Catholic)", "From Good Friday to Easter Monday; days off for believers."),
    "bozic-katolicki": ("Christmas (Catholic)", "A day off for believers."),
    "dan-grada": ("Novi Sad City Day", "Anniversary of the 1748 charter that made Novi Sad a free royal city."),
    "zimski-bicikl": ("Winter Bike to Work Day", "Second Friday in February; in 2018 Novi Sad was the world champion in winter cycling."),
    "dan-planete": ("Earth Day", ""),
    "dan-bicikla": ("World Bicycle Day", "Proclaimed by the United Nations in 2018."),
    "dan-sredine": ("World Environment Day", ""),
    "nedelja-mobilnosti": ("European Mobility Week", "Cities across Europe promote walking, cycling and public transport."),
    "dan-bez-automobila": ("Car-Free Day", "The last day of European Mobility Week."),
    "letnje-vreme": ("Clocks go forward (summer time)", "The clock moves forward (02 → 03 h): the day has 23 hours."),
    "zimsko-vreme": ("Clocks go back (winter time)", "The clock goes back (03 → 02 h): the day has 25 hours."),
}


def vaskrs_pravoslavni(g: int) -> date:
    """Julijanski Uskrs (Meeus), preveden u gregorijanski kalendar (+13 dana u 1900–2099)."""
    a, b, c = g % 4, g % 7, g % 19
    d = (19 * c + 15) % 30
    e = (2 * a + 4 * b - d + 34) % 7
    mesec, dan = divmod(d + e + 114, 31)
    return date(g, mesec, dan + 1) + timedelta(days=13)


def uskrs_katolicki(g: int) -> date:
    """Gregorijanski Uskrs (anonimni algoritam)."""
    a, b, c = g % 19, g // 100, g % 100
    d, e = b // 4, b % 4
    f = (b + 8) // 25
    gg = (b - f + 1) // 3
    h = (19 * a + b - d - gg + 15) % 30
    i, k = c // 4, c % 4
    l = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * l) // 451
    mesec = (h + l - 7 * m + 114) // 31
    dan = (h + l - 7 * m + 114) % 31 + 1
    return date(g, mesec, dan)


def _dan(t: date) -> str:
    return t.isoformat()


def praznici(g: int) -> list[dict]:
    """Praznici jedne godine: državni neradni (sa prenosom iz nedelje) i verski."""
    out = []

    def dodaj(id_, od, do, naziv, opis, tip="drzavni", neradni=True):
        en_naziv, en_opis = EN.get(id_, (naziv, opis))
        out.append({"id": f"{id_}-{g}", "datum": _dan(od), **({"do": _dan(do)} if do and do != od else {}),
                    "tip": tip, "naziv": naziv, "opis": opis, **({"neradni": True} if neradni else {}), "izvor": "zakon",
                    "en": {"naziv": en_naziv, "opis": en_opis}})

    vas = vaskrs_pravoslavni(g)
    drzavni = [
        ("nova-godina", date(g, 1, 1), date(g, 1, 2), "Nova godina", "Državni praznik, neradni dani."),
        ("bozic", date(g, 1, 7), None, "Božić", "Prvi dan pravoslavnog Božića, neradni dan."),
        ("sretenje", date(g, 2, 15), date(g, 2, 16), "Sretenje — Dan državnosti Srbije", "Državni praznik, neradni dani."),
        ("vaskrs", vas - timedelta(days=2), vas + timedelta(days=1), "Vaskrs (pravoslavni)",
         "Od Velikog petka do Vaskršnjeg ponedeljka, neradni dani."),
        ("praznik-rada", date(g, 5, 1), date(g, 5, 2), "Praznik rada", "Državni praznik, neradni dani."),
        ("dan-primirja", date(g, 11, 11), None, "Dan primirja u Prvom svetskom ratu", "Državni praznik, neradni dan."),
    ]
    zauzeto = set()
    for _, od, do, *_ in drzavni:
        t = od
        while t <= (do or od):
            zauzeto.add(t)
            t += timedelta(days=1)
    for id_, od, do, naziv, opis in drzavni:
        dodaj(id_, od, do, naziv, opis)
    # ako dan praznika (osim Božića i Vaskrsa) padne u nedelju, ne radi se prvog narednog radnog dana
    for id_, od, do, naziv, _ in drzavni:
        if id_ in ("bozic", "vaskrs"):
            continue
        dani = [od + timedelta(days=i) for i in range(((do or od) - od).days + 1)]
        if any(x.weekday() == 6 for x in dani):
            t = (do or od) + timedelta(days=1)
            while t.weekday() >= 5 or t in zauzeto:
                t += timedelta(days=1)
            zauzeto.add(t)
            EN[f"{id_}-prenos"] = (f"{EN[id_][0]} — day off", "The holiday fell on a Sunday, so the next working day is a day off.")
            dodaj(f"{id_}-prenos", t, None, f"{naziv} — neradni dan", "Praznik je pao u nedelju, pa se ne radi prvog narednog radnog dana.")
    usk = uskrs_katolicki(g)
    dodaj("badnji-dan", date(g, 1, 6), None, "Badnji dan", "Verski praznik (pravoslavni).", tip="verski", neradni=False)
    dodaj("uskrs-katolicki", usk - timedelta(days=2), usk + timedelta(days=1), "Uskrs (katolički)",
          "Od Velikog petka do Uskršnjeg ponedeljka; neradni za vernike.", tip="verski", neradni=False)
    dodaj("bozic-katolicki", date(g, 12, 25), None, "Božić (katolički)", "Neradni dan za vernike.", tip="verski", neradni=False)
    return out


def poslednja_nedelja(g: int, m: int) -> date:
    t = date(g, m + 1, 1) - timedelta(days=1) if m < 12 else date(g, 12, 31)
    return t - timedelta(days=(t.weekday() + 1) % 7)


def vazni_dani(g: int) -> list[dict]:
    """Dani koji se ponavljaju svake godine (gradski, međunarodni, biciklistički) i promena vremena."""
    drugi_petak_feb = date(g, 2, 1) + timedelta(days=(4 - date(g, 2, 1).weekday()) % 7 + 7)
    x = [
        ("dan-grada", date(g, 2, 1), None, "grad", "Dan grada Novog Sada", "Godišnjica povelje kojom je Novi Sad 1748. postao slobodni kraljevski grad."),
        ("zimski-bicikl", drugi_petak_feb, None, "medjunarodni", "Međunarodni dan zimskog bicikliranja", "Drugi petak u februaru; Novi Sad je 2018. bio svetski prvak u zimskom bicikliranju."),
        ("dan-planete", date(g, 4, 22), None, "medjunarodni", "Dan planete Zemlje", ""),
        ("dan-bicikla", date(g, 6, 3), None, "medjunarodni", "Svetski dan bicikla", "Proglasile su ga Ujedinjene nacije 2018. godine."),
        ("dan-sredine", date(g, 6, 5), None, "medjunarodni", "Svetski dan zaštite životne sredine", ""),
        ("nedelja-mobilnosti", date(g, 9, 16), date(g, 9, 22), "medjunarodni", "Evropska nedelja mobilnosti", "Gradovi širom Evrope promovišu hodanje, bicikl i javni prevoz."),
        ("dan-bez-automobila", date(g, 9, 22), None, "medjunarodni", "Dan bez automobila", "Završni dan Evropske nedelje mobilnosti."),
        ("letnje-vreme", poslednja_nedelja(g, 3), None, "vreme", "Prelazak na letnje vreme", "Sat se pomera unapred (02 → 03 h): dan ima 23 sata."),
        ("zimsko-vreme", poslednja_nedelja(g, 10), None, "vreme", "Prelazak na zimsko vreme", "Sat se vraća (03 → 02 h): dan ima 25 sati."),
    ]
    return [{"id": f"{i}-{g}", "datum": _dan(od), **({"do": _dan(do)} if do else {}), "tip": t, "naziv": n,
             **({"opis": o} if o else {}), "izvor": "ponavlja se",
             "en": {"naziv": EN[i][0], **({"opis": EN[i][1]} if EN[i][1] else {})}} for i, od, do, t, n, o in x]


# ---------------------------------------------------------------- vreme po danu
def _preuzmi(url: str, params: dict) -> dict:
    import requests
    r = requests.get(url, params=params, timeout=60,
                     headers={"User-Agent": "NaSicu/1.0 (+https://nasicu.rs; master rad, FTN Novi Sad; info@nasicu.rs)"})
    r.raise_for_status()
    return r.json()["daily"]


def preuzmi_vreme(danas: date) -> dict:
    """{iso: [šifra, tmax, tmin, padavine, sneg, oblačnost, sati sunca, vetar]} — arhiva, pa prognoza preko nje."""
    zajedno = {"latitude": LAT, "longitude": LON, "daily": ",".join(DNEVNO), "timezone": "Europe/Belgrade"}
    a = _preuzmi(ARHIVA, {**zajedno, "start_date": OD.isoformat(), "end_date": (danas - timedelta(days=6)).isoformat()})
    p = _preuzmi(PROGNOZA, {**zajedno, "past_days": 7, "forecast_days": 10})
    out = {}
    for d in (a, p):
        for i, t in enumerate(d["time"]):
            red = [d[k][i] for k in DNEVNO]
            if red[0] is None:
                continue
            red[6] = None if red[6] is None else round(red[6] / 3600, 1)             # sekunde → sati sunca
            out[t] = [None if v is None else (int(v) if k in (0, 5) else round(v, 1)) for k, v in enumerate(red)]
    return out


def napravi(vreme: dict | None, danas: date) -> dict:
    izvor = json.loads(IZVOR.read_text(encoding="utf-8"))
    godine = range(OD.year, danas.year + 2)
    dog = [x for g in godine for x in praznici(g) + vazni_dani(g)] + izvor["dogadjaji"]
    dog.sort(key=lambda x: (x["datum"], x["tip"], x["naziv"]))
    ids = [x["id"] for x in dog]
    dupli = {i for i in ids if ids.count(i) > 1}
    if dupli:
        raise ValueError(f"isti id više puta: {sorted(dupli)}")
    out = {"generisano_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
           "kriticna_masa": izvor["kriticna_masa"], "dogadjaji": dog}
    if vreme:
        dani = sorted(vreme)
        od = date.fromisoformat(dani[0])
        n = (date.fromisoformat(dani[-1]) - od).days + 1
        out["vreme"] = {"od": od.isoformat(), "polja": ["sifra", "tmax", "tmin", "pad", "sneg", "oblacnost", "sunce_h", "vetar"],
                        "prognoza_od": danas.isoformat(),
                        "dani": [vreme.get((od + timedelta(days=i)).isoformat()) for i in range(n)]}
    return out


def main(argv=None) -> int:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--bez-mreze", action="store_true", help="bez preuzimanja vremena (ostaje iz postojećeg fajla)")
    a = ap.parse_args(argv)
    danas = datetime.now(timezone.utc).astimezone().date()
    vreme = None
    if not a.bez_mreze:
        try:
            vreme = preuzmi_vreme(danas)
        except Exception as e:                                     # noqa: BLE001 — bez vremena strana i dalje radi
            log.warning("vreme nije preuzeto: %s", e)
    stari = json.loads(IZLAZ.read_text(encoding="utf-8")) if IZLAZ.exists() else {}
    d = napravi(vreme, danas)
    if "vreme" not in d and "vreme" in stari:
        d["vreme"] = stari["vreme"]
    IZLAZ.parent.mkdir(parents=True, exist_ok=True)
    IZLAZ.write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"dogadjaji.json: {len(d['dogadjaji'])} događaja, vreme: {len(d.get('vreme', {}).get('dani', []))} dana")
    return 0


if __name__ == "__main__":
    sys.exit(main())
