from concurrent.futures import ThreadPoolExecutor
from datetime import datetime,timedelta,timezone
import json
from pathlib import Path
from types import SimpleNamespace
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from src.auth import AuthStore,SESSION_COOKIE
from src.japanese.store import LearningStore
from src.japanese.router import build_router,csrf_for,safe_return_path,validated_subscription
from src.japanese.notifications import tick

@pytest.fixture
def store(tmp_path): return LearningStore(tmp_path/'learning.db')

@pytest.fixture
def client(tmp_path,store,monkeypatch):
    monkeypatch.setenv('JAPANESE_ENABLED','1')
    monkeypatch.setenv('JAPANESE_ALLOWED_USER_IDS','')
    auth=AuthStore(tmp_path/'auth.db')
    auth.upsert_user(101,'learner',None)
    auth.upsert_user(202,'other',None)
    sess=auth.create_session(101)
    app=FastAPI()
    app.include_router(build_router(auth,store))
    client=TestClient(app)
    client.cookies.set(SESSION_COOKIE,sess.token)
    client.headers.update({'Origin':'http://testserver','X-CSRF-Token':csrf_for(sess)})
    client.auth_store=auth
    return client

def test_plan_is_stable_and_concurrent(store):
    with ThreadPoolExecutor(max_workers=5) as pool:
        plans=list(pool.map(lambda _:store.plan(101),range(10)))
    assert all(p==plans[0] for p in plans)
    assert sum(t['minutes'] for t in plans[0]['tasks'])==30
    assert len(store.due(101))==7

def test_progress_and_missed_day(store):
    now=datetime.now(timezone.utc)
    plan=store.plan(101,now)
    missed=store.plan(101,now+timedelta(days=1))
    assert missed['tasks'][1]['unit']['id']==plan['tasks'][1]['unit']['id']
    store.complete(101,plan['day'],'lesson',30)
    store.complete(101,plan['day'],'lesson',50)
    future=store.plan(101,now+timedelta(days=2))
    assert future['tasks'][1]['unit']['id']!=plan['tasks'][1]['unit']['id']
    assert store.stats(101)['seconds']==30
    assert store.stats(202)['tasks']==0

def test_fsrs_duplicate_and_ownership(store):
    card=store.due(101)[0]
    result=store.review(101,card['id'],3,'unique-request-123')
    assert store.review(101,card['id'],3,'unique-request-123')==result
    assert store.stats(101)['reviews']==1
    with pytest.raises(ValueError): store.review(202,card['id'],3,'other-request-123')
    with pytest.raises(ValueError): store.review(101,card['id'],1,'unique-request-123')

def test_bootstrap_csrf_and_no_cross_origin(client):
    assert client.get('/api/japanese/bootstrap').status_code==200
    assert client.get('/api/japanese/bootstrap',headers={'Origin':'https://bgm.tv'}).status_code==403
    assert client.post('/api/japanese/cards',json={'front':'語','meaning':'word'},headers={'X-CSRF-Token':'bad'}).status_code==403
    client.cookies.clear()
    assert client.get('/api/japanese/bootstrap').status_code==401

def test_settings_and_materials(client):
    assert client.patch('/api/japanese/settings',json={'timezone':'invalid','reminder_time':'20:30'}).status_code==422
    assert client.patch('/api/japanese/settings',json={'timezone':'UTC','reminder_time':'25:90'}).status_code==422
    assert client.patch('/api/japanese/settings',json={'minutes':15,'timezone':'UTC','reminder_time':'21:00'}).status_code==200
    data={'title':'subtitle','text':'WEBVTT\n\n1\n00:00:01.000 --> 00:00:02.000\n<script>alert(1)</script>こんにちは'}
    assert client.post('/api/japanese/materials',json=data).status_code==200
    entries=client.get('/api/japanese/materials').json()['materials']
    assert '-->' not in entries[0]['text']
    assert '<script>' in entries[0]['text'] # Stored plain text; escaped by the UI.
    other=client.auth_store.create_session(202)
    client.cookies.set(SESSION_COOKIE,other.token)
    assert client.get('/api/japanese/materials').json()=={'materials':[]}

def test_media_requires_login(client):
    client.cookies.clear()
    assert client.get('/api/japanese/media/lesson1').status_code==401
    assert client.get('/japanese/').status_code==200
    assert client.get('/japanese/assets/app.js').status_code==200

