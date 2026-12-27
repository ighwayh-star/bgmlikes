"""First-party atlas accounts. Public Bangumi identifiers never authenticate users."""
import hashlib
import re
import secrets
import sqlite3
import threading
import time
from contextlib import closing
from types import SimpleNamespace

from argon2 import PasswordHasher
from argon2.exceptions import VerificationError
from fastapi import HTTPException, Request, Response

from .atlas_oauth import register_bangumi

COOKIE = "atlas_session"
TTL = 30 * 86400
hasher = PasswordHasher(memory_cost=32768, time_cost=3, parallelism=1)
slots = threading.BoundedSemaphore(3)


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def register_accounts(app, path, legacy_session):
    with closing(sqlite3.connect(path)) as db:
        db.executescript("""
            CREATE TABLE IF NOT EXISTS accounts(
                id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE COLLATE NOCASE,
                owner INTEGER UNIQUE, password TEXT NOT NULL, recovery TEXT NOT NULL, created INTEGER);
            CREATE TABLE IF NOT EXISTS atlas_sessions(
                token TEXT PRIMARY KEY, account INTEGER NOT NULL, expires INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS auth_limits(
                bucket TEXT PRIMARY KEY, start INTEGER, attempts INTEGER);
        """)

    def session(request):
        token = request.cookies.get(COOKIE)
        if not token:
            return None
        with closing(sqlite3.connect(path)) as db:
            row = db.execute("""SELECT owner,username,id FROM atlas_sessions
                JOIN accounts ON account=id WHERE token=? AND expires>?""",
                (digest(token), time.time())).fetchone()
        return SimpleNamespace(user_id=row[0], username=row[1], id=row[2]) if row else None

    def legacy(request):
        user = legacy_session(request)
        if not user or user.user_id <= 0:
            return None
        with closing(sqlite3.connect(path)) as db:
            if db.execute("SELECT 1 FROM accounts WHERE owner=?", (user.user_id,)).fetchone():
                return None
            if db.execute("SELECT uid FROM journals WHERE uid=? UNION SELECT uid FROM subscriptions WHERE uid=?",
                          (user.user_id, user.user_id)).fetchone():
                return user
        return None

    def issue(db, request, response, aid):
        now = int(time.time())
        token = secrets.token_urlsafe(32)
        db.execute("DELETE FROM atlas_sessions WHERE expires<=? OR token=?",
                   (now,digest(request.cookies.get(COOKIE,""))))
        db.execute("INSERT INTO atlas_sessions VALUES(?,?,?)", (digest(token),aid,now+TTL))
        response.set_cookie(COOKIE, token, max_age=TTL, httponly=True, samesite="lax",
                            secure=request.url.scheme=="https")

    start_bangumi = register_bangumi(app, path, session, issue, COOKIE)

    @app.post("/v1/pilgrimage/account/{action}")
    def account(action: str, request: Request, response: Response, body: dict):
        response.headers["Cache-Control"] = "no-store"
        if request.headers.get("x-atlas") != "1" or request.headers.get("sec-fetch-site","same-origin") != "same-origin":
            raise HTTPException(403)
        if action == "bangumi":
            return start_bangumi(request, response, body)
        if action == "logout":
            with closing(sqlite3.connect(path)) as db, db:
                db.execute("DELETE FROM atlas_sessions WHERE token=?", (digest(request.cookies.get(COOKIE,"")),))
            response.delete_cookie(COOKIE)
            return {"ok": True}
        if action not in ("register", "login", "recover"):
            raise HTTPException(404)
        name, password = body.get("username"), body.get("password")
        if not isinstance(name,str) or not re.fullmatch(r"[\w-]{3,32}", name):
            raise HTTPException(400, "用户名需为 3–32 位字母、汉字、数字、下划线或短横线")
        if not isinstance(password,str) or not 6 <= len(password) <= 128:
            raise HTTPException(400, "密码长度需为 6–128 个字符")
        now = int(time.time())
        with closing(sqlite3.connect(path)) as db, db:
            db.execute("DELETE FROM auth_limits WHERE start<?", (now-600,))
            for bucket, limit in [(digest(request.client.host), 40), ("user:"+name.lower(), 12)]:
                db.execute("""INSERT INTO auth_limits VALUES(?,?,1)
                    ON CONFLICT(bucket) DO UPDATE SET attempts=attempts+1""", (bucket, now))
                if db.execute("SELECT attempts FROM auth_limits WHERE bucket=?", (bucket,)).fetchone()[0] > limit:
                    raise HTTPException(429,"尝试次数过多，请稍后再试")
            row = db.execute("SELECT id,password,recovery FROM accounts WHERE username=?", (name,)).fetchone()
        invalid = HTTPException(401,"用户名、密码或恢复码不正确")
        code = None
        if not slots.acquire(timeout=2):
            raise HTTPException(503,"请稍后重试")
        try:
            if action == "login":
                if not row or not row[1]:
                    hasher.hash(password)
                    raise invalid
                try:
                    hasher.verify(row[1], password)
                except VerificationError:
                    raise invalid
            else:
                if action == "recover":
                    if not row or not secrets.compare_digest(row[2], digest(str(body.get("code","")))):
                        raise invalid
                encoded = hasher.hash(password)
                code = secrets.token_urlsafe(24)
        finally:
            slots.release()
        with closing(sqlite3.connect(path)) as db, db:
            db.execute("BEGIN IMMEDIATE")
            if action == "register":
                old = legacy(request) if body.get("claim") else None
                if body.get("claim") and (not old or old.user_id != body["claim"]):
                    raise HTTPException(409,"旧档案已接续或登录已过期，请刷新页面")
                try:
                    aid = db.execute("""INSERT INTO accounts(username,password,recovery,created)
                        VALUES(?,?,?,?)""", (name,encoded,digest(code),now)).lastrowid
                    # Positive owners are reserved for verified pre-migration records.
                    db.execute("UPDATE accounts SET owner=? WHERE id=?", (old.user_id if old else -aid, aid))
                except sqlite3.IntegrityError:
                    raise HTTPException(409,"用户名已被使用或档案已接续")
            else:
                aid = row[0]
                if action == "recover":
                    if not db.execute("UPDATE accounts SET password=?, recovery=? WHERE id=? AND recovery=?",
                                      (encoded,digest(code),aid,row[2])).rowcount:
                        raise invalid
                    db.execute("DELETE FROM atlas_sessions WHERE account=?", (aid,))
                elif not db.execute("SELECT 1 FROM accounts WHERE id=? AND password=?", (aid,row[1])).fetchone():
                    raise invalid
            issue(db, request, response, aid)
        return {"id":aid,"recovery":code}

    return session, legacy
