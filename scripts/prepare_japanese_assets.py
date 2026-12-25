"""Import verified Irodori samples. Originals stay outside the public web root."""
from pathlib import Path
from io import BytesIO
import argparse
import hashlib
import json
import re
import shutil
from concurrent.futures import ThreadPoolExecutor,as_completed
from urllib.error import URLError
import time
from urllib.request import Request, urlopen
from zipfile import ZipFile

ROOT=Path(__file__).resolve().parents[1]
BASE='https://www.irodori.jpf.go.jp/assets/data/pre-intermediate/'
SOURCES={
 'contents.pdf':BASE+'pdf/ZZ_contents_jp.pdf',
 'lesson01.pdf':BASE+'pdf/ZZ_L01.pdf',
 'lesson02.pdf':BASE+'pdf/ZZ_L02.pdf',
 'lesson01-audio.zip':BASE+'audio/01/ZZ_audio_L01.zip',
}

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source-dir',type=Path,default=ROOT.parent/'jpns/resources/learning/irodori')
    parser.add_argument('--output-dir',type=Path,default=ROOT/'data/japanese/materials')
    parser.add_argument('--download',action='store_true',help='Download the four official samples if local files are absent')
    parser.add_argument('--full',action='store_true',help='Import all 18 lessons and their audio from official chapter URLs')
    args=parser.parse_args()
    args.output_dir.mkdir(parents=True,exist_ok=True)
    assets={}
    provenance=[]
    sources=dict(SOURCES)
    if args.full:
        for number in range(1,19):
            sources[f'lesson{number:02}.pdf']=BASE+f'pdf/ZZ_L{number:02}.pdf'
            sources[f'lesson{number:02}-audio.zip']=BASE+f'audio/{number:02}/ZZ_audio_L{number:02}.zip'
    cache=args.output_dir/'archives'
    cache.mkdir(exist_ok=True)
    def obtain(item):
        name,url=item
        path=args.source_dir/name
        if path.exists(): raw=path.read_bytes()
        elif (cache/name).exists(): raw=(cache/name).read_bytes()
        elif args.download:
            for attempt in range(3):
                try:
                    with urlopen(Request(url,headers={'User-Agent':'bgmlikes-japanese/1.0'}),timeout=45) as response:
                        raw=response.read(40*1024*1024+1)
                    break
                except (URLError,TimeoutError,OSError):
                    if attempt==2: raise
                    print('Retrying',name,flush=True)
                    time.sleep(attempt+1)
            if len(raw)>40*1024*1024: raise ValueError('Unexpected oversized material')
        else: raise FileNotFoundError(f'{path}: use --source-dir or --download')
        if name.endswith('.pdf') and not raw.startswith(b'%PDF-'): raise ValueError(f'{name} is not a PDF')
        if name.endswith('.zip'):
            with ZipFile(BytesIO(raw)) as archive:
                if archive.testzip(): raise ValueError('Damaged audio archive')
        (cache/name).write_bytes(raw)
        print('Verified',name,flush=True)
        return name,url,cache/name
    with ThreadPoolExecutor(max_workers=2) as executor:
        futures=[executor.submit(obtain,item) for item in sources.items()]
        results=[future.result() for future in as_completed(futures)]
    for name,url,cached_path in results:
        raw=cached_path.read_bytes()
        digest=hashlib.sha256(raw).hexdigest()
        provenance.append({'file':name,'url':url,'sha256':digest,'bytes':len(raw),
                           'credit':'The Japan Foundation','policy':'https://www.irodori.jpf.go.jp/privacy.html'})
        if name.endswith('.pdf'):
            if not raw.startswith(b'%PDF-'): raise ValueError(f'{name} is not a PDF')
            (args.output_dir/name).write_bytes(raw)
            key='contents' if name=='contents.pdf' else f"lesson{int(name[6:8])}"
            assets[key]={'file':name,'mime':'application/pdf','sha256':digest}
        else:
            with ZipFile(BytesIO(raw)) as archive:
                if archive.testzip(): raise ValueError('Damaged audio archive')
                for item in archive.infolist():
                    match=re.search(r'\[(\d{2})-(\d{2})\].*\.mp3$',item.filename)
                    if not match: continue
                    if item.file_size>10*1024*1024: raise ValueError('Unexpected oversized audio')
                    key=f'L{int(match[1])}-'+match[2]
                    filename=key+'.mp3'
                    audio=archive.read(item)
                    (args.output_dir/filename).write_bytes(audio)
                    assets[key]={'file':filename,'mime':'audio/mpeg','sha256':hashlib.sha256(audio).hexdigest()}
    if len([k for k in assets if k.startswith('L1-')])!=13: raise ValueError('Expected 13 lesson-one tracks')
    if args.full:
        for lesson in range(1,19):
            if not any(key.startswith(f'L{lesson}-') for key in assets):
                raise ValueError(f'Lesson {lesson} has no imported audio')
    target=(ROOT/'src/japanese/assets.json').resolve()
    temporary=target.with_suffix('.json.tmp')
    assert target.is_relative_to(ROOT.resolve()) and temporary.is_relative_to(ROOT.resolve())
    temporary.write_text(json.dumps(assets,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    temporary.replace(target)
    (args.output_dir/'sources.json').write_text(json.dumps(provenance,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print('Imported',len(assets),'private assets; source credits and hashes retained.')

if __name__=='__main__': main()
