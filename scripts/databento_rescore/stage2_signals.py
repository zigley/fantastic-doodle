"""Which pre-entry features predict day-1 wins? Pre-registered cells, time split (train < 2026-11-02 <= test), walk-forward ridge logit.
Sample: deduped (ticker, entry, direction), scored from RTH bars, suspect splits removed. Targets: win = side-adjusted return > 0 (raw) and win vs sector ETF."""
import pandas as pd, numpy as np
from math import sqrt
from scipy.stats import binomtest, spearmanr, norm
rng = np.random.default_rng(20261206)
x = pd.read_csv("features_rth.csv", parse_dates=["entry"])
x = x[x.dedup_keep & x.s_d1.notna() & ~x.suspect_split.fillna(False)].copy()
FAM = {"pt_cut_family":["pt_cut","analyst_pt_cut","price_target_cut","analyst_target_cut"],"pt_raise_family":["pt_raise","analyst_pt_raise","analyst_pt_raises","pt_raises","analyst_pt_upgrade"],"guidance_cut_family":["guidance_cut","earnings_miss_guidance_cut"]}
def fam(s):
    for f,v in FAM.items():
        if s in v: return f
    return s
x["fam"] = x.s.map(fam)
top = x.fam.value_counts(); topfam = list(top[top>=60].index)
x["fam_top"] = np.where(x.fam.isin(topfam), x.fam, "other")
x["y"] = (x.s_d1>0).astype(int); x["yx"] = (x.ex_etf_d1>0).astype(float).where(x.ex_etf_d1.notna())
x["g_al"] = x.side*x.gap_open; x["pg_al"] = x.side*x.pregap
x["mom5_al"] = x.side*x.mom5; x["mom20_al"] = x.side*x.mom20; x["ret1_al"] = x.side*x.ret1
SPLIT = pd.Timestamp("2026-11-02")
tr = x[x.entry < SPLIT]; te = x[x.entry >= SPLIT]
L=[]; P=lambda *a: L.append(" ".join(str(z) for z in a))
P(f"sample n={len(x)}; train n={len(tr)} (entries {tr.entry.min().date()} to {tr.entry.max().date()}), test n={len(te)} ({te.entry.min().date()} to {te.entry.max().date()})")
P(f"baseline raw win: all {100*x.y.mean():.1f}%, train {100*tr.y.mean():.1f}%, test {100*te.y.mean():.1f}%; vs ETF: train {100*tr.yx.mean():.1f}%, test {100*te.yx.mean():.1f}%")
def wilson(k,n,z=1.96):
    p=k/n; den=1+z*z/n; c=(p+z*z/(2*n))/den; h=z*sqrt(p*(1-p)/n+z*z/(4*n*n)); h=h/den; return 100*(c-h),100*(c+h)
# ---------- pre-registered feature bins (fixed thresholds, except quantiles fitted on TRAIN only)
def qbins(col, q=3):
    edges = np.unique(np.nanquantile(tr[col], np.linspace(0,1,q+1))); edges[0]=-np.inf; edges[-1]=np.inf; return edges
FEATS = {
 "gap_open aligned": ("g_al", [-np.inf,-0.03,-0.01,0.01,0.03,np.inf]),
 "pick-time gap aligned": ("pg_al", [-np.inf,-0.03,-0.01,0.01,0.03,np.inf]),
 "prev-day rvol": ("rvol", [0,0.7,1.3,2.5,np.inf]),
 "ext-hours rvol before pick": ("ext_rvol", qbins("ext_rvol",4)),
 "dollar ADV20": ("dadv20", [0,1e6,5e6,25e6,100e6,np.inf]),
 "price (prev close)": ("prev_close", [0,5,20,100,np.inf]),
 "ATR14 % of price": ("atr14", qbins("atr14",3)),
 "5d momentum aligned": ("mom5_al", qbins("mom5_al",3)),
 "20d momentum aligned": ("mom20_al", qbins("mom20_al",3)),
 "prior-day return aligned": ("ret1_al", qbins("ret1_al",3)),
 "confidence": ("conf", [0,60,75,101]),
}
cells=[]
for nm,(col,edges) in FEATS.items():
    for df,lab in ((tr,"train"),(te,"test")): df[nm] = pd.cut(df[col], edges)
    for b in sorted(set(tr[nm].dropna().unique())|set(te[nm].dropna().unique()), key=lambda i:i.left):
        a=tr[tr[nm]==b]; c=te[te[nm]==b]
        cells.append(dict(feature=nm, bin=str(b), tr_n=len(a), tr_hit=100*a.y.mean() if len(a) else np.nan, te_n=len(c), te_hit=100*c.y.mean() if len(c) else np.nan,
                          tr_ex=100*a.yx.mean() if len(a) else np.nan, te_ex=100*c.yx.mean() if len(c) else np.nan, tr_avg=100*a.s_d1.mean() if len(a) else np.nan, te_avg=100*c.s_d1.mean() if len(c) else np.nan))
