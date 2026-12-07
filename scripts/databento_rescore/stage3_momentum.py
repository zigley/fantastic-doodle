"""Targeted test of the one cell family that kept its sign in both halves: side-aligned 5-day momentum.
Hypothesis written after seeing the train half only (bottom third of mom5_al underperformed in train: 46.4% on 463).
Rule: drop picks whose side-aligned prior-5-session return is in the bottom third of the history known before the pick's week (walk-forward)."""
import pandas as pd, numpy as np
from scipy.stats import spearmanr, binomtest
rng=np.random.default_rng(55)
x=pd.read_csv("features_rth.csv",parse_dates=["entry"]); x=x[x.dedup_keep&x.s_d1.notna()&~x.suspect_split.fillna(False)].copy()
x["y"]=(x.s_d1>0).astype(int); x["yx"]=(x.ex_etf_d1>0).astype(float).where(x.ex_etf_d1.notna()); x["m"]=x.side*x.mom5
x["wk"]=x.entry.dt.to_period("W-SUN").dt.start_time
L=[]; P=lambda *a:L.append(" ".join(str(z) for z in a))
tr=x[x.entry<"2026-11-02"]; te=x[x.entry>="2026-11-02"]
for nm,d in (("train",tr),("test",te)):
    ic=spearmanr(d.m,d.s_d1); icx=spearmanr(d.m,d.ex_etf_d1,nan_policy="omit")
    P(f"{nm}: n={len(d)} Spearman(mom5 aligned, day-1 return)={ic.statistic:.3f} p={ic.pvalue:.3f}; vs ETF excess {icx.statistic:.3f} p={icx.pvalue:.3f}")
# walk-forward bottom-third drop
weeks=sorted(x.wk.unique()); start=pd.Timestamp("2026-10-26"); rem=pd.Series(False,index=x.index)
for wk in weeks:
    if wk<start: continue
    hist=x[x.entry<wk]; edge=np.nanquantile(hist.m,1/3); m=(x.wk==wk)&(x.m<=edge); rem|=m
ev=x[x.wk>=start]; mm=rem[ev.index].values; k=int(mm.sum())
def blk(col,label):
    v=ev[col].values; ok=~np.isnan(v); v=v[ok]; m_=mm[ok]
    return v,m_
for col,label in (("y","raw day-1 win"),("yx","win vs sector ETF")):
    v,m_=blk(col,label)
    sims=np.array([np.delete(v,rng.choice(len(v),int(m_.sum()),replace=False)).mean() for _ in range(5000)])
    days=ev.entry.values[~np.isnan(ev[col].values)]; ud=np.unique(days)
    def dd(sd):
        sel=np.concatenate([np.where(days==d)[0] for d in sd]); vv=v[sel]; mk=m_[sel]; return vv[~mk].mean()-vv.mean()
    bs=np.array([dd(rng.choice(ud,len(ud))) for _ in range(1500)])
    P(f"walk-forward drop bottom third, {label}: removes {int(m_.sum())} of {len(v)}; all {100*v.mean():.1f}% -> kept {100*v[~m_].mean():.1f}% (n={int((~m_).sum())}), removed {100*v[m_].mean():.1f}% ; random-removal share >= actual {np.mean(sims>=v[~m_].mean()):.4f}; day-cluster 95% CI of (kept-all) {100*np.percentile(bs,2.5):.2f} to {100*np.percentile(bs,97.5):.2f} pts")
P(f"avg day-1 return (pct): all {100*ev.s_d1.mean():.3f}, kept {100*ev.s_d1[~mm].mean():.3f}, removed {100*ev.s_d1[mm].mean():.3f}")
P(f"avg day-1 excess vs ETF (pct): all {100*ev.ex_etf_d1.mean():.3f}, kept {100*ev.ex_etf_d1[~mm].mean():.3f}, removed {100*ev.ex_etf_d1[mm].mean():.3f}")
e5=ev.dropna(subset=["s_d5"]); m5=mm[ev.index.get_indexer(e5.index)]
P(f"day-5 (picks with d5, n={len(e5)}): hit all {100*(e5.s_d5>0).mean():.1f}% kept {100*(e5.s_d5[~m5]>0).mean():.1f}% removed {100*(e5.s_d5[m5]>0).mean():.1f}% ; avg ret all {100*e5.s_d5.mean():.2f} kept {100*e5.s_d5[~m5].mean():.2f} removed {100*e5.s_d5[m5].mean():.2f}")
# weekly stability: does kept beat all each week?
wk=ev.assign(rem=mm).groupby("wk").apply(lambda g: pd.Series(dict(n=len(g),rem=int(g.rem.sum()),all=100*g.y.mean(),kept=100*g[~g.rem].y.mean(),removed=100*g[g.rem].y.mean() if g.rem.any() else np.nan)))
P("\nper week:\n"+wk.round(1).to_markdown()); P(f"weeks where kept >= all: {int((wk.kept>=wk['all']).sum())} of {len(wk)}")
# by side and sector
for nm,g in (("side",ev.assign(rem=mm).groupby("side")),("sector",ev.assign(rem=mm).groupby("sector"))):
    P(f"\nby {nm} (kept hit vs removed hit, n removed):")
    for k_,d in g: P(f"  {k_}: all {100*d.y.mean():.1f}% (n={len(d)}), kept {100*d[~d.rem].y.mean():.1f}%, removed {100*d[d.rem].y.mean():.1f}% (n={int(d.rem.sum())})")
# regime check: market direction in eval weeks
P("\nSPY day-1 avg by eval week (pct): "+", ".join(f"{str(k.date())[5:]}: {100*v:.2f}" for k,v in ev.groupby("wk").spy_d1.mean().items()))
open("stage3_results.md","w").write("\n".join(L)); print("\n".join(L))
