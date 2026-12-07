"""Pull Snapchat campaign stats and write data.enc.json (AES-GCM, key = PBKDF2(password)).

Runs in GitHub Actions: with LOOP_MINUTES=5 one job refreshes every 5 minutes for ~6 hours and force-pushes
the file to the `data` branch (DATA_BRANCH). Needs these environment variables (GitHub Secrets):
  SNAP_CLIENT_ID, SNAP_CLIENT_SECRET, SNAP_REFRESH_TOKEN, SNAP_AD_ACCOUNT_ID, DASH_PASSWORD
Optional: USD_TO_SAR (default 3.75), DAYS (default 90).
Only encrypted data is written to the repo; tokens never leave the Actions secrets.
"""
import base64
import datetime as dt
import json
import os
import subprocess
import sys
import time
from zoneinfo import ZoneInfo

import httpx
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC

API = "https://adsapi.snapchat.com/v1"
ITER = 250_000


def env(k, default=None):
    v = os.environ.get(k, default)
    if v is None:
        sys.exit(f"missing env {k}")
    return v.strip() if isinstance(v, str) else v


def token():
    r = httpx.post("https://accounts.snapchat.com/login/oauth2/access_token", data={
        "grant_type": "refresh_token", "refresh_token": env("SNAP_REFRESH_TOKEN"),
        "client_id": env("SNAP_CLIENT_ID"), "client_secret": env("SNAP_CLIENT_SECRET")}, timeout=60)
    r.raise_for_status()
    d = r.json()
    if d.get("refresh_token") and d["refresh_token"] != env("SNAP_REFRESH_TOKEN"):
        print("::warning::Snap returned a new refresh token; update the SNAP_REFRESH_TOKEN secret if syncs start failing")
    return d["access_token"]


def get(c, path, params=None):
    r = c.get(API + path, params=params)
    if r.status_code >= 400:
        sys.exit(f"Snap {r.status_code}: {r.text[:300]}")
    return r.json()


def pull(days=None):
    aid = env("SNAP_AD_ACCOUNT_ID")
    days = days or int(env("DAYS", "90"))
    with httpx.Client(timeout=90, headers={"Authorization": f"Bearer {token()}"}) as c:
        acc = get(c, f"/adaccounts/{aid}")["adaccounts"][0]["adaccount"]
        tz = ZoneInfo(acc.get("timezone") or "America/Los_Angeles")
        camps = {x["campaign"]["id"]: {"name": x["campaign"].get("name"), "status": x["campaign"].get("status")}
                 for x in get(c, f"/adaccounts/{aid}/campaigns").get("campaigns", [])}
        today = dt.datetime.now(tz).date()
        a = today - dt.timedelta(days=days - 1)
        rows = []
        while a <= today:
            b = min(today, a + dt.timedelta(days=27))
            d = get(c, f"/adaccounts/{aid}/stats", {
                "granularity": "DAY", "breakdown": "campaign", "omit_empty": "true",
                "fields": "spend,impressions,swipes,conversion_purchases,conversion_purchases_value,conversion_add_cart,conversion_start_checkout",
                "start_time": dt.datetime(a.year, a.month, a.day, tzinfo=tz).isoformat(),
                "end_time": dt.datetime.combine(b + dt.timedelta(days=1), dt.time(), tzinfo=tz).isoformat(),
                "swipe_up_attribution_window": "28_DAY", "view_attribution_window": "1_DAY"})
            for ts in d.get("timeseries_stats", []):
                for cs in ts["timeseries_stat"].get("breakdown_stats", {}).get("campaign", []):
                    for day in cs.get("timeseries", []):
                        s = day.get("stats", {})
                        if not any(s.get(k) for k in ("spend", "impressions", "conversion_purchases")):
                            continue
                        rows.append([day["start_time"][:10], cs["id"], round(s.get("spend", 0) / 1e6, 4), s.get("impressions", 0),
                                     s.get("swipes", 0), s.get("conversion_add_cart", 0), s.get("conversion_start_checkout", 0),
                                     s.get("conversion_purchases", 0), round(s.get("conversion_purchases_value", 0) / 1e6, 4)])
            a = b + dt.timedelta(days=1)
    return {"currency": acc.get("currency", "USD"), "timezone": acc.get("timezone"), "usd_to_sar": float(env("USD_TO_SAR", "3.75")),
            "generated_at": dt.datetime.now(ZoneInfo("Asia/Riyadh")).isoformat(timespec="minutes"),
            "campaigns": camps, "cols": ["date", "cid", "spend", "imp", "clicks", "atc", "chk", "purch", "value"], "rows": rows}


