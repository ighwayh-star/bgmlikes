"""Minute scheduler and bounded Web Push retries; no recommendation imports."""
from datetime import datetime, timezone
import json
import time
from zoneinfo import ZoneInfo
from src.config import load_optional
from .router import allowed, enabled

def send(data, payload):
    from pywebpush import webpush
    private=load_optional('JAPANESE_VAPID_PRIVATE_KEY')
    email=load_optional('JAPANESE_VAPID_EMAIL')
    if not private or not email or not load_optional('JAPANESE_VAPID_PUBLIC_KEY'):
        raise ValueError('服务器尚未配置电脑推送，请先按部署说明配置提醒密钥')
    return webpush(subscription_info=data,data=json.dumps(payload,ensure_ascii=False),
                   vapid_private_key=private,vapid_claims={'sub':email},ttl=payload.get('ttl',7200),timeout=12)

def send_test(store,user,device):
    with store.connection() as c:
        row=c.execute('SELECT data,updated_at FROM subscriptions WHERE user_id=? AND device=? AND active=1',(user,device)).fetchone()
        if not row: raise ValueError('请先开启此设备的浏览器提醒')
        previous=c.execute("SELECT retry_at FROM deliveries WHERE user_id=? AND day='test' AND endpoint=?",(user,device)).fetchone()
        if previous and previous[0]>time.time(): raise ValueError('请稍等一分钟再测试')
        c.execute("INSERT INTO deliveries(user_id,day,endpoint,status,retry_at) VALUES(?,'test',?,'sending',?) ON CONFLICT(user_id,day,endpoint) DO UPDATE SET retry_at=excluded.retry_at",(user,device,time.time()+60))
    try: send(json.loads(row['data']),{'title':'日语学习提醒已连接','body':'点击进入今日学习。','url':'/japanese/','tag':'japanese-test'})
    except Exception as error:
        raise ValueError('推送服务未接受测试消息，请检查服务器配置与网络') from error
    return {'ok':True,'status':'accepted'}

def tick(store, now=None, sender=send):
    now=now or datetime.now(timezone.utc)
    stamp=now.timestamp()
    if not enabled(): return 0
    with store.connection() as c:
        settings=[dict(r) for r in c.execute('SELECT * FROM settings WHERE reminders=1')]
    count=0
    for setting in settings:
        user=setting['user_id']
        if not allowed(user): continue
        local=now.astimezone(ZoneInfo(setting['timezone']))
        hour,minute=map(int,setting['reminder_time'].split(':'))
        scheduled=local.replace(hour=hour,minute=minute,second=0,microsecond=0)
        elapsed=(now-scheduled.astimezone(timezone.utc)).total_seconds()
        if not 0<=elapsed<7200: continue
        plan=store.plan(user,now)
        if plan['completed']: continue
        with store.connection() as c:
            subscriptions=[dict(r) for r in c.execute('SELECT * FROM subscriptions WHERE user_id=? AND active=1',(user,))]
        for sub in subscriptions:
            endpoint=sub['endpoint']
            with store.connection() as c:
                c.execute('BEGIN IMMEDIATE')
                row=c.execute('SELECT * FROM deliveries WHERE user_id=? AND day=? AND endpoint=?',(user,plan['day'],endpoint)).fetchone()
                if row and (row['status'] in ['accepted','cancelled','failed'] or row['retry_at']>stamp or row['attempts']>=4): continue
                c.execute("INSERT INTO deliveries(user_id,day,endpoint,status,attempts,retry_at) VALUES(?,?,?,'sending',1,?) ON CONFLICT(user_id,day,endpoint) DO UPDATE SET status='sending',attempts=attempts+1,retry_at=excluded.retry_at",(user,plan['day'],endpoint,stamp+120))
                active=c.execute('SELECT 1 FROM subscriptions WHERE endpoint=? AND user_id=? AND active=1',(endpoint,user)).fetchone()
            if not active or not store.settings(user)['reminders'] or store.plan(user,now)['completed']:
                with store.connection() as c: c.execute("UPDATE deliveries SET status='cancelled' WHERE user_id=? AND day=? AND endpoint=?",(user,plan['day'],endpoint))
                continue
            status='accepted'
            error_kind=None
            try:
                sender(json.loads(sub['data']),{'title':f"今日的日语学习 · {plan['minutes']} 分钟",'body':'词汇复习、教材任务与ACGN 专项练习已经准备好。','url':'/japanese/','tag':f"japanese-{user}-{plan['day']}",
                       'ttl':max(1,int(7200-elapsed)), 'expires_at':scheduled.astimezone(timezone.utc).timestamp()+7200})
                count+=1
            except Exception as error:
                code=getattr(getattr(error,'response',None),'status_code',None)
                status='failed' if code in [400,401,403,404,410] else 'retry'
                if row and row['attempts'] >= 3:
                    status='failed'
                error_kind=f'HTTP {code}' if code else type(error).__name__
                if code in [404,410]:
                    with store.connection() as c: c.execute('UPDATE subscriptions SET active=0 WHERE endpoint=?',(endpoint,))
            with store.connection() as c:
                c.execute('UPDATE deliveries SET status=?,error=? WHERE user_id=? AND day=? AND endpoint=?',(status,error_kind,user,plan['day'],endpoint))
    return count
