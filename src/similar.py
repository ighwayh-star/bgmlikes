"""Public, non-personalized subject recommendations. No network I/O."""
import json
import math
import re
import sqlite3
from collections import Counter, defaultdict
from contextlib import closing
from functools import lru_cache
from pathlib import Path

import numpy as np
from fastapi import APIRouter, HTTPException, Response
from scipy.sparse import csr_matrix

from src.recommender import STOP_TAGS, Recommender, build_franchise

IGNORE = STOP_TAGS | set("日本 TV 剧场版 动画改 马来西亚 同人".split())
# Public tags include cast, studios, dates and franchise names. Only use topic terms.
TOPICS = set("""
治愈 公路片 旅行 寿命论 异世界 日常 搞笑 轻百合 友情 青春 成长 亲情 爱情 纯爱
催泪 感动 温馨 励志 音乐 乐队 摇滚 魔法少女 魔法 黑暗 致郁 心理 哲学 群像
时间循环 时间旅行 时间穿越 超能力 轮回 末世 末日 反乌托邦 赛博朋克 太空 宇宙
硬科幻 机器人 科幻 机甲 战争 军事 机战 热血 动作 格斗 剑与魔法 智斗 竞技
悬疑 推理 犯罪 恐怖 猎奇 惊悚 灵异 妖怪 怪谈 神话 童话 寓言 超自然 奇幻 冒险
治愈系 乡村 露营 萌系 萝莉 社团 校园 恋爱 喜剧 职场 家庭 美食 魔幻 历史
武侠 玄幻 修仙 仙侠 古风 水墨 短片集 讽刺 黑色幽默 脑洞 无厘头 动物 环保
""".split())
SEQUEL = re.compile(r"第[二三四五六七八九十百2-9]|第\d{2,}[季期部]|特别篇|总集篇|先行集|新编集版|剪辑版|后篇")


def title_key(name):
    name = re.sub(r"^(剧场版|电影版)\s*", "", name)
    return re.split(r"[：:/]|\s+第|剧场版", name)[0].casefold()


def tags_for(meta, raw):
    tags = set(meta["meta_tags"])
    try:
        public = json.loads(raw or "[]")
    except (ValueError, TypeError):
        public = []
    for tag in public if isinstance(public, list) else ():
        if (isinstance(tag, dict) and isinstance(tag.get("name"), str)
                and tag["name"] in TOPICS and isinstance(tag.get("count"), int)
                and tag["count"] >= 3):
            tags.add(tag["name"])
    return {t for t in tags - IGNORE if 1 < len(t) <= 12 and not re.search(r"\d{4}|月番", t)}


