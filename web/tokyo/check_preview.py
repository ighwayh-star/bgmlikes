"""Run against the local Tokyo trial with python web/tokyo/check_preview.py."""
from http.client import HTTPConnection
from time import perf_counter

connection = HTTPConnection("127.0.0.1", 8794, timeout=20)
for attempt in range(2):
    for index in range(3):
        start = perf_counter()
        connection.request("GET", f"/preview/{index}")
        result = connection.getresponse()
        size = len(result.read())
        elapsed = perf_counter() - start
        print(index, result.status, size, f"{elapsed:.4f}s", flush=True)
        assert result.status == 200 and size > 0
        if attempt:
            assert elapsed < 0.15, "slow repeated preview"
connection.close()
