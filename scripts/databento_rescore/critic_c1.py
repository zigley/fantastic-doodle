"""CRITIC pass, independent code path. Re-derives entry/exit prices for a random sample of picks straight from the raw 1m parquet files
(no shared code with build_features_v2.py: different entry-date logic, per-pick slicing, explicit timestamps) and compares to features_rth.csv.
Also asserts no-lookahead properties on the full table. Read-only."""
import sys, os, glob, warnings
sys.path.insert(0, r"C:\Users\Zach\.cursor\market-research-desk\data\databento")
warnings.filterwarnings("ignore")
import numpy as np, pandas as pd, pyarrow.parquet as pq, pyarrow as pa, pyarrow.compute as pc, dbt
R = dbt.ROOT; D = r"C:\Users\Zach\mrd-upgrade-20261204\dbx"
x = pd.read_csv(os.path.join(D,"features_rth.csv"), parse_dates=["entry","pick_day_et"]); x["created_at_utc"] = pd.to_datetime(x.created_at_utc, utc=True, format="ISO8601")
s = x[x.dedup_keep & x.s_d1.notna() & ~x.suspect_split.fillna(False)]
samp = s.sample(300, random_state=77)
syms = sorted(set(samp.ticker) | {"SPY"})
files = glob.glob(os.path.join(R,"ohlcv_1m_universe_weekly","*.parquet")) + glob.glob(os.path.join(R,"ohlcv_1m_nov27_halfday","*.parquet")) + [os.path.join(R,"ohlcv_1m_benchmarks.parquet"),
        os.path.join(R,"ohlcv_1m_picks_20261130_20261204.parquet"), os.path.join(R,"ohlcv_1m_picks_rest_20261130_20261204.parquet")]
tabs = []
for f in files:
    t = pq.read_table(f, columns=["ts_event","symbol","open","close","volume"]); t = t.filter(pc.is_in(t["symbol"], value_set=pa.array(syms)))
    if t.num_rows: tabs.append(t.to_pandas())
m = pd.concat(tabs, ignore_index=True); m["ts"] = pd.to_datetime(m.ts_event, utc=True); m = m.drop_duplicates(["symbol","ts"])
m["et"] = m.ts.dt.tz_convert("America/New_York"); m["d"] = m.et.dt.tz_localize(None).dt.normalize(); m["hm"] = m.et.dt.hour*60 + m.et.dt.minute
half = pd.Timestamp("2026-11-27")
m["rth"] = (m.hm >= 570) & (m.hm < np.where(m.d == half, 13*60, 16*60))
rthm = m[m.rth]
by = {k:g.sort_values("ts") for k,g in rthm.groupby("symbol")}
spy_days = sorted(by["SPY"].d.unique())
def next_session(day):
    for sd in spy_days:
        if sd >= day: return sd
bad = []; n_ok = 0; chk = {"entry_date":0,"open":0,"close1":0,"close5":0,"prev_close":0,"adv20":0}; N = 0
for r in samp.itertuples():
    pick_et = r.created_at_utc.tz_convert("America/New_York"); hm = pick_et.hour*60 + pick_et.minute
    base = pick_et.tz_localize(None).normalize() if hm < 570 else pick_et.tz_localize(None).normalize() + pd.Timedelta(days=1)
    ed = next_session(base); g = by.get(r.ticker)
    if g is None or ed is None: continue
    N += 1
    day = g[g.d == ed]
    if day.empty: bad.append((r.ticker, str(ed.date()), "no RTH bars")); continue
    o = day.iloc[0].open; c1 = day.iloc[-1].close
    idx = spy_days.index(ed); d5 = spy_days[idx+4] if idx+4 < len(spy_days) else None
    c5 = g[g.d == d5].iloc[-1].close if d5 is not None and not g[g.d == d5].empty else np.nan
    prev_day = spy_days[idx-1]; pgd = g[g.d == prev_day]; pcl = pgd.iloc[-1].close if not pgd.empty else np.nan
    hist_days = spy_days[idx-20:idx]; vols = [g[g.d == hd].volume.sum() for hd in hist_days]; adv = np.mean([v for v in vols if v > 0]) if any(v > 0 for v in vols) else np.nan
    chk["entry_date"] += int(pd.Timestamp(r.entry) == ed)
    chk["open"] += int(abs(o/r.open-1) < 1e-9); chk["close1"] += int(abs(c1/r.close1-1) < 1e-9)
    ok5 = (np.isnan(c5) and np.isnan(r.r_d5)) or (not np.isnan(c5) and not np.isnan(r.r_d5) and abs((c5/o-1)-r.r_d5) < 1e-9); chk["close5"] += int(ok5)
    chk["prev_close"] += int((np.isnan(pcl) and np.isnan(r.prev_close)) or (not np.isnan(pcl) and abs(pcl/r.prev_close-1) < 1e-9))
    chk["adv20"] += int(abs(adv/r.adv20-1) < 0.03) if not np.isnan(adv) and r.adv20 == r.adv20 else 0
    # lookahead: entry open bar must be after the pick timestamp
    if not day.iloc[0].ts > r.created_at_utc: bad.append((r.ticker, str(ed.date()), "entry bar not after pick time"))
print("sample compared", N, {k: f"{v}/{N}" for k, v in chk.items()}, "problems:", bad[:10], len(bad))
# whole-table lookahead assertions
et = x.created_at_utc.dt.tz_convert("America/New_York"); hm = et.dt.hour*60 + et.dt.minute
open_ts = (x.entry + pd.Timedelta(hours=9, minutes=30)).dt.tz_localize("America/New_York")
sc = x[x.s_d1.notna()]
viol = (open_ts[sc.index] <= x.created_at_utc[sc.index]).sum()
print("scored picks whose entry session open is NOT after the pick time:", int(viol), "of", len(sc))
print("scored picks with entry before pick ET date:", int((sc.entry < et[sc.index].dt.tz_localize(None).dt.normalize()).sum()))
print("duplicates removed:", int((~x.dedup_keep).sum()), "of", len(x), "; unique ticker-entry-direction scored:", len(s))
