"""Temporal, local-only evaluation of user recommendation variants.

Creates an isolated training database from the verified server snapshot. The
held-out evaluation users are excluded from the reference-user matrix. Metadata
is a current snapshot, so this is not a fully historical replay.
"""
from __future__ import annotations

import argparse
from collections import Counter, defaultdict
import json
import math
import os
import random
import re
import sqlite3
import time
import zlib
from pathlib import Path

import numpy as np
import scipy.sparse as sp

import src.recommender as module
from src.bangumi_api import CollectionEntry
from src.config import load_blocklist
from src.recommender import Recommender
from scripts.evaluate import ndcg_recall

SRC = Path('data/collections-server-20261102.db')
CUTOFF = os.environ.get('BGMLIKES_EVAL_CUTOFF', '2026-09-01')
END = os.environ.get('BGMLIKES_EVAL_END', '2026-11-01')
TRAIN = Path(os.environ.get('BGMLIKES_EVAL_TRAIN', 'data/eval-train-20260901-300.db'))
RESULT = Path(os.environ.get('BGMLIKES_EVAL_RESULT', 'experiments/user-refresh-20261102.json'))
SEED = 20261102


def prepare(n):
    src = sqlite3.connect(f'file:{SRC.as_posix()}?mode=ro', uri=True)
    rows = src.execute("""SELECT user_hash,
        sum(CASE WHEN updated_at < ? THEN 1 ELSE 0 END) AS old,
        sum(CASE WHEN updated_at >= ? AND updated_at < ? THEN 1 ELSE 0 END) AS new
        FROM collections_rated_rate WHERE updated_at IS NOT NULL AND updated_at != ''
        GROUP BY user_hash HAVING old >= 30 AND new >= 1 ORDER BY user_hash""",
        (CUTOFF, CUTOFF, END)).fetchall()
    rng = random.Random(SEED)
    selected = sorted(rng.sample([r[0] for r in rows], min(n, len(rows))))
    print(f'eligible={len(rows)}, selected={len(selected)}', flush=True)
    if TRAIN.exists():
        raise RuntimeError(f'{TRAIN} exists; remove only after checking prior run')
    db = sqlite3.connect(TRAIN)
    db.execute('ATTACH DATABASE ? AS source', (str(SRC.resolve()),))
    db.execute('CREATE TABLE eval_users(user_hash TEXT PRIMARY KEY)')
    db.executemany('INSERT INTO eval_users VALUES (?)', [(u,) for u in selected])
    db.execute('CREATE TABLE subjects AS SELECT * FROM source.subjects')
    db.execute('CREATE TABLE subject_relations AS SELECT * FROM source.subject_relations')
    db.execute('CREATE TABLE collections_rated_rate AS SELECT c.* FROM source.collections_rated_rate c WHERE c.updated_at < ? AND c.updated_at != ? AND NOT EXISTS (SELECT 1 FROM eval_users e WHERE e.user_hash=c.user_hash)', (CUTOFF, ''))
    db.execute('CREATE INDEX eval_rated_user ON collections_rated_rate(user_hash)')
    db.execute('CREATE INDEX eval_rated_subject ON collections_rated_rate(subject_id)')
    db.execute('CREATE TABLE eval_history AS SELECT c.* FROM source.collections_rated_rate c JOIN eval_users e ON e.user_hash=c.user_hash WHERE c.updated_at < ? AND c.updated_at != ?', (CUTOFF, ''))
    db.execute('CREATE TABLE eval_future AS SELECT c.* FROM source.collections_rated_rate c JOIN eval_users e ON e.user_hash=c.user_hash WHERE c.updated_at >= ? AND c.updated_at < ?', (CUTOFF, END))
    db.execute('CREATE INDEX eval_hist_user ON eval_history(user_hash)')
    db.execute('CREATE INDEX eval_future_user ON eval_future(user_hash)')
    db.execute('CREATE TABLE historical_pop AS SELECT subject_id,count(*) AS n FROM collections_rated_rate GROUP BY subject_id')
    db.execute('CREATE UNIQUE INDEX hist_pop_sid ON historical_pop(subject_id)')
    db.execute('UPDATE subjects SET fav_done=coalesce((SELECT n FROM historical_pop WHERE subject_id=subjects.id),0)')
    db.commit()
    print('training snapshot ready:', TRAIN, flush=True)


def prepare_random(n, split_count=3):
    """Build random per-user rating holdouts, excluding target users from neighbors."""
    eval_seed = int(os.environ.get('BGMLIKES_EVAL_SEED', SEED))
    src = sqlite3.connect(f'file:{SRC.as_posix()}?mode=ro', uri=True)
    per_group = int(os.environ.get('BGMLIKES_STRATIFIED_PER_GROUP', '0'))
    if per_group:
        eligible = src.execute("""SELECT c.user_hash,
            avg(CASE WHEN CAST(substr(s.date,1,4) AS INTEGER) BETWEEN 1900 AND 2030
                THEN CAST(substr(s.date,1,4) AS INTEGER) END)
            FROM collections_rated_rate c LEFT JOIN subjects s ON s.id=c.subject_id
            GROUP BY c.user_hash HAVING count(*) >= 30
            AND sum(CASE WHEN c.rate >= 6 THEN 1 ELSE 0 END) >= 5
            ORDER BY c.user_hash""").fetchall()
    else:
        eligible = src.execute("""SELECT user_hash FROM collections_rated_rate
            GROUP BY user_hash HAVING count(*) >= 30
            AND sum(CASE WHEN rate >= 6 THEN 1 ELSE 0 END) >= 5
            ORDER BY user_hash""").fetchall()
    excluded_users = set()
    for path in os.environ.get('BGMLIKES_PREPARE_EXCLUDE_USERS_DBS', '').split(','):
        if not path:
            continue
        exclude_db = sqlite3.connect(f'file:{Path(path).as_posix()}?mode=ro', uri=True)
        excluded_users.update(x[0] for x in exclude_db.execute('SELECT user_hash FROM eval_users'))
        exclude_db.close()
    eligible_users = [x[0] for x in eligible if x[0] not in excluded_users]
    strata = {}
    if per_group:
        groups = {'2000-2009': [], '2010-2019': [], '2020-2029': []}
        for u, year in eligible:
            if u in excluded_users or year is None: continue
            group = '2000-2009' if 2000 <= year < 2010 else '2010-2019' if 2010 <= year < 2020 else '2020-2029' if 2020 <= year < 2030 else None
            if group: groups[group].append(u)
        rng = random.Random(eval_seed)
        for group, candidates in groups.items():
            for u in rng.sample(candidates, min(per_group, len(candidates))): strata[u] = group
        selected = sorted(strata)
        print('stratified selection:', {g: {'eligible':len(v), 'selected':sum(s==g for s in strata.values())} for g,v in groups.items()}, flush=True)
    else:
        selected = sorted(random.Random(eval_seed).sample(
            eligible_users, min(n, len(eligible_users))))
    print(f'random-holdout eligible={len(eligible_users)}, selected={len(selected)}, excluded={len(excluded_users)}, splits={split_count}', flush=True)
    if TRAIN.exists():
        raise RuntimeError(f'{TRAIN} exists; remove only after checking prior run')
    db = sqlite3.connect(TRAIN)
    db.execute('ATTACH DATABASE ? AS source', (str(SRC.resolve()),))
    db.execute('CREATE TABLE eval_users(user_hash TEXT PRIMARY KEY)')
    db.executemany('INSERT INTO eval_users VALUES (?)', [(u,) for u in selected])
    if per_group:
        db.execute('CREATE TABLE eval_sample_strata(user_hash TEXT PRIMARY KEY, selection_stratum TEXT NOT NULL)')
        db.executemany('INSERT INTO eval_sample_strata VALUES (?,?)', sorted(strata.items()))
    db.execute('CREATE TABLE subjects AS SELECT * FROM source.subjects')
    db.execute('CREATE TABLE subject_relations AS SELECT * FROM source.subject_relations')
    db.execute('''CREATE TABLE collections_rated_rate AS
        SELECT c.* FROM source.collections_rated_rate c
        WHERE NOT EXISTS (SELECT 1 FROM eval_users e WHERE e.user_hash=c.user_hash)''')
    db.execute('CREATE INDEX eval_rated_user ON collections_rated_rate(user_hash)')
    db.execute('CREATE INDEX eval_rated_subject ON collections_rated_rate(subject_id)')
    db.execute('''CREATE TABLE eval_train_split(
        user_hash TEXT, split_no INTEGER, subject_id INTEGER, rate INTEGER, updated_at TEXT)''')
    db.execute('''CREATE TABLE eval_test_split(
        user_hash TEXT, split_no INTEGER, subject_id INTEGER, rate INTEGER, updated_at TEXT)''')
    source_rows = {u: src.execute('''SELECT subject_id,rate,updated_at
        FROM collections_rated_rate WHERE user_hash=? ORDER BY subject_id''', (u,)).fetchall()
        for u in selected}
    train_rows, test_rows = [], []
    for split_no in range(split_count):
        rng = random.Random(eval_seed + 1009 * (split_no + 1))
        for u in selected:
            rows = list(source_rows[u])
            test_n = max(1, round(len(rows) * .2))
            for _ in range(100):
                rng.shuffle(rows)
                test = rows[:test_n]
                if any(int(x[1]) >= 6 for x in test):
                    break
            train = rows[test_n:]
            train_rows.extend((u, split_no, int(sid), int(rate), ts or '') for sid, rate, ts in train)
            test_rows.extend((u, split_no, int(sid), int(rate), ts or '') for sid, rate, ts in test)
    db.executemany('INSERT INTO eval_train_split VALUES (?,?,?,?,?)', train_rows)
    db.executemany('INSERT INTO eval_test_split VALUES (?,?,?,?,?)', test_rows)
    db.execute('CREATE INDEX eval_train_user_split ON eval_train_split(user_hash,split_no)')
    db.execute('CREATE INDEX eval_test_user_split ON eval_test_split(user_hash,split_no)')
    db.execute('CREATE TABLE historical_pop AS SELECT subject_id,count(*) AS n FROM collections_rated_rate GROUP BY subject_id')
    db.execute('CREATE UNIQUE INDEX hist_pop_sid ON historical_pop(subject_id)')
    db.execute('UPDATE subjects SET fav_done=coalesce((SELECT n FROM historical_pop WHERE subject_id=subjects.id),0)')
    db.commit()
    db.close(); src.close()
    print('random-holdout training snapshot ready:', TRAIN, flush=True)


