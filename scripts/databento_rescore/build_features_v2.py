"""Rescore every desk pick from RTH (09:30 open to last pre-16:00 minute) bars built from Databento EQUS.MINI 1-minute data.
Why: the ohlcv-1d bars in EQUS.MINI cover ALL hours (verified: daily open/high/low/close/volume match the all-hours 1m aggregate 100%
of the time and the RTH-only aggregate only 75 to 95%), so daily 'open' is the first premarket print and 'close' the last after-hours print.
Read-only (DB read-only session, parquet reads, one CSV out, no Databento spend). Features use only sessions strictly before the entry session
and pre-pick-time premarket data. Entry = first RTH minute of the first session at/after report time (before 9:30 ET same day, else next session)."""
import sys, os, glob, warnings
sys.path.insert(0, r"C:\Users\Zach\.cursor\market-research-desk\data\databento")
warnings.filterwarnings("ignore")
import numpy as np, pandas as pd, pyarrow.parquet as pq, pyarrow as pa, pyarrow.compute as pc
import dbt
R = dbt.ROOT
OUT = r"C:\Users\Zach\mrd-upgrade-20261204\dbx"
SECTOR_ETF = {"Information Technology":"XLK","Health Care":"XLV","Energy":"XLE","Financials":"XLF","Industrials":"XLI",
              "Consumer Discretionary":"XLY","Small Cap":"IWM","OTC":"SPY"}
EARLY_CLOSE = {pd.Timestamp("2026-11-27").date(): (13,0)}   # half day

# ---- picks + desk grading
conn = dbt.dbconn(); cur = conn.cursor()
cur.execute("""select cr.id::text cid, cr.ticker, cr.created_at_utc, cr.sector, cr.output_json->>'direction' d,
  cr.output_json->>'setup_type' s, cr.confidence_score conf, pg.day1_return_pct desk_d1, pg.day5_return_pct desk_d5,
  pg.entry_price desk_entry, pg.day1_exit_price desk_exit1
  from candidate_reports cr left join pick_gradings pg on pg.candidate_report_id=cr.id
  where cr.model_provider<>'fixture' and upper(cr.ticker) not in ('FIX1','FIX2') order by cr.created_at_utc""")
p = pd.DataFrame(cur.fetchall(), columns=[x[0] for x in cur.description]); conn.close()
p["created_at_utc"] = pd.to_datetime(p.created_at_utc, utc=True)
p["side"] = p.d.map({"long":1,"upside_watch":1,"downside_watch":-1,"avoid":-1}); p = p.dropna(subset=["side"]).copy()
syms = sorted(set(p.ticker) | set(SECTOR_ETF.values()) | {"SPY"})

# ---- 1m load, RTH aggregates per (symbol, date); keep ext-hours arrays for pick-time lookups
files = glob.glob(os.path.join(R,"ohlcv_1m_universe_weekly","*.parquet")) + glob.glob(os.path.join(R,"ohlcv_1m_pick_windows","*.parquet")) \
      + glob.glob(os.path.join(R,"ohlcv_1m_nov27_halfday","*.parquet")) + [os.path.join(R,"ohlcv_1m_benchmarks.parquet"),
        os.path.join(R,"ohlcv_1m_picks_20261130_20261204.parquet"), os.path.join(R,"ohlcv_1m_picks_rest_20261130_20261204.parquet")]
cols = ["ts_event","symbol","open","high","low","close","volume"]
aggs, ext = [], []
for f in files:
    try: t = pq.read_table(f, columns=cols, filters=[("symbol","in",syms)])
    except Exception: t = pq.read_table(f, columns=cols); t = t.filter(pc.is_in(t["symbol"], value_set=pa.array(syms)))
    if not t.num_rows: continue
    m = t.to_pandas(); m["ts"] = pd.to_datetime(m.ts_event, utc=True)
    et = m.ts.dt.tz_convert("America/New_York"); m["date"] = et.dt.tz_localize(None).dt.normalize()
    mins = et.dt.hour*60 + et.dt.minute
    close_min = np.where(m.date.dt.date.isin(list(EARLY_CLOSE)), 13*60, 16*60)
    m["rth"] = (mins >= 570) & (mins < close_min)
    m = m.sort_values(["symbol","ts"])
    a = m[m.rth].groupby(["symbol","date"]).agg(o=("open","first"), h=("high","max"), l=("low","min"), c=("close","last"), v=("volume","sum")).reset_index()
    aggs.append(a)
    ext.append(m[["symbol","ts","close","volume"]])
    print(os.path.basename(f), "rows", len(m), flush=True)
A = pd.concat(aggs, ignore_index=True).sort_values("v", ascending=False).drop_duplicates(["symbol","date"], keep="first")
print("RTH symbol-days", len(A), "symbols", A.symbol.nunique(), "dates", A.date.min(), A.date.max())
X = pd.concat(ext, ignore_index=True).drop_duplicates(["symbol","ts"]).sort_values(["symbol","ts"])
xg = {}
for s, g in X.groupby("symbol"):
    ts = g.ts.dt.tz_convert("UTC").dt.tz_localize(None).values.astype("datetime64[ns]")
    xg[s] = (ts, g.close.values, np.concatenate([[0], np.cumsum(g.volume.values)]))
