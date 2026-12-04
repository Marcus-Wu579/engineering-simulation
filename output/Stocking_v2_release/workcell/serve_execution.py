"""Serve the built execution page and a loopback-only packing API."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import webbrowser

from solver import InvalidCase, solve_case


class Handler(SimpleHTTPRequestHandler):
    def respond(self, result, status):
        body = json.dumps(result, ensure_ascii=False, allow_nan=False).encode("utf-8")
        try:
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            self.close_connection = True

    def do_POST(self):
        if self.path != "/api/solve":
            self.respond({"error": "找不到求解接口。"}, 404)
            return
        try:
            size = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            size = 0
        if not 0 < size <= 262_144:
            self.respond({"error": "请求数据为空或超过大小上限。"}, 413)
            return
        if self.headers.get_content_type() != "application/json":
            self.respond({"error": "工况需要使用 JSON。"}, 415)
            return
        try:
            result = solve_case(json.loads(self.rfile.read(size)))
        except (ValueError, RecursionError) as error:
            message = str(error) if isinstance(error, InvalidCase) else "工况 JSON 格式有误。"
            self.respond({"error": message}, 422)
        else:
            self.respond(result, 200)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=0)
    parser.add_argument("--no-open", action="store_true")
    args = parser.parse_args()
    dist = Path(__file__).resolve().parent / "dist"
    if not (dist / "execution.html").is_file():
        parser.exit(1, "Please run npm run build first.\n")
    with ThreadingHTTPServer(("127.0.0.1", args.port), partial(Handler, directory=str(dist))) as server:
        url = f"http://127.0.0.1:{server.server_port}/execution.html"
        print(url, flush=True)
        if not args.no_open:
            webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()