for nm in ("sector","fam_top","session","side"):
    for b in sorted(x[nm].dropna().unique(), key=str):
        a=tr[tr[nm]==b]; c=te[te[nm]==b]
        cells.append(dict(feature=nm, bin=str(b), tr_n=len(a), tr_hit=100*a.y.mean() if len(a) else np.nan, te_n=len(c), te_hit=100*c.y.mean() if len(c) else np.nan,
                          tr_ex=100*a.yx.mean() if len(a) else np.nan, te_ex=100*c.yx.mean() if len(c) else np.nan, tr_avg=100*a.s_d1.mean() if len(a) else np.nan, te_avg=100*c.s_d1.mean() if len(c) else np.nan))
C = pd.DataFrame(cells); C["tr_ci"]=[f"{wilson(round(r.tr_hit*r.tr_n/100),r.tr_n)[0]:.0f}-{wilson(round(r.tr_hit*r.tr_n/100),r.tr_n)[1]:.0f}" if r.tr_n>0 else "" for r in C.itertuples()]
C["te_ci"]=[f"{wilson(round(r.te_hit*r.te_n/100),r.te_n)[0]:.0f}-{wilson(round(r.te_hit*r.te_n/100),r.te_n)[1]:.0f}" if r.te_n>0 else "" for r in C.itertuples()]
big = C[(C.tr_n>=60)&(C.te_n>=60)].copy()
P(f"\n## Cell table (day-1 raw win, train vs test; cells with n>=60 in BOTH halves: {len(big)} of {len(C)} cells)")
P(big.round(1)[["feature","bin","tr_n","tr_hit","tr_ci","te_n","te_hit","te_ci","tr_ex","te_ex","tr_avg","te_avg"]].to_markdown(index=False))
rho,pv = spearmanr(big.tr_hit-100*tr.y.mean(), big.te_hit-100*te.y.mean())
P(f"\nCell persistence: Spearman correlation between train-half and test-half hit-rate deviations across {len(big)} cells = {rho:.3f} (p={pv:.3f}). Noise-only expectation is about 0.")
rho2,pv2 = spearmanr(big.tr_ex-100*tr.yx.mean(), big.te_ex-100*te.yx.mean())
P(f"Same on win-vs-sector-ETF target: {rho2:.3f} (p={pv2:.3f})")
big["tr_dev"]=big.tr_hit-100*tr.y.mean(); big["te_dev"]=big.te_hit-100*te.y.mean()
strong = big[big.tr_dev.abs()>=4]
P(f"Cells with |train deviation| >= 4 pts: {len(strong)}; same sign in test: {int((np.sign(strong.tr_dev)==np.sign(strong.te_dev)).sum())} (coin flip expects half)")
# ---------- pre-specified train-chosen filters: avoid cells with train Wilson upper<50 (n>=60), favor cells with lower>50
rows=[]
def apply_rule(name, avoid_mask_fn):
    m = avoid_mask_fn(te)
    k=int(m.sum()); kept=te[~m]; rem=te[m]
    if k==0: P(f"{name}: removes 0 test picks"); return
    v=te.y.values; mm=m.values
    sims=np.array([np.delete(v,rng.choice(len(v),k,replace=False)).mean() for _ in range(5000)])
    # day-clustered bootstrap of (kept hit - all hit)
    days=te.entry.values; ud=np.unique(days); 
    def diff(idx_days):
        sel=np.concatenate([np.where(days==d)[0] for d in idx_days]); vv=v[sel]; mk=mm[sel]
        return vv[~mk].mean()-vv.mean()
    bs=np.array([diff(rng.choice(ud,len(ud))) for _ in range(1500)])
    P(f"{name}: removes {k} of {len(te)} test picks; test hit all {100*v.mean():.1f}% -> kept {100*kept.y.mean():.1f}% (n={len(kept)}), removed hit {100*rem.y.mean():.1f}%; avg ret all {100*te.s_d1.mean():.3f}% -> kept {100*kept.s_d1.mean():.3f}%, removed {100*rem.s_d1.mean():.3f}%; random-removal share >= actual {np.mean(sims>=kept.y.mean()):.3f}; day-cluster 95% CI of (kept-all) hit diff {100*np.percentile(bs,2.5):.2f} to {100*np.percentile(bs,97.5):.2f} pts")