class SimilarIndex:
    """All known animation entries can be queries, even without ratings."""

    def __init__(self, model: Recommender, db: Path):
        self.model = model
        meta = model.subject_meta
        self.ids = sorted(meta)
        self.rows = {sid: i for i, sid in enumerate(self.ids)}
        self.rated_rows = np.array([self.rows[s] for s in model._items], dtype=int)
        with closing(sqlite3.connect(db.resolve().as_uri() + "?mode=ro", uri=True)) as conn:
            self.family = build_franchise(self.ids, conn)
            self.related = defaultdict(set)
            for a, b in conn.execute("SELECT subject_id, related_subject_id FROM subject_relations "
                                     "WHERE relation_type IN (4,7,10,11)"):
                left, right = self.family.get(a, a), self.family.get(b, b)
                self.related[left].add(right)
                self.related[right].add(left)
            extras = {r[0] for r in conn.execute(
                "SELECT related_subject_id FROM subject_relations WHERE relation_type=11"
            )}
            self.tags = {s: tags_for(meta[s], raw) for s, raw in
                         conn.execute("SELECT id, tags FROM subjects") if s in meta}
            for missing in meta.keys() - self.tags.keys():
                self.tags[missing] = tags_for(meta[missing], None)
        first = {}
        self.reference = {}
        for s in self.ids:
            root = self.family.get(s, s)
            if self.tags[s] and not meta[s]["nsfw"] and s not in model._site_blocked:
                current = self.reference.get(root)
                if current is None or meta[s]["fav_done"] > meta[current]["fav_done"]:
                    self.reference[root] = s
            if s not in extras and meta[s]["date"]:
                first[root] = min(first.get(root, ("9999", s)), (meta[s]["date"], s))
        self.allowed = np.array([
            s not in extras and s not in model._site_blocked and not meta[s]["nsfw"]
            and bool(meta[s]["name"]) and not SEQUEL.search(meta[s]["name"])
            and meta[s]["fav_done"] >= 5
            for s in self.ids
        ], dtype=bool)
        self.entry_bonus = np.array([
            1.0 if first.get(self.family.get(s, s), (None, s))[1] == s else .75
            for s in self.ids
        ])
        freq = Counter(t for tags in self.tags.values() for t in tags)
        vocab = {t: i for i, t in enumerate(sorted(freq))}
        self.weights = {t: min(7, 1 + math.log(len(meta) / n)) for t, n in freq.items()}
        rows, cols, values = [], [], []
        for s, tags in self.tags.items():
            norm = math.sqrt(sum(self.weights[t] ** 2 for t in tags))
            for t in sorted(tags):
                rows.append(self.rows[s])
                cols.append(vocab[t])
                values.append(self.weights[t] / norm)
        matrix = csr_matrix((values, (rows, cols)), shape=(len(meta), len(vocab)))
        self.features = matrix
        self.evidence = np.minimum(1, np.diff(matrix.indptr) / 3)
        self.inverted = matrix.T.tocsr()
        # Lifetime follows this model instance, including its blocklist.
        self.lookup = lru_cache(maxsize=4096)(self._rank)

    def _rank(self, sid):
        result = self._matches(sid)
        if len(result) >= 3:
            return result
        # Direct matches come first. Borrow evidence only from the same series.
        anchor = self.reference.get(self.family.get(sid, sid))
        if anchor is not None and anchor != sid:
            for item in self._matches(anchor, exclude=[sid, *(x["subject_id"] for x in result)]):
                result.append({**item, "reasons": ["同系列参考", item["reasons"][0]]})
                if len(result) == 10:
                    break
        return result

    def _matches(self, sid, exclude=()):
        m = self.model
        row = self.rows[sid]
        tag = (self.features[row] @ self.inverted).toarray().ravel()
        co = np.zeros(len(self.ids))
        if sid in m._iidx:
            # Positive ratings only. Shrink small intersections and suppress tiny samples.
            i = m._iidx[sid]
            counts = (m._positive_items_T[i] @ m._positive_items).toarray().ravel()
            norms = m._positive_item_norm[i] * m._positive_item_norm
            co[self.rated_rows] = np.where(counts >= 5, counts / np.maximum(norms, 1)
                                           * counts / (counts + 15), 0)
        alpha = m._similar_alpha
        score = alpha * tag + (1 - alpha) * co
        evidence = self.evidence * self.evidence[row]
        score *= (.45 + .55 * evidence) * self.entry_bonus
        candidates = np.flatnonzero(self.allowed & ((tag >= .20) | (co >= .22)))
        # Break identical tag matches by audience size, never by database insertion order.
        ranked = sorted(candidates, key=lambda j: (-score[j], -m.subject_meta[self.ids[j]]["fav_done"]))
        source = self.family.get(sid, sid)
        seen = {source, *self.related.get(source, ())}
        titles = {title_key(m.subject_meta[sid]["name"])}
        for other in exclude:
            root = self.family.get(other, other)
            seen.add(root)
            seen.update(self.related.get(root, ()))
            titles.add(title_key(m.subject_meta[other]["name"]))
        result = []
        for j in ranked:
            other = self.ids[j]
            root = self.family.get(other, other)
            key = title_key(m.subject_meta[other]["name"])
            if root in seen or key in titles or score[j] <= 0:
                continue
            common = self.tags[sid] & self.tags[other]
            if len(common) < 2 and co[j] < .10:
                # A distinctive theme can stand alone. Generic genres cannot.
                if not common or self.weights[next(iter(common))] < 5 or m.subject_meta[other]["fav_done"] < 100:
                    continue
            if not common and co[j] < .22:
                continue
            reasons = sorted(common, key=lambda t: (-self.weights[t], t))[:2]
            if not reasons:
                reasons = ["观众重合度高"]
            info = m.subject_meta[other]
            result.append(dict(subject_id=other, name=info["name"], rating=info["score"],
                               reasons=reasons))
            seen.add(root)
            seen.update(self.related.get(root, ()))
            titles.add(key)
            if len(result) == 10:
                break
        return result


def similar_router(model: Recommender, db: Path):
    index = SimilarIndex(model, db) if model.subject_meta else None
    router = APIRouter()

    @router.get("/api/subject/{subject_id}/similar")
    def similar(subject_id: int, response: Response):
        if index is None or subject_id not in index.rows or subject_id in model._site_blocked:
            raise HTTPException(404, "条目不可用")
        response.headers["Cache-Control"] = "public, max-age=900"
        return {"similar": index.lookup(subject_id)}

    return router
