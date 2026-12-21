"""
Chapter 4 analysis of the study database, following Chapter III F
(Statistical Treatment of the Data) of CICSREC2026-SR32 v2.

Input : a JSON export of the Firebase Realtime Database root, e.g.
          npx firebase-tools database:get / -o export.json --project <project-id>
Output: <out_dir>/report.md, one CSV per table, and PNG figures.

Procedure (as written in Chapter III):
  - completers only: >= 1 reminder response on >= 10 of the 14 study days (III E)
  - adherence rate = doses acknowledged / doses scheduled x 100 (III F.A)
  - descriptive statistics: mean, SD, frequency distributions
  - Shapiro-Wilk normality, Levene homogeneity of variance
  - independent-samples t-test (Welch's correction if variances differ),
    Mann-Whitney U if normality is violated
  - Cohen's d for significant results; alpha = 0.05; Bonferroni over the
    three primary outcomes (adherence, response time, SUS)
  - RQ2: Random Forest vs rule-based expert system on the same reminder events
    (paired tests), plus the offline held-out metrics from ml/models/
  - minimum detectable effect when fewer than 40 completers per group

Usage: python scripts/analyze_study.py <export.json> <out_dir>
"""
import json
import os
import sys
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone

import numpy as np
import pandas as pd
from scipy import stats

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

MIN = 60_000
DAY = 24 * 60 * MIN
STUDY_DAYS = 14
COMPLETER_DAYS = 10
TARGET_PER_GROUP = 40
ALPHA = 0.05
PRIMARY_OUTCOMES = 3  # adherence, response time, SUS
ALPHA_ADJ = ALPHA / PRIMARY_OUTCOMES
TIMELY_MIN = 10  # a response within 10 minutes of delivery counts as timely
PH = timezone(timedelta(hours=8))
ARM_LABEL = {"context-aware": "Context-aware", "fixed-time": "Time-based control"}
ARMS = ["context-aware", "fixed-time"]

src, out_dir = sys.argv[1], sys.argv[2]
os.makedirs(out_dir, exist_ok=True)
root = json.load(open(src))
here = os.path.dirname(os.path.abspath(__file__))

participants = root.get("participants", {}) or {}
allocations = root.get("allocations", {}) or {}
meta = root.get("_meta")

md = []  # report lines
table_no = [0]
figure_no = [0]


def add_table(title, df, note=None, index=False):
    table_no[0] += 1
    n = table_no[0]
    md.append(f"\n**Table 4.{n}. {title}**\n")
    md.append(df.to_markdown(index=index))
    if note:
        md.append(f"\n*Note.* {note}")
    df.to_csv(os.path.join(out_dir, f"table_4_{n}.csv"), index=index)


def add_figure(fig, title, note=None):
    figure_no[0] += 1
    n = figure_no[0]
    name = f"figure_4_{n}.png"
    fig.savefig(os.path.join(out_dir, name), dpi=200, bbox_inches="tight")
    plt.close(fig)
    md.append(f"\n**Figure 4.{n}. {title}**\n\n![Figure 4.{n}]({name})")
    if note:
        md.append(f"\n*Note.* {note}")


def fmt_p(p):
    return "< .001" if p < 0.001 else f"{p:.3f}".lstrip("0")


def local_date(ms):
    return datetime.fromtimestamp(ms / 1000, PH).date()