P("\n## Train-chosen avoid rules (cell has n>=60 in train and Wilson 95% upper < 50%), scored on test only")
avoid = big[(big.tr_n>=60)].copy()
avoid["hi"]=[wilson(round(r.tr_hit*r.tr_n/100),r.tr_n)[1] for r in avoid.itertuples()]
avoid=avoid[avoid.hi<50]
P("train-selected avoid cells:", avoid[["feature","bin","tr_n","tr_hit"]].round(1).to_dict("records"))
allc = C[(C.tr_n>=60)].copy(); allc["hi"]=[wilson(round(r.tr_hit*r.tr_n/100),r.tr_n)[1] for r in allc.itertuples()]; sel_all=allc[allc.hi<50]
P(f"(selection among all {len(allc)} train cells with n>=60 regardless of test size)")
for r in sel_all.itertuples():
    col = [k for k,(c,e) in FEATS.items() if k==r.feature]
    if r.feature in FEATS: fn=lambda d,r=r: d[r.feature].astype(str)==r.bin
    else: fn=lambda d,r=r: d[r.feature].astype(str)==r.bin
    apply_rule(f"AVOID {r.feature} = {r.bin} (train {r.tr_hit:.1f}% on {r.tr_n})", fn)
# ---------- walk-forward ridge logit
feat_cols = ["g_al","pg_al","mom5_al","mom20_al","ret1_al","atr14","conf","side"]
def design(df, ref=None):
    Z = pd.DataFrame(index=df.index)
    Z["g_al"]=df.g_al.clip(-.15,.15); Z["pg_al"]=df.pg_al.clip(-.15,.15).fillna(0); Z["pg_miss"]=df.pg_al.isna().astype(float)
    Z["mom5_al"]=df.mom5_al.clip(-.4,.4); Z["mom20_al"]=df.mom20_al.clip(-.8,.8); Z["ret1_al"]=df.ret1_al.clip(-.3,.3)
    Z["atr14"]=df.atr14.clip(0,.3); Z["log_rvol"]=np.log(df.rvol.clip(.05,50)); Z["log_ext"]=np.log(df.ext_rvol.clip(1e-4,20)).fillna(np.log(1e-2))
    Z["log_dadv"]=np.log(df.dadv20.clip(1e4,1e11)); Z["log_px"]=np.log(df.prev_close.clip(.5,5000)); Z["conf"]=df.conf.fillna(60)/100; Z["side"]=df.side
    Z["premkt"]=(df.session=="premarket").astype(float)
    for s in ["Energy","Health Care","Financials","Industrials","Consumer Discretionary","Small Cap"]: Z["sec_"+s]=(df.sector==s).astype(float)
    for f in topfam: Z["fam_"+f]=(df.fam==f).astype(float)
    return Z.fillna(0)
