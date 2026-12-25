"""Exercise actual old-site routes with isolated auth/model dependencies."""
import importlib
from types import SimpleNamespace
from unittest.mock import Mock
from fastapi.testclient import TestClient
import pytest
import src.auth as auth_module
import src.recommender as recommender_module
import src.dataset as dataset_module
import src.images as image_module
import src.subject_store as subject_module
import src.bangumi_api as bangumi_module
from src.auth import AuthStore,SESSION_COOKIE
from src.japanese.router import DEVICE_COOKIE

@pytest.fixture
def site(tmp_path,monkeypatch):
    auth=AuthStore(tmp_path/'auth.db')
    monkeypatch.setenv('BGM_TOKEN','local-test-only')
    monkeypatch.setenv('JAPANESE_DB_PATH',str(tmp_path/'japanese.db'))
    monkeypatch.setenv('JAPANESE_ENABLED','1')
    monkeypatch.setenv('JAPANESE_ALLOWED_USER_IDS','')
    model=SimpleNamespace(stats=lambda:{'items':0},subject_meta={})
    monkeypatch.setattr(auth_module,'AuthStore',lambda _:auth)
    monkeypatch.setattr(recommender_module,'Recommender',lambda *a,**k:model)
    monkeypatch.setattr(dataset_module,'CacheSource',lambda *a,**k:object())
    monkeypatch.setattr(dataset_module,'APISource',lambda *a,**k:object())
    monkeypatch.setattr(bangumi_module,'BangumiAPI',lambda *a,**k:object())
    monkeypatch.setattr(image_module,'CoverCache',lambda *a,**k:object())
    monkeypatch.setattr(subject_module,'SubjectStore',lambda *a,**k:object())
    module=importlib.import_module('src.api')
    module=importlib.reload(module)
    monkeypatch.setattr(module,'oauth_configured',lambda:True)
    monkeypatch.setattr(module,'authorize_url',lambda state:'https://bgm.tv/oauth/authorize')
    monkeypatch.setattr(module,'exchange_code',lambda code:SimpleNamespace(user_id=101,access_token='test',refresh_token='test',expires_at=9999999999))
    monkeypatch.setattr(module,'fetch_me',lambda _: 'learner')
    app=module.create_app()
    return TestClient(app,base_url='https://testserver'),app,auth,module

def test_learning_links_removed_even_when_module_enabled(site):
    client,app,auth,module=site
    for path in ['/','/likes','/daily','/rate']:
        response=client.get(path)
        assert response.status_code==200
        assert '/japanese/' not in response.text
    assert client.get('/japanese/').status_code==200
    assert client.get('/v1/health').status_code==200
    assert client.get('/auth/me').json()['logged_in'] is False

@pytest.mark.parametrize('next_path,expected',[('/japanese/','/japanese/'),('https://evil.test','/likes'),('/likes','/likes')])
def test_oauth_return_and_existing_session(site,next_path,expected):
    client,app,auth,module=site
    assert client.get('/auth/login',params={'next':next_path},follow_redirects=False).status_code==302
    state=client.cookies.get('oauth_state')
    callback=client.get('/auth/callback',params={'state':state,'code':'mock'},follow_redirects=False)
    assert callback.status_code==302
    assert callback.headers['location']==expected
    assert client.get('/auth/me').json()['user_id']==101
    assert client.get('/api/japanese/bootstrap').status_code==200
    assert callback.cookies.get(SESSION_COOKIE)

def test_logout_pauses_device_without_deleting_progress(site):
    client,app,auth,module=site
    client.get('/auth/login',follow_redirects=False)
    state=client.cookies.get('oauth_state')
    client.get('/auth/callback',params={'state':state,'code':'mock'},follow_redirects=False)
    bootstrap=client.get('/api/japanese/bootstrap').json()
    learning=app.state.japanese
    device=client.cookies.get(DEVICE_COOKIE)
    learning.subscribe(101,device,{'endpoint':'test-endpoint','keys':{}})
    learning.complete(101,bootstrap['plan']['day'],'lesson',45)
    assert client.post('/auth/logout').status_code==200
    assert client.get('/auth/me').json()['logged_in'] is False
    assert learning.stats(101)['tasks']==1
    with learning.connection() as c:
        assert c.execute('SELECT active FROM subscriptions').fetchone()[0]==0

def test_feature_switch_keeps_old_pages(site,monkeypatch):
    client,app,auth,module=site
    monkeypatch.setenv('JAPANESE_ENABLED','0')
    alternate=TestClient(module.create_app())
    assert alternate.get('/japanese/').status_code==404
    assert alternate.get('/japanese/lyrics').status_code==404
    for path in ('/', '/likes', '/daily', '/rate'):
        page = alternate.get(path)
        assert page.status_code == 200
        assert '/japanese/' not in page.text
    assert alternate.get('/api/japanese/availability').json()=={'enabled':False}

def test_existing_preferences_and_widget_cors(site):
    client,app,auth,module=site
    client.get('/auth/login',follow_redirects=False)
    state=client.cookies.get('oauth_state')
    client.get('/auth/callback',params={'state':state,'code':'mock'},follow_redirects=False)
    assert client.post('/preferences/hidden/77',json={'hidden':True}).status_code==200
    assert client.get('/preferences/hidden').json()=={'hidden':[77]}
    assert client.delete('/preferences/hidden').status_code==200
    assert client.get('/preferences/hidden').json()=={'hidden':[]}
    response=client.options('/preferences/hidden/77',headers={
        'Origin':'https://bgm.tv','Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'content-type'})
    assert response.headers['access-control-allow-origin']=='https://bgm.tv'
    assert response.headers['access-control-allow-credentials']=='true'
    assert client.get('/api/japanese/bootstrap',headers={'Origin':'https://bgm.tv'}).status_code==403


def test_public_subject_cors(site):
    client, *_ = site
    for host in ("bgm.tv", "bangumi.tv", "chii.in"):
        origin = "https://" + host
        for path in ("/api/subject/1", "/api/subject/1/similar", "/img/1"):
            preflight = client.options(path, headers={"Origin": origin,
                "Access-Control-Request-Method": "GET"})
            assert preflight.headers.get("access-control-allow-origin") == origin
            assert "access-control-allow-credentials" not in preflight.headers
            assert preflight.headers["access-control-allow-methods"] == "GET"
            if not path.startswith("/img/"):
                response = client.get(path, headers={"Origin": origin})
                assert response.status_code == 404
                assert response.headers.get("access-control-allow-origin") == origin
                assert "access-control-allow-credentials" not in response.headers
                assert "Origin" in response.headers["vary"]
        if host != "bgm.tv":
            for path in ("/auth/me", "/preferences/hidden", "/api/japanese/availability"):
                assert "access-control-allow-origin" not in client.get(path, headers={"Origin": origin}).headers
    for origin in ("http://bgm.tv", "https://bgm.tv.invalid", "https://other.example"):
        response = client.get("/api/subject/1/similar", headers={"Origin": origin})
        assert "access-control-allow-origin" not in response.headers
