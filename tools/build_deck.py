#!/usr/bin/env python3
"""Build the encrypted data file for The AI Job Deck.

Reads the job tracker workbook, keeps only the fields the dashboard needs
(no phone, email, contact or current-salary fields), and writes an
AES-256-GCM encrypted JSON file. Only ciphertext is ever committed.

Usage:
    python3 build_deck.py <tracker.xlsx> <passphrase-file> <out.enc.json>
"""
import base64
import datetime as dt
import json
import os
import re
import sys

import openpyxl
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC

ITERATIONS = 600_000
SKIP_SHEETS = {"My Standard Answers", "Responses"}

# Header name -> output key. Anything not listed here is dropped.
KEEP = {
    "Company": "company",
    "Role": "role",
    "Location": "location",
    "Work mode": "mode",
    "Experience required": "exp",
    "Fit for me": "fit",
    "Key skills they ask for": "skills",
    "Salary they offer": "salary",
    "Applied via": "via",
    "Posting link": "link",
    "Date applied": "date",
    "Follow up on": "followup",
    "Status": "status",
    "Notes": "notes",
}
RESP_KEEP = {
    "Date received": "date",
    "Company": "company",
    "Role": "role",
    "Source": "source",
    "Type": "type",
    "Summary": "summary",
    "Action needed": "action",
    "Deadline": "deadline",
}

EMAIL_RE = re.compile(r"[\w.+-]+@[\w-]+\.[\w.]+")
PHONE_RE = re.compile(r"\+?\d[\d\s-]{8,}\d")


def scrub(v):
    if isinstance(v, (dt.datetime, dt.date)):
        return v.strftime("%Y-%m-%d")
    if v is None:
        return None
    if isinstance(v, (int, float)):
        return v
    s = str(v).strip()
    s = EMAIL_RE.sub("[email]", s)
    s = PHONE_RE.sub("[phone]", s)
    return s or None


def header_row(ws):
    for i, row in enumerate(ws.iter_rows(min_row=1, max_row=12, values_only=True), 1):
        vals = [str(c).strip() if c is not None else "" for c in row]
        if "Company" in vals:
            return i, vals
    return None, None


def sheet_default_date(ws):
    """Sheets titled like 'Applications – 11 Dec 2026' give a fallback date."""
    title = str(ws.cell(1, 1).value or "") + " " + ws.title
    m = re.search(r"(\d{1,2})\s+([A-Z][a-z]{2})\w*\s*(\d{4})?", title)
    if not m:
        return None
    year = m.group(3) or "2026"
    try:
        return dt.datetime.strptime(f"{m.group(1)} {m.group(2)} {year}", "%d %b %Y").strftime("%Y-%m-%d")
    except ValueError:
        return None


def read(path):
    wb = openpyxl.load_workbook(path, data_only=True, read_only=True)
    apps, responses = [], []
    for ws in wb.worksheets:
        if ws.title in SKIP_SHEETS and ws.title != "Responses":
            continue
        hr, header = header_row(ws)
        if not hr:
            continue
        if ws.title == "Responses":
            idx = {k: header.index(h) for h, k in RESP_KEEP.items() if h in header}
            for row in ws.iter_rows(min_row=hr + 1, values_only=True):
                if not row or not row[idx.get("company", 2)]:
                    continue
                responses.append({k: scrub(row[i]) for k, i in idx.items()})
            continue
        idx = {k: header.index(h) for h, k in KEEP.items() if h in header}
        fallback = sheet_default_date(ws)
        for row in ws.iter_rows(min_row=hr + 1, values_only=True):
            if not row or "company" not in idx or not row[idx["company"]]:
                continue
            rec = {k: scrub(row[i]) for k, i in idx.items()}
            rec["batch"] = ws.title
            if not rec.get("date") and fallback and (rec.get("status") or "").lower() not in ("skipped", "to apply"):
                rec["date"] = fallback
                rec["dateEstimated"] = True
            if rec.get("link") and not str(rec["link"]).startswith("http"):
                rec["link"] = None
            apps.append(rec)
    return apps, responses


def encrypt(obj, passphrase):
    salt = os.urandom(16)
    iv = os.urandom(12)
    kdf = PBKDF2HMAC(algorithm=hashes.SHA256(), length=32, salt=salt, iterations=ITERATIONS)
    key = kdf.derive(passphrase.encode("utf-8"))
    ct = AESGCM(key).encrypt(iv, json.dumps(obj, ensure_ascii=False).encode("utf-8"), None)
    b64 = lambda b: base64.b64encode(b).decode()
    return {"v": 1, "kdf": "PBKDF2-SHA256", "iter": ITERATIONS, "salt": b64(salt), "iv": b64(iv), "ct": b64(ct)}


def main():
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    xlsx, keyfile, out = sys.argv[1:]
    passphrase = open(keyfile, encoding="utf-8").read().strip()
    apps, responses = read(xlsx)
    payload = {
        "generated": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "apps": apps,
        "responses": responses,
    }
    enc = encrypt(payload, passphrase)
    enc["updated"] = payload["generated"]
    with open(out, "w", encoding="utf-8") as f:
        json.dump(enc, f)
    print(f"apps={len(apps)} responses={len(responses)} -> {out}")


if __name__ == "__main__":
    main()
