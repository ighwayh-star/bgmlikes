#!/usr/bin/env bash
set -euo pipefail
cd /opt/bgmlikes

# Wait for the initial full crawl, retry users that did not complete, then
# rebuild the rated matrix and reload the in-memory recommender.
while pgrep -f '[p]ython -m scripts.recrawl_corpus' >/dev/null; do
  sleep 60
done

runuser -u www-data -- /opt/bgmlikes/venv/bin/python -m scripts.recrawl_corpus \
  >> /opt/bgmlikes/data/recrawl.log 2>&1
runuser -u www-data -- /opt/bgmlikes/venv/bin/python -m scripts.build_rated_table \
  >> /opt/bgmlikes/data/recrawl.log 2>&1
systemctl restart bgmlikes
curl --fail --silent --show-error http://127.0.0.1:8000/v1/health \
  >> /opt/bgmlikes/data/recrawl.log
printf '\nFINALIZED %s\n' "$(date --iso-8601=seconds)" \
  >> /opt/bgmlikes/data/recrawl.log
