"""Local-only fixture server for browser tests; never imported by production."""
import os
import tempfile
from pathlib import Path
from fastapi import FastAPI
from fastapi.responses import RedirectResponse
from src.auth import AuthStore,SESSION_COOKIE
from src.japanese.store import LearningStore
from src.japanese.router import build_router,DEVICE_COOKIE

os.environ['JAPANESE_ENABLED']='1'
os.environ['JAPANESE_ALLOWED_USER_IDS']=''
os.environ['JAPANESE_VAPID_PRIVATE_KEY']=''
os.environ['JAPANESE_VAPID_PUBLIC_KEY']=''
temporary=tempfile.TemporaryDirectory(prefix='bgmlikes-japanese-test-')
root=Path(temporary.name)
auth=AuthStore(root/'auth.db')
auth.upsert_user(101,'preview-learner',None)
session=auth.create_session(101)
store=LearningStore(root/'japanese.db')
app=FastAPI()
app.include_router(build_router(auth,store))

@app.get('/__test_login')
def login(user_id:int=101):
    auth.upsert_user(user_id,f'preview-learner-{user_id}',None)
    preview_session=auth.create_session(user_id)
    response=RedirectResponse('/japanese/')
    response.set_cookie(SESSION_COOKIE,preview_session.token,httponly=True,samesite='lax')
    return response

@app.post('/auth/logout')
def logout():
    response=RedirectResponse('/japanese/')
    response.delete_cookie(SESSION_COOKIE)
    return response
