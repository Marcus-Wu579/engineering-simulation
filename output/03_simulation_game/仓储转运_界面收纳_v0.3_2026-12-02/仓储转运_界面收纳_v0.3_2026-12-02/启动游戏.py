from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from functools import partial
import argparse,webbrowser
from urllib.request import urlopen
parser=argparse.ArgumentParser(description='启动本地叉车游戏')
parser.add_argument('--port',type=int,default=8876)
parser.add_argument('--no-open',action='store_true')
parser.add_argument('--mode',choices=['drive','stacking'],default='drive')
args=parser.parse_args()
root=Path(__file__).resolve().parent/'game'
page='stacking.html' if args.mode=='stacking' else ''
url=f'http://127.0.0.1:{args.port}/'+page
try: server=ThreadingHTTPServer(('127.0.0.1',args.port),partial(SimpleHTTPRequestHandler,directory=str(root)))
except OSError as e:
    try:
        with urlopen(url,timeout=2) as response: body=response.read(400000).decode('utf-8')
        same_game=('stacking-core' in body or 'stacking.mjs' in body) if page else ('local-guide.js' in body or 'challenge.mjs' in body)
    except Exception: same_game=False
    if same_game:
        print('游戏已在运行：'+url,flush=True)
        if not args.no_open:webbrowser.open(url)
        raise SystemExit(0)
    raise SystemExit('启动失败：端口可能已占用。可运行 python3 启动游戏.py --port 8878\n'+str(e))
print('游戏地址：'+url,flush=True)
print('保持此窗口打开，按 Ctrl+C 结束。',flush=True)
if not args.no_open:webbrowser.open(url)
try:server.serve_forever()
except KeyboardInterrupt:pass
finally:server.server_close()