def encrypt(obj, password):
    salt, iv = os.urandom(16), os.urandom(12)
    key = PBKDF2HMAC(algorithm=hashes.SHA256(), length=32, salt=salt, iterations=ITER).derive(password.encode())
    ct = AESGCM(key).encrypt(iv, json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode(), None)
    b64 = lambda x: base64.b64encode(x).decode()
    return {"v": 1, "iter": ITER, "salt": b64(salt), "iv": b64(iv), "data": b64(ct)}


META_API = "https://graph.facebook.com/" + os.environ.get("META_API_VERSION", "v23.0").strip()
# first match wins, so a purchase is never counted twice (omni_* already includes the pixel + CAPI events)
META_PURCH = ("omni_purchase", "purchase", "offsite_conversion.fb_pixel_purchase")
META_ATC = ("omni_add_to_cart", "add_to_cart", "offsite_conversion.fb_pixel_add_to_cart")
META_CHK = ("omni_initiated_checkout", "initiate_checkout", "offsite_conversion.fb_pixel_initiate_checkout")


def meta_get(c, url, params=None):
    r = c.get(url, params=params)
    if r.status_code >= 400:
        raise RuntimeError(f"Meta {r.status_code}: {r.text[:300]}")
    return r.json()


def meta_paged(c, path, params):
    d = meta_get(c, META_API + path, params)
    out = list(d.get("data", []))
    while d.get("paging", {}).get("next"):
        d = meta_get(c, d["paging"]["next"])
        out += d.get("data", [])
    return out


def pick(actions, keys):
    m = {a.get("action_type"): float(a.get("value") or 0) for a in actions or []}
    for k in keys:
        if k in m:
            return m[k]
    return 0.0


def pull_meta(days=None):
    """Meta daily stats per campaign. Returns None when META_TOKEN is not set (page then shows Meta as pending)."""
    tok = os.environ.get("META_TOKEN", "").strip()
    if not tok:
        return None
    aid = env("META_AD_ACCOUNT_ID", "act_9553011628052246")
    if not aid.startswith("act_"):
        aid = "act_" + aid
    days = days or int(env("DAYS", "90"))
    with httpx.Client(timeout=120, headers={"Authorization": f"Bearer {tok}"}) as c:
        acc = meta_get(c, f"{META_API}/{aid}", {"fields": "currency,timezone_name,name"})
        tz = ZoneInfo(acc.get("timezone_name") or "Asia/Riyadh")
        camps = {x["id"]: {"name": x.get("name"), "status": x.get("effective_status")}
                 for x in meta_paged(c, f"/{aid}/campaigns", {"fields": "name,effective_status", "limit": 500})}
        today = dt.datetime.now(tz).date()
        a = today - dt.timedelta(days=days - 1)
        rows = []
        while a <= today:
            b = min(today, a + dt.timedelta(days=29))
            for x in meta_paged(c, f"/{aid}/insights", {
                    "level": "campaign", "time_increment": 1, "limit": 500,
                    "time_range": json.dumps({"since": a.isoformat(), "until": b.isoformat()}),
                    "fields": "campaign_id,campaign_name,spend,impressions,inline_link_clicks,actions,action_values"}):
                spend, imp = float(x.get("spend") or 0), int(x.get("impressions") or 0)
                purch = pick(x.get("actions"), META_PURCH)
                if not (spend or imp or purch):
                    continue
                camps.setdefault(x["campaign_id"], {"name": x.get("campaign_name"), "status": ""})
                rows.append([x["date_start"], x["campaign_id"], round(spend, 4), imp, int(x.get("inline_link_clicks") or 0),
                             int(pick(x.get("actions"), META_ATC)), int(pick(x.get("actions"), META_CHK)),
                             int(purch), round(pick(x.get("action_values"), META_PURCH), 4)])
            a = b + dt.timedelta(days=1)
    return {"currency": acc.get("currency", "SAR"), "timezone": acc.get("timezone_name"), "account": acc.get("name"),
            "campaigns": camps, "rows": rows}


