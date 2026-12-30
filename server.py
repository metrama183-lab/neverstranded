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
KINDS = ('full', 'missing', 'late', 'passed', 'boarded')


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
            # Only the boarding point, not the journey's destination, is needed
            # to compare a run with similar services on earlier days.
            profile = json.dumps([leg.get('line', leg['trip']), leg.get('origin', leg['stop']),
                                  str(leg['stop']), leg['mode']], ensure_ascii=True)
            leg['ticket'] = sign(handle + profile) + profile
    return plans


def database():
    mbta.DATA.mkdir(exist_ok=True)
    db = sqlite3.connect(mbta.DATA / 'reports.sqlite')
    db.execute('''CREATE TABLE IF NOT EXISTS reports(
        run TEXT, device TEXT, kind TEXT, stamp INTEGER, PRIMARY KEY(run,device))''')
    db.execute('''CREATE TABLE IF NOT EXISTS samples(
        run TEXT PRIMARY KEY, network TEXT, day TEXT, weekend INTEGER, slot INTEGER,
        line TEXT, origin TEXT, stop TEXT, full INTEGER, missing INTEGER, boarded INTEGER)''')
    return db


def prune(db, now):
    # Votes are visible for 15 minutes. Keep the per-run deduplication key only
    # until voting closes. The longer-lived samples contain no device IDs.
    db.execute('DELETE FROM reports WHERE CAST(substr(run,4,10) AS INTEGER) < ?', (now - 2700,))
    for network, zone in providers.ZONES.items():
        cutoff = datetime.fromtimestamp(now, zone).date() - timedelta(days=28)
        db.execute('DELETE FROM samples WHERE network=? AND day<?', (network, str(cutoff)))


def update_sample(db, run, profile):
    line, origin, stop, mode = json.loads(profile)
    if mode != 'bus':
        return
    network, stamp, _ = run.split('.')
    dt = datetime.fromtimestamp(int(stamp), providers.ZONES[network])
    counts = dict(db.execute('SELECT kind,count(*) FROM reports WHERE run=? GROUP BY kind', (run,)))
    if not counts:
        db.execute('DELETE FROM samples WHERE run=?', (run,))
        return
    db.execute('INSERT OR REPLACE INTO samples VALUES(?,?,?,?,?,?,?,?,?,?,?)',
               (run, network, str(dt.date()), dt.weekday() >= 5, dt.hour * 60 + dt.minute // 30 * 30,
                line, origin, stop, counts.get('full', 0), counts.get('missing', 0), counts.get('boarded', 0)))


def insights(network, now):
    """Each departure has at most one outcome. Silence is not a successful boarding."""
    today = datetime.fromtimestamp(now, providers.ZONES[network]).date()
    with database() as db:
        prune(db, now)
        rows = db.execute('''
            WITH outcomes AS (
                SELECT *, CASE
                    WHEN full>=2 AND full>missing+boarded THEN 'full'
                    WHEN missing>=2 AND missing>full+boarded THEN 'missing'
                    WHEN boarded>=2 AND boarded>full+missing THEN 'boarded'
                END AS outcome
                FROM samples WHERE network=? AND day<? AND CAST(substr(run,4,10) AS INTEGER)<?
            )
            SELECT line,origin,stop,weekend,slot,count(*),sum(outcome='full'),
                   sum(outcome='missing'),sum(outcome='boarded'),count(DISTINCT day)
            FROM outcomes WHERE outcome IS NOT NULL
            GROUP BY line,origin,stop,weekend,slot
            HAVING count(*)>=5 AND count(DISTINCT day)>=3
            ORDER BY sum(outcome!='boarded') DESC,slot,line
        ''', (network, str(today), now - 2700))
        fields = ('line','origin','stop','weekend','slot','total','full','missing','boarded','days')
        return [dict(zip(fields, row)) for row in rows]


def reports(body, now):
    device = body['device']
    keys = body['keys']
    if not re.fullmatch('[a-f0-9-]{32,36}', device) or not isinstance(keys, list) or len(keys) > 100:
        raise ValueError()
    if any(not re.fullmatch(r'(it|us)\.\d{10}\.[a-f0-9]{24}', k) for k in keys):
        raise ValueError()
    with database() as db:
        prune(db, now)
        if 'kind' in body:
            run = body['run']
            kind = body['kind']
            ticket = body['ticket']
            profile = ticket[32:]
            if run not in keys or kind not in (*KINDS, 'undo') or not profile or not hmac.compare_digest(sign(run + profile), ticket[:32]):
                raise ValueError()
            elapsed = now - int(run.split('.')[1])
            if not -15 * 60 <= elapsed <= 45 * 60 or (kind == 'missing' and elapsed < 0):
                raise ValueError('Outside report window')
            voter = sign(run + device)
            if kind == 'undo':
                db.execute('DELETE FROM reports WHERE run=? AND device=?', (run, voter))
            else:
                db.execute('INSERT OR REPLACE INTO reports VALUES(?,?,?,?)', (run, voter, kind, now))
            update_sample(db, run, profile)
        out = {}
        for run in set(keys):
            for voter, kind, stamp in db.execute('SELECT device,kind,stamp FROM reports WHERE run=? AND stamp>?',
                                                (run, now - TTL)):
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
    if path == '/api/insights':
        return insights(network, int(time.time()))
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
        self.send_header('Referrer-Policy', 'strict-origin')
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
    with ThreadingHTTPServer((os.getenv('HOST', '127.0.0.1'), port), Handler) as server:
        print(f'NeverStranded • http://localhost:{server.server_port}', flush=True)
        server.serve_forever()
