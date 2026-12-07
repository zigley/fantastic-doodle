import pandas as pd, numpy as np
from math import sqrt
from scipy.stats import binomtest
rng = np.random.default_rng(1206)
x = pd.read_csv("features_rth.csv", parse_dates=["entry"])
def wilson(k,n,z=1.96):
    if n==0: return (np.nan,np.nan)
    p=k/n; den=1+z*z/n; c=(p+z*z/(2*n))/den; h=z*sqrt(p*(1-p)/n+z*z/(4*n*n))/den
    return 100*(c-h),100*(c+h)
def clustered_ci(df, col, B=4000):
    """Bootstrap CI for hit rate resampling ENTRY DATES (picks on one day share the market move)."""
    g = df.dropna(subset=[col]).groupby("entry")[col].agg(lambda s:(s>0).sum()), df.dropna(subset=[col]).groupby("entry")[col].size()
    w, n = g[0].values, g[1].values
    k = len(w); idx = rng.integers(0,k,(B,k))
    r = 100*w[idx].sum(1)/n[idx].sum(1)
    return np.percentile(r,[2.5,97.5])
def cell(df, col):
    v = df[col].dropna(); n=len(v); k=int((v>0).sum())
    if n==0: return dict(n=0)
    lo,hi=wilson(k,n); clo,chi=clustered_ci(df,col) if n>=30 else (np.nan,np.nan)
    return dict(n=n, hit=round(100*k/n,1), ci=f"{lo:.1f}-{hi:.1f}", ci_day_cluster=f"{clo:.1f}-{chi:.1f}", avg=round(100*v.mean(),2), p=round(binomtest(k,n,.5).pvalue,3))
ok = x[~x.suspect_split.fillna(False)]
samples = {"ALL scored rows (as the desk grades, no dedupe)": ok[ok.s_d1.notna()], "DEDUPED (ticker, entry date, direction)": ok[ok.s_d1.notna() & ok.dedup_keep]}
L=[]
def P(*a): L.append(" ".join(str(z) for z in a))
for name, s in samples.items():
    P(f"\n## {name}: n={len(s)}, entries {s.entry.min().date()} to {s.entry.max().date()}, picks with d5 = {int(s.s_d5.notna().sum())}")
    rows=[]
    for lab,c in [("day-1 open->close (desk definition)","s_d1"),("day-1 prior close->close (gap-inclusive)","spc_d1"),("day-5 open->close5","s_d5"),("day-5 prior close->close5","spc_d5"),
                  ("day-1 excess vs SPY","ex_spy_d1"),("day-1 excess vs sector ETF","ex_etf_d1"),("day-5 excess vs SPY","ex_spy_d5"),("day-5 excess vs sector ETF","ex_etf_d5")]:
        r=cell(s,c); r["measure"]=lab; rows.append(r)
    P(pd.DataFrame(rows)[["measure","n","hit","ci","ci_day_cluster","avg","p"]].to_markdown(index=False))
    rows=[]
    for sec,g in s.groupby("sector"):
        r1=cell(g,"s_d1"); r5=cell(g,"s_d5"); rx=cell(g,"ex_etf_d1")
        rows.append(dict(sector=sec,d1_n=r1.get("n"),d1_hit=r1.get("hit"),d1_ci=r1.get("ci"),d1_ci_cluster=r1.get("ci_day_cluster"),d1_avg=r1.get("avg"),
                         d5_n=r5.get("n"),d5_hit=r5.get("hit"),d5_ci=r5.get("ci"),d5_avg=r5.get("avg"),d1_ex_etf_hit=rx.get("hit")))
    P("\nBy sector:\n"+pd.DataFrame(rows).to_markdown(index=False))
    rows=[]
    for side,g in s.groupby("side"):
        r1=cell(g,"s_d1");r5=cell(g,"s_d5"); rows.append(dict(side="long" if side==1 else "short",d1_n=r1["n"],d1_hit=r1["hit"],d1_avg=r1["avg"],d5_n=r5["n"],d5_hit=r5["hit"],d5_avg=r5["avg"]))
    P("\nBy side:\n"+pd.DataFrame(rows).to_markdown(index=False))
    rows=[]
    for ss,g in s.groupby("session"):
        r1=cell(g,"s_d1"); rows.append(dict(session=ss,n=r1["n"],d1_hit=r1["hit"],d1_ci=r1["ci"],d1_avg=r1["avg"]))
    P("\nBy report session:\n"+pd.DataFrame(rows).to_markdown(index=False))
