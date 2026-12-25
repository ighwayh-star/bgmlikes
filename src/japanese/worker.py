import logging
import time
from pathlib import Path
from src.config import load_optional
from .store import LearningStore
from .notifications import tick

def main():
    logging.basicConfig(level=logging.INFO)
    store=LearningStore(load_optional('JAPANESE_DB_PATH') or str(Path(__file__).resolve().parents[2]/'data/japanese.db'))
    while True:
        try:
            delivered=tick(store)
            logging.info('Japanese scheduler heartbeat; accepted=%s',delivered)
        except Exception:
            logging.exception('Japanese scheduler failed')
        time.sleep(60)

if __name__=='__main__': main()
