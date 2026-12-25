from __future__ import annotations
import hashlib
import hmac
import re
import secrets
from pathlib import Path
from urllib.parse import urlparse
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
from typing import Literal
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse, RedirectResponse, JSONResponse
from pydantic import BaseModel, Field
from src.auth import SESSION_COOKIE
from src.config import load_optional
from .content import ROOT, catalog
from .store import LearningStore

DEVICE_COOKIE = 'japanese_device'
WRITE_METHODS = {'POST','PUT','PATCH','DELETE'}

class PrivateJSONResponse(JSONResponse):
    def __init__(self,*args,**kwargs):
        headers=dict(kwargs.pop('headers',None) or {})
        headers['Cache-Control']='private, no-store'
        super().__init__(*args,headers=headers,**kwargs)

def enabled():
    return load_optional('JAPANESE_ENABLED','0') != '0'

def csrf_for(session):
    return hashlib.sha256(('japanese-csrf:' + session.token).encode()).hexdigest()

def allowed(user_id):
    raw = load_optional('JAPANESE_ALLOWED_USER_IDS')
    return not raw or str(user_id) in {part.strip() for part in raw.split(',')}

def safe_return_path(value):
    if value == '/atlas':
        return value
    return value if value in {'/likes','/daily','/rate','/japanese/','/japanese/settings','/japanese/library','/japanese/course','/japanese/review','/japanese/stats','/japanese/lyrics'} else '/likes'

def validated_subscription(data):
    endpoint=data.get('endpoint','')
    parsed=urlparse(endpoint)
    host=parsed.hostname or ''
    approved = host in {'fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com'} or host.endswith('.notify.windows.com') or host.endswith('.push.apple.com')
    keys=data.get('keys',{})
    if parsed.scheme!='https' or parsed.username or parsed.password or parsed.port not in (None,443) or not approved:
        raise ValueError('订阅地址不是受支持的浏览器推送服务')
    if not all(isinstance(keys.get(k),str) and 16<=len(keys[k])<=200 and re.fullmatch(r'[A-Za-z0-9_-]+={0,2}',keys[k]) for k in ['p256dh','auth']):
        raise ValueError('订阅密钥格式错误')
    return {'endpoint':endpoint,'keys':{'auth':keys['auth'],'p256dh':keys['p256dh']}}

class SettingsIn(BaseModel):
    minutes: int = Field(default=30, ge=15, le=60)
    timezone: str = Field(default='Asia/Shanghai', max_length=80)
    reminder_time: str = '20:30'
    reminders: bool = False

class CompleteIn(BaseModel):
    day: str = Field(pattern=r'^\d{4}-\d{2}-\d{2}$')
    task_id: str = Field(max_length=30)
    seconds: int = Field(default=0,ge=0,le=7200)

class ReviewIn(BaseModel):
    rating: int = Field(ge=1,le=4)
    request_id: str = Field(min_length=10,max_length=100)

class CardIn(BaseModel):
    front: str = Field(min_length=1,max_length=100)
    reading: str = Field(default='',max_length=100)
    meaning: str = Field(min_length=1,max_length=300)
    example: str = Field(default='',max_length=500)

class MaterialIn(BaseModel):
    title: str = Field(min_length=1,max_length=150)
    text: str = Field(min_length=1,max_length=50000)
    kind: Literal['reading','note'] = 'reading'

class QuizIn(BaseModel):
    choice: int = Field(ge=0,le=10)
    request_id: str = Field(min_length=10,max_length=100)

class ReadingIn(BaseModel):
    position: int = Field(ge=0,le=50000)

class LessonSelection(BaseModel):
    unit_id: str = Field(min_length=1,max_length=100)

class ReadingSelection(BaseModel):
    material_id: int = Field(ge=1)

