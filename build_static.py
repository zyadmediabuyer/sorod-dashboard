"""Pull Snapchat campaign stats and write data.enc.json (AES-GCM, key = PBKDF2(password)).

Runs in GitHub Actions every 30 minutes. Needs these environment variables (GitHub Secrets):
  SNAP_CLIENT_ID, SNAP_CLIENT_SECRET, SNAP_REFRESH_TOKEN, SNAP_AD_ACCOUNT_ID, DASH_PASSWORD
Optional: USD_TO_SAR (default 3.75), DAYS (default 90).
Only encrypted data is written to the repo; tokens never leave the Actions secrets.
"""
import base64
import datetime as dt
import json
import os
import sys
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


def pull():
    aid = env("SNAP_AD_ACCOUNT_ID")
    days = int(env("DAYS", "90"))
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


if __name__ == "__main__":
    payload = pull()
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data.enc.json")
    with open(out, "w", encoding="utf-8") as f:
        json.dump(encrypt(payload, env("DASH_PASSWORD")), f)
    print(f"wrote {len(payload['rows'])} rows, {len(payload['campaigns'])} campaigns")
