"""Create a consistent SQLite snapshot and a matching materials backup."""
from datetime import datetime,timezone
from pathlib import Path
import argparse
import shutil
import sqlite3
from src.config import load_optional

def main():
    root=Path(__file__).resolve().parents[1]
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--destination',type=Path,required=True)
    args=parser.parse_args()
    source=Path(load_optional('JAPANESE_DB_PATH') or str(root/'data/japanese.db')).resolve()
    materials=Path(load_optional('JAPANESE_MATERIALS_DIR') or str(root/'data/japanese/materials')).resolve()
    target=(args.destination/datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')).resolve()
    if target==materials or target.is_relative_to(materials): raise ValueError('Backup destination must be outside the materials directory')
    if not source.is_file(): raise FileNotFoundError('Learning database has not been created yet')
    target.mkdir(parents=True,exist_ok=False)
    with sqlite3.connect(f'{source.as_uri()}?mode=ro',uri=True) as connection:
        with sqlite3.connect(target/'japanese.db') as backup: connection.backup(backup)
    if materials.is_dir(): shutil.copytree(materials,target/'materials')
    shutil.copy2(root/'src/japanese/assets.json',target/'assets.json')
    print('Backup complete:',target)

if __name__=='__main__': main()