def entry(sid, rate, ts):
    return CollectionEntry(int(sid), 'done', float(rate), [], '', ts or '')


def rerank_personal_era(recs, history, user_mean, recommender, *, bucket_years=10,
                        shrink=8.0, mix=.1, statistic='mean', genre_interaction=False,
                        only_before_year=None, positive_only=False):
    """Rerank CF candidates with a shrunk user-specific release-era residual."""
    grouped = {}
    for sid, rate, _ts in history:
        item_idx = recommender._iidx.get(sid)
        if item_idx is None:
            continue
        year = int(recommender._item_year[item_idx])
        if year <= 0:
            continue
        decade_bin = year // bucket_years
        residual = float(rate) - user_mean
        meta = recommender.subject_meta[sid]
        if genre_interaction:
            tags = set(meta.get('meta_tags') or [])
            if not tags:
                continue
            for tag in tags:
                grouped.setdefault((decade_bin, tag), []).append(residual)
        else:
            grouped.setdefault(decade_bin, []).append(residual)
    preferences = {}
    for key, values in grouped.items():
        center = float(np.median(values) if statistic == 'median' else np.mean(values))
        evidence = len(values) / (len(values) + shrink)
        preferences[key] = float(np.clip(center / 2.5, -1.0, 1.0) * evidence)
    scores = [x.score for x in recs]
    scale = float(np.percentile(np.abs(scores), 90)) if scores else 0.0
    def preference(item):
        item_idx = recommender._iidx[item.subject_id]
        year = int(recommender._item_year[item_idx])
        if year <= 0:
            return 0.0
        if only_before_year is not None and year >= only_before_year:
            return 0.0
        year_bin = year // bucket_years
        if not genre_interaction:
            value = preferences.get(year_bin, 0.0)
            return max(0.0, value) if positive_only else value
        tags = set(recommender.subject_meta[item.subject_id].get('meta_tags') or [])
        values = [preferences[(year_bin, tag)] for tag in tags if (year_bin, tag) in preferences]
        value = float(np.mean(values)) if values else 0.0
        return max(0.0, value) if positive_only else value
    return sorted(recs, key=lambda x: -(x.score + mix * scale * preference(x)))[:10]


PERSONAL_ERA_SPECS = {
    'personal_era5': dict(bucket_years=10, shrink=8, mix=.05),
    'personal_era10': dict(bucket_years=10, shrink=8, mix=.10),
    'personal_era20': dict(bucket_years=10, shrink=8, mix=.20),
    'era5y_w10': dict(bucket_years=5, shrink=8, mix=.10),
    'era20y_w10': dict(bucket_years=20, shrink=8, mix=.10),
    'era10y_k4': dict(bucket_years=10, shrink=4, mix=.10),
    'era10y_k16': dict(bucket_years=10, shrink=16, mix=.10),
    'era10y_median': dict(bucket_years=10, shrink=8, mix=.10, statistic='median'),
    'era10y_genre': dict(bucket_years=10, shrink=8, mix=.05, genre_interaction=True),
    'backcatalog_10pct': dict(bucket_years=10, shrink=8, mix=.10, only_before_year=2020, positive_only=True),
    'backcatalog_5pct': dict(bucket_years=10, shrink=8, mix=.05, only_before_year=2020, positive_only=True),
    'backcatalog_k4': dict(bucket_years=10, shrink=4, mix=.10, only_before_year=2020, positive_only=True),
    'pre2010_10pct': dict(bucket_years=10, shrink=8, mix=.10, only_before_year=2010, positive_only=True),
}


def rerank_personal_popularity(recs, profile, recommender, *, mix=.05, prior_strength=20.0):
    """Rerank by neighborhood-vs-global item prevalence, with Bayesian smoothing."""
    taste = [e for e in profile if e.rate > recommender._taste_min_rate]
    if not taste:
        return recs[:10]
    q = module.encode_profile(
        [e.subject_id for e in taste], recommender._iidx, recommender._idf,
        weights=[(float(e.rate)-recommender._rate_center)*module._recency_weight(e.updated_at)
                 for e in taste])
    norm = float(np.linalg.norm(q))
    if norm <= 1e-12:
        return recs[:10]
    sim = np.asarray(recommender._Bn @ (q / norm)).ravel()
    k = min(recommender._knn, len(sim))
    idx = np.argpartition(-sim, k-1)[:k]
    weights = np.maximum(sim[idx], 0.0)
    total_weight = float(weights.sum())
    if total_weight <= 1e-12:
        return recs[:10]
    presence = recommender._A[idx].copy()
    presence.data[:] = 1.0
    local_count = np.asarray((sp.csr_matrix(weights.reshape(1,-1)) @ presence).toarray()).ravel()
    global_count = getattr(recommender, '_eval_global_count', None)
    if global_count is None:
        global_count = np.asarray((recommender._A != 0).sum(axis=0)).ravel()
        recommender._eval_global_count = global_count
    global_p = (global_count + 1.0) / (recommender._A.shape[0] + 2.0)
    local_p = (local_count + prior_strength*global_p) / (total_weight + prior_strength)
    lift = np.log((local_p + 1e-9) / (global_p + 1e-9))
    item_idxs = np.asarray([recommender._iidx[x.subject_id] for x in recs], dtype=int)
    candidate_lift = lift[item_idxs]
    lift_scale = float(np.percentile(np.abs(candidate_lift), 90)) if len(candidate_lift) else 0.0
    score_scale = float(np.percentile(np.abs([x.score for x in recs]), 90)) if recs else 0.0
    if lift_scale <= 1e-12 or score_scale <= 1e-12:
        return recs[:10]
    normalized = np.clip(candidate_lift / lift_scale, -1.0, 1.0)
    return [x for _,x in sorted(zip([x.score + mix*score_scale*v for x,v in zip(recs,normalized)],recs),
                                 key=lambda pair: -pair[0])[:10]]


