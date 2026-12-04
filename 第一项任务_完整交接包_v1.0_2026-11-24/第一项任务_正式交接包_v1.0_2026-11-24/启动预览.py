from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from functools import partial
import webbrowser, sys
folder=Path(__file__).resolve().parent/'网页预览'
server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=str(folder)))
url=f'http://127.0.0.1:{server.server_address[1]}/handoff.html'
print('工作台地址：'+url,flush=True)
print('保持此窗口打开；按Ctrl+C结束。',flush=True)
if '--no-open' not in sys.argv:webbrowser.open(url)
try:server.serve_forever()
except KeyboardInterrupt:pass
finally:server.server_close()
