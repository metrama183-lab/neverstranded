"""Local pilot server. Run behind a TLS proxy with rate limits for a shared pilot."""
from datetime import date, datetime, time as clock, timedelta
import hashlib
import hmac
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
import re
import secrets
import sqlite3
import time
from urllib.error import HTTPError
from urllib.parse import urlsplit

import mbta
import providers

ROOT = mbta.DATA.parent / 'dist'
SECRET = secrets.token_bytes()
TTL = 15 * 60
KINDS = ('full', 'missing', 'late', 'passed')


def sign(text):
    return hmac.digest(SECRET, text.encode(), 'sha256').hex()[:32]


def tickets(network, day, plans):
    for plan in plans:
        for leg in plan['legs']:
            if leg['mode'] == 'walk':
                continue
            departure = datetime.combine(day, clock.min, providers.ZONES[network]) + timedelta(minutes=leg['dep'])
            key = f"{network}:{day}:{leg['trip']}:{leg['stop']}:{leg['dep']}"
            handle = f"{network}.{int(departure.timestamp())}.{hashlib.sha256(key.encode()).hexdigest()[:24]}"
            leg['key'] = handle
            leg['ticket'] = sign(handle)
    return plans


def database():
    mbta.DATA.mkdir(exist_ok=True)
    db = sqlite3.connect(mbta.DATA / 'reports.sqlite')
    db.execute('''CREATE TABLE IF NOT EXISTS reports(
        run TEXT, device TEXT, kind TEXT, stamp INTEGER, PRIMARY KEY(run,device))''')
    return db


def reports(body, now):
    device = body['device']
    keys = body['keys']
    if not re.fullmatch('[a-f0-9-]{32,36}', device) or not isinstance(keys, list) or len(keys) > 100:
        raise ValueError()
    if any(not re.fullmatch(r'(it|us)\.\d{10}\.[a-f0-9]{24}', k) for k in keys):
        raise ValueError()
    with database() as db:
        db.execute('DELETE FROM reports WHERE stamp<=?', (now - TTL,))
        if 'kind' in body:
            run = body['run']
            kind = body['kind']
            if run not in keys or kind not in (*KINDS, 'undo') or not hmac.compare_digest(sign(run), body['ticket']):
                raise ValueError()
            if not -15 * 60 <= now - int(run.split('.')[1]) <= 45 * 60:
                raise ValueError('Outside report window')
            voter = sign(run + device)
            if kind == 'undo':
                db.execute('DELETE FROM reports WHERE run=? AND device=?', (run, voter))
            else:
                db.execute('INSERT OR REPLACE INTO reports VALUES(?,?,?,?)', (run, voter, kind, now))
        out = {}
        for run in set(keys):
            for voter, kind, stamp in db.execute('SELECT device,kind,stamp FROM reports WHERE run=?', (run,)):
                group = out.setdefault(run, {'counts': {}, 'expires': now + TTL})
                group['counts'][kind] = group['counts'].get(kind, 0) + 1
                group['expires'] = min(group['expires'], stamp + TTL)
                if voter == sign(run + device):
                    group['mine'] = kind
        return out


def api(path, body):
    if path == '/api/reports':
        return reports(body, int(time.time()))
    if path == '/api/live':
        trips = body['trips']
        if not isinstance(trips, list) or not 1 <= len(trips) <= 20 or not all(
                re.fullmatch(r'[\w-]{1,40}', t) for t in trips):
            raise ValueError()
        return providers.live(trips)
    network = body['network']
    if network not in providers.ZONES:
        raise ValueError()
    if path == '/api/stops':
        q = body['q'].strip()
        if not 2 <= len(q) <= 80:
            raise ValueError()
        return providers.locations(network, q)
    if path == '/api/plan':
        day = date.fromisoformat(body['day'])
        start, walk = body['start'], body['walk']
        a, b = body['a'], body['b']
        if a == b or not all(re.fullmatch(r'[\w-]{1,25}', v) for v in (a, b)):
            raise ValueError()
        if type(start) is not int or not 0 <= start < 1440 or walk not in (0, 8, 12):
            raise ValueError()
        return tickets(network, day, providers.plan(network, a, b, day, start, walk))
    raise ValueError()


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def log_message(self, *args):
        pass  # no IP / request logs

    def list_directory(self, path):
        self.send_error(404)

    def end_headers(self):
        self.send_header('Referrer-Policy', 'no-referrer')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Cache-Control', 'no-store' if self.path.startswith('/api/') else 'no-cache')
        super().end_headers()

    def do_POST(self):
        code = 200
        try:
            if self.headers.get_content_type() != 'application/json':
                raise ValueError()
            if self.headers.get('Origin') and urlsplit(self.headers['Origin']).netloc != self.headers['Host']:
                raise ValueError()
            size = int(self.headers['Content-Length'])
            if not 0 < size <= 16384:
                raise ValueError()
            output = api(self.path, json.loads(self.rfile.read(size)))
        except HTTPError as e:
            code, output = 502, {'error': 'provider', 'status': e.code}
        except (TypeError, ValueError, KeyError, AttributeError, IndexError, OverflowError):
            code, output = 400, {'error': 'invalid'}
        except (OSError, RuntimeError, sqlite3.Error):
            code, output = 503, {'error': 'unavailable'}
        encoded = json.dumps(output).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(encoded)))
        self.end_headers()
        self.wfile.write(encoded)


if __name__ == '__main__':
    port = int(os.getenv('PORT', '4173'))
    print(f'NeverStranded • http://localhost:{port}', flush=True)
    ThreadingHTTPServer((os.getenv('HOST', '127.0.0.1'), port), Handler).serve_forever()