def test_subscription_validation_and_pause(client,store):
    client.get('/api/japanese/bootstrap')
    assert client.post('/api/japanese/push/subscription',json={'endpoint':'http://127.0.0.1','keys':{}}).status_code==422
    body={'endpoint':'https://fcm.googleapis.com/fcm/send/test','keys':{'auth':'a'*22,'p256dh':'b'*87}}
    assert client.post('/api/japanese/push/subscription',json=body).status_code==200
    assert client.get('/api/japanese/bootstrap').json()['push']['subscribed']
    assert client.delete('/api/japanese/push/subscription').status_code==200
    assert not client.get('/api/japanese/bootstrap').json()['push']['subscribed']

def test_reminder_once_completion_and_expiry(store,monkeypatch):
    monkeypatch.setenv('JAPANESE_ENABLED','1')
    monkeypatch.setenv('JAPANESE_ALLOWED_USER_IDS','')
    now=datetime(2026,10,14,20,31,tzinfo=timezone.utc)
    store.save_settings(101,dict(minutes=30,timezone='UTC',reminder_time='20:30',reminders=True))
    store.subscribe(101,'device',{'endpoint':'endpoint','keys':{}})
    received=[]
    sender=lambda subscription,payload:received.append(payload)
    assert tick(store,now,sender)==1
    assert tick(store,now,sender)==0
    assert tick(store,now+timedelta(days=1,hours=3),sender)==0
    tomorrow=store.plan(101,now+timedelta(days=1))
    for task in tomorrow['tasks']: store.complete(101,tomorrow['day'],task['id'],10)
    assert tick(store,now+timedelta(days=1),sender)==0

def test_notification_retry_recovers(store,monkeypatch):
    monkeypatch.setenv('JAPANESE_ENABLED','1')
    monkeypatch.setenv('JAPANESE_ALLOWED_USER_IDS','')
    now=datetime(2026,10,14,20,31,tzinfo=timezone.utc)
    store.save_settings(101,dict(minutes=30,timezone='UTC',reminder_time='20:30',reminders=True))
    store.subscribe(101,'device',{'endpoint':'endpoint','keys':{}})
    def failed(*_): raise RuntimeError('temporary error')
    assert tick(store,now,failed)==0
    assert tick(store,now+timedelta(seconds=30),lambda *_:None)==0
    assert tick(store,now+timedelta(minutes=3),lambda *_:None)==1

def test_return_paths_are_local_whitelist():
    for value in ['https://evil.test','//evil.test','/\\evil.test','/%2f%2fevil.test','/japanese/?next=evil']:
        assert safe_return_path(value)=='/likes'
    assert safe_return_path('/japanese/')=='/japanese/'

def test_private_responses_and_empty_material_path(client,monkeypatch,tmp_path):
    import src.japanese.router as router_module
    directory=tmp_path/'data/japanese/materials'
    directory.mkdir(parents=True)
    (directory/'lesson01.pdf').write_bytes(b'%PDF-1.4\nfixture')
    monkeypatch.setattr(router_module,'ROOT',tmp_path)
    monkeypatch.setenv('JAPANESE_MATERIALS_DIR','')
    response=client.get('/api/japanese/reviews')
    assert response.headers['cache-control']=='private, no-store'
    assert client.get('/api/japanese/media/lesson1').status_code==200

def test_finished_starter_course_is_not_repeated_as_new(store):
    from src.japanese.content import UNITS
    with store.connection() as c:
        for unit in UNITS:
            c.execute('INSERT INTO mastered_units VALUES(?,?)',(101,unit['id']))
    plan=store.plan(101)
    assert '阶段复习' in plan['tasks'][1]['title']
    assert store.stats(101)['units']==len(UNITS)

def test_delivery_has_expiry_and_stops_after_four_failures(store,monkeypatch):
    monkeypatch.setenv('JAPANESE_ENABLED','1')
    monkeypatch.setenv('JAPANESE_ALLOWED_USER_IDS','')
    now=datetime(2026,10,14,20,31,tzinfo=timezone.utc)
    store.save_settings(101,dict(minutes=30,timezone='UTC',reminder_time='20:30',reminders=True))
    store.subscribe(101,'device',{'endpoint':'endpoint','keys':{}})
    messages=[]
    def fail(subscription,payload):
        messages.append(payload)
        raise RuntimeError('offline')
    for i in range(6): tick(store,now+timedelta(minutes=i*3),fail)
    assert len(messages)==4
    assert messages[0]['ttl']==7140
    assert messages[0]['expires_at']==now.timestamp()+7140
    with store.connection() as c:
        assert c.execute('SELECT status FROM deliveries').fetchone()[0]=='failed'