# ---------------------------------------------------------------------------
# Per-participant records
# ---------------------------------------------------------------------------
rows, events, decisions, sensor = [], [], [], []
for code, p in participants.items():
    prof = p.get("profile")
    if not prof:
        continue
    arm, enrolled = prof["arm"], prof["enrolledAt"]
    end = enrolled + STUDY_DAYS * DAY
    wd = p.get("withdrawal")
    meds = list((p.get("medications") or {}).values())
    doses = [d for d in (p.get("scheduledDoses") or {}).values() if enrolled <= d["scheduledFor"] < end]
    ev = {e["id"]: e for e in (p.get("reminderEvents") or {}).values()}

    def study_day(ms):
        return int((ms - enrolled) // DAY) + 1

    response_days = set()
    for e in ev.values():
        if e.get("respondedAt") and enrolled <= e["respondedAt"] < end + DAY:
            response_days.add(min(STUDY_DAYS, study_day(e["respondedAt"])))
    for d in doses:
        e = ev.get(d["id"], {})
        status = e.get("status", "no-reminder")
        rt = e.get("responseTimeMs")
        events.append({
            "code": code, "arm": arm, "platform": prof["platform"], "group": d["medicineGroup"],
            "day": study_day(d["scheduledFor"]), "scheduledFor": d["scheduledFor"],
            "deliveredAt": e.get("deliveredAt"), "deliveryType": e.get("deliveryType", "none"),
            "status": "no response" if status == "delivered" else status,
            "acknowledged": status == "acknowledged",
            "responseMin": rt / MIN if (rt is not None and status == "acknowledged" and e.get("deliveredAt")) else np.nan,
            "delayMin": (e["deliveredAt"] - d["scheduledFor"]) / MIN if e.get("deliveredAt") else np.nan,
            "ctx": e.get("contextAtDelivery"),
        })
    for c in (p.get("contextDecisions") or {}).values():
        decisions.append({"code": code, **c})
    for s in (p.get("sensorLogs") or {}).values():
        sensor.append({"code": code, "home": s["locationHome"], "activity": s["activity"], "hour": s["hourOfDay"]})
    rows.append({
        "code": code, "arm": arm, "platform": prof["platform"], "osVersion": prof["osVersion"],
        "enrolledAt": enrolled, "nMeds": len(meds),
        "medGroups": "".join(sorted({m["medicineGroup"] for m in meds})) or "-",
        "withdrawn": bool(wd), "withdrawReason": (wd or {}).get("reason", ""),
        "withdrawDay": study_day(wd["withdrawnAt"]) if wd else None,
        "responseDays": len(response_days),
    })

P = pd.DataFrame(rows)
E = pd.DataFrame(events)
D = pd.DataFrame(decisions)
S = pd.DataFrame(sensor)
P["completer"] = (P["responseDays"] >= COMPLETER_DAYS) & ~P["withdrawn"]

# per-participant outcomes
agg = E.groupby("code").agg(scheduled=("acknowledged", "size"), acknowledged=("acknowledged", "sum"),
                            responseMin=("responseMin", "mean"))
agg["adherence"] = agg["acknowledged"] / agg["scheduled"] * 100
P = P.merge(agg, left_on="code", right_index=True, how="left")
C = P[P["completer"]]

# ---------------------------------------------------------------------------
# Header
# ---------------------------------------------------------------------------
md.append("# Chapter 4 Results\n")
src_note = f"Source: `{os.path.basename(src)}`"
if meta:
    src_note += f" (generated by {meta.get('generatedBy')}, seed {meta.get('seed')}, {meta.get('generatedAt', '')[:10]})"
md.append(src_note + f". Analysis run {datetime.now(PH).strftime('%Y-%m-%d %H:%M')} (UTC+8).")
first, last = P["enrolledAt"].min(), P["enrolledAt"].max() + STUDY_DAYS * DAY
md.append(f"\nEnrollment {local_date(P['enrolledAt'].min())} to {local_date(P['enrolledAt'].max())}; "
          f"data collection ended {local_date(last)}.")

# ---------------------------------------------------------------------------
# A. Participant flow and profile
# ---------------------------------------------------------------------------
md.append("\n## A. Participant Flow and Profile")
flow = []
for arm in ARMS:
    g = P[P["arm"] == arm]
    flow.append({
        "Group": ARM_LABEL[arm],
        "Allocated": int(sum(1 for v in allocations.values() if v == arm)) if allocations else len(g),
        "Enrolled": len(g),
        "Withdrew": int(g["withdrawn"].sum()),
        "Did not meet completer rule": int(((~g["withdrawn"]) & (~g["completer"])).sum()),
        "Completers (analyzed)": int(g["completer"].sum()),
    })
flow_df = pd.DataFrame(flow)
add_table("Participant flow by group", flow_df,
          f"Completer: at least one reminder response on at least {COMPLETER_DAYS} of the {STUDY_DAYS} study days (Chapter III E). Target: {TARGET_PER_GROUP} completers per group.")

reasons = P[P["withdrawn"]].groupby(["withdrawReason", "arm"]).size().unstack(fill_value=0).reindex(columns=ARMS, fill_value=0)
if len(reasons):
    reasons.columns = [ARM_LABEL[a] for a in reasons.columns]
    reasons.index.name = "Withdrawal reason"
    add_table("Withdrawal reasons by group", reasons.reset_index(), "Reason selected in Settings > Withdraw from Study (optional).")

prof = []
for label, fn in [
    ("Android, n (%)", lambda g: f"{(g['platform'] == 'android').sum()} ({(g['platform'] == 'android').mean() * 100:.0f}%)"),
    ("iOS, n (%)", lambda g: f"{(g['platform'] == 'ios').sum()} ({(g['platform'] == 'ios').mean() * 100:.0f}%)"),
    ("Medicines per participant, mean (SD)", lambda g: f"{g['nMeds'].mean():.2f} ({g['nMeds'].std():.2f})"),
    ("Group B medicines only, n", lambda g: str((g["medGroups"] == "B").sum())),
    ("Group C medicines only, n", lambda g: str((g["medGroups"] == "C").sum())),
    ("Both Group B and C, n", lambda g: str((g["medGroups"] == "BC").sum())),
    ("Scheduled doses per participant, mean (SD)", lambda g: f"{g['scheduled'].mean():.1f} ({g['scheduled'].std():.1f})"),
]:
    prof.append({"Characteristic": label, **{ARM_LABEL[a]: fn(C[C["arm"] == a]) for a in ARMS}})
add_table("Profile of completers by group", pd.DataFrame(prof))

# ---------------------------------------------------------------------------
# B. Reminder events
# ---------------------------------------------------------------------------
md.append("\n## B. Reminder Events")
EC = E[E["code"].isin(C["code"])]
ev_rows = []
for arm in ARMS:
    g = EC[EC["arm"] == arm]
    n = len(g)
    r = {"Group": ARM_LABEL[arm], "Reminders": n}
    for t, lab in [("scheduled", "On time (scheduled)"), ("context-appropriate", "Context-appropriate"), ("fallback", "Fallback at 30 min")]:
        k = (g["deliveryType"] == t).sum()
        r[lab] = f"{k} ({k / n * 100:.1f}%)"
    for s, lab in [("acknowledged", "Confirmed"), ("dismissed", "Dismissed"), ("no response", "No response")]:
        k = (g["status"] == s).sum()
        r[lab] = f"{k} ({k / n * 100:.1f}%)"
    timely = (g["responseMin"] <= TIMELY_MIN).sum()
    r[f"Confirmed within {TIMELY_MIN} min"] = f"{timely} ({timely / n * 100:.1f}%)"
    ev_rows.append(r)
add_table("Reminder delivery and participant actions (completers)", pd.DataFrame(ev_rows).set_index("Group").T.reset_index().rename(columns={"index": "Measure"}))

cg = EC[(EC["arm"] == "context-aware") & (EC["group"] == "C")]
if len(cg):
    delay = cg["delayMin"].round().astype(int)
    dist = delay.value_counts().sort_index()
    delay_df = pd.DataFrame({"Delay applied (min)": dist.index, "Reminders": dist.values,
                             "Percent": (dist.values / dist.sum() * 100).round(1)})
    add_table("Delay applied to Group C reminders, context-aware group", delay_df,
              f"Mean delay {delay.mean():.1f} min (SD {delay.std():.1f}); 30 min = fallback reached.")
    fig, ax = plt.subplots(figsize=(6.5, 3.2))
    ax.bar(dist.index.astype(str), dist.values, color="#6847D9")
    ax.set_xlabel("Minutes after the scheduled time")
    ax.set_ylabel("Reminders")
    ax.spines[["top", "right"]].set_visible(False)
    add_figure(fig, "Delay applied to Group C reminders in the context-aware group")

# ---------------------------------------------------------------------------
# C. Primary outcomes (RQ3) and response time
# ---------------------------------------------------------------------------
md.append("\n## C. Medication Adherence and Response Time (RQ3)")


def compare(var, label, unit):
    x = C.loc[C["arm"] == "context-aware", var].dropna().to_numpy()
    y = C.loc[C["arm"] == "fixed-time", var].dropna().to_numpy()
    desc = []
    for arm, v in [("context-aware", x), ("fixed-time", y)]:
        sw = stats.shapiro(v) if len(v) >= 3 else None
        desc.append({"Group": ARM_LABEL[arm], "n": len(v), "Mean": round(v.mean(), 2), "SD": round(v.std(ddof=1), 2),
                     "Median": round(float(np.median(v)), 2), "Min": round(v.min(), 2), "Max": round(v.max(), 2),
                     "Shapiro-Wilk W": round(sw.statistic, 3) if sw else None, "p": fmt_p(sw.pvalue) if sw else ""})
    add_table(f"{label} ({unit}) by group, completers", pd.DataFrame(desc))
    normal = all(stats.shapiro(v).pvalue > ALPHA for v in (x, y))
    lev = stats.levene(x, y, center="mean")
    sp = np.sqrt(((len(x) - 1) * x.var(ddof=1) + (len(y) - 1) * y.var(ddof=1)) / (len(x) + len(y) - 2))
    d = (x.mean() - y.mean()) / sp if sp > 0 else 0.0
    if normal:
        equal = lev.pvalue > ALPHA
        t = stats.ttest_ind(x, y, equal_var=equal)
        test = "Independent-samples t-test" + ("" if equal else " (Welch)")
        stat = f"t({t.df:.1f}) = {t.statistic:.2f}" if hasattr(t, "df") else f"t = {t.statistic:.2f}"
        p = t.pvalue
    else:
        u = stats.mannwhitneyu(x, y, alternative="two-sided")
        test = "Mann-Whitney U (normality violated)"
        stat = f"U = {u.statistic:.0f}"
        p = u.pvalue
    res = {"Outcome": label, "Test": test, "Statistic": stat, "p": fmt_p(p),
           f"Significant at Bonferroni α = {ALPHA_ADJ:.4f}": "Yes" if p < ALPHA_ADJ else "No",
           "Levene p": fmt_p(lev.pvalue), "Cohen's d": round(d, 2),
           "Mean difference": f"{x.mean() - y.mean():+.2f} {unit}"}
    return res, x, y


results = []
r, ax_x, ax_y = compare("adherence", "Medication adherence rate", "%")
results.append(r)
r2, rt_x, rt_y = compare("responseMin", "Notification response time", "min")
results.append(r2)
results.append({"Outcome": "SUS score", "Test": "Independent-samples t-test", "Statistic": "—", "p": "—",
                f"Significant at Bonferroni α = {ALPHA_ADJ:.4f}": "—", "Levene p": "—", "Cohen's d": "—",
                "Mean difference": "SUS is collected by electronic form, not in this database"})
add_table("Between-group comparisons of the primary outcomes", pd.DataFrame(results),
          f"Two-tailed tests, α = .05, Bonferroni-corrected over {PRIMARY_OUTCOMES} outcomes (α = {ALPHA_ADJ:.4f}). "
          "Cohen's d = (mean context-aware − mean control) / pooled SD. "
          "Response time = minutes from delivery to confirmation, averaged per participant.")

n1, n2 = int((C["arm"] == "context-aware").sum()), int((C["arm"] == "fixed-time").sum())
if min(n1, n2) < TARGET_PER_GROUP:
    def power(dd):
        df = n1 + n2 - 2
        nc = dd * np.sqrt(n1 * n2 / (n1 + n2))
        tc = stats.t.ppf(1 - ALPHA / 2, df)
        return 1 - stats.nct.cdf(tc, df, nc) + stats.nct.cdf(-tc, df, nc)
    lo, hi = 0.01, 3.0
    for _ in range(60):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if power(mid) < 0.8 else (lo, mid)
    md.append(f"\nFewer than {TARGET_PER_GROUP} completers per group (n = {n1} and {n2}): the minimum detectable effect "
              f"(two-tailed, α = .05, power = .80) is Cohen's d = {hi:.2f}.")

# Group C subgroup (limitation 11) and platform (secondary)
sub = []
for grp in ["B", "C"]:
    for arm in ARMS:
        g = EC[(EC["arm"] == arm) & (EC["group"] == grp)]
        per = g.groupby("code")["acknowledged"].mean() * 100
        sub.append({"Medicine group": grp, "Group": ARM_LABEL[arm], "Participants": len(per), "Doses": len(g),
                    "Adherence mean (%)": round(per.mean(), 1), "SD": round(per.std(), 1)})
add_table("Adherence by medicine group (Table 2 groups)", pd.DataFrame(sub),
          "Only Group C reminders can be delayed (context-aware group). Group B reminders are delivered on time in both groups.")
plat = C.groupby(["platform", "arm"])["adherence"].agg(["count", "mean", "std"]).round(1).reset_index()
plat["arm"] = plat["arm"].map(ARM_LABEL)
plat.columns = ["Platform", "Group", "n", "Adherence mean (%)", "SD"]
add_table("Adherence by platform (secondary, observational)", plat)

# daily adherence by study day
daily = EC.groupby(["arm", "code", "day"])["acknowledged"].mean().groupby(["arm", "day"]).mean() * 100
fig, ax = plt.subplots(figsize=(6.5, 3.4))
for arm, color in [("context-aware", "#6847D9"), ("fixed-time", "#E07A3F")]:
    s = daily.loc[arm]
    s = s[(s.index >= 1) & (s.index <= STUDY_DAYS)]
    ax.plot(s.index, s.values, marker="o", ms=4, color=color, label=ARM_LABEL[arm])
ax.set_xlabel("Study day")
ax.set_ylabel("Adherence (%)")
ax.set_xticks(range(1, STUDY_DAYS + 1))
ax.legend(frameon=False)
ax.spines[["top", "right"]].set_visible(False)
add_figure(fig, "Mean daily adherence by study day and group (completers)")

fig, ax = plt.subplots(figsize=(4.8, 3.4))
ax.boxplot([ax_x, ax_y], labels=[ARM_LABEL[a] for a in ARMS], widths=0.5)
ax.set_ylabel("Adherence rate (%)")
ax.spines[["top", "right"]].set_visible(False)
add_figure(fig, "Distribution of participant adherence rates by group (completers)")

# ---------------------------------------------------------------------------
# D. Context and algorithm comparison (RQ1, RQ2)
# ---------------------------------------------------------------------------
md.append("\n## D. Detected Context and Algorithm Comparison (RQ1, RQ2)")
if len(S):
    S2 = S[S["code"].isin(C["code"])]
    ctx = pd.crosstab(S2["home"].map({True: "Home", False: "Away"}), S2["activity"].str.capitalize(), normalize="all").mul(100).round(1)
    ctx.index.name = "Location"
    add_table("Detected context in sensor logs, context-aware completers (% of samples)", ctx.reset_index(),
              f"{len(S2):,} five-minute samples. Activity is detected as stationary or walking only (trained activity model).")

if len(D):
    D2 = D[D["code"].isin(C["code"])]
    dec = D2["decision"].value_counts().reindex(["deliver", "delay", "fallback"], fill_value=0)
    evs_c = EC[(EC["arm"] == "context-aware") & (EC["group"] == "C")]
    # a fallback "had a check" if the same participant's decision log has a deliver/delay entry for that dose
    checked = set(zip(D2.loc[D2["decision"] != "fallback", "code"], D2.loc[D2["decision"] != "fallback", "scheduledFor"]))
    fb = evs_c[evs_c["deliveryType"] == "fallback"]
    fb_unchecked = int(sum((c, t) not in checked for c, t in zip(fb["code"], fb["scheduledFor"])))
    dec_df = pd.DataFrame({"Decision": ["Deliver now (favorable)", "Delay and re-check in 5 min", "Fallback at 30 min"],
                           "Context checks": dec.values})
    add_table("Decisions of the context engine for Group C reminders", dec_df,
              f"Of {len(fb)} fallbacks, {fb_unchecked} had no context check at all in the 30-minute window "
              "(the app was not running, so the engine could not evaluate context).")

    both = D2.dropna(subset=["classifierFavorable", "ruleFavorable"]).copy()
    both["classifierFavorable"] = both["classifierFavorable"].astype(bool)
    both["ruleFavorable"] = both["ruleFavorable"].astype(bool)
    cm = pd.crosstab(both["classifierFavorable"].map({True: "RF favorable (≥ 0.70)", False: "RF unfavorable"}),
                     both["ruleFavorable"].map({True: "Rule favorable", False: "Rule unfavorable"}))
    cm.index.name = "Random Forest"
    agree = (both["classifierFavorable"] == both["ruleFavorable"]).mean() * 100
    kappa_po = agree / 100
    pa = both["classifierFavorable"].mean() * both["ruleFavorable"].mean() + (1 - both["classifierFavorable"].mean()) * (1 - both["ruleFavorable"].mean())
    kappa = (kappa_po - pa) / (1 - pa) if pa < 1 else 1.0
    add_table("Agreement between the Random Forest and the rule-based expert system (same context checks)", cm.reset_index(),
              f"{len(both)} checks; agreement {agree:.1f}%, Cohen's κ = {kappa:.2f}. A reminder is delivered when either says favorable.")

    fig, ax = plt.subplots(figsize=(6.5, 3.2))
    bins = np.linspace(0, 1, 21)
    ax.hist(both.loc[both["ruleFavorable"], "classifierProbability"], bins=bins, alpha=0.75, color="#1E7650", label="Rule favorable")
    ax.hist(both.loc[~both["ruleFavorable"], "classifierProbability"], bins=bins, alpha=0.75, color="#C0344E", label="Rule unfavorable")
    ax.axvline(0.7, color="black", ls="--", lw=1)
    ax.text(0.71, ax.get_ylim()[1] * 0.9, "threshold 0.70", fontsize=8)
    ax.set_xlabel("Random Forest probability (favorable moment)")
    ax.set_ylabel("Context checks")
    ax.legend(frameon=False)
    ax.spines[["top", "right"]].set_visible(False)
    add_figure(fig, "Random Forest probabilities at each context check, by rule-based outcome")

# real-use prediction of a timely response, same delivered reminders
ce = EC[(EC["arm"] == "context-aware") & EC["ctx"].notna()].copy()
if len(ce):
    ce["rf"] = ce["ctx"].apply(lambda c: c["classifierProbability"] >= 0.7)
    ce["rf"] = ce["rf"].astype(bool)
    ce["rule"] = ce["ctx"].apply(lambda c: bool(c["ruleFavorable"])).astype(bool)
    ce["timely"] = ce["responseMin"] <= TIMELY_MIN

    def scores(pred):
        tp = (pred & ce["timely"]).sum(); fp = (pred & ~ce["timely"]).sum(); fn = (~pred & ce["timely"]).sum(); tn = (~pred & ~ce["timely"]).sum()
        prec = tp / (tp + fp) if tp + fp else 0; rec = tp / (tp + fn) if tp + fn else 0
        return {"Accuracy": round((tp + tn) / len(ce), 3), "Precision": round(prec, 3), "Recall": round(rec, 3),
                "F1": round(2 * prec * rec / (prec + rec), 3) if prec + rec else 0}

    rf_ok = ce["rf"] == ce["timely"]
    rule_ok = ce["rule"] == ce["timely"]
    b = int((rf_ok & ~rule_ok).sum()); c = int((~rf_ok & rule_ok).sum())
    mcn = stats.binomtest(min(b, c), b + c, 0.5).pvalue if b + c else 1.0
    offline = json.load(open(os.path.join(here, "..", "models", "adherence_model_metrics.json")))
    rq2 = pd.DataFrame([
        {"Algorithm": "Random Forest (threshold 0.70)", "Setting": "Real use: predicts a confirmation within 10 min", **scores(ce["rf"])},
        {"Algorithm": "Rule-based expert system", "Setting": "Real use: predicts a confirmation within 10 min", **scores(ce["rule"])},
        {"Algorithm": "Random Forest", "Setting": "Offline held-out test set", "Accuracy": round(offline["random_forest"]["accuracy"], 3),
         "Precision": round(offline["random_forest"]["precision"], 3), "Recall": round(offline["random_forest"]["recall"], 3), "F1": round(offline["random_forest"]["f1"], 3)},
        {"Algorithm": "Rule-based expert system", "Setting": "Offline held-out test set", "Accuracy": round(offline["rule_based"]["accuracy"], 3),
         "Precision": round(offline["rule_based"]["precision"], 3), "Recall": round(offline["rule_based"]["recall"], 3), "F1": round(offline["rule_based"]["f1"], 3)},
    ])
    add_table("Prediction accuracy of the two algorithms (RQ2)", rq2,
              f"Real use: {len(ce)} delivered reminders with context recorded (context-aware completers), both algorithms scored on the same reminders. "
              f"McNemar exact test on paired correctness: b = {b}, c = {c}, p = {fmt_p(mcn)}. "
              f"Offline AUC-ROC (Random Forest) = {offline['random_forest']['auc_roc']:.3f}.")

    per = ce.groupby("code").apply(lambda g: pd.Series({
        "rf": g.loc[g["rf"], "timely"].mean() if g["rf"].any() else np.nan,
        "rule": g.loc[g["rule"], "timely"].mean() if g["rule"].any() else np.nan,
    })).dropna()
    if len(per) >= 3:
        diff = per["rf"] - per["rule"]
        normal = stats.shapiro(diff).pvalue > ALPHA if len(diff) >= 3 and diff.std() > 0 else False
        if normal:
            t = stats.ttest_rel(per["rf"], per["rule"]); test, stat, p = "Paired-samples t-test", f"t({len(per) - 1}) = {t.statistic:.2f}", t.pvalue
        else:
            w = stats.wilcoxon(per["rf"], per["rule"]); test, stat, p = "Wilcoxon signed-rank (normality violated)", f"W = {w.statistic:.0f}", w.pvalue
        resp = pd.DataFrame([{"Measure": "Timely response rate when the algorithm judged the moment favorable",
                              "Random Forest, mean (%)": round(per["rf"].mean() * 100, 1), "Rule-based, mean (%)": round(per["rule"].mean() * 100, 1),
                              "Participants": len(per), "Test": test, "Statistic": stat, "p": fmt_p(p)}])
        add_table("Notification response rates by algorithm, paired by participant (RQ2)", resp,
                  "Computational efficiency (inference latency) is not recorded in the database; it must be measured on the test devices.")

# ---------------------------------------------------------------------------
md.append("\n## E. Summary of Findings\n")
a_res = results[0]
md.append(f"- Completers: {n1} context-aware, {n2} time-based control (target {TARGET_PER_GROUP} each).")
d_val = a_res["Cohen's d"]
md.append(f"- Adherence: {ax_x.mean():.1f}% vs {ax_y.mean():.1f}% ({a_res['Test']}, {a_res['Statistic']}, p {a_res['p']}, d = {d_val}).")
md.append(f"- Response time: {rt_x.mean():.1f} vs {rt_y.mean():.1f} min ({r2['Test']}, {r2['Statistic']}, p {r2['p']}).")

open(os.path.join(out_dir, "report.md"), "w").write("\n".join(md) + "\n")
print(f"Wrote {out_dir}/report.md with {table_no[0]} tables and {figure_no[0]} figures")
