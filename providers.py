"""Schedule adapters. Times are minutes on the requested local service day."""
import json
import time
import urllib.parse
import urllib.request
from datetime import datetime
from functools import lru_cache
from zoneinfo import ZoneInfo

import mbta

ITALY = 'https://www.lefrecce.it/Channels.Website.BFF.WEB/website/'
ZONES = {'it': ZoneInfo('Europe/Rome'), 'us': mbta.ZONE}


@lru_cache(maxsize=128)
def fetch(url, payload, bucket):
    body = payload.encode() if payload is not None else None
    req = urllib.request.Request(url, data=body, headers={
        'Content-Type': 'application/json', 'Accept': 'application/json',
        'User-Agent': 'NeverStranded/0.1 (student transit planner)'})
    with urllib.request.urlopen(req, timeout=9) as response:
        return json.load(response)


def locations(network, q):
    if network == 'us':
        return mbta.search(q)
    url = ITALY + 'locations/search?' + urllib.parse.urlencode({'name': q, 'limit': 50})
    return [dict(id=str(s['id']), name=s['name']) for s in fetch(url, None, int(time.time() / 3600))]


def italian_plans(records, day, start):
    seen, result = set(), []
    for record in records:
        solution = record['solution']
        if solution.get('status') in ('CANCELLED', 'CANCELED', 'SUPPRESSED'):
            continue
        nodes = solution.get('nodes') or []
        if not nodes or not any('sud est' in str(n.get('train')).lower() for n in nodes):
            continue
        legs = []
        for n in nodes:
            train = n.get('train') or {}
            if not n['departureTime'].startswith(day.isoformat()) or not n['arrivalTime'].startswith(day.isoformat()):
                break
            mode = {'BU': 'bus', 'UB': 'walk'}.get(train.get('acronym'), 'rail')
            line = str(train.get('name') or train.get('acronym') or '–')
            dep, arr = (mbta.minutes(n[k][11:16]) for k in ('departureTime', 'arrivalTime'))
            legs.append(dict(mode=mode, line=line, trip=mode + line, stop=n['origin'],
                             origin=n['origin'], destination=n['destination'], dep=dep, arr=arr,
                             operator=train.get('description') or ''))
        if len(legs) != len(nodes) or legs[0]['dep'] < start:
            continue
        key = tuple((leg['trip'], leg['dep'], leg['origin'], leg['destination']) for leg in legs)
        if key not in seen and any(leg['mode'] != 'walk' for leg in legs):
            result.append(dict(legs=legs, before=0, after=0))
            seen.add(key)
    return result


def plan(network, a, b, day, start, walk):
    if network == 'us':
        return mbta.plan(a, b, day, start, walk)
    query = dict(departureLocationId=int(a), arrivalLocationId=int(b),
                 departureTime=f'{day}T{start // 60:02d}:{start % 60:02d}:00.000',
                 adults=1, children=0, advancedSearchRequest={'bestFare': False},
                 criteria=dict(frecceOnly=False, regionalOnly=False, noChanges=False,
                               order='DEPARTURE_DATE', limit=10, offset=0))
    records = fetch(ITALY + 'ticket/solutions', json.dumps(query),
                    int(time.time() / 180))
    return italian_plans(records['solutions'], day, start)


def live(trips):
    """Short-lived MBTA predictions and observed vehicles; never infer occupancy."""
    params = {'filter[trip]': ','.join(trips), 'include': 'vehicle'}
    url = 'https://api-v3.mbta.com/predictions?' + urllib.parse.urlencode(params)
    data = fetch(url, None, int(time.time() / 20))
    vehicles = {v['id']: v['attributes'] for v in data.get('included', []) if v['type'] == 'vehicle'}
    result = {}
    for item in data['data']:
        links = item['relationships']
        trip = (links['trip']['data'] or {}).get('id')
        stop = (links['stop']['data'] or {}).get('id')
        if trip not in trips or not stop:
            continue
        rec = result.setdefault(trip, {'stops': {}})
        attr = item['attributes']
        rec['stops'][stop] = dict(dep=attr.get('departure_time'), arr=attr.get('arrival_time'),
                                  status=attr.get('schedule_relationship'))
        vehicle = vehicles.get((links.get('vehicle', {}).get('data') or {}).get('id'))
        if vehicle and vehicle.get('updated_at') and time.time() - datetime.fromisoformat(vehicle['updated_at']).timestamp() < 120:
            rec['vehicle'] = dict(lat=vehicle['latitude'], lon=vehicle['longitude'],
                                  occupancy=vehicle['occupancy_status'], updated=vehicle['updated_at'])
    return result
