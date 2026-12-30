import json

from scripts.build_atlas_parts import partition


def test_parts_restore_work_order_history_and_invalidate_only_changed_detail():
    def work(sid, lng):
        return {"id": sid, "center": [35, lng],
                "points": [[str(i), 35, lng, 1, "地点", None, [0, "_photo"]]
                           for i in range(1800)]}

    source = {"format": 1, "modified": 42, "history": [{"id": 99}],
              "works": [work(1, 140), work(2, 135)]}
    index, parts = partition(source)
    result = json.loads(index)
    assert len(parts) == 2 and result["format"] == 2
    result["format"] = 1
    for item in result["works"]:
        extra = json.loads(parts[item.pop("part")])[str(item["id"])]
        for row, fields in zip(item["points"], extra, strict=True):
            row.extend(fields)
    assert source == result
    source["works"][0]["points"][0][4] = "更新"
    updated_index, updated = partition(source)
    assert index != updated_index
    assert len(parts.keys() & updated.keys()) == 1
