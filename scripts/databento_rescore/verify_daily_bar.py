"""Critic check: what session does a Databento EQUS.MINI ohlcv-1d bar cover? Compare daily bars to 1m bars (RTH-only vs all hours)."""
import sys, os, glob
sys.path.insert(0, r"C:\Users\Zach\.cursor\market-research-desk\data\databento")
import numpy as np, pandas as pd, pyarrow.parquet as pq, dbt
R = dbt.ROOT
fs = sorted(glob.glob(os.path.join(R,"ohlcv_1m_universe_weekly","*.parquet")))
f = [x for x in fs if "2026-11-16" in x or "2026-11-17" in x or "2026-11-1" in x][-1:] or fs[-2:-1]
print("1m file", os.path.basename(f[0]))
m = pq.read_table(f[0], columns=["ts_event","symbol","open","high","low","close","volume"]).to_pandas()
m["ts"] = pd.to_datetime(m.ts_event, utc=True).dt.tz_convert("America/New_York")
m["date"] = m.ts.dt.tz_localize(None).dt.normalize()
mins = m.ts.dt.hour*60+m.ts.dt.minute
m["rth"] = (mins>=570)&(mins<960)
d = pd.read_parquet(os.path.join(R,"ohlcv_1d_universe.parquet"), columns=["ts_event","symbol","open","high","low","close","volume"])
d["date"] = pd.to_datetime(d.ts_event, utc=True).dt.tz_localize(None).dt.normalize()
d = d[d.date.isin(m.date.unique())]
m = m.sort_values(["symbol","ts"])
rth = m[m.rth].groupby(["symbol","date"]).agg(r_open=("open","first"), r_close=("close","last"), r_high=("high","max"), r_low=("low","min"), r_vol=("volume","sum"))
allh = m.groupby(["symbol","date"]).agg(a_open=("open","first"), a_close=("close","last"), a_high=("high","max"), a_low=("low","min"), a_vol=("volume","sum"))
j = d.set_index(["symbol","date"]).join(rth).join(allh).dropna()
j = j[j.volume>20000]
def mt(a,b,tol=0.001): return round(100*(np.abs(j[a]/j[b]-1)<tol).mean(),1)
print("days compared", len(j), "symbols", j.index.get_level_values(0).nunique())
for fld in ("open","close","high","low","volume"):
    pre = {"open":("r_open","a_open"),"close":("r_close","a_close"),"high":("r_high","a_high"),"low":("r_low","a_low"),"volume":("r_vol","a_vol")}[fld]
    print(f"daily {fld}: matches RTH-only {mt(fld,pre[0])}%  matches all-hours {mt(fld,pre[1])}%")
print("median ratio daily volume / RTH 1m volume", round((j.volume/j.r_vol).median(),3), " / all-hours", round((j.volume/j.a_vol).median(),3))
