import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
from src.japanese.lyrics import clean_lyrics, register_lyrics


def test_clean_lyrics_removes_timestamps_and_instrumental():
    assert clean_lyrics('[00:01.00]君の名は\n[00:02.00] 纯音乐，请欣赏') == '君の名は'


def test_lyrics_routes_require_session_and_validate_csrf():
    from fastapi import APIRouter
    router = APIRouter()
    def session(request):
        if request.headers.get('x-test-session') != 'yes':
            raise HTTPException(401, '请登录')
        if request.method == 'POST' and request.headers.get('x-csrf-token') != 'valid':
            raise HTTPException(403, '验证失败')
    register_lyrics(router, session)
    app = FastAPI(); app.include_router(router)
    client = TestClient(app)
    assert client.get('/api/japanese/lyrics/search?q=test').status_code == 401
    assert client.get('/api/japanese/lyrics/1').status_code == 401
    assert client.post('/api/japanese/lyrics/1/analysis', headers={'x-test-session': 'yes'}).status_code == 403

def test_search_and_analysis_flow(monkeypatch):
    import src.japanese.lyrics as module
    from fastapi import APIRouter
    from types import SimpleNamespace
    async def fake_netease(path, params):
        if 'search' in path:
            return {'result': {'songs': [{'id': 1, 'name': 'song', 'artists': [{'name':'artist'}], 'album': {'name':'album'}}]}}
        return {'lrc': {'lyric': '[00:01.00]hello'}}
    class Response:
        def raise_for_status(self): pass
        def json(self): return {'choices': [{'message': {'content': self.content}}]}
        def __init__(self, content): self.content=content
    class Client:
        def __init__(self, **kwargs): pass
        async def __aenter__(self): return self
        async def __aexit__(self, *args): pass
        async def post(self, *args, **kwargs):
            messages=kwargs['json']['messages']
            if 'JSON' in messages[0]['content']:
                return Response('{\"lines\":[{\"id\":1,\"reading\":\"hello\",\"translation\":\"你好\",\"vocabulary\":\"hello：你好\",\"grammar\":\"问候语\",\"literary\":\"\"}]}')
            return Response('summary')
    monkeypatch.setattr(module, 'netease', fake_netease)
    monkeypatch.setattr(module, 'load_optional', lambda key: 'configured')
    monkeypatch.setattr(module.httpx, 'AsyncClient', Client)
    module._last.clear()
    router=APIRouter(); register_lyrics(router, lambda request: SimpleNamespace(user_id=456))
    app=FastAPI(); app.include_router(router); client=TestClient(app)
    assert client.get('/api/japanese/lyrics/search?q=song').json()['songs'][0]['artist'] == 'artist'
    assert client.get('/api/japanese/lyrics/1').json()['lyrics'] == 'hello'
    result = client.post('/api/japanese/lyrics/1/analysis').json()
    assert result['lines'][0] == {'original':'hello','reading':'hello','translation':'你好','vocabulary':'hello：你好','grammar':'问候语','literary':''}
    assert result['summary'] == 'summary'
    assert client.post('/api/japanese/lyrics/1/analysis').status_code == 429

def test_search_uses_cloud_search_and_maps_song_metadata(monkeypatch):
    import src.japanese.lyrics as module
    from fastapi import APIRouter
    async def upstream(path, params):
        assert path == '/api/cloudsearch/pc'
        assert params['s'] == '夏霞'
        return {'result': {'songs': [{'id':1867150097,'name':'夏霞','ar':[{'name':'あたらよ'}],'al':{'name':'夏霞'}}]}}
    monkeypatch.setattr(module, 'netease', upstream)
    router=APIRouter(); register_lyrics(router, lambda request: None)
    app=FastAPI(); app.include_router(router)
    response=TestClient(app).get('/api/japanese/lyrics/search',params={'q':'夏霞'})
    assert response.json()['songs'] == [{'id':1867150097,'name':'夏霞','artist':'あたらよ','album':'夏霞'}]