def fit_ridge(Z,y,lam=30.0,it=40):
    mu=Z.mean(); sd=Z.std().replace(0,1); A=((Z-mu)/sd).values; A=np.c_[np.ones(len(A)),A]; w=np.zeros(A.shape[1]); R=np.eye(A.shape[1])*lam; R[0,0]=0
    for _ in range(it):
        pz=1/(1+np.exp(-A@w)); W=pz*(1-pz); g=A.T@(y-pz)-R@w; Hm=(A.T*W)@A+R; w=w+np.linalg.solve(Hm,g)
    return mu,sd,w
def predict(model,Z):
    mu,sd,w=model; A=np.c_[np.ones(len(Z)),((Z-mu)/sd).values]; return 1/(1+np.exp(-A@w))
def auc(y,s):
    from scipy.stats import rankdata
    r=rankdata(s); n1=y.sum(); n0=len(y)-n1; return (r[y==1].sum()-n1*(n1+1)/2)/(n1*n0)
x["wk"]=x.entry.dt.to_period("W-SUN").dt.start_time
weeks=sorted(x.wk.unique()); start=pd.Timestamp("2026-10-26")
for target,tcol in (("raw win","y"),("win vs sector ETF","yx")):
    xs=x.dropna(subset=[tcol]); preds=[]
    for wk in weeks:
        if wk<start: continue
        trn=xs[xs.entry<wk]; tst=xs[xs.wk==wk]
        if len(tst)==0 or len(trn)<500: continue
        m=fit_ridge(design(trn),trn[tcol].values); p_=predict(m,design(tst)); preds.append(pd.DataFrame({"idx":tst.index,"p":p_}))
    pr=pd.concat(preds).set_index("idx"); ev=xs.loc[pr.index].assign(p=pr.p)
    a=auc(ev[tcol].values.astype(int),ev.p.values); med=ev.p.median()
    top_=ev[ev.p>=med]; bot=ev[ev.p<med]
    q=ev.assign(qt=pd.qcut(ev.p,5,labels=False,duplicates="drop"))
    days=ev.entry.values; ud=np.unique(days)
    def stat(idx):
        sel=np.concatenate([np.where(days==d)[0] for d in idx]); e=ev.iloc[sel]; t=e[e.p>=med]; b=e[e.p<med]
        return (t[tcol].mean()-b[tcol].mean(), auc(e[tcol].values.astype(int),e.p.values))
    bs=np.array([stat(rng.choice(ud,len(ud))) for _ in range(1000)])
    P(f"\n## Walk-forward ridge logit, target={target}: weekly expanding refit, evaluated on weeks from {start.date()} (out of sample), n={len(ev)}")
    P(f"AUC {a:.3f} (day-cluster 95% CI {np.percentile(bs[:,1],2.5):.3f} to {np.percentile(bs[:,1],97.5):.3f}); top-half predicted hit {100*top_[tcol].mean():.1f}% (n={len(top_)}) vs bottom-half {100*bot[tcol].mean():.1f}% (n={len(bot)}); difference {100*(top_[tcol].mean()-bot[tcol].mean()):.2f} pts (day-cluster 95% CI {100*np.percentile(bs[:,0],2.5):.2f} to {100*np.percentile(bs[:,0],97.5):.2f})")
    P("by predicted quintile (raw d1 win % / avg d1 return % / n): "+"; ".join(f"Q{int(k)+1}: {100*g[tcol].mean():.1f} / {100*g.s_d1.mean():.2f} / {len(g)}" for k,g in q.groupby("qt")))
    if tcol=="y":
        P(f"top-half avg d1 return {100*top_.s_d1.mean():.3f}% vs all {100*ev.s_d1.mean():.3f}%; top-half hit {100*top_.y.mean():.1f}% vs all {100*ev.y.mean():.1f}%")
    if tcol=="y":
        m=fit_ridge(design(xs[xs.entry<SPLIT]),xs[xs.entry<SPLIT].y.values); Zc=design(xs.iloc[:5])
        co=pd.Series(m[2][1:],index=Zc.columns).sort_values(); P("train-half ridge coefficients (standardized), most negative then positive: "+", ".join(f"{k} {v:+.3f}" for k,v in list(co.items())[:5]+list(co.items())[-5:]))
open("stage2_results.md","w").write("\n".join(L)); print("\n".join(L))
