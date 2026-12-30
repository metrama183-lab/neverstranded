"""Build a local stop index from MBTA GTFS. Refresh with python3 mbta.py."""
import csv
import io
import math
import os
import sqlite3
import urllib.request
import zipfile
from datetime import date, datetime
from pathlib import Path
from zoneinfo import ZoneInfo

DATA = Path(__file__).parent / 'data'
DB = DATA / 'mbta.sqlite'
URL = 'https://cdn.mbta.com/MBTA_GTFS.zip'
ZONE = ZoneInfo('America/New_York')


def minutes(s):
    return int(s[:2]) * 60 + int(s[3:5])


def build(refresh=True):
    DATA.mkdir(exist_ok=True)
    archive = DATA / 'mbta.zip'
    if refresh or not archive.exists():
        with urllib.request.urlopen(URL, timeout=60) as response:
            archive.write_bytes(response.read())
    temp = DB.with_suffix('.building')
    temp.unlink(missing_ok=True)
    db = sqlite3.connect(temp)
    db.executescript("""
        PRAGMA journal_mode=OFF;
        CREATE TABLE stops(id TEXT PRIMARY KEY,name TEXT,lat REAL,lon REAL);
        CREATE TABLE trips(id TEXT PRIMARY KEY,line TEXT,service TEXT);
        CREATE TABLE calls(trip TEXT,stop TEXT,seq INTEGER,dep INTEGER,arr INTEGER,pick INTEGER,dropoff INTEGER);
        CREATE TABLE calendar(service TEXT,days TEXT,start TEXT,end TEXT);
        CREATE TABLE exceptions(service TEXT,day TEXT,kind TEXT);
    """)
    with zipfile.ZipFile(archive) as feed:
        def rows(name):
            with feed.open(name + '.txt') as stream:
                yield from csv.DictReader(io.TextIOWrapper(stream, encoding='utf-8-sig'))

        lines = {r['route_id']: r['route_short_name'] or r['route_id']
                 for r in rows('routes') if r['route_type'] == '3'}
        trips = [(r['trip_id'], lines[r['route_id']], r['service_id'])
                 for r in rows('trips') if r['route_id'] in lines]
        ids = {t[0] for t in trips}
        stops = set()
        db.executemany('INSERT INTO trips VALUES(?,?,?)', trips)
        db.executemany('INSERT INTO calendar VALUES(?,?,?,?)', (
            (r['service_id'], ''.join(r[d] for d in 'monday tuesday wednesday thursday friday saturday sunday'.split()),
             r['start_date'], r['end_date']) for r in rows('calendar')))
        db.executemany('INSERT INTO exceptions VALUES(?,?,?)', (
            (r['service_id'], r['date'], r['exception_type']) for r in rows('calendar_dates')))

        def calls():
            for r in rows('stop_times'):
                if r['trip_id'] not in ids or not r['departure_time'] or not r['arrival_time']:
                    continue
                stops.add(r['stop_id'])
                yield (r['trip_id'], r['stop_id'], r['stop_sequence'], minutes(r['departure_time']),
                       minutes(r['arrival_time']), r['pickup_type'] or 0, r['drop_off_type'] or 0)

        db.executemany('INSERT INTO calls VALUES(?,?,?,?,?,?,?)', calls())
        db.executemany('INSERT INTO stops VALUES(?,?,?,?)', (
            (r['stop_id'], r['stop_name'], r['stop_lat'], r['stop_lon'])
            for r in rows('stops') if r['stop_id'] in stops))
    db.executescript("""
        CREATE INDEX boarding ON calls(stop,dep);
        CREATE INDEX riding ON calls(trip,seq);
        CREATE INDEX exception ON exceptions(day);
    """)
    db.close()
    os.replace(temp, DB)
    print(f'MBTA: {len(lines)} bus routes, {len(stops)} stops, {len(ids)} trip records')


def connect():
    if not DB.exists():
        raise RuntimeError('MBTA index missing')
    return sqlite3.connect(DB.as_uri() + '?mode=ro', uri=True)


def search(term):
    with connect() as db:
        return [dict(id=i, name=n) for i, n in db.execute(
            'SELECT id,name FROM stops WHERE instr(lower(name),?) OR id=? ORDER BY instr(lower(name),?),name LIMIT 25',
            (term.lower(), term, term.lower()))]


