import sqlite3
from types import SimpleNamespace

import numpy as np
from fastapi import FastAPI
from fastapi.testclient import TestClient
from scipy.sparse import csr_matrix

from scripts.build_userscript import ROOT, build
from src.similar import similar_router


def test_generated_script():
    assert build() == (ROOT / "bgmlikes-similar.user.js").read_text(encoding="utf8")


def test_public_recommendations(tmp_path):
    db = tmp_path / "test.db"
    meta = {s: dict(name=f"动画{s}", fav_done=10, date="2020", score=7.8,
                    meta_tags=["中国", "校园", "喜剧"], nsfw=s == 4)
            for s in range(1, 12)}
    meta[7]["meta_tags"] = ["日本", "TV"]
    meta[2]["meta_tags"] = []
    meta[10]["meta_tags"] = ["战斗"]
    meta[11]["meta_tags"] = ["冒险"]
    with sqlite3.connect(db) as conn:
        conn.executescript("""
            CREATE TABLE subjects(id, tags);
            CREATE TABLE subject_relations(subject_id, related_subject_id, relation_type);
            INSERT INTO subject_relations VALUES (1,2,2), (5,6,6), (1,8,10), (1,9,11);
        """)
        conn.executemany("INSERT INTO subjects VALUES (?, '[]')", [(s,) for s in meta])
    positive = csr_matrix(np.ones((40, 2)))
    model = SimpleNamespace(subject_meta=meta, _items=[10, 11], _iidx={10: 0, 11: 1},
                            _site_blocked={3}, _similar_alpha=.5, _positive_items=positive,
                            _positive_items_T=positive.T.tocsr(),
                            _positive_item_norm=np.sqrt([40, 40]))
    app = FastAPI()
    app.include_router(similar_router(model, db))
    with TestClient(app) as client:
        def get(sid):
            return client.get(f"/api/subject/{sid}/similar")

        assert get(3).status_code == get(99).status_code == 404
        assert get(7).json() == {"similar": []}
        response = get(1)
        assert response.status_code == 200
        assert response.headers["cache-control"].startswith("public")
        assert response.json()["similar"] == [
            dict(subject_id=5, name="动画5", rating=7.8, reasons=["喜剧", "校园"])
        ]
        assert get(10).json()["similar"][0]["reasons"] == ["观众重合度高"]
        assert get(2).json()["similar"][0]["reasons"] == ["同系列参考", "喜剧"]
