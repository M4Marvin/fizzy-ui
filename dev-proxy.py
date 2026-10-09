"""Dev server: serves public/ and proxies /api/* to the live Vikunja instance."""
import json
import urllib.request
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from functools import partial

UPSTREAM = 'https://todo.m4marvin.com'


class H(SimpleHTTPRequestHandler):
    def _proxy(self):
        path = self.path.replace('/api', '', 1) or '/'
        url = UPSTREAM + '/api' + path
        data = None
        if self.command in ('POST', 'PUT', 'PATCH'):
            n = int(self.headers.get('Content-Length') or 0)
            data = self.rfile.read(n) if n else None
        req = urllib.request.Request(url, data=data, method=self.command,
                                     headers={'Content-Type': 'application/json',
                                              'User-Agent': 'fizzy-ui-dev/0.1'})
        auth = self.headers.get('Authorization')
        if auth:
            req.add_header('Authorization', auth)
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                body = r.read()
                self.send_response(r.status)
                self.send_header('Content-Type', r.headers.get('Content-Type', 'application/json'))
                self.send_header('Content-Length', str(len(body)))
                self.end_headers()
                self.wfile.write(body)
        except urllib.error.HTTPError as e:
            body = e.read()
            self.send_response(e.code)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)

    def do_GET(self):
        if self.path.startswith('/api/'):
            return self._proxy()
        return super().do_GET()

    def do_POST(self):
        return self._proxy() if self.path.startswith('/api/') else self.send_error(404)

    def do_PUT(self):
        return self._proxy() if self.path.startswith('/api/') else self.send_error(404)

    def do_PATCH(self):
        return self._proxy() if self.path.startswith('/api/') else self.send_error(404)

    def do_DELETE(self):
        return self._proxy() if self.path.startswith('/api/') else self.send_error(404)

    def log_message(self, *a):
        pass


if __name__ == '__main__':
    import sys
    root = sys.argv[1] if len(sys.argv) > 1 else 'public'
    ThreadingHTTPServer(('127.0.0.1', 8901), partial(H, directory=root)).serve_forever()
    print('up')