# ---- reconciliation with the desk's Alpaca-based pick_gradings
g = ok[ok.desk_d1.notna() & ok.s_d1.notna()].copy()
g["db_d1"]=g.s_d1*100; g["db_d5"]=g.s_d5*100
P(f"\n## Reconciliation: desk pick_gradings (Alpaca bars) vs Databento on the same {len(g)} picks")
P(f"desk day-1 hit {100*(g.desk_d1>0).mean():.1f}% vs Databento {100*(g.db_d1>0).mean():.1f}%")
P(f"sign agreement on day-1 outcome: {100*((g.desk_d1>0)==(g.db_d1>0)).mean():.1f}% ; disagree on {int(((g.desk_d1>0)!=(g.db_d1>0)).sum())} picks")
P(f"day-1 return difference (desk minus Databento, pct points): mean {np.mean(g.desk_d1-g.db_d1):.3f}, median {np.median(g.desk_d1-g.db_d1):.3f}, mean abs {np.mean(np.abs(g.desk_d1-g.db_d1)):.3f}, share |diff|>0.5pt {100*np.mean(np.abs(g.desk_d1-g.db_d1)>0.5):.1f}%, >1pt {100*np.mean(np.abs(g.desk_d1-g.db_d1)>1):.1f}%")
P(f"corr of day-1 returns {np.corrcoef(g.desk_d1,g.db_d1)[0,1]:.3f}")
g["open_diff_pct"]=100*(g.desk_entry/g.open-1); g["close_diff_pct"]=100*(g.desk_exit1/(g.open*(1+g.r_d1))-1)
P(f"desk entry price vs Databento official open: median diff {g.open_diff_pct.median():.3f}%, mean abs {g.open_diff_pct.abs().mean():.3f}%, >0.5% off on {100*(g.open_diff_pct.abs()>0.5).mean():.1f}% of picks")
P(f"desk day-1 exit vs Databento close: mean abs {g.close_diff_pct.abs().mean():.3f}%, >0.5% off on {100*(g.close_diff_pct.abs()>0.5).mean():.1f}%")
h=g[g.desk_d5.notna() & g.db_d5.notna()]
P(f"day-5 sign agreement {100*((h.desk_d5>0)==(h.db_d5>0)).mean():.1f}% on {len(h)} picks; desk day-5 hit {100*(h.desk_d5>0).mean():.1f}% vs Databento {100*(h.db_d5>0).mean():.1f}%")
g["mis"]=((g.desk_d1>0)!=(g.db_d1>0))
P("disagreement rate by sector: "+g.groupby("sector").mis.mean().mul(100).round(1).to_dict().__str__())
P("disagreement rate by price band (prev_close): "+g.groupby(pd.cut(g.prev_close,[0,5,20,100,1e9])).mis.mean().mul(100).round(1).to_dict().__str__())
# desk grades picks the Databento path cannot (no bars)
P(f"\nunscored by Databento: {int(x.s_d1.isna().sum())} rows; of which desk-graded: {int((x.s_d1.isna() & x.desk_d1.notna()).sum())}; by sector {x[x.s_d1.isna()&x.desk_d1.notna()].sector.value_counts().to_dict()}")
P(f"suspect split/data rows dropped: {int(x.suspect_split.fillna(False).sum())}: "+str(x[x.suspect_split.fillna(False)][['ticker','entry','gap_open','r_d1']].to_dict('records')))
open("stage1_rth_results.md","w").write("\n".join(L)); print("\n".join(L))