def test_invalid_chunk_is_retried_without_discarding_completed_work(monkeypatch):
    import json
    import src.japanese.lyrics as module
    from fastapi import APIRouter
    from types import SimpleNamespace
    calls=[]
    async def fake_lyrics(song_id): return '\n'.join('行'+str(i) for i in range(11))
    async def no_wait(delay): pass
    class Response:
        def __init__(self, value): self.value=value
        def raise_for_status(self): pass
        def json(self): return {'choices':[{'message':{'content':self.value}}]}
    class Client:
        def __init__(self, **kwargs): pass
        async def __aenter__(self): return self
        async def __aexit__(self,*args): pass
        async def post(self,*args,**kwargs):
            messages=kwargs['json']['messages']; content=messages[1]['content']; calls.append(content)
            if '本次指定行：' not in content: return Response('summary')
            chunk=content.split('本次指定行：\n')[1].split('\n\n')[0].splitlines()
            if len(calls)==2: return Response('{bad json')
            return Response(json.dumps({'lines':[{'id':int(line.split('.')[0]),'reading':'よみ','translation':'译','grammar':'说明','vocabulary':'','literary':''} for line in chunk]},ensure_ascii=False))
    monkeypatch.setattr(module,'get_lyrics',fake_lyrics)
    monkeypatch.setattr(module,'load_optional',lambda key:'configured')
    monkeypatch.setattr(module.httpx,'AsyncClient',Client)
    monkeypatch.setattr(module.asyncio,'sleep',no_wait)
    module._last.clear();router=APIRouter();register_lyrics(router,lambda req:SimpleNamespace(user_id=12345));app=FastAPI();app.include_router(router)
    response=TestClient(app).post('/api/japanese/lyrics/1/analysis')
    assert response.status_code==200 and len(response.json()['lines'])==11
    assert len(calls)==5 and calls[2].startswith(calls[1]) and calls[0]!=calls[1]

def test_stream_keeps_auth_and_returns_result(monkeypatch):
    import json
    import src.japanese.lyrics as module
    from fastapi import APIRouter
    from types import SimpleNamespace
    async def lyrics(_): return 'hello'
    class Response:
        def __init__(self,value): self.value=value
        def raise_for_status(self): pass
        def json(self): return {'choices':[{'message':{'content':self.value}}]}
    class Client:
        def __init__(self, **kwargs): pass
        async def __aenter__(self): return self
        async def __aexit__(self,*args): pass
        async def post(self,*args,**kwargs):
            if 'JSON' in kwargs['json']['messages'][0]['content']:
                return Response(json.dumps({'lines':[{'id':1,'reading':'hello','translation':'你好','grammar':'问候','vocabulary':'','literary':''}]}))
            return Response('summary')
    monkeypatch.setattr(module,'get_lyrics',lyrics)
    monkeypatch.setattr(module,'load_optional',lambda key:'configured')
    monkeypatch.setattr(module.httpx,'AsyncClient',Client)
    module._last.clear()
    def session(request):
        if request.headers.get('x-test')!='yes': raise HTTPException(401,'请登录')
        return SimpleNamespace(user_id=1111)
    router=APIRouter();register_lyrics(router,session);app=FastAPI();app.include_router(router);client=TestClient(app)
    assert client.post('/api/japanese/lyrics/1/analysis/stream').status_code==401
    response=client.post('/api/japanese/lyrics/1/analysis/stream',headers={'x-test':'yes'})
    assert response.status_code==200 and response.headers['content-type'].startswith('text/event-stream')
    assert json.loads(response.text.removeprefix('data: ').strip())['result']['lines'][0]['translation']=='你好'

@pytest.mark.parametrize('repair_succeeds',[True,False])
def test_incomplete_reading_does_not_discard_song(monkeypatch,repair_succeeds):
    import json
    import src.japanese.lyrics as module
    from fastapi import APIRouter
    from types import SimpleNamespace
    async def lyrics(_): return '風を待つ'
    async def no_wait(_): pass
    class Response:
        def __init__(self,value): self.value=value
        def raise_for_status(self): pass
        def json(self): return {'choices':[{'message':{'content':self.value}}]}
    class Client:
        def __init__(self, **kwargs): pass
        async def __aenter__(self): return self
        async def __aexit__(self,*args): pass
        async def post(self,*args,**kwargs):
            system=kwargs['json']['messages'][0]['content']
            if '把指定日语歌词' in system: return Response(json.dumps({'reading':'かぜをまつ' if repair_succeeds else '風をまつ'},ensure_ascii=False))
            if 'JSON' in system: return Response(json.dumps({'lines':[{'id':1,'reading':'風をまつ','translation':'等风','grammar':'动词','vocabulary':'','literary':''}]},ensure_ascii=False))
            return Response('summary')
    monkeypatch.setattr(module,'get_lyrics',lyrics);monkeypatch.setattr(module,'load_optional',lambda key:'configured');monkeypatch.setattr(module.httpx,'AsyncClient',Client);monkeypatch.setattr(module.asyncio,'sleep',no_wait)
    module._last.clear();router=APIRouter();register_lyrics(router,lambda req:SimpleNamespace(user_id=555));app=FastAPI();app.include_router(router)
    result=TestClient(app).post('/api/japanese/lyrics/1/analysis').json()
    assert result['summary']=='summary' and result['lines'][0]['translation']=='等风'
    assert result['lines'][0]['reading']==('かぜをまつ' if repair_succeeds else '風をまつ')
    assert result['lines'][0].get('reading_incomplete',False) is (not repair_succeeds)
