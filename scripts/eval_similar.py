"""Run with python -m scripts.eval_similar against the local corpus."""
import argparse
import json
from pathlib import Path
from time import perf_counter

import numpy as np
from fastapi import FastAPI
from fastapi.testclient import TestClient
from src.config import load_blocklist
from src.recommender import Recommender
from src.similar import SimilarIndex, similar_router

GROUPS = {
    "热门": [400602, 10380, 328609, 9717, 265],
    "冷门": [36126, 557531, 226282, 209955, 4195],
    "2026夏": [571784, 501963, 334105, 577191, 622206],
    "续作": [3774, 118335, 174043, 109386, 278826],
    "国产": [244008, 1962, 13603, 320224, 358660],
    "欧美": [335036, 133860, 1104, 209925, 93377],
}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--coverage", action="store_true", help="Score every unblocked entry")
    args = parser.parse_args()
    db = Path("data/collections.db")
    model = Recommender(db, site_blocked=load_blocklist())
    if args.coverage:
        index = SimilarIndex(model, db)
        counts = {"total": 0, "three_or_more": 0, "empty": 0, "cold": 0, "cold_three_or_more": 0}
        for sid in index.ids:
            if sid in model._site_blocked:
                continue
            items = index.lookup(sid)
            ids = [item["subject_id"] for item in items]
            roots = {index.family.get(i, i) for i in [sid, *ids]}
            assert len(roots) == len(ids) + 1 and not model._site_blocked.intersection(ids)
            counts["total"] += 1
            counts["three_or_more"] += len(ids) >= 3
            counts["empty"] += not ids
            if sid not in model._iidx:
                counts["cold"] += 1
                counts["cold_three_or_more"] += len(ids) >= 3
        print(json.dumps(counts))
        return
    app = FastAPI()
    app.include_router(similar_router(model, db))
    samples, timings = [], []
    with TestClient(app) as client:
        for group, ids in GROUPS.items():
            for sid in ids:
                url = f"/api/subject/{sid}/similar"
                old = [item.name for item in model.similar_items(sid, k=5)]
                response = client.get(url)
                response.raise_for_status()
                items = response.json()["similar"]
                samples.append(dict(group=group, id=sid, title=model.subject_meta[sid]["name"],
                                    baseline=old, similar=items))
                for _ in range(5):
                    start = perf_counter()
                    repeated = client.get(url)
                    assert repeated.json()["similar"] == items
                    timings.append((perf_counter() - start) * 1000)
    print(json.dumps(dict(warm_p95_ms=np.percentile(timings, 95), samples=samples),
                     ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
