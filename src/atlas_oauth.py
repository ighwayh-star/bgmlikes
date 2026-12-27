"""Bangumi identity for atlas only. Never use public imports as proof of ownership."""
import hashlib
import secrets
import sqlite3
import time
from contextlib import closing

import httpx
from fastapi import HTTPException
from fastapi.responses import RedirectResponse

from . import auth, config

FLOW = "atlas_oauth"


def register_bangumi(app, path, session, issue, cookie):
    with closing(sqlite3.connect(path)) as db:
        db.executescript("""
            CREATE TABLE IF NOT EXISTS atlas_bangumi(
                bgm_id INTEGER PRIMARY KEY, account INTEGER NOT NULL UNIQUE REFERENCES accounts(id),
                username TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS atlas_oauth(
                proof TEXT PRIMARY KEY, account INTEGER, destination TEXT NOT NULL, expires INTEGER NOT NULL);
        """)

    def proof(request, state, nonce):
        return hashlib.sha256(f"{state}:{nonce}:{request.cookies.get(cookie,'')}".encode()).hexdigest()

    def start(request, response, body):
        if not config.oauth_configured():
            raise HTTPException(503, "本站尚未配置 Bangumi 授权，请使用巡礼账号登录")
        user = session(request)
        account = user.id if user else None
        if body.get("account") != account or body.get("mode") != ("bind" if user else "login"):
            raise HTTPException(409, "登录状态已变化，请刷新后重试")
        dest = "/atlas/japan" if body.get("path") == "/atlas/japan" else "/atlas"
        state = "atlas-" + secrets.token_urlsafe(24)
        nonce = secrets.token_urlsafe(32)
        now = int(time.time())
        with closing(sqlite3.connect(path)) as db, db:
            db.execute("DELETE FROM atlas_oauth WHERE expires<=?", (now,))
            if user and db.execute("SELECT 1 FROM atlas_bangumi WHERE account=?", (account,)).fetchone():
                raise HTTPException(409, "当前账号已绑定 Bangumi")
            db.execute("INSERT INTO atlas_oauth VALUES(?,?,?,?)",
                       (proof(request, state, nonce), account, dest, now+600))
        response.set_cookie(FLOW, nonce, max_age=600, httponly=True, samesite="lax",
                            secure=request.url.scheme == "https")
        return {"url": auth.authorize_url(state)}

    def callback(request, code, state):
        key = proof(request, state, request.cookies.get(FLOW, ""))
        with closing(sqlite3.connect(path)) as db, db:
            db.execute("BEGIN IMMEDIATE")
            flow = db.execute("SELECT account,destination FROM atlas_oauth WHERE proof=? AND expires>?",
                              (key, time.time())).fetchone()
            if not flow:
                raise HTTPException(400, "授权已失效或账号已切换，请返回地图重新授权")
            db.execute("DELETE FROM atlas_oauth WHERE proof=?", (key,))
        account, dest = flow

        def result(status):
            resp = RedirectResponse(dest+"?bangumi="+status, status_code=303,
                                    headers={"Cache-Control":"no-store", "Referrer-Policy":"no-referrer"})
            resp.delete_cookie(FLOW)
            return resp

        if not code:
            return result("cancel")
        try:
            tok = auth.exchange_code(code)
            if not tok.access_token or not 0 < tok.user_id < 2**63:
                return result("failed")
            name = auth.fetch_me(tok.access_token).strip()
            if not name or name == "None":
                return result("failed")
        except (auth.OAuthError, httpx.HTTPError, ValueError, TypeError, AttributeError):
            return result("failed")

        with closing(sqlite3.connect(path)) as db, db:
            db.execute("BEGIN IMMEDIATE")
            current = session(request)
            if (current.id if current else None) != account:
                return result("changed")
            link = db.execute("SELECT account FROM atlas_bangumi WHERE bgm_id=?", (tok.user_id,)).fetchone()
            if account:
                if link or db.execute("SELECT 1 FROM atlas_bangumi WHERE account=?", (account,)).fetchone():
                    return result("taken")
                status = "bound"
            elif link:
                account = link[0]
                db.execute("UPDATE atlas_bangumi SET username=? WHERE account=?", (name, account))
                status = "login"
            else:
                # Never attach by matching names, even for pre-migration accounts.
                if db.execute("SELECT 1 FROM accounts WHERE username=?", (name,)).fetchone():
                    return result("name")
                account = db.execute("""INSERT INTO accounts(username,password,recovery,created)
                                        VALUES(?,'','',?)""", (name, int(time.time()))).lastrowid
                db.execute("UPDATE accounts SET owner=? WHERE id=?", (-account, account))
                status = "created"
            if not link:
                db.execute("INSERT INTO atlas_bangumi VALUES(?,?,?)", (tok.user_id, account, name))
            resp = result(status)
            issue(db, request, resp, account)
            return resp

    app.state.atlas_callback = callback
    return start