def services(db, day):
    key = day.strftime('%Y%m%d')
    active = {s for s, days in db.execute('SELECT service,days FROM calendar WHERE start<=? AND end>=?',
                                          (key, key)) if days[day.weekday()] == '1'}
    for service, kind in db.execute('SELECT service,kind FROM exceptions WHERE day=?', (key,)):
        (active.add if kind == '1' else active.discard)(service)
    return active


def nearby(stops, point, max_walk):
    _, lat, lon = stops[point]
    out = {point: 0}
    if max_walk:
        for key, (_, y, x) in stops.items():
            # Approximation only; no street or crossing information in stop coordinates.
            meters = math.hypot((y - lat) * 111195, (x - lon) * 111195 * math.cos(math.radians(lat)))
            duration = 2 + math.ceil(meters * 1.35 / 70)
            if duration <= max_walk and key != point:
                out[key] = duration
    return out


def plan(origin, destination, day, start, walk):
    with connect() as db:
        stops = {i: (n, y, x) for i, n, y, x in db.execute('SELECT * FROM stops')}
        if origin not in stops or destination not in stops:
            raise ValueError('Unknown stop')
        active = services(db, day)
        if not active:
            raise ValueError('Date outside timetable')
        lines = {t: line for t, line, service in db.execute('SELECT * FROM trips') if service in active}
        starts = nearby(stops, origin, walk)
        ends = nearby(stops, destination, walk)

        def board(stop, earliest, window):
            return [(trip, seq, dep) for trip, seq, dep in db.execute(
                'SELECT trip,seq,dep FROM calls WHERE stop=? AND dep BETWEEN ? AND ? AND pick=0 ORDER BY dep',
                (stop, earliest, earliest + window)) if trip in lines]

        def ride(trip, seq):
            return db.execute('SELECT stop,arr,dropoff FROM calls WHERE trip=? AND seq>? ORDER BY seq', (trip, seq))

        def leg(trip, a, b, dep, arr, path):
            return dict(mode='bus', line=lines[trip], trip=trip, stop=a, end=b,
                        origin=stops[a][0], destination=stops[b][0], dep=dep, arr=arr,
                        path=[stops[s][1:] for s in path], names=[stops[s][0] for s in path])

        # A transfer must use the same stop ID. Index inbound journeys backwards
        # from the destination instead of expanding every possible outgoing trip.
        inbound = {}
        for end, after in ends.items():
            for trip, seq, arr in db.execute(
                    'SELECT trip,seq,arr FROM calls WHERE stop=? AND arr BETWEEN ? AND ? AND dropoff=0',
                    (end, start, start + 300)):
                if trip not in lines:
                    continue
                for via, dep, vseq in db.execute(
                        'SELECT stop,dep,seq FROM calls WHERE trip=? AND seq<? AND pick=0', (trip, seq)):
                    inbound.setdefault(via, []).append((dep, trip, vseq, end, arr, after))
        best = {}
        for a, before in starts.items():
            for trip, seq, dep in board(a, start + before, 180):
                path = [a]
                for via, arr, drop in ride(trip, seq):
                    path.append(via)
                    if drop:
                        continue
                    options = [(arr + ends[via], ends[via], None)] if via in ends else []
                    for second_dep, second, vseq, end, arrival, after in inbound.get(via, []):
                        if second != trip and 5 <= second_dep - arr <= 35 and end != a:
                            options.append((arrival + after, after, (second, vseq, end, second_dep, arrival)))
                    for finish, after, transfer in options:
                        score = (finish + 6 * bool(transfer), before + after)
                        if finish >= 1440 or score >= best.get(trip, ((9999,),))[0]:
                            continue
                        legs = [leg(trip, a, via, dep, arr, path)]
                        if transfer:
                            second, vseq, end, second_dep, arrival = transfer
                            track = [via]
                            for point, _, _ in ride(second, vseq):
                                track.append(point)
                                if point == end:
                                    break
                            legs.append(leg(second, via, end, second_dep, arrival, track))
                        best[trip] = (score, dict(legs=legs, before=before, after=after))
        return sorted([item for _, item in best.values()], key=lambda p: p['legs'][0]['dep'])[:30]


if __name__ == '__main__':
    build()