def build_router(auth, store: LearningStore):
    router=APIRouter(default_response_class=PrivateJSONResponse)
    web=ROOT/'web/japanese'

    def session(request):
        if not enabled(): raise HTTPException(404,'学习模块尚未开放')
        origin=request.headers.get('origin')
        expected=f'{request.url.scheme}://{request.url.netloc}'
        if (origin and origin!=expected) or request.headers.get('sec-fetch-site')=='cross-site':
            raise HTTPException(403,'请从本站学习页面访问')
        sess=auth.user_for_session(request.cookies.get(SESSION_COOKIE,''))
        if not sess: raise HTTPException(401,'请使用网站现有 Bangumi 账号登录')
        if not allowed(sess.user_id): raise HTTPException(403,'此账号尚未开通学习模块')
        if request.method in WRITE_METHODS and (not origin or not hmac.compare_digest(request.headers.get('x-csrf-token',''),csrf_for(sess))):
            raise HTTPException(403,'页面验证失效，请刷新后重试')
        return sess

    @router.get('/japanese')
    def redirect():
        if not enabled(): raise HTTPException(404)
        return RedirectResponse('/japanese/',status_code=307)

    @router.get('/japanese/')
    @router.get('/japanese/course')
    @router.get('/japanese/library')
    @router.get('/japanese/review')
    @router.get('/japanese/stats')
    @router.get('/japanese/settings')
    def page():
        if not enabled(): raise HTTPException(404)
        return FileResponse(web/'index.html',headers={'Cache-Control':'no-cache'})

    @router.get('/japanese/assets/{filename}')
    def static(filename:str):
        if filename not in {'app.css','app.js','icon.svg'}: raise HTTPException(404)
        return FileResponse(web/filename,headers={'Cache-Control':'no-cache'})

    @router.get('/japanese/lyrics')
    def lyrics_page():
        return FileResponse(web/'lyrics.html',headers={'Cache-Control':'no-cache'})

    @router.get('/japanese/lyrics.js')
    def lyrics_js():
        return FileResponse(web/'lyrics.js',media_type='application/javascript',headers={'Cache-Control':'no-cache'})

    @router.get('/japanese/sw.js')
    def sw():
        return FileResponse(web/'sw.js',media_type='application/javascript',headers={'Cache-Control':'no-cache'})

    @router.get('/api/japanese/bootstrap')
    def bootstrap(request:Request):
        sess=session(request)
        device=request.cookies.get(DEVICE_COOKIE) or secrets.token_urlsafe(24)
        course=catalog()
        private_root=Path(load_optional('JAPANESE_MATERIALS_DIR') or str(ROOT/'data/japanese/materials')).resolve()
        course['assets']={key:value for key,value in course['assets'].items()
                          if (private_root/value['file']).resolve().is_relative_to(private_root) and (private_root/value['file']).is_file()}
        with store.connection() as c:
            subscribed=bool(c.execute('SELECT 1 FROM subscriptions WHERE user_id=? AND device=? AND active=1',(sess.user_id,device)).fetchone())
        response=JSONResponse({'user':{'user_id':sess.user_id,'username':sess.username},'csrf':csrf_for(sess),
            'settings':store.settings(sess.user_id),'catalog':course,'plan':store.plan(sess.user_id),
            'stats':store.stats(sess.user_id),'push':{'public_key':load_optional('JAPANESE_VAPID_PUBLIC_KEY'),
            'configured':bool(load_optional('JAPANESE_VAPID_PRIVATE_KEY') and load_optional('JAPANESE_VAPID_PUBLIC_KEY') and load_optional('JAPANESE_VAPID_EMAIL')),'subscribed':subscribed}})
        response.set_cookie(DEVICE_COOKIE,device,max_age=365*86400,httponly=True,secure=request.url.scheme=='https',samesite='lax',path='/')
        response.headers['Cache-Control']='no-store'
        return response

    @router.patch('/api/japanese/settings')
    def settings(request:Request,body:SettingsIn):
        sess=session(request)
        try: ZoneInfo(body.timezone)
        except (ZoneInfoNotFoundError,ValueError): raise HTTPException(422,'时区无效')
        if not re.fullmatch(r'(?:[01]\d|2[0-3]):[0-5]\d',body.reminder_time): raise HTTPException(422,'提醒时间格式为 HH:MM')
        return store.save_settings(sess.user_id,body.model_dump())

    from .lyrics import register_lyrics
    register_lyrics(router, session)

    @router.get('/api/japanese/plans/today')
    def today(request:Request): return store.plan(session(request).user_id)

    @router.post('/api/japanese/plans/today/lesson')
    def select_lesson(request:Request,body:LessonSelection):
        try: return store.select_task(session(request).user_id,'lesson',body.unit_id)
        except ValueError as error: raise HTTPException(409,str(error))

    @router.post('/api/japanese/plans/today/reading')
    def select_reading(request:Request,body:ReadingSelection):
        try: return store.select_task(session(request).user_id,'reading',body.material_id)
        except ValueError as error: raise HTTPException(409,str(error))

    @router.post('/api/japanese/exercises/{unit_id}')
    def exercise(unit_id:str,request:Request,body:QuizIn):
        try: return store.answer_quiz(session(request).user_id,unit_id,body.choice,body.request_id)
        except ValueError as error: raise HTTPException(409,str(error))

    @router.get('/api/japanese/mistakes')
    def mistakes(request:Request): return {'mistakes':store.mistakes(session(request).user_id)}

    @router.post('/api/japanese/tasks/complete')
    def complete(request:Request,body:CompleteIn):
        sess=session(request)
        try: store.complete(sess.user_id,body.day,body.task_id,body.seconds)
        except ValueError as error: raise HTTPException(404,str(error))
        return {'ok':True}

    @router.get('/api/japanese/reviews')
    def reviews(request:Request): return {'cards':store.due(session(request).user_id)}

    @router.post('/api/japanese/reviews/{card_id}')
    def review(card_id:int,request:Request,body:ReviewIn):
        try: return store.review(session(request).user_id,card_id,body.rating,body.request_id)
        except ValueError as error: raise HTTPException(404,str(error))

    @router.post('/api/japanese/cards')
    def cards(request:Request,body:CardIn):
        store.add_card(session(request).user_id,body.model_dump())
        return {'ok':True}

    @router.get('/api/japanese/materials')
    def materials(request:Request): return {'materials':store.materials(session(request).user_id)}

    @router.post('/api/japanese/materials')
    def material(request:Request,body:MaterialIn):
        text=body.text
        # Imported SRT/VTT stays plain text; remove cue timing/indices only.
        if '-->' in text:
            text='\n'.join(line for line in text.splitlines() if '-->' not in line and not line.strip().isdigit() and line.strip()!='WEBVTT')
        if not text.strip(): raise HTTPException(422,'没有可保存的文本')
        return {'id':store.add_material(session(request).user_id,body.title,text,body.kind)}

    @router.get('/api/japanese/materials/{material_id}')
    def reader(material_id:int,request:Request):
        try: return store.reader(session(request).user_id,material_id)
        except ValueError as error: raise HTTPException(404,str(error))

    @router.post('/api/japanese/materials/{material_id}/progress')
    def reading_progress(material_id:int,request:Request,body:ReadingIn):
        try: return store.save_reading(session(request).user_id,material_id,body.position)
        except ValueError as error: raise HTTPException(404,str(error))

    @router.get('/api/japanese/media/{asset_id}')
    def media(asset_id:str,request:Request):
        session(request)
        assets=catalog()['assets']
        asset=assets.get(asset_id)
        if not asset: raise HTTPException(404,'教材文件尚未导入')
        root=Path(load_optional('JAPANESE_MATERIALS_DIR') or str(ROOT/'data/japanese/materials')).resolve()
        target=(root/asset['file']).resolve()
        if not target.is_relative_to(root) or not target.is_file(): raise HTTPException(404,'教材文件尚未导入')
        return FileResponse(target,media_type=asset['mime'],headers={'Cache-Control':'private, no-store'})

    @router.post('/api/japanese/push/subscription')
    async def subscription(request:Request):
        sess=session(request)
        try: data=validated_subscription(await request.json())
        except (ValueError,TypeError,AttributeError): raise HTTPException(422,'订阅信息无效，请重新开启提醒')
        device=request.cookies.get(DEVICE_COOKIE)
        if not device: raise HTTPException(409,'请刷新页面后开启提醒')
        store.subscribe(sess.user_id,device,data)
        return {'ok':True}

    @router.delete('/api/japanese/push/subscription')
    def unsubscribe(request:Request):
        sess=session(request)
        store.pause_device(sess.user_id,request.cookies.get(DEVICE_COOKIE))
        return {'ok':True}

    @router.post('/api/japanese/push/test')
    def test_push(request:Request):
        from .notifications import send_test
        sess=session(request)
        try: return send_test(store,sess.user_id,request.cookies.get(DEVICE_COOKIE))
        except ValueError as error: raise HTTPException(503,str(error))

    @router.get('/api/japanese/stats')
    def stats(request:Request): return store.stats(session(request).user_id)

    @router.get('/api/japanese/export')
    def export(request:Request):
        return JSONResponse(store.export(session(request).user_id),headers={'Content-Disposition':'attachment; filename="japanese-learning.json"','Cache-Control':'no-store'})

    return router