del X, ext
spy = A[A.symbol=="SPY"]; dates = np.array(sorted(spy[spy.v>0].date.unique()))
print("sessions", len(dates), dates[0], dates[-1])
def wide(c): return A.pivot(index="date", columns="symbol", values=c).reindex(dates)
O,H,L,C,V = wide("o"),wide("h"),wide("l"),wide("c"),wide("v")
symidx = {s:i for i,s in enumerate(C.columns)}
On,Cn,Vn = O.values,C.values,V.values
ret = C.pct_change(fill_method=None)
adv20 = V.rolling(20, min_periods=15).mean().shift(1).values
dadv20 = (C*V).rolling(20, min_periods=15).mean().shift(1).values
vol20 = ret.rolling(20, min_periods=15).std().shift(1).values
atr14 = ((H-L)/C).rolling(14, min_periods=10).mean().shift(1).values

et = p.created_at_utc.dt.tz_convert("America/New_York"); mins = et.dt.hour*60 + et.dt.minute
p["session"] = np.where(mins < 570, "premarket", np.where(mins >= 960, "after_close", "regular_hours"))
day = et.dt.tz_localize(None).dt.normalize()
cand = pd.to_datetime(np.where(mins < 570, day, day + pd.Timedelta(days=1))).values.astype("datetime64[ns]")
p["i"] = np.searchsorted(dates.astype("datetime64[ns]"), cand)
p["pick_day_et"] = day

rows = []
for r in p.itertuples():
    j = symidx.get(r.ticker); i = r.i; out = dict(cid=r.cid)
    if j is None or i >= len(dates) or i < 22 or not (On[i,j]==On[i,j]): rows.append(out); continue
    o = On[i,j]; c1 = Cn[i,j]; pcl = Cn[i-1,j]
    def cl(k): return Cn[i+k,j] if i+k < len(dates) else np.nan
    out.update(entry=dates[i], open=o, close1=c1, prev_close=pcl, prev_vol=Vn[i-1,j], adv20=adv20[i,j], dadv20=dadv20[i,j], vol20=vol20[i,j], atr14=atr14[i,j],
               ret1=pcl/Cn[i-2,j]-1, mom5=pcl/Cn[i-6,j]-1, mom20=pcl/Cn[i-21,j]-1, gap_open=o/pcl-1,
               rvol=(Vn[i-1,j]/adv20[i,j]) if adv20[i,j] else np.nan,
               r_d1=c1/o-1, r_d2=cl(1)/o-1, r_d5=cl(4)/o-1, r_d10=cl(9)/o-1, rpc_d1=c1/pcl-1, rpc_d5=cl(4)/pcl-1)
    for nm, e in (("spy","SPY"),("etf",SECTOR_ETF.get(r.sector,"SPY"))):
        k = symidx.get(e)
        if k is not None and On[i,k]==On[i,k]:
            out[nm+"_d1"] = Cn[i,k]/On[i,k]-1; out[nm+"_d5"] = (Cn[i+4,k] if i+4 < len(dates) else np.nan)/On[i,k]-1; out[nm+"_gap"] = On[i,k]/Cn[i-1,k]-1
    g = xg.get(r.ticker)
    if g is not None:
        ts, cc, cv = g; t1 = np.datetime64(r.created_at_utc.tz_convert("UTC").tz_localize(None), "ns")
        k = np.searchsorted(ts, t1, side="right")-1
        if k >= 0 and (t1-ts[k])/np.timedelta64(1,"m") <= 1080:
            out["pick_px"] = cc[k]; out["pregap"] = cc[k]/pcl-1
        # extended-hours volume before the pick: premarket picks from 04:00 ET same day; after-close picks from 16:00 ET same day
        pick_et = r.created_at_utc.tz_convert("America/New_York")
        start_et = pick_et.normalize() + (pd.Timedelta(hours=4) if r.session=="premarket" else pd.Timedelta(hours=16))
        if r.session != "regular_hours":
            t0 = np.datetime64(start_et.tz_convert("UTC").tz_localize(None), "ns")
            a, b = np.searchsorted(ts, t0, side="left"), np.searchsorted(ts, t1, side="right")
            ev = cv[b]-cv[a]; out["ext_vol"] = ev; out["ext_rvol"] = ev/adv20[i,j] if adv20[i,j] else np.nan
    rows.append(out)
x = p.merge(pd.DataFrame(rows), on="cid", how="left")
x["suspect_split"] = (x.gap_open.abs() > 0.40) | (x.r_d1.abs() > 0.40) | (x.r_d5.abs() > 0.60)
for k in ("d1","d2","d5","d10"): x["s_"+k] = x.side*x["r_"+k]
for k in ("d1","d5"): x["spc_"+k] = x.side*x["rpc_"+k]
x["ex_spy_d1"] = x.s_d1 - x.side*x.spy_d1; x["ex_spy_d5"] = x.s_d5 - x.side*x.spy_d5
x["ex_etf_d1"] = x.s_d1 - x.side*x.etf_d1; x["ex_etf_d5"] = x.s_d5 - x.side*x.etf_d5
x["dedup_keep"] = ~x.sort_values("created_at_utc").duplicated(["ticker","entry","d"], keep="first").reindex(x.index)
x.to_csv(os.path.join(OUT,"features_rth.csv"), index=False)
print("rows", len(x), "scored d1", int(x.s_d1.notna().sum()), "dedup kept", int(x.dedup_keep.sum()), "suspect", int(x.suspect_split.sum()),
      "d5 scored", int(x.s_d5.notna().sum()), "pregap", int(x.pregap.notna().sum()), "ext_rvol", int(x.ext_rvol.notna().sum()))
print("unscored by sector", x[x.s_d1.isna()].sector.value_counts().to_dict(), "entry", x.entry.min(), x.entry.max())
