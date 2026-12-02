"""„Praznici i događaji“ (sajt/dogadjaji.py, sajt/podaci/dogadjaji.json, docs/data/dogadjaji.json)."""
import json
from datetime import date, timedelta
from pathlib import Path

from sajt import dogadjaji as dg

DOCS = Path(__file__).resolve().parents[1] / "docs"


def test_vaskrs_i_uskrs():
    assert [dg.vaskrs_pravoslavni(g).isoformat() for g in (2021, 2022, 2023, 2024, 2025, 2026)] == [
        "2021-05-02", "2022-04-24", "2023-04-16", "2024-05-05", "2025-04-20", "2026-04-12"]
    assert [dg.uskrs_katolicki(g).isoformat() for g in (2021, 2024, 2025, 2026)] == ["2021-04-04", "2024-03-31", "2025-04-20", "2026-04-05"]


def _neradni(dogadjaji):
    out = set()
    for x in dogadjaji:
        if x.get("neradni"):
            t, kraj = date.fromisoformat(x["datum"]), date.fromisoformat(x.get("do") or x["datum"])
            while t <= kraj:
                out.add(t)
                t += timedelta(days=1)
    return out


def test_praznik_u_nedelju_daje_neradni_ponedeljak():
    # 2021: 1. i 2. maj (subota, nedelja = Vaskrs), Vaskršnji ponedeljak 3. 5. → prenos na utorak 4. 5.
    n = _neradni(dg.praznici(2021))
    assert {date(2021, 5, 1), date(2021, 5, 2), date(2021, 5, 3), date(2021, 5, 4)} <= n
    # 2022: Nova godina 1–2. 1. (subota, nedelja) → ponedeljak 3. 1.
    assert date(2022, 1, 3) in _neradni(dg.praznici(2022))


def test_neradni_dani_isti_kao_u_istoriji():
    """Neradni dani iz pravila = praznici u istoriji (is_holiday iz Open-Meteo/kalendara) za ceo period."""
    g = json.loads((DOCS / "data" / "istorija" / "grad_dnevno.json").read_text(encoding="utf-8"))
    od, do = date.fromisoformat(g["od"]), date.fromisoformat(g["do"])
    istorija = {od + timedelta(days=i) for i in g["praznik"]}
    nasi = {t for t in _neradni([x for y in range(od.year, do.year + 1) for x in dg.praznici(y)]) if od <= t <= do}
    assert istorija == nasi


def test_izvor_dogadjaja():
    d = json.loads(dg.IZVOR.read_text(encoding="utf-8"))
    ids = [x["id"] for x in d["dogadjaji"]]
    assert len(ids) == len(set(ids))
    for x in d["dogadjaji"]:
        date.fromisoformat(x["datum"])
        assert x["tip"] in {"kriticna_masa", "biciklisticki", "grad", "podaci", "drzavni", "verski", "medjunarodni"}, x["id"]
        assert x.get("en", {}).get("naziv"), f"{x['id']}: nema engleskog naziva"
        for k in ("opis", "mesto", "ruta"):
            if x.get(k):
                assert x["en"].get(k), f"{x['id']}: nema engleskog „{k}“"
        if x["tip"] == "kriticna_masa":
            assert x.get("url", "").startswith("https://nsbi.org.rs/"), x["id"]


def test_napravljen_fajl_za_stranu():
    d = dg.napravi(None, date(2026, 12, 2))
    assert len(d["dogadjaji"]) > 150 and all("en" in x for x in d["dogadjaji"])
    km = [x for x in d["dogadjaji"] if x["tip"] == "kriticna_masa"]
    assert len(km) >= 30 and sum(x.get("status") == "otkazano" for x in km) == 2
    f = json.loads((DOCS / "data" / "dogadjaji.json").read_text(encoding="utf-8"))
    assert f["vreme"]["od"] == "2021-01-01" and len(f["vreme"]["polja"]) == 8
    assert all(r is None or len(r) == 8 for r in f["vreme"]["dani"])


def test_strana_javna_i_u_meniju():
    k = (DOCS / "assets" / "kapija.js").read_text(encoding="utf-8")
    assert 'const JAVNE = ["praznici"]' in k
    lj = (DOCS / "assets" / "ljuska.js").read_text(encoding="utf-8")
    red = next(l for l in lj.splitlines() if 'id: "praznici"' in l)
    assert "zakljucano" not in red