def rerank_slate_calibrated(recs, profile, user_mean, recommender, *, mix=.05):
    """Greedy list calibration to the user's positively preferred release decades."""
    preference = {}
    for e in profile:
        item_idx = recommender._iidx.get(e.subject_id)
        if item_idx is None:
            continue
        year = int(recommender._item_year[item_idx])
        if year <= 0:
            continue
        preference[(year//10)*10] = preference.get((year//10)*10, 0.0) + max(0.0,float(e.rate)-user_mean)
    total = sum(preference.values())
    if total <= 1e-12:
        return recs[:10]
    target = {era:value/total for era,value in preference.items()}
    scale = float(np.percentile(np.abs([x.score for x in recs]),90)) if recs else 0.0
    if scale <= 1e-12:
        return recs[:10]
    remaining = list(recs); chosen=[]; counts=Counter()
    for _ in range(min(10,len(remaining))):
        n=len(chosen)
        def adjusted(item):
            year=int(recommender._item_year[recommender._iidx[item.subject_id]])
            era=(year//10)*10 if year>0 else -1
            deficit=target.get(era,0.0)-(counts[era]/max(n,1) if n else 0.0)
            return item.score + mix*scale*deficit
        best=max(remaining,key=adjusted)
        chosen.append(best); remaining.remove(best)
        year=int(recommender._item_year[recommender._iidx[best.subject_id]])
        counts[(year//10)*10 if year>0 else -1]+=1
    return chosen


PERSONAL_POP_SPECS = {'personal_pop05':dict(mix=.05),'personal_pop10':dict(mix=.10),
                      'deployed_pop05':dict(mix=.05),'deployed_pop10':dict(mix=.10)}
SLATE_CALIBRATION_SPECS = {'slate_calib05':dict(mix=.05),'slate_calib10':dict(mix=.10),
                           'deployed_slate05':dict(mix=.05),'deployed_slate10':dict(mix=.10)}
YEAR_COMPRESSION_SPECS = {'deployed_center25':dict(mix=.25),'deployed_center50':dict(mix=.50),
                          'deployed_center100':dict(mix=1.00)}

CONTENT_RECALL_SPECS = {
    'content_summary_top100_mix10': dict(include_tags=False, extra_n=100, mix=.10),
    'content_summarytag_top100_mix10': dict(include_tags=True, extra_n=100, mix=.10),
    'content_summarytag_top300_mix10': dict(include_tags=True, extra_n=300, mix=.10),
    'content_summarytag_top100_mix20': dict(include_tags=True, extra_n=100, mix=.20),
}


_CONTENT_TOKEN_RE = re.compile(r'[a-z0-9]+|[\u3400-\u9fff\u3040-\u30ffー]+', re.I)


def _content_feature_ids(text, tags, *, include_tags, n_features=1 << 18):
    """Language-light hashed character ngrams for Chinese/Japanese summaries."""
    mask=n_features-1
    for token in _CONTENT_TOKEN_RE.findall(text.lower()):
        if token[0].isascii():
            grams=[f'w:{token}']
            grams.extend(f'a{n}:{token[i:i+n]}' for n in (3,4) for i in range(max(0,len(token)-n+1)))
        else:
            grams=[f'c{n}:{token[i:i+n]}' for n in (2,3,4) for i in range(max(0,len(token)-n+1))]
        for gram in grams:
            yield zlib.crc32(gram.encode('utf-8')) & mask
    if include_tags:
        for tag in tags:
            gram='tag:'+str(tag).lower()
            yield zlib.crc32(gram.encode('utf-8')) & mask


def build_content_matrix(db_path, recommender, *, include_tags=True, n_features=1 << 18):
    """Build train-independent item summary/tag TF-IDF rows for local recall trials."""
    db=sqlite3.connect(f'file:{Path(db_path).as_posix()}?mode=ro',uri=True)
    source={int(sid):(name_cn or '',name or '',summary or '',json.loads(meta_tags) if meta_tags else [])
            for sid,name_cn,name,summary,meta_tags in db.execute(
                'SELECT id,name_cn,name,summary,meta_tags FROM subjects')}
    db.close()
    documents=[]
    df=np.zeros(n_features,dtype=np.uint32)
    for sid in recommender._items:
        name_cn,name,summary,tags=source.get(sid,('','','',[]))
        text=' '.join((name_cn,name,summary))
        ids=list(_content_feature_ids(text,tags,include_tags=include_tags,n_features=n_features))
        documents.append((text,tags))
        if ids:
            df[np.unique(ids)]+=1
    valid=(df>=2)&(df<=5000)
    idf=np.zeros(n_features,dtype=np.float32)
    idf[valid]=np.log((len(recommender._items)+1)/(df[valid]+1)).astype(np.float32)+1.0
    blocks=[]; row_data=[]; row_indices=[]; row_ptr=[0]; chunk_rows=0
    for text,tags in documents:
        counts=Counter(_content_feature_ids(text,tags,include_tags=include_tags,n_features=n_features))
        cols=np.fromiter((j for j in counts if valid[j]),dtype=np.int32)
        vals=np.fromiter(((1.0+math.log(counts[int(j)]))*idf[j] for j in cols),dtype=np.float32)
        norm=float(np.linalg.norm(vals))
        if norm>1e-12: vals/=norm
        row_indices.extend(cols.tolist()); row_data.extend(vals.tolist()); row_ptr.append(len(row_data))
        chunk_rows+=1
        if chunk_rows==1000:
            blocks.append(sp.csr_matrix((np.asarray(row_data,dtype=np.float32),
                                        np.asarray(row_indices,dtype=np.int32),
                                        np.asarray(row_ptr,dtype=np.int32)),
                                       shape=(chunk_rows,n_features)))
            row_data=[]; row_indices=[]; row_ptr=[0]; chunk_rows=0
    if chunk_rows:
        blocks.append(sp.csr_matrix((np.asarray(row_data,dtype=np.float32),
                                    np.asarray(row_indices,dtype=np.int32),
                                    np.asarray(row_ptr,dtype=np.int32)),
                                   shape=(chunk_rows,n_features)))
    return sp.vstack(blocks,format='csr') if blocks else sp.csr_matrix((0,n_features),dtype=np.float32)


def content_profile_scores(profile, q, recommender, content_matrix):
    indices=np.asarray([recommender._iidx[e.subject_id] for e in profile
                        if e.subject_id in recommender._iidx],dtype=np.int64)
    if not len(indices): return np.zeros(len(recommender._items),dtype=np.float32)
    weights=np.maximum(q[indices],0.0)
    query=np.asarray(content_matrix[indices].T @ weights).ravel()
    norm=float(np.linalg.norm(query))
    if norm<=1e-12: return np.zeros(len(recommender._items),dtype=np.float32)
    return np.asarray(content_matrix @ (query/norm)).ravel()


def rerank_year_compression(recs, user_year, recommender, *, mix=.5, center_year=2014.0):
    """Parity control: symmetrically reward candidate years across the global center."""
    if not recs or user_year <= 0:
        return recs[:10]
    scale=float(np.percentile(np.abs([x.score for x in recs]),90))
    if scale <= 1e-12:
        return recs[:10]
    user_offset=user_year-center_year
    def adjusted(item):
        year=int(recommender._item_year[recommender._iidx[item.subject_id]])
        if year <= 0:
            return item.score
        # Users above/below the center get a small reciprocal preference for
        # candidates on the other side. This intentionally uses year as a control.
        cross=-user_offset*(year-center_year)/(15.0*15.0)
        return item.score+mix*scale*cross
    return sorted(recs,key=adjusted,reverse=True)[:10]


def experiment():
    t = time.time()
    db = sqlite3.connect(TRAIN)
    is_random = db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='eval_train_split'").fetchone() is not None
    eval_seed = int(os.environ.get('BGMLIKES_EVAL_SEED', SEED))
    users = [x[0] for x in db.execute('SELECT user_hash FROM eval_users ORDER BY user_hash')]
    excluded_users_dbs = os.environ.get('BGMLIKES_EVAL_EXCLUDE_USERS_DBS', os.environ.get('BGMLIKES_EVAL_EXCLUDE_USERS_DB', '')).split(',')
    if is_random and any(excluded_users_dbs):
        excluded_users = set()
        for path in excluded_users_dbs:
            if not path:
                continue
            exclude = sqlite3.connect(f'file:{Path(path).as_posix()}?mode=ro', uri=True)
            excluded_users.update(x[0] for x in exclude.execute('SELECT user_hash FROM eval_users'))
            exclude.close()
        users = [u for u in users if u not in excluded_users]
    eval_role = os.environ.get('BGMLIKES_EVAL_USER_ROLE', 'all')
    if is_random and eval_role != 'all':
        role_rng = random.Random(eval_seed + 991)
        shuffled_users = users[:]
        role_rng.shuffle(shuffled_users)
        dev_users = set(shuffled_users[:200])
        confirm_users = set(shuffled_users[200:])
        users = [u for u in users if u in (dev_users if eval_role == 'dev' else confirm_users)]
    cases = []
    if is_random:
        for split_no in range(3):
            for u in users:
                h = db.execute('SELECT subject_id,rate,updated_at FROM eval_train_split WHERE user_hash=? AND split_no=?', (u, split_no)).fetchall()
                f = db.execute('SELECT subject_id,rate FROM eval_test_split WHERE user_hash=? AND split_no=?', (u, split_no)).fetchall()
                cases.append((u, h, {sid for sid, rate in f if rate >= 6}))
    else:
        for u in users:
            h = db.execute('SELECT subject_id,rate,updated_at FROM eval_history WHERE user_hash=? ORDER BY updated_at', (u,)).fetchall()
            f = db.execute('SELECT subject_id,rate FROM eval_future WHERE user_hash=?', (u,)).fetchall()
            cases.append((u, h, {sid for sid, rate in f if rate >= 6}))
    db.close()
    r = Recommender(TRAIN, df_min_rated=300, rate_center=5, idf_in_score=False,
                    era_gap_beta=0, era_gap_year_span=30, era_gap_shape='log', site_blocked=load_blocklist())
    print('loaded:', r.stats(), 'elapsed', int(time.time()-t), flush=True)
    configured_content=os.environ.get('BGMLIKES_EVAL_CONFIGS')
    requested_content=(set(CONTENT_RECALL_SPECS) if not configured_content else
                       {x for x in configured_content.split(',') if x in CONTENT_RECALL_SPECS})
    content_matrices={}
    for include_tags in sorted({CONTENT_RECALL_SPECS[x]['include_tags'] for x in requested_content}):
        content_matrices[include_tags]=build_content_matrix(TRAIN,r,include_tags=include_tags)
        print('content matrix:',include_tags,content_matrices[include_tags].shape,
              'nnz',content_matrices[include_tags].nnz,flush=True)
    user_profile_years = defaultdict(list)
    for case_user, history, _future in cases:
        ys = [int(r._item_year[r._iidx[sid]]) for sid, _, _ in history
              if sid in r._iidx and int(r._item_year[r._iidx[sid]]) > 0]
        if ys:
            user_profile_years[case_user].append(float(np.mean(ys)))
    user_era_group_by_user = {}
    for case_user, split_means in user_profile_years.items():
        avg_year = float(np.mean(split_means))
        if 2000 <= avg_year < 2010:
            user_era_group_by_user[case_user] = '2000-2009'
        elif 2010 <= avg_year < 2020:
            user_era_group_by_user[case_user] = '2010-2019'
        elif 2020 <= avg_year < 2030:
            user_era_group_by_user[case_user] = '2020-2029'
        else:
            user_era_group_by_user[case_user] = 'other'
    original_score = module.score_items
    baseline_rank_cap = r._rank_cap
    overlap = r._A.copy(); overlap.data[:] = 1
    # Bridge-user candidates are measured as a neighbor's high-rated, currently
    # unobserved works inside the same legal recommendation pool.  This affects
    # only the experimental scoring wrappers below; production code is untouched.
    bridge_pool = (r._pop_rank <= r._rank_cap) & r._is_jp & ~r._is_side_content & ~r._nsfw
    bridge_pool &= r._first_idx == np.arange(len(r._items))
    if r._blocked_idx:
        bridge_pool[np.fromiter(r._blocked_idx, dtype=int)] = False
    bridge_columns = np.flatnonzero(bridge_pool)
    bridge_positive = r._A[:, bridge_columns].tocsr()
    bridge_positive.data = (bridge_positive.data >= 6).astype(np.float32)
    bridge_positive.eliminate_zeros()
    bridge_total = np.diff(bridge_positive.indptr).astype(float)
    bridge_known = np.array([], dtype=int)

    def bridge_score(Bn, A, log_pop, q, blend_lambda, min_profile, *, knn=None, mode='weight', alpha=.05):
        if np.count_nonzero(q) < min_profile:
            return original_score(Bn, A, log_pop, q, blend_lambda, min_profile, knn=knn)
        sim = np.asarray(Bn @ (q / np.linalg.norm(q))).ravel()
        k = min(knn or 200, len(sim))
        known_cols = np.searchsorted(bridge_columns, bridge_known)
        valid = (known_cols < len(bridge_columns))
        if len(bridge_columns):
            valid &= bridge_columns[np.minimum(known_cols, len(bridge_columns)-1)] == bridge_known
        known_cols = known_cols[valid]
        unseen = bridge_total.copy()
        if len(known_cols):
            unseen -= np.asarray(bridge_positive[:, known_cols].getnnz(axis=1)).ravel()
        log_count = np.log1p(np.maximum(unseen, 0.0))
        cap = float(np.quantile(log_count, .95)) if len(log_count) else 0.0
        coverage = np.clip(log_count / cap, 0.0, 1.0) if cap > 1e-12 else np.zeros_like(log_count)
        if mode == 'tie':
            order = np.lexsort((-coverage, -np.round(sim, 3)))
            idx = order[:k]
            weights = sim[idx]
        elif mode == 'expand':
            pool_k = min(2 * k, len(sim))
            pool = np.argpartition(-sim, pool_k - 1)[:pool_k]
            rank_score = sim[pool] + alpha * np.maximum(sim[pool], 0.0) * coverage[pool]
            chosen = np.argpartition(-rank_score, k - 1)[:k]
            idx = pool[chosen]
            base = sim[idx]
            positive = np.maximum(base, 0.0)
            adjusted = positive * (1.0 + alpha * coverage[idx])
            if adjusted.sum() > 1e-12:
                adjusted *= positive.sum() / adjusted.sum()
            weights = np.where(base > 0, adjusted, base)
        else:
            idx = np.argpartition(-sim, k - 1)[:k]
            base = sim[idx]
            positive = np.maximum(base, 0.0)
            adjusted = positive * (1.0 + alpha * coverage[idx])
            if adjusted.sum() > 1e-12:
                adjusted *= positive.sum() / adjusted.sum()
            weights = np.where(base > 0, adjusted, base)
        return np.asarray(weights @ A[idx]).ravel() + blend_lambda * log_pop
    def shrink(Bn, A, log_pop, q, blend_lambda, min_profile, *, knn=None):
        if np.count_nonzero(q) < min_profile:
            return log_pop.copy()
        sim = np.asarray(Bn @ (q / np.linalg.norm(q))).ravel()
        common = np.asarray(overlap @ (q != 0).astype(float)).ravel()
        sim *= common / (common + 20.0)
        idx = np.argpartition(-sim, knn)[:knn]
        return np.asarray(sim[idx] @ A[idx]).ravel() + blend_lambda * log_pop
    def cold_content(Bn, A, log_pop, q, blend_lambda, min_profile, *, knn=None):
        tag = np.asarray(r._tag_P.T @ q).ravel()
        norm = np.linalg.norm(tag)
        sim = np.asarray(r._tag_Pn @ (tag / norm)).ravel() if norm else np.zeros_like(log_pop)
        return .5 * sim + .5 * (log_pop / max(float(log_pop.max()), 1e-9))
    col_norm = np.sqrt(np.asarray(r._A.multiply(r._A).sum(axis=0)).ravel())
    def item_cf(Bn, A, log_pop, q, blend_lambda, min_profile, *, knn=None):
        if np.count_nonzero(q) < min_profile:
            return log_pop.copy()
        normalized = np.divide(q, col_norm, out=np.zeros_like(q), where=col_norm>0)
        scores = np.asarray(A.T @ (A @ normalized)).ravel()
        return np.divide(scores, col_norm, out=np.zeros_like(scores), where=col_norm>0)
    # Separate item-item co-positive recall, computed only from reference users.
    # It is blended after the same popularity normalization used by production.
    positive_matrix = r._A.copy()
    positive_matrix.data = (positive_matrix.data >= 6).astype(np.float32)
    positive_matrix.eliminate_zeros()
    positive_transpose = positive_matrix.T.tocsr()
    positive_norm = np.sqrt(np.asarray(positive_matrix.getnnz(axis=0)).ravel())
    item_evidence = {'affinity': np.zeros(len(r._items)), 'co_pairs': np.zeros(len(r._items))}
    tag_evidence = {'affinity': np.zeros(len(r._items))}
    def pool_tag_score(Bn,A,log_pop,q,blend_lambda,min_profile,*,knn=None):
        tag_profile=np.asarray(r._tag_P.T @ q).ravel()
        norm=float(np.linalg.norm(tag_profile))
        tag_evidence['affinity']=(np.asarray(r._tag_Pn @ (tag_profile/norm)).ravel()
                                  if norm>1e-12 else np.zeros_like(q))
        return original_score(Bn,A,log_pop,q,blend_lambda,min_profile,knn=knn)
    def item_blend(Bn, A, log_pop, q, blend_lambda, min_profile, *, knn=None, mix=.10):
        raw = original_score(Bn,A,log_pop,q,blend_lambda,min_profile,knn=knn)
        return blend_item_evidence(raw, q, mix=mix, min_profile=min_profile)
    def blend_item_evidence(raw, q, *, mix=.20, min_profile=5):
        if np.count_nonzero(q) < min_profile:
            item_evidence['affinity'] = np.zeros_like(q)
            item_evidence['co_pairs'] = np.zeros_like(q)
            return raw
        seeds=np.maximum(q,0.0)
        total=float(seeds.sum())
        if total <= 1e-12:
            item_evidence['affinity'] = np.zeros_like(q)
            item_evidence['co_pairs'] = np.zeros_like(q)
            return raw
        weighted=np.divide(seeds/total,positive_norm,out=np.zeros_like(q),where=positive_norm>0)
        affinity=np.asarray(positive_transpose @ (positive_matrix @ weighted)).ravel()
        affinity=np.divide(affinity,positive_norm,out=np.zeros_like(affinity),where=positive_norm>0)
        copairs=np.asarray(positive_transpose @ (positive_matrix @ (seeds>0).astype(float))).ravel()
        item_evidence['affinity']=affinity
        item_evidence['co_pairs']=copairs
        pool=(r._pop_rank <= baseline_rank_cap)
        positive_affinity=affinity[pool & (affinity>0)]
        if not len(positive_affinity): return raw
        norm=float(np.percentile(positive_affinity,90))
        base_scale=float(np.percentile((raw/(r._df+1))[pool],90))
        if norm <= 1e-12 or base_scale <= 0: return raw
        extra=mix*base_scale*np.clip(affinity/norm,0.0,3.0)
        return raw+extra*(r._df+1)
    tag_user = (r._positive_items @ r._tag_P).tocsr()
    tag_user_norm = np.sqrt(np.asarray(tag_user.multiply(tag_user).sum(axis=1)).ravel())
    tag_user_inv = np.divide(1.0, tag_user_norm, out=np.zeros_like(tag_user_norm), where=tag_user_norm>0)
    tag_user = (sp.diags(tag_user_inv) @ tag_user).tocsr()
    def tag_neighbor_score(Bn, A, log_pop, q, blend_lambda, min_profile, *, knn=None, mix=.20):
        if np.count_nonzero(q) < min_profile:
            return blend_item_evidence(log_pop.copy(), q, mix=.20, min_profile=min_profile)
        qn=q/(np.linalg.norm(q)+1e-12)
        sim=np.asarray(Bn @ qn).ravel()
        target=np.asarray(r._tag_P.T @ np.maximum(q,0.0)).ravel()
        target_norm=float(np.linalg.norm(target))
        tag_sim=np.asarray(tag_user @ (target/target_norm)).ravel() if target_norm>1e-12 else np.zeros_like(sim)
        def percentile_rank(values):
            order=np.argsort(-values,kind='stable')
            ranks=np.empty(len(values),dtype=np.float64); ranks[order]=np.arange(len(values))
            return 1.0-ranks/max(len(values)-1,1)
        fused=(1.0-mix)*percentile_rank(sim)+mix*percentile_rank(tag_sim)
        k=min(knn or 200,len(sim))
        idx=np.argpartition(-fused,k-1)[:k]
        cf_scale=float(np.percentile(np.maximum(sim,0.0),90))
        weights=(1.0-mix)*sim[idx]+mix*tag_sim[idx]*cf_scale
        original_mass=float(np.abs(sim[idx]).sum())
        new_mass=float(np.abs(weights).sum())
        if new_mass>1e-12: weights*=original_mass/new_mass
        raw=np.asarray(weights @ A[idx]).ravel()+blend_lambda*log_pop
        return blend_item_evidence(raw,q,mix=.20,min_profile=min_profile)
    def weighted_average(Bn, A, log_pop, q, blend_lambda, min_profile, *, knn=None):
        if np.count_nonzero(q) < min_profile:
            return log_pop.copy()
        sim=np.asarray(Bn @ (q / np.linalg.norm(q))).ravel()
        k=min(knn or 200,len(sim))
        idx=np.argpartition(-sim,k-1)[:k]
        weights=np.maximum(sim[idx],0.0)
        rated=A[idx].copy()
        rated.data[:]=1.0
        denom=np.asarray((sp.csr_matrix(weights.reshape(1,-1)) @ rated).toarray()).ravel()
        numerator=np.asarray((sp.csr_matrix(weights.reshape(1,-1)) @ A[idx]).toarray()).ravel()
        return np.divide(numerator,denom,out=np.zeros_like(numerator),where=denom>1e-12)
    def weighted_average_shrink(Bn, A, log_pop, q, blend_lambda, min_profile, *, knn=None):
        estimate=weighted_average(Bn,A,log_pop,q,blend_lambda,min_profile,knn=knn)
        # Five pseudo-observations at the neutral 5/10 score stabilize thin support.
        sim=np.asarray(Bn @ (q / (np.linalg.norm(q)+1e-12))).ravel()
        idx=np.argpartition(-sim,min(knn or 200,len(sim))-1)[:min(knn or 200,len(sim))]
        weights=np.maximum(sim[idx],0.0)
        rated=A[idx].copy(); rated.data[:]=1.0
        denom=np.asarray((sp.csr_matrix(weights.reshape(1,-1)) @ rated).toarray()).ravel()
        return (estimate*denom+25.0)/(denom+5.0)
    def adjusted_prediction(Bn, A, log_pop, q, blend_lambda, min_profile, *, knn=None, shrink=0.0):
        """Neighborhood prediction from each neighbor's centered rating residual."""
        if np.count_nonzero(q) < min_profile:
            return log_pop.copy()
        sim=np.asarray(Bn @ (q / np.linalg.norm(q))).ravel()
        k=min(knn or 200,len(sim))
        idx=np.argpartition(-sim,k-1)[:k]
        matrix=A[idx].tocsr()
        support=np.diff(matrix.indptr)
        means=np.divide(np.asarray(matrix.sum(axis=1)).ravel(),support,
                        out=np.zeros(len(idx)),where=support>0)
        residual=matrix.copy()
        residual.data-=np.repeat(means,support)
        presence=matrix.copy(); presence.data[:]=1.0
        weights=sim[idx]
        row=sp.csr_matrix(weights.reshape(1,-1))
        numerator=np.asarray((row @ residual).toarray()).ravel()
        denominator=np.asarray((sp.csr_matrix(np.abs(weights).reshape(1,-1)) @ presence).toarray()).ravel()
        prior=float(getattr(r,'_eval_target_mean',5.0))
        return prior + np.divide(numerator,denominator+shrink,
                                 out=np.zeros_like(numerator),where=(denominator+shrink)>1e-12)
    def blended_correction(Bn,A,log_pop,q,blend_lambda,min_profile,*,knn=None,mix=0.1,shrink=5.0):
        """Keep the production CF score; add a small, per-user scaled residual signal."""
        base=original_score(Bn,A,log_pop,q,blend_lambda,min_profile,knn=knn)
        if np.count_nonzero(q)<min_profile:
            return base
        prediction=adjusted_prediction(Bn,A,log_pop,q,blend_lambda,min_profile,
                                       knn=knn,shrink=shrink)
        residual=prediction-float(getattr(r,'_eval_target_mean',5.0))
        base_scale=float(np.percentile(np.abs(base),90))
        residual_scale=float(np.percentile(np.abs(residual),90))
        if residual_scale<=1e-12 or base_scale<=1e-12:
            return base
        return base+mix*(base_scale/residual_scale)*residual
    # Small BPR-MF feasibility baseline; reference users with score >= 6 are
    # positives, unobserved pairs sampled as negatives. Evaluation users are
    # folded in from their historical positive entries, with item vectors fixed.
    rng_bpr=np.random.default_rng(SEED)
    Aref=r._A
    positive=np.flatnonzero(Aref.data>=6)
    U=rng_bpr.normal(0,.08,(Aref.shape[0],24)).astype(np.float32)
    V=rng_bpr.normal(0,.08,(Aref.shape[1],24)).astype(np.float32)
    if os.environ.get('BGMLIKES_SKIP_BPR') != '1':
        for step in range(1200):
            ix=rng_bpr.choice(positive,4096)
            uu=np.searchsorted(Aref.indptr,ix,side='right')-1
            ii=Aref.indices[ix]
            jj=rng_bpr.integers(0,Aref.shape[1],len(ix))
            for _ in range(4):
                observed=np.asarray(Aref[uu,jj]).ravel()>0
                if not observed.any(): break
                jj[observed]=rng_bpr.integers(0,Aref.shape[1],int(observed.sum()))
            good=np.asarray(Aref[uu,jj]).ravel()==0
            uu,ii,jj=uu[good],ii[good],jj[good]
            u,i,j=U[uu],V[ii],V[jj]
            g=1/(1+np.exp(np.clip(np.sum(u*(i-j),axis=1),-30,30)))
            lr=.04
            np.add.at(U,uu,lr*(g[:,None]*(i-j)-.001*u))
            np.add.at(V,ii,lr*(g[:,None]*u-.001*i))
            np.add.at(V,jj,lr*(-g[:,None]*u-.001*j))
        print('BPR training sampled updates:',1200*4096,flush=True)
    def bpr(Bn,A,log_pop,q,blend_lambda,min_profile,*,knn=None):
        positive_ix=np.flatnonzero(q>0)
        if len(positive_ix)<5: return log_pop.copy()
        rng=np.random.default_rng(SEED+int(positive_ix.sum()))
        z=np.zeros(V.shape[1],dtype=np.float32)
        for _ in range(100):
            pp=rng.choice(positive_ix,32)
            nn=rng.integers(0,len(q),32)
            nn=nn[q[nn]==0]
            if len(nn)==0: continue
            pp=pp[:len(nn)]
            d=V[pp]-V[nn]
            g=1/(1+np.exp(np.clip(d @ z,-30,30)))
            z += .1*(np.mean(g[:,None]*d,axis=0)-.005*z)
        return np.asarray(V @ z,dtype=float)
    # Per-user mean, shrunk towards 5 by 20 observations; preserve IDF and normalization.
    A = r._A
    lengths = np.diff(A.indptr)
    means = (np.asarray(A.sum(axis=1)).ravel() + 100.0) / (lengths + 20.0)
    B = A.copy(); B.data = (B.data - np.repeat(means, lengths)) * r._idf[B.indices]
    norms = np.sqrt(np.asarray(B.multiply(B).sum(axis=1)).ravel())
    Bmean = (sp.diags(np.divide(1, norms, out=np.zeros_like(norms), where=norms>0)) @ B).tocsr()
    bridge_names = {'bridge_tie', 'bridge05', 'bridge10', 'bridge20', 'bridge_expand05', 'bridge_expand10',
                    'cold5_base', 'cold5_bridge_tie', 'cold5_bridge05', 'cold5_bridge10', 'cold5_bridge20',
                    'cold5_bridge_expand05', 'cold5_bridge_expand10'}
    configs = ['base','neighbor_era2','tag_era05','tag_era10','tag_era25','tag_era50','popularity','knn100','knn400','overlap20','mean_center','gamma05','gamma15','adaptive_gamma','rank6000','era_off','personal_era05','personal_era10','personal_era20','era5y_w10','era20y_w10','era10y_k4','era10y_k16','era10y_median','era10y_genre','backcatalog_10pct','backcatalog_5pct','backcatalog_k4','pre2010_10pct','tag05','tag10','tag20','tag05_gamma05','personal_pop05','personal_pop10','slate_calib05','slate_calib10','recent','item_cf','weighted_avg','weighted_avg_df','weighted_avg_shrink','weighted_avg_era','sum_cf_no_pop','adjusted_avg','adjusted_shrink5','adjusted_shrink20','blend05','blend10','blend25','blend10_shrink20','bpr','bpr_gamma05','bpr_gamma0','cold_pop','cold_content', *sorted(bridge_names)]
    configs += ['exp_item05','exp_item20','exp_pop075','exp_pop125','exp_pool6000','exp_pool_evidence','exp_pool_tag',
                'noera_item05','noera_item20','noera_pop075','noera_pop125','noera_pool6000','noera_pool_evidence','noera_pool_tag']
    configs += ['deployed_item20','deployed_tagcf20','deployed_tagcf40',
                'deployed_bridge10','deployed_bridge20','deployed_pop05','deployed_pop10',
                'deployed_slate05','deployed_slate10',
                'deployed_center25','deployed_center50','deployed_center100']
    configs += list(CONTENT_RECALL_SPECS)
    selected_configs=os.environ.get('BGMLIKES_EVAL_CONFIGS')
    if selected_configs:
        requested=set(selected_configs.split(','))
        requested.add('base')
        if any(name.startswith('exp_') for name in requested): requested.add('neighbor_era2')
        if any(name.startswith('cold5_bridge') for name in requested): requested.add('cold5_base')
        if 'cold_content' in requested: requested.add('cold_pop')
        configs=[name for name in configs if name in requested]
    accum = {k: [] for k in configs}
    content_candidate_stats={k:Counter() for k in configs if k in CONTENT_RECALL_SPECS}
    no_peak = {k: [] for k in configs}
    unique_items = {k: set() for k in configs}
    frequency = {k: Counter() for k in configs}
    hit_frequency = {k: Counter() for k in configs}
    era_positive = {k: Counter() for k in configs}
    era_hits = {k: Counter() for k in configs}
    recommendation_stats = {k: Counter() for k in configs}
    grouped_stats = {k: {} for k in configs}
    counts = {'cases':len(cases),'positive_cases':0,'evaluated_cases':0,'future_positive':0,'future_in_training_items':0,'evaluation_users':len(users),'random_splits':3 if is_random else 1}
    case_users=[]
    for pos,(case_user, history, future) in enumerate(cases):
        if not future: continue
        counts['positive_cases'] += 1
        history = [x for x in history if x[0] in r._iidx]
        if len(history) < 10: continue
        user_era_group = user_era_group_by_user.get(case_user, 'other')
        counts['evaluated_cases'] += 1
        case_users.append(case_user)
        counts['future_positive'] += len(future)
        counts['future_in_training_items'] += sum(sid in r._iidx for sid in future)
        full = [entry(*x) for x in history]
        already = {x.subject_id for x in full}
        content_sims_cache={}
        for name in configs:
            r._knn=100 if name=='knn100' else 400 if name=='knn400' else 200
            r._gamma=1.5 if name=='gamma15' else .5 if name in ('gamma05','bpr_gamma05','tag05_gamma05') else 0.0 if name in ('popularity','bpr_gamma0','weighted_avg','weighted_avg_shrink','weighted_avg_era','sum_cf_no_pop','adjusted_avg','adjusted_shrink5','adjusted_shrink20') else 1.0
            r._tag_beta_all={'tag05':.05,'tag10':.10,'tag20':.20,'tag05_gamma05':.05,
                             'tag_era05':.05,'tag_era10':.10,'tag_era25':.25,'tag_era50':.50}.get(name,0.0)
            r._adaptive_gamma = name=='adaptive_gamma'
            r._rank_cap=6000 if name=='rank6000' else 3000
            r._era_gap_beta=2.0 if name=='neighbor_era2' or name.startswith('tag_era') else 0.0
            module.score_items = (lambda Bn,A,log_pop,q,blend_lambda,min_profile,knn=None: bridge_score(Bn,A,log_pop,q,blend_lambda,min_profile,knn=knn,mode='tie')) if name in ('bridge_tie','cold5_bridge_tie') else (lambda Bn,A,log_pop,q,blend_lambda,min_profile,knn=None: bridge_score(Bn,A,log_pop,q,blend_lambda,min_profile,knn=knn,alpha=.05)) if name in ('bridge05','cold5_bridge05') else (lambda Bn,A,log_pop,q,blend_lambda,min_profile,knn=None: bridge_score(Bn,A,log_pop,q,blend_lambda,min_profile,knn=knn,alpha=.10)) if name in ('bridge10','cold5_bridge10') else (lambda Bn,A,log_pop,q,blend_lambda,min_profile,knn=None: bridge_score(Bn,A,log_pop,q,blend_lambda,min_profile,knn=knn,alpha=.20)) if name in ('bridge20','cold5_bridge20') else (lambda Bn,A,log_pop,q,blend_lambda,min_profile,knn=None: bridge_score(Bn,A,log_pop,q,blend_lambda,min_profile,knn=knn,mode='expand',alpha=.05)) if name in ('bridge_expand05','cold5_bridge_expand05') else (lambda Bn,A,log_pop,q,blend_lambda,min_profile,knn=None: bridge_score(Bn,A,log_pop,q,blend_lambda,min_profile,knn=knn,mode='expand',alpha=.10)) if name in ('bridge_expand10','cold5_bridge_expand10') else shrink if name=='overlap20' else item_cf if name=='item_cf' else weighted_average if name in ('weighted_avg','weighted_avg_df','weighted_avg_era') else weighted_average_shrink if name=='weighted_avg_shrink' else adjusted_prediction if name=='adjusted_avg' else (lambda Bn,A,log_pop,q,blend_lambda,min_profile,knn=None: adjusted_prediction(Bn,A,log_pop,q,blend_lambda,min_profile,knn=knn,shrink=5.0)) if name=='adjusted_shrink5' else (lambda Bn,A,log_pop,q,blend_lambda,min_profile,knn=None: adjusted_prediction(Bn,A,log_pop,q,blend_lambda,min_profile,knn=knn,shrink=20.0)) if name=='adjusted_shrink20' else (lambda Bn,A,log_pop,q,blend_lambda,min_profile,knn=None: blended_correction(Bn,A,log_pop,q,blend_lambda,min_profile,knn=knn,mix=.05,shrink=5.0)) if name=='blend05' else (lambda Bn,A,log_pop,q,blend_lambda,min_profile,knn=None: blended_correction(Bn,A,log_pop,q,blend_lambda,min_profile,knn=knn,mix=.1,shrink=5.0)) if name=='blend10' else (lambda Bn,A,log_pop,q,blend_lambda,min_profile,knn=None: blended_correction(Bn,A,log_pop,q,blend_lambda,min_profile,knn=knn,mix=.25,shrink=5.0)) if name=='blend25' else (lambda Bn,A,log_pop,q,blend_lambda,min_profile,knn=None: blended_correction(Bn,A,log_pop,q,blend_lambda,min_profile,knn=knn,mix=.1,shrink=20.0)) if name=='blend10_shrink20' else (lambda Bn,A,log_pop,q,blend_lambda,min_profile,knn=None: original_score(Bn,A,log_pop,q,blend_lambda,min_profile,knn=knn)) if name=='sum_cf_no_pop' else bpr if name.startswith('bpr') else cold_content if name=='cold_content' else (lambda Bn,A,log_pop,q,blend_lambda,min_profile,knn=None: log_pop.copy()) if name=='popularity' else original_score
            if name.startswith('deployed_'):
                r._era_gap_beta = 0.0
                if name in ('deployed_tagcf20','deployed_tagcf40'):
                    mix = .20 if name.endswith('20') else .40
                    module.score_items = lambda Bn,A,log_pop,q,blend_lambda,min_profile,knn=None,mix=mix: tag_neighbor_score(Bn,A,log_pop,q,blend_lambda,min_profile,knn=knn,mix=mix)
                elif name in ('deployed_bridge10','deployed_bridge20'):
                    alpha = .10 if name.endswith('10') else .20
                    module.score_items = lambda Bn,A,log_pop,q,blend_lambda,min_profile,knn=None,alpha=alpha: blend_item_evidence(bridge_score(Bn,A,log_pop,q,blend_lambda,min_profile,knn=knn,alpha=alpha),q,mix=.20,min_profile=min_profile)
                else:
                    module.score_items = lambda Bn,A,log_pop,q,blend_lambda,min_profile,knn=None: item_blend(Bn,A,log_pop,q,blend_lambda,min_profile,knn=knn,mix=.20)
            if name in CONTENT_RECALL_SPECS:
                r._era_gap_beta=0.0
                r._rank_cap=6000
                module.score_items = lambda Bn,A,log_pop,q,blend_lambda,min_profile,knn=None: item_blend(Bn,A,log_pop,q,blend_lambda,min_profile,knn=knn,mix=.20)
            if name.startswith(('exp_','noera_')):
                variant=name.split('_',1)[1]
                r._era_gap_beta=0.0 if name.startswith('noera_') else 2.0
                if variant=='pop075': r._gamma=.75
                if variant=='pop125': r._gamma=1.25
                if variant in ('pool6000','pool_evidence','pool_tag'): r._rank_cap=6000
                if variant in ('item05','item20','pool_evidence'):
                    mix={'item05':.05,'item20':.20,'pool_evidence':.10}[variant]
                    module.score_items = lambda Bn,A,log_pop,q,blend_lambda,min_profile,knn=None: item_blend(Bn,A,log_pop,q,blend_lambda,min_profile,knn=knn,mix=mix)
                if variant=='pool_tag': module.score_items=pool_tag_score
            profile = full
            r._Bn = Bmean if name=='mean_center' else original_Bn
            r._rate_center = (sum(e.rate for e in full)+100)/(len(full)+20) if name=='mean_center' else 5.0
            if name=='recent':
                from datetime import datetime
                end = datetime.fromisoformat(CUTOFF)
                profile=[]
                for e in full:
                    try: days=max(0,(end-datetime.fromisoformat(e.updated_at[:19].replace('Z',''))).days)
                    except ValueError: days=3650
                    weight=.5+.5*math.exp(-days/730)
                    profile.append(entry(e.subject_id,5+(e.rate-5)*weight,e.updated_at))
            if name in ('cold_pop','cold_content'):
                profile=full[-3:]
                already={e.subject_id for e in profile}
            if name.startswith('cold5_'):
                profile=sorted(full, key=lambda e: e.updated_at)[-5:]
                already={e.subject_id for e in profile}
            else:
                if not name.startswith('cold5_'):
                    already={e.subject_id for e in full}
            bridge_known = np.asarray([r._iidx[e.subject_id] for e in profile if e.subject_id in r._iidx], dtype=int)
            r._eval_target_mean=float(np.mean([e.rate for e in profile])) if profile else 5.0
            profile_years=[int(r._item_year[r._iidx[e.subject_id]]) for e in profile
                           if e.subject_id in r._iidx and int(r._item_year[r._iidx[e.subject_id]])>0]
            r._eval_profile_year=float(np.mean(profile_years)) if profile_years else 0.0
            custom_rerank = name in PERSONAL_ERA_SPECS or name in PERSONAL_POP_SPECS or name in SLATE_CALIBRATION_SPECS or name in YEAR_COMPRESSION_SPECS
            content_extra_ids=set()
            content_sims=None
            if name in CONTENT_RECALL_SPECS:
                include_tags=CONTENT_RECALL_SPECS[name]['include_tags']
                if include_tags not in content_sims_cache:
                    taste=[e for e in profile if e.rate>r._taste_min_rate]
                    q=module.encode_profile([e.subject_id for e in taste],r._iidx,r._idf,
                        weights=[(float(e.rate)-r._rate_center)*module._recency_weight(e.updated_at) for e in taste])
                    content_sims_cache[include_tags]=content_profile_scores(
                        profile,q,r,content_matrices[include_tags])
                content_sims=content_sims_cache[include_tags]
            recs = r.recommend(profile, already, k=6000 if name.endswith(('_pool_evidence','_pool_tag')) or name in CONTENT_RECALL_SPECS else 500 if custom_rerank else 10).normal
            if name in CONTENT_RECALL_SPECS:
                spec=CONTENT_RECALL_SPECS[name]
                base_recs=[x for x in recs if x.popularity_rank<=baseline_rank_cap]
                extended=[x for x in recs if baseline_rank_cap<x.popularity_rank<=6000]
                extended.sort(key=lambda x:content_sims[r._iidx[x.subject_id]],reverse=True)
                extra=extended[:spec['extra_n']]
                content_extra_ids={x.subject_id for x in extra}
                candidates=base_recs+extra
                positive_sims=np.asarray([content_sims[r._iidx[x.subject_id]] for x in candidates if content_sims[r._iidx[x.subject_id]]>0])
                score_refs=[max(0.0,x.score) for x in base_recs[:500]]
                sim_scale=float(np.percentile(positive_sims,90)) if len(positive_sims) else 0.0
                score_scale=float(np.percentile(score_refs,90)) if score_refs else 0.0
                if sim_scale>1e-12 and score_scale>0:
                    candidates=[module.Recommendation(x.subject_id,x.name,
                        float(x.score+spec['mix']*score_scale*np.clip(content_sims[r._iidx[x.subject_id]]/sim_scale,0.0,3.0)),
                        x.popularity_rank) for x in candidates]
                recs=sorted(candidates,key=lambda x:-x.score)[:10]
                cstats=content_candidate_stats[name]
                cstats['selected']+=len(content_extra_ids)
                cstats['heldout_positive']+=len(set(future)&content_extra_ids)
                cstats['recent_group_old_positive']+=sum(
                    sid in content_extra_ids for sid in future
                    if sid in r._iidx and 0<int(r._item_year[r._iidx[sid]])<2020
                ) if user_era_group=='2020-2029' else 0
                cstats['recent_group_old_targets']+=sum(
                    sid in r._iidx and 0<int(r._item_year[r._iidx[sid]])<2020 for sid in future
                ) if user_era_group=='2020-2029' else 0
                cstats['recent_group_cases']+=int(user_era_group=='2020-2029')
            if name.endswith('_pool_evidence'):
                recs=[x for x in recs if x.popularity_rank<=3000 or
                      (item_evidence['co_pairs'][r._iidx[x.subject_id]]>=3 and
                       item_evidence['affinity'][r._iidx[x.subject_id]]>=.02)][:10]
            if name.endswith('_pool_tag'):
                recs=[x for x in recs if x.popularity_rank<=3000 or
                      tag_evidence['affinity'][r._iidx[x.subject_id]]>=.20][:10]
            if name in PERSONAL_ERA_SPECS:
                recs = rerank_personal_era(recs, history, float(r._eval_target_mean), r,
                                           **PERSONAL_ERA_SPECS[name])
            elif name in PERSONAL_POP_SPECS:
                recs = rerank_personal_popularity(recs, profile, r, **PERSONAL_POP_SPECS[name])
            elif name in SLATE_CALIBRATION_SPECS:
                recs = rerank_slate_calibrated(recs, profile, float(r._eval_target_mean), r,
                                               **SLATE_CALIBRATION_SPECS[name])
            elif name in YEAR_COMPRESSION_SPECS:
                recs = rerank_year_compression(recs, r._eval_profile_year, r,
                                               **YEAR_COMPRESSION_SPECS[name])
            ids=[x.subject_id for x in recs]
            stat = recommendation_stats[name]
            for item in recs:
                meta = r.subject_meta[item.subject_id]
                stat['n_items'] += 1
                stat['model_score_sum'] += float(item.score)
                stat['fav_done_sum'] += int(meta.get('fav_done') or 0)
                stat['rank_sum'] += int(item.popularity_rank or 0)
                if float(meta.get('score') or 0) > 0:
                    stat['bgm_score_sum'] += float(meta['score'])
                    stat['bgm_score_n'] += 1
                year = int(r._item_year[r._iidx[item.subject_id]])
                if year > 0:
                    stat['year_sum'] += year
                    stat['year_n'] += 1
            target_future = future
            if name.startswith('cold5_'):
                seed_ids={e.subject_id for e in profile}
                target_future |= {sid for sid, rate, _ts in history if rate >= 6 and sid not in seed_ids}
            ndcg, recall=ndcg_recall(ids,target_future)
            alternative=target_future - {622206}
            if alternative:
                no_peak[name].append(ndcg_recall(ids,alternative))
            unique_items[name].update(ids)
            frequency[name].update(ids)
            hit_frequency[name].update(s for s in ids if s in target_future)
            test_eras = {}
            for sid in target_future:
                item_idx = r._iidx.get(sid)
                if item_idx is None:
                    continue
                year = int(r._item_year[item_idx])
                if year > 0:
                    test_eras.setdefault((year // 10) * 10, set()).add(sid)
            for era, positives in test_eras.items():
                era_positive[name][era] += len(positives)
                era_hits[name][era] += sum(sid in set(ids) for sid in positives)
            accum[name].append((ndcg,recall, sum(r._pop_rank[r._iidx[s]]>3000 for s in ids)/max(len(ids),1), sum(r._pop_rank[r._iidx[s]]<=500 for s in ids)/max(len(ids),1)))
            group = grouped_stats[name].setdefault(user_era_group, {
                'users': set(), 'metrics': [], 'by_user': defaultdict(list),
                'by_user_years': defaultdict(list),
                'pre2020_positive': 0, 'pre2020_hits': 0, 'unique': set(),
                'recommendation_stats': Counter(),
            })
            group['users'].add(case_user)
            group['metrics'].append((ndcg, recall, sum(r._pop_rank[r._iidx[s]]<=500 for s in ids)/max(len(ids),1)))
            group['by_user'][case_user].append((ndcg, recall))
            rec_years=[int(r._item_year[r._iidx[x.subject_id]]) for x in recs
                       if int(r._item_year[r._iidx[x.subject_id]]) > 0]
            if rec_years:
                group['by_user_years'][case_user].append(float(np.mean(rec_years)))
            group['unique'].update(ids)
            ids_set = set(ids)
            for sid in target_future:
                item_idx = r._iidx.get(sid)
                if item_idx is not None and 0 < int(r._item_year[item_idx]) < 2020:
                    group['pre2020_positive'] += 1
                    group['pre2020_hits'] += sid in ids_set
            gs = group['recommendation_stats']
            for item in recs:
                meta = r.subject_meta[item.subject_id]
                gs['n_items'] += 1
                gs['fav_done_sum'] += int(meta.get('fav_done') or 0)
                gs['rank_sum'] += int(item.popularity_rank or 0)
                if float(meta.get('score') or 0) > 0:
                    gs['bgm_score_sum'] += float(meta['score'])
                    gs['bgm_score_n'] += 1
                year = int(r._item_year[r._iidx[item.subject_id]])
                if year > 0:
                    gs['year_sum'] += year
                    gs['year_n'] += 1
            r._min_profile=5
        if (pos+1)%10==0: print(f'evaluated {pos+1}/{len(cases)} {time.time()-t:.0f}s',flush=True)
    module.score_items=original_score
    rng=np.random.default_rng(SEED)
    results={}
    for name, values in accum.items():
        a=np.asarray(values)
        reference_name = 'deployed_item20' if name.startswith('content_') else 'noera_item20' if name.startswith('deployed_') and 'noera_item20' in accum else 'base' if name.startswith('deployed_') else 'cold5_base' if name.startswith('cold5_bridge') else 'cold_pop' if name.startswith('cold_') else 'neighbor_era2' if name.startswith(('tag_era','exp_')) else 'base'
        reference=np.asarray(accum[reference_name])
        if not len(a): continue
        diff=a[:,:2]-reference[:,:2]
        user_ids=np.asarray(case_users)
        per_user=np.stack([diff[user_ids==u].mean(axis=0) for u in np.unique(user_ids)])
        boot=np.mean(per_user[rng.integers(0,len(per_user),size=(2000,len(per_user)))],axis=1)
        reduced=np.asarray(no_peak[name])
        stat = recommendation_stats[name]
        results[name]={'n':len(a),'ndcg10':float(a[:,0].mean()),'recall10':float(a[:,1].mean()),'recall_by_release_decade':{str(era):{'positives':int(era_positive[name][era]),'hits':int(era_hits[name][era]),'recall':float(era_hits[name][era]/era_positive[name][era])} for era in sorted(era_positive[name])},'outside_top3000_share':float(a[:,2].mean()),'top500_share':float(a[:,3].mean()),'unique_recommended':len(unique_items[name]),'recommendation_means':{'model_score':stat['model_score_sum']/stat['n_items'] if stat['n_items'] else None,'bgm_score':stat['bgm_score_sum']/stat['bgm_score_n'] if stat['bgm_score_n'] else None,'bgm_score_coverage':stat['bgm_score_n']/stat['n_items'] if stat['n_items'] else 0.0,'release_year':stat['year_sum']/stat['year_n'] if stat['year_n'] else None,'fav_done':stat['fav_done_sum']/stat['n_items'] if stat['n_items'] else None,'popularity_rank':stat['rank_sum']/stat['n_items'] if stat['n_items'] else None,'n_recommendations':int(stat['n_items'])},'most_recommended':[(s,r.subject_meta[s]['name'],n) for s,n in frequency[name].most_common(5)],'most_hits':[(s,r.subject_meta[s]['name'],n) for s,n in hit_frequency[name].most_common(5)],'without_622206':{'n':len(reduced),'ndcg10':float(reduced[:,0].mean()),'recall10':float(reduced[:,1].mean())} if len(reduced) else None,'delta_ndcg95':np.quantile(boot[:,0],[.025,.975]).tolist(),'delta_recall95':np.quantile(boot[:,1],[.025,.975]).tolist()}
    grouped_results={}
    for name, groups in grouped_stats.items():
        grouped_results[name]={}
        for era_group, group in groups.items():
            a=np.asarray(group['metrics'],dtype=float)
            gs=group['recommendation_stats']
            reference_group='deployed_item20' if name.startswith('content_') else 'noera_item20' if name.startswith('deployed_') else 'base' if name.startswith('noera_') else 'neighbor_era2'
            baseline_group=grouped_stats.get(reference_group,{}).get(era_group)
            paired_ci={}
            if baseline_group is not None and name.startswith(('tag_era','exp_','noera_','deployed_','content_')):
                shared=sorted(set(group['by_user']) & set(baseline_group['by_user']))
                if shared:
                    diffs=[]
                    for u in shared:
                        av=np.asarray(group['by_user'][u]).mean(axis=0)
                        bv=np.asarray(baseline_group['by_user'][u]).mean(axis=0)
                        diffs.append(av-bv)
                    diffs=np.asarray(diffs)
                    rg=np.random.default_rng(SEED+len(shared))
                    boot=np.mean(diffs[rg.integers(0,len(diffs),size=(2000,len(diffs)))],axis=1)
                    paired_ci={'delta_ndcg95':np.quantile(boot[:,0],[.025,.975]).tolist(),
                               'delta_recall95':np.quantile(boot[:,1],[.025,.975]).tolist()}
            grouped_results[name][era_group]={
                'users':len(group['users']),'cases':len(a),
                'ndcg10':float(a[:,0].mean()),'recall10':float(a[:,1].mean()),
                'top500_share':float(a[:,2].mean()),
                'pre2020_recall':group['pre2020_hits']/group['pre2020_positive'] if group['pre2020_positive'] else None,
                'pre2020_hits':group['pre2020_hits'],'pre2020_positive':group['pre2020_positive'],
                'unique_recommended':len(group['unique']),
                'recommendation_means':{
                    'bgm_score':gs['bgm_score_sum']/gs['bgm_score_n'] if gs['bgm_score_n'] else None,
                    'release_year':gs['year_sum']/gs['year_n'] if gs['year_n'] else None,
                    'fav_done':gs['fav_done_sum']/gs['n_items'] if gs['n_items'] else None,
                    'popularity_rank':gs['rank_sum']/gs['n_items'] if gs['n_items'] else None,
                    'n_recommendations':int(gs['n_items']),
                },
                'paired_vs_online':paired_ci,
            }
    for name in content_candidate_stats:
        if name in results:
            cs=content_candidate_stats[name]
            results[name]['extended_candidate_stats']={
                'mean_extended_candidates_per_case':cs['selected']/max(counts['evaluated_cases'],1),
                'heldout_positive_candidates':cs['heldout_positive'],
                'heldout_positive_candidate_recall':cs['heldout_positive']/max(counts['future_positive'],1),
                '2020s_group_old_positive_candidates':cs['recent_group_old_positive'],
                '2020s_group_old_positive_targets':cs['recent_group_old_targets'],
                '2020s_group_old_candidate_recall':cs['recent_group_old_positive']/max(cs['recent_group_old_targets'],1),
            }
    for name in results:
        if not name.startswith(('deployed_','content_')) or name not in grouped_stats:
            continue
        method_groups=grouped_stats[name]
        baseline_name='deployed_item20' if name.startswith('content_') else 'noera_item20'
        if baseline_name not in grouped_stats: continue
        baseline_groups=grouped_stats[baseline_name]
        low='2000-2009'; high='2020-2029'
        means={}
        for label, group in method_groups.items():
            info=grouped_results[name][label]['recommendation_means']
            means[label]=info.get('release_year')
        method_gap=(means.get(high)-means.get(low)) if means.get(high) is not None and means.get(low) is not None else None
        results[name]['year_gap_2020s_minus_2000s']=method_gap
        if method_gap is None:
            continue
        if name == baseline_name:
            results[name]['year_gap_delta_vs_deployed95']=[0.0,0.0]
            continue
        low_ids=sorted(set(method_groups.get(low,{}).get('by_user_years',{})) & set(baseline_groups.get(low,{}).get('by_user_years',{})))
        high_ids=sorted(set(method_groups.get(high,{}).get('by_user_years',{})) & set(baseline_groups.get(high,{}).get('by_user_years',{})))
        if not low_ids or not high_ids:
            continue
        def paired_deltas(label, ids):
            mg=method_groups[label]['by_user_years']; bg=baseline_groups[label]['by_user_years']
            return np.asarray([np.mean(mg[u])-np.mean(bg[u]) for u in ids],dtype=float)
        low_delta=paired_deltas(low,low_ids); high_delta=paired_deltas(high,high_ids)
        rg=np.random.default_rng(SEED+len(low_ids)+len(high_ids))
        draws=2000
        low_boot=low_delta[rg.integers(0,len(low_delta),size=(draws,len(low_delta)))].mean(axis=1)
        high_boot=high_delta[rg.integers(0,len(high_delta),size=(draws,len(high_delta)))].mean(axis=1)
        results[name]['year_gap_delta_vs_deployed95']=np.quantile(high_boot-low_boot,[.025,.975]).tolist()
    out={'protocol':'per-user random 80/20 rated-item holdout with three splits' if is_random else 'temporal holdout','user_role':eval_role,'cutoff':CUTOFF,'end':END,'counts':counts,'results':results,'grouped_results_by_profile_mean_year':grouped_results,'limitations':'Current metadata and relations; held-out users are excluded from the reference matrix; held-out positives were rated by the user already (preference reconstruction, not next-item prediction); current unscored collections are unavailable as an exclusion list; positive labels are ratings >=6; personalized-era variants rerank only the top 500 CF candidates.'}
    RESULT.write_text(json.dumps(out,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps(out,ensure_ascii=False,indent=2),flush=True)


if __name__=='__main__':
    p=argparse.ArgumentParser(); p.add_argument('--prepare',action='store_true'); p.add_argument('--prepare-random',action='store_true'); p.add_argument('--users',type=int,default=300); a=p.parse_args()
    if a.prepare: prepare(a.users)
    elif a.prepare_random: prepare_random(a.users)
    else:
        # saved before variants change it
        # assigned after construction via module wrapper below
        old_init=Recommender.__init__
        def init(self,*args,**kwargs):
            global original_Bn
            old_init(self,*args,**kwargs); original_Bn=self._Bn
        Recommender.__init__=init
        experiment()
