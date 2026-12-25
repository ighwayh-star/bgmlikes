import sqlite3
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime,timedelta,timezone
import pytest
from src.japanese.content import UNITS,catalog
from src.japanese.store import LearningStore
from tests.test_japanese import client,store

def test_all_lessons_indexed_and_answers_not_exposed(client):
    response=client.get('/api/japanese/bootstrap').json()
    assert len(response['catalog']['lessons'])==18
    assert len(response['catalog']['units'])==63
    assert {u['lesson'] for u in response['catalog']['units']}==set(range(1,19))
    assert all('answer' not in unit and 'explanation' not in unit for unit in response['catalog']['units'])
    assert 'answer' not in response['plan']['tasks'][1]['unit']

def test_quiz_saved_once_and_corrected_mistake_removed(client,store):
    unit=UNITS[0]
    request={'choice':1-unit['answer'],'request_id':'quiz-request-once-123'}
    first=client.post('/api/japanese/exercises/'+unit['id'],json=request)
    assert first.status_code==200 and first.json()['correct'] is False
    assert client.post('/api/japanese/exercises/'+unit['id'],json=request).json()==first.json()
    assert store.stats(101)['quiz_attempts']==1
    mistakes=client.get('/api/japanese/mistakes').json()['mistakes']
    assert len(mistakes)==1 and mistakes[0]['question']==unit['question']
    result=client.post('/api/japanese/exercises/'+unit['id'],json={'choice':unit['answer'],'request_id':'quiz-correction-456'})
    assert result.json()['correct'] is True
    assert client.get('/api/japanese/mistakes').json()['mistakes']==[]
    assert store.stats(101)['quiz_attempts']==2
    assert store.stats(202)['quiz_attempts']==0

def test_quiz_idempotency_id_cannot_be_reused_for_other_answer(client):
    first={'choice':0,'request_id':'stable-attempt-789'}
    assert client.post('/api/japanese/exercises/'+UNITS[0]['id'],json=first).status_code==200
    first['choice']=1
    assert client.post('/api/japanese/exercises/'+UNITS[0]['id'],json=first).status_code==409

def test_daily_lesson_replacement_preserves_other_tasks(client,store):
    before=client.get('/api/japanese/plans/today').json()
    store.complete(101,before['day'],'review',15)
    unit=next(u for u in UNITS if u['lesson']==18)
    result=client.post('/api/japanese/plans/today/lesson',json={'unit_id':unit['id']}).json()
    assert result['tasks'][1]['unit']['id']==unit['id']
    assert result['tasks'][0]['completed']
    assert result['tasks'][2]['title']==before['tasks'][2]['title']
    store.complete(101,before['day'],'lesson',30)
    assert client.post('/api/japanese/plans/today/lesson',json={'unit_id':UNITS[0]['id']}).status_code==409

def test_reader_progress_and_user_isolation(client,store):
    created=client.post('/api/japanese/materials',json={'title':'reader','text':'最初の段落。\n次の段落。\n最後の段落。'}).json()['id']
    assert len(client.get(f'/api/japanese/materials/{created}').json()['paragraphs'])==3
    assert client.post(f'/api/japanese/materials/{created}/progress',json={'position':2}).json()['position']==2
    assert client.post(f'/api/japanese/materials/{created}/progress',json={'position':1}).json()['position']==2
    assert not client.post(f'/api/japanese/materials/{created}/progress',json={'position':10}).is_success
    assert client.post(f'/api/japanese/materials/{created}/progress',json={'position':3}).json()['finished']
    assert store.stats(101)['readings_finished']==1
    other=client.auth_store.create_session(202)
    from src.auth import SESSION_COOKIE
    from src.japanese.router import csrf_for
    client.cookies.set(SESSION_COOKIE,other.token)
    client.headers['X-CSRF-Token']=csrf_for(other)
    assert client.get(f'/api/japanese/materials/{created}').status_code==404
    assert client.post(f'/api/japanese/materials/{created}/progress',json={'position':1}).status_code==404

def test_private_reading_selected_and_not_replaced_after_completion(client,store):
    first=store.add_material(101,'first','本文。'*20)
    foreign=store.add_material(202,'foreign','本文。'*20)
    assert client.post('/api/japanese/plans/today/reading',json={'material_id':foreign}).status_code==409
    result=client.post('/api/japanese/plans/today/reading',json={'material_id':first}).json()
    assert result['tasks'][2]['material_id']==first
    store.complete(101,result['day'],'reading',10)
    assert client.post('/api/japanese/plans/today/reading',json={'material_id':first}).status_code==409

def test_auto_plan_continues_reading_but_not_notes(store):
    today=datetime.now(timezone.utc)
    reading=store.add_material(101,'reading','読む文章。'*20)
    store.add_material(101,'note','学習メモ。'*20,'note')
    assert store.plan(101,today)['tasks'][2]['material_id']==reading
    reader=store.reader(101,reading)
    store.save_reading(101,reading,len(reader['paragraphs']))
    tomorrow=store.plan(101,today+timedelta(days=1))
    assert 'material_id' not in tomorrow['tasks'][2]

def test_migration_preserves_existing_material(tmp_path):
    path=tmp_path/'old.db'
    with sqlite3.connect(path) as connection:
        connection.execute('CREATE TABLE materials(id INTEGER PRIMARY KEY,user_id INTEGER,title TEXT,text TEXT,created_at REAL)')
        connection.execute("INSERT INTO materials VALUES(1,101,'old','原文',0)")
    upgraded=LearningStore(path)
    assert upgraded.reader(101,1)['material']['text']=='原文'
    assert upgraded.reader(101,1)['material']['kind']=='reading'

def test_concurrent_schema_upgrade_is_safe(tmp_path):
    path=tmp_path/'concurrent.db'
    with ThreadPoolExecutor(max_workers=4) as pool:
        instances=list(pool.map(lambda _:LearningStore(path),range(4)))
    assert len(instances)==4
    assert instances[0].settings(101)['minutes']==30

def test_export_includes_owned_quiz_and_reading_only(store):
    material=store.add_material(101,'owned','本文。')
    store.save_reading(101,material,1)
    store.answer_quiz(101,UNITS[0]['id'],0,'export-attempt-123')
    assert len(store.export(101)['quiz_attempts'])==1
    assert len(store.export(101)['reading_progress'])==1
    assert store.export(202)['quiz_attempts']==[]
    assert store.export(202)['reading_progress']==[]
