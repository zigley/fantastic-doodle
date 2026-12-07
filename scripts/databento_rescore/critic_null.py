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
top = x.fam.value_counts(); topfam = list(top[top>=60].index)

x["fam_top"]=np.where(x.fam.isin(topfam), x.fam, "other")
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
def run(df,tcol):
    xs=df.dropna(subset=[tcol]); preds=[]
    for wk in weeks:
        if wk<start: continue
        trn=xs[xs.entry<wk]; tst=xs[xs.wk==wk]
        if len(tst)==0 or len(trn)<500: continue
        m=fit_ridge(design(trn),trn[tcol].values); preds.append(pd.DataFrame({"idx":tst.index,"p":predict(m,design(tst))}))
    pr=pd.concat(preds).set_index("idx"); ev=xs.loc[pr.index].assign(p=pr.p)
    med=ev.p.median(); return auc(ev[tcol].values.astype(int),ev.p.values), ev[ev.p>=med][tcol].mean()-ev[ev.p<med][tcol].mean()
real={t:run(x,t) for t in ("y","yx")}
print("real:",{k:(round(v[0],3),round(100*v[1],2)) for k,v in real.items()})
# null: permute outcome labels among picks sharing the same entry date (keeps day structure, destroys pick-level signal); features untouched
null={"y":[],"yx":[]}
for it in range(200):
    xp=x.copy()
    for t in ("y","yx"):
        xp[t]=xp.groupby("entry")[t].transform(lambda s_: rng.permutation(s_.values))
    for t in ("y","yx"): null[t].append(run(xp,t))
for t,lab in (("y","raw win"),("yx","win vs ETF")):
    a=np.array([v[0] for v in null[t]]); d=np.array([v[1] for v in null[t]])
    print(f"{lab}: null AUC mean {a.mean():.3f}, 2.5-97.5% {np.percentile(a,2.5):.3f}-{np.percentile(a,97.5):.3f}; real AUC {real[t][0]:.3f} -> share of null >= real {np.mean(a>=real[t][0]):.3f}; null top-bottom diff 2.5-97.5% {100*np.percentile(d,2.5):.2f} to {100*np.percentile(d,97.5):.2f} pts; real {100*real[t][1]:.2f}; share null >= real {np.mean(d>=real[t][1]):.3f}")