def merge(old, new, days):
    """Replace the last `days` days of `old` with `new` (a short pull), keep the older rows."""
    if not old:
        return new
    cut = min((r[0] for r in new["rows"]), default=None)
    if cut is None:  # nothing spent lately: keep old rows, take the fresh campaign list
        cut = (dt.date.fromisoformat(max(r[0] for r in old["rows"])) - dt.timedelta(days=days - 1)).isoformat() if old["rows"] else "9999"
    out = dict(new)
    out["campaigns"] = {**old.get("campaigns", {}), **new.get("campaigns", {})}
    out["rows"] = [r for r in old["rows"] if r[0] < cut] + new["rows"]
    return out


def build(prev, full):
    """One refresh. full = the whole window (90 days); otherwise only the last RECENT_DAYS days, merged into prev."""
    recent = None if full else int(env("RECENT_DAYS", "3"))
    payload = pull(recent)
    if prev and not full:
        payload = merge(prev, payload, recent)
        payload["generated_at"] = dt.datetime.now(ZoneInfo("Asia/Riyadh")).isoformat(timespec="minutes")
    try:
        meta = pull_meta(recent)
        if meta and prev and prev.get("meta") and not full:
            meta = merge(prev["meta"], meta, recent)
    except Exception as e:  # a Meta failure must not stop the Snap update: keep the last good Meta data
        print(f"::warning::Meta pull failed: {e}")
        meta = (prev or {}).get("meta")
    if meta:
        payload["meta"] = meta
    return payload


def git(*args):
    r = subprocess.run(["git", *args], capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(f"git {args[0]}: {r.stderr.strip()[:300]}")
    return r.stdout.strip()


def publish_branch(path, branch):
    """Force-push data.enc.json as the only file of a one-commit branch. Pages builds from main, so this
    costs no Pages build (Pages allows ~10 builds an hour) and the branch history stays one commit."""
    blob = git("hash-object", "-w", path)
    tree = subprocess.run(["git", "mktree"], input=f"100644 blob {blob}\tdata.enc.json\n", capture_output=True, text=True).stdout.strip()
    commit = git("-c", "user.name=dashboard-bot", "-c", "user.email=dashboard-bot@users.noreply.github.com",
                 "commit-tree", tree, "-m", "data update")
    git("push", "-q", "-f", "origin", f"{commit}:refs/heads/{branch}")


if __name__ == "__main__":
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data.enc.json")
    every = int(os.environ.get("LOOP_MINUTES", "0") or 0)       # 0 = run once (old behaviour)
    run_for = int(os.environ.get("RUN_FOR_MINUTES", "345") or 345)
    full_every = int(os.environ.get("FULL_EVERY", "6") or 6)     # every Nth refresh pulls the whole window again
    branch = os.environ.get("DATA_BRANCH", "")
    start, n, prev = time.time(), 0, None
    while True:
        t0 = time.time()
        try:
            prev = build(prev, full=(n % full_every == 0))
            with open(out, "w", encoding="utf-8") as f:
                json.dump(encrypt(prev, env("DASH_PASSWORD")), f)
            if branch:
                publish_branch(out, branch)
            m = prev.get("meta")
            print(f"[{prev['generated_at']}] snap {len(prev['rows'])} rows" + (f", meta {len(m['rows'])} rows" if m else "")
                  + (" (full)" if n % full_every == 0 else ""), flush=True)
        except SystemExit as e:
            if not every:
                raise
            print(f"::warning::refresh failed: {e}", flush=True)
        except Exception as e:
            if not every:
                raise
            print(f"::warning::refresh failed: {e}", flush=True)
        n += 1
        if not every or time.time() - start + every * 60 > run_for * 60:
            break
        time.sleep(max(5, every * 60 - (time.time() - t0)))
