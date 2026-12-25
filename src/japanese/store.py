"""Transactional learning state; each operation derives ownership server-side."""
from __future__ import annotations
from contextlib import contextmanager
from datetime import datetime, timezone, timedelta
import json
from pathlib import Path
import sqlite3
import time
import re
from zoneinfo import ZoneInfo
from fsrs import Card, Rating, Scheduler
from .content import UNITS, STARTER_WORDS, ANIME, READING, public_unit

UTC = timezone.utc

class LearningStore:
    def __init__(self, path):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self.connection() as c:
            c.execute("PRAGMA journal_mode=WAL")
            c.executescript("""
            CREATE TABLE IF NOT EXISTS schema_version(version INTEGER PRIMARY KEY);
            INSERT OR IGNORE INTO schema_version VALUES(1);
            CREATE TABLE IF NOT EXISTS settings(user_id INTEGER PRIMARY KEY, minutes INTEGER DEFAULT 30,
              timezone TEXT DEFAULT 'Asia/Shanghai', reminder_time TEXT DEFAULT '20:30', reminders INTEGER DEFAULT 0);
            CREATE TABLE IF NOT EXISTS plans(user_id INTEGER, day TEXT, data TEXT NOT NULL, PRIMARY KEY(user_id,day));
            CREATE TABLE IF NOT EXISTS completions(user_id INTEGER, day TEXT, task_id TEXT, seconds INTEGER,
              created_at REAL, PRIMARY KEY(user_id,day,task_id));
            CREATE TABLE IF NOT EXISTS mastered_units(user_id INTEGER, unit_id TEXT, PRIMARY KEY(user_id,unit_id));
            CREATE TABLE IF NOT EXISTS cards(id INTEGER PRIMARY KEY, user_id INTEGER, front TEXT, reading TEXT,
              meaning TEXT, example TEXT, source TEXT, state TEXT, due REAL, UNIQUE(user_id,front));
            CREATE TABLE IF NOT EXISTS review_logs(user_id INTEGER, request_id TEXT, card_id INTEGER, rating INTEGER,
              created_at REAL, result TEXT, PRIMARY KEY(user_id,request_id));
            CREATE TABLE IF NOT EXISTS materials(id INTEGER PRIMARY KEY, user_id INTEGER, title TEXT,
              text TEXT, created_at REAL);
            CREATE TABLE IF NOT EXISTS subscriptions(endpoint TEXT PRIMARY KEY, user_id INTEGER, device TEXT,
              data TEXT, active INTEGER, updated_at REAL);
            CREATE TABLE IF NOT EXISTS deliveries(user_id INTEGER, day TEXT, endpoint TEXT, status TEXT,
              attempts INTEGER DEFAULT 0, retry_at REAL DEFAULT 0, error TEXT, PRIMARY KEY(user_id,day,endpoint));
            CREATE INDEX IF NOT EXISTS cards_due ON cards(user_id,due);
            CREATE TABLE IF NOT EXISTS quiz_attempts(id INTEGER PRIMARY KEY AUTOINCREMENT,user_id INTEGER,
              request_id TEXT,unit_id TEXT,choice INTEGER,correct INTEGER,question TEXT,options TEXT,
              answer INTEGER,explanation TEXT,created_at REAL,UNIQUE(user_id,request_id));
            CREATE TABLE IF NOT EXISTS reading_progress(user_id INTEGER,material_id INTEGER,position INTEGER DEFAULT 0,
              updated_at REAL,finished INTEGER DEFAULT 0,PRIMARY KEY(user_id,material_id));
            """)
            c.execute('BEGIN IMMEDIATE')
            columns={r[1] for r in c.execute('PRAGMA table_info(materials)')}
            if 'kind' not in columns:
                c.execute("ALTER TABLE materials ADD COLUMN kind TEXT NOT NULL DEFAULT 'reading'")
            c.execute('INSERT OR IGNORE INTO schema_version VALUES(2)')
        self.scheduler = Scheduler(enable_fuzzing=False)

    @contextmanager
    def connection(self):
        c = sqlite3.connect(self.path, timeout=10)
        c.row_factory = sqlite3.Row
        c.execute("PRAGMA foreign_keys=ON")
        try:
            yield c
            c.commit()
        except Exception:
            c.rollback()
            raise
        finally:
            c.close()

    def settings(self, user):
        with self.connection() as c:
            c.execute("INSERT OR IGNORE INTO settings(user_id) VALUES(?)", (user,))
            return dict(c.execute("SELECT * FROM settings WHERE user_id=?", (user,)).fetchone())

    def save_settings(self, user, data):
        self.settings(user)
        with self.connection() as c:
            c.execute("UPDATE settings SET minutes=?,timezone=?,reminder_time=?,reminders=? WHERE user_id=?",
                      (data['minutes'], data['timezone'], data['reminder_time'], int(data['reminders']), user))
        return self.settings(user)

    def local_day(self, user, now=None):
        settings = self.settings(user)
        return (now or datetime.now(UTC)).astimezone(ZoneInfo(settings['timezone'])).date().isoformat()

    def seed_cards(self, user):
        with self.connection() as c:
            for front, reading, meaning, example in STARTER_WORDS:
                card = Card()
                c.execute("INSERT OR IGNORE INTO cards(user_id,front,reading,meaning,example,source,state,due) VALUES(?,?,?,?,?,?,?,?)",
                          (user, front, reading, meaning, example, "本站编写的入门复习卡", json.dumps(card.to_dict()), time.time()))

    def plan(self, user, now=None):
        settings = self.settings(user)
        day = (now or datetime.now(UTC)).astimezone(ZoneInfo(settings['timezone'])).date().isoformat()
        self.seed_cards(user)
        with self.connection() as c:
            c.execute("BEGIN IMMEDIATE")
            row = c.execute("SELECT data FROM plans WHERE user_id=? AND day=?", (user, day)).fetchone()
            if row:
                plan = json.loads(row[0])
            else:
                learned = {r[0] for r in c.execute("SELECT unit_id FROM mastered_units WHERE user_id=?", (user,))}
                unit = next((u for u in UNITS if u['id'] not in learned), UNITS[-1])
                if all(u['id'] in learned for u in UNITS):
                    unit = dict(unit, title="阶段复习：回顾教材与原版练习",
                                steps=[f"本站已整理的{len(UNITS)}个任务均已完成。", "选择最困难的表达回顾，或安排更有挑战性的日语阅读。", "重复复习不计作新课程。"])
                total = settings['minutes']
                review_minutes = max(3, round(total * 8 / 30))
                lesson_minutes = max(4, round(total * 12 / 30))
                reading_minutes = total - review_minutes - lesson_minutes
                plan = {"day": day, "timezone": settings['timezone'], "minutes": total,
                    "tasks": [
                      {"id": "review", "kind": "review", "title": "到期词汇与错句复习", "minutes": review_minutes},
                      {"id": "lesson", "kind": "lesson", "title": unit['title'], "minutes": lesson_minutes, "unit": unit},
                      {"id": "reading", "kind": "reading", "title": "动漫角色表达" if len(learned) % 2 == 0 else "分级日语阅读",
                       "minutes": reading_minutes, "url": ANIME if len(learned) % 2 == 0 else READING,
                       "instructions": "在官方页面选择一项短活动。记录一个新表达，尝试解释它的语气，再返回完成任务。"}]}
                material=c.execute("""SELECT m.id,m.title FROM materials m LEFT JOIN reading_progress p
                      ON m.id=p.material_id AND m.user_id=p.user_id WHERE m.user_id=? AND m.kind='reading'
                      AND LENGTH(m.text)>=40 AND COALESCE(p.finished,0)=0 ORDER BY p.updated_at DESC,m.id DESC LIMIT 1""",(user,)).fetchone()
                if material:
                    plan['tasks'][2].update(title=material['title'],material_id=material['id'],
                                           instructions='继续阅读自己的日语材料；标记读到的位置，将想复习的表达加入词汇卡。')
                c.execute("INSERT INTO plans VALUES(?,?,?)", (user, day, json.dumps(plan, ensure_ascii=False)))
            done = {r[0] for r in c.execute("SELECT task_id FROM completions WHERE user_id=? AND day=?", (user, day))}
        for task in plan['tasks']:
            task['completed'] = task['id'] in done
            if 'unit' in task:
                task['unit']=public_unit(task['unit'])
        plan['completed'] = len(done) == len(plan['tasks'])
        return plan

    def complete(self, user, day, task_id, seconds):
        with self.connection() as c:
            c.execute("BEGIN IMMEDIATE")
            row = c.execute("SELECT data FROM plans WHERE user_id=? AND day=?", (user, day)).fetchone()
            if not row:
                raise ValueError("学习计划不存在")
            plan = json.loads(row[0])
            task = next((t for t in plan['tasks'] if t['id'] == task_id), None)
            if not task:
                raise ValueError("学习任务不存在")
            c.execute("INSERT OR IGNORE INTO completions VALUES(?,?,?,?,?)", (user, day, task_id, seconds, time.time()))
            if task['kind'] == 'lesson':
                c.execute("INSERT OR IGNORE INTO mastered_units VALUES(?,?)", (user, task['unit']['id']))
            count = c.execute("SELECT COUNT(*) FROM completions WHERE user_id=? AND day=?", (user,day)).fetchone()[0]
            if count == len(plan['tasks']):
                c.execute("UPDATE deliveries SET status='cancelled' WHERE user_id=? AND day=? AND status IN ('retry','sending')",(user,day))

    def due(self, user, limit=16):
        self.seed_cards(user)
        with self.connection() as c:
            return [dict(r) for r in c.execute("SELECT id,front,reading,meaning,example,source,due FROM cards WHERE user_id=? AND due<=? ORDER BY due LIMIT ?", (user,time.time(),limit))]

    def review(self, user, card_id, rating, request_id, now=None):
        moment = now or datetime.now(UTC)
        with self.connection() as c:
            c.execute("BEGIN IMMEDIATE")
            existing = c.execute("SELECT card_id,rating,result FROM review_logs WHERE user_id=? AND request_id=?", (user,request_id)).fetchone()
            if existing:
                if existing['card_id'] != card_id or existing['rating'] != rating:
                    raise ValueError("重复提交标识对应其他答案")
                return json.loads(existing['result'])
            row = c.execute("SELECT state FROM cards WHERE user_id=? AND id=?", (user,card_id)).fetchone()
            if not row:
                raise ValueError("复习卡不存在")
            card, log = self.scheduler.review_card(Card.from_dict(json.loads(row[0])), Rating(rating), review_datetime=moment)
            result = {"due": card.due.isoformat(), "rating": rating}
            c.execute("UPDATE cards SET state=?,due=? WHERE user_id=? AND id=?", (json.dumps(card.to_dict()), card.due.timestamp(),user,card_id))
            c.execute("INSERT INTO review_logs VALUES(?,?,?,?,?,?)", (user,request_id,card_id,rating,moment.timestamp(),json.dumps(result)))
            return result

    def add_card(self, user, data):
        with self.connection() as c:
            c.execute("INSERT OR IGNORE INTO cards(user_id,front,reading,meaning,example,source,state,due) VALUES(?,?,?,?,?,?,?,?)",
                (user,data['front'],data['reading'],data['meaning'],data['example'],"用户收藏",json.dumps(Card().to_dict()),time.time()))

    def materials(self, user):
        with self.connection() as c:
            return [dict(r) for r in c.execute("SELECT * FROM materials WHERE user_id=? ORDER BY id DESC", (user,))]

    def add_material(self, user, title, text, kind='reading'):
        with self.connection() as c:
            cursor = c.execute("INSERT INTO materials(user_id,title,text,created_at,kind) VALUES(?,?,?,?,?)",(user,title,text,time.time(),kind))
            return cursor.lastrowid

    def select_task(self,user,kind,value):
        current=self.plan(user)
        day=current['day']
        with self.connection() as c:
            c.execute('BEGIN IMMEDIATE')
            if c.execute('SELECT 1 FROM completions WHERE user_id=? AND day=? AND task_id=?',(user,day,kind)).fetchone():
                raise ValueError('今日这项任务已完成，可以预览内容，或在明天更换任务')
            plan=json.loads(c.execute('SELECT data FROM plans WHERE user_id=? AND day=?',(user,day)).fetchone()[0])
            task=next(t for t in plan['tasks'] if t['id']==kind)
            if kind=='lesson':
                unit=next((u for u in UNITS if u['id']==value),None)
                if not unit: raise ValueError('教材任务不存在')
                task.update(unit=unit,title=unit['title'])
            elif kind=='reading':
                material=c.execute('SELECT id,title FROM materials WHERE user_id=? AND id=?',(user,value)).fetchone()
                if not material: raise ValueError('阅读材料不存在')
                task.update(material_id=material['id'],title=material['title'],instructions='阅读自己的日语材料并记录想复习的表达。')
            else: raise ValueError('不能更换此类任务')
            c.execute('UPDATE plans SET data=? WHERE user_id=? AND day=?',(json.dumps(plan,ensure_ascii=False),user,day))
        return self.plan(user)

    @staticmethod
    def paragraphs(text):
        # Only split presentation chunks. The stored source text remains unchanged.
        result=[]
        for paragraph in text.splitlines():
            if paragraph.strip():
                result.extend(paragraph[i:i+600] for i in range(0,len(paragraph),600))
        return result or [text]

    def reader(self,user,material_id):
        with self.connection() as c:
            row=c.execute('SELECT * FROM materials WHERE user_id=? AND id=?',(user,material_id)).fetchone()
            if not row: raise ValueError('阅读材料不存在')
            progress=c.execute('SELECT position,finished FROM reading_progress WHERE user_id=? AND material_id=?',(user,material_id)).fetchone()
        return {'material':dict(row),'paragraphs':self.paragraphs(row['text']),
                'position':progress['position'] if progress else 0,'finished':bool(progress['finished']) if progress else False}

    def save_reading(self,user,material_id,position):
        data=self.reader(user,material_id)
        if not 0<=position<=len(data['paragraphs']): raise ValueError('阅读位置超出材料范围')
        with self.connection() as c:
            c.execute("""INSERT INTO reading_progress VALUES(?,?,?,?,?) ON CONFLICT(user_id,material_id) DO UPDATE SET
                      position=MAX(position,excluded.position),updated_at=excluded.updated_at,finished=MAX(finished,excluded.finished)""",
                      (user,material_id,position,time.time(),int(position==len(data['paragraphs']))))
        return self.reader(user,material_id)

    def answer_quiz(self,user,unit_id,choice,request_id):
        unit=next((u for u in UNITS if u['id']==unit_id and u.get('question')),None)
        if not unit or not 0<=choice<len(unit['options']): raise ValueError('题目或选项不存在')
        with self.connection() as c:
            c.execute('BEGIN IMMEDIATE')
            old=c.execute('SELECT * FROM quiz_attempts WHERE user_id=? AND request_id=?',(user,request_id)).fetchone()
            if old:
                if old['unit_id']!=unit_id or old['choice']!=choice: raise ValueError('重复提交标识对应其他答案')
                return {'correct':bool(old['correct']),'answer':old['answer'],'explanation':old['explanation']}
            correct=choice==unit['answer']
            c.execute('INSERT INTO quiz_attempts(user_id,request_id,unit_id,choice,correct,question,options,answer,explanation,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)',
                      (user,request_id,unit_id,choice,int(correct),unit['question'],json.dumps(unit['options'],ensure_ascii=False),unit['answer'],unit['explanation'],time.time()))
        return {'correct':correct,'answer':unit['answer'],'explanation':unit['explanation']}

    def mistakes(self,user):
        with self.connection() as c:
            rows=c.execute('''SELECT a.* FROM quiz_attempts a JOIN
                 (SELECT MAX(id) AS latest FROM quiz_attempts WHERE user_id=? GROUP BY unit_id) b
                 ON a.id=b.latest WHERE a.correct=0 ORDER BY a.created_at DESC''',(user,))
            return [dict(r,options=json.loads(r['options'])) for r in rows]

    def subscribe(self, user, device, data):
        with self.connection() as c:
            c.execute("UPDATE subscriptions SET active=0 WHERE device=?", (device,))
            c.execute("INSERT INTO subscriptions VALUES(?,?,?,?,1,?) ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id,device=excluded.device,data=excluded.data,active=1,updated_at=excluded.updated_at",
                      (data['endpoint'],user,device,json.dumps(data),time.time()))

    def pause_device(self, user, device):
        if not device:
            return
        with self.connection() as c:
            c.execute("UPDATE subscriptions SET active=0 WHERE user_id=? AND device=?", (user,device))
            c.execute("UPDATE deliveries SET status='cancelled' WHERE user_id=? AND endpoint IN (SELECT endpoint FROM subscriptions WHERE user_id=? AND device=?) AND status IN ('retry','sending')",(user,user,device))

    def stats(self, user):
        with self.connection() as c:
            row = dict(c.execute("SELECT COUNT(DISTINCT day) AS days,COALESCE(SUM(seconds),0) AS seconds,COUNT(*) AS tasks FROM completions WHERE user_id=?",(user,)).fetchone())
            row['units'] = c.execute("SELECT COUNT(*) FROM mastered_units WHERE user_id=?",(user,)).fetchone()[0]
            row['reviews'] = c.execute("SELECT COUNT(*) FROM review_logs WHERE user_id=?",(user,)).fetchone()[0]
            row['history'] = [dict(r) for r in c.execute("SELECT day,COUNT(*) AS tasks,SUM(seconds) AS seconds FROM completions WHERE user_id=? GROUP BY day ORDER BY day DESC LIMIT 14",(user,))]
            row['due'] = c.execute("SELECT COUNT(*) FROM cards WHERE user_id=? AND due<=?",(user,time.time())).fetchone()[0]
            row['completed_unit_ids']=[r[0] for r in c.execute('SELECT unit_id FROM mastered_units WHERE user_id=?',(user,))]
            row['quiz_attempts']=c.execute('SELECT COUNT(*) FROM quiz_attempts WHERE user_id=?',(user,)).fetchone()[0]
            row['quiz_correct']=c.execute('SELECT COUNT(*) FROM quiz_attempts WHERE user_id=? AND correct=1',(user,)).fetchone()[0]
            row['readings_finished']=c.execute('SELECT COUNT(*) FROM reading_progress WHERE user_id=? AND finished=1',(user,)).fetchone()[0]
        return row

    def export(self,user):
        with self.connection() as c:
            return {table:[dict(r) for r in c.execute(f"SELECT * FROM {table} WHERE user_id=?",(user,))]
                    for table in ['settings','plans','completions','mastered_units','cards','review_logs','materials','quiz_attempts','reading_progress']}
