from datetime import date
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import mbta
import providers
import server


class Transit(unittest.TestCase):
    def test_calendar_exception_removes_weekday_and_adds_holiday(self):
        db = sqlite3.connect(':memory:')
        db.executescript("""
            CREATE TABLE calendar(service,days,start,end);
            CREATE TABLE exceptions(service,day,kind);
            INSERT INTO calendar VALUES('weekday','1111100','20261201','20270201');
            INSERT INTO exceptions VALUES('weekday','20270101','2'),('holiday','20270101','1');
        """)
        self.assertEqual(mbta.services(db, date(2027, 1, 1)), {'holiday'})
        self.assertEqual(mbta.services(db, date(2027, 1, 4)), {'weekday'})

    def test_fse_only_normalizes_real_nodes_once(self):
        node = dict(origin='A', destination='B', departureTime='2027-01-05T07:01:00',
                    arrivalTime='2027-01-05T07:44:00',
                    train=dict(description='FS Sud Est', acronym='BU', name='11'))
        record = dict(solution=dict(nodes=[node]))
        day = date(2027, 1, 5)
        data = providers.italian_plans([record, record], day, 400)
        self.assertEqual(len(data), 1)
        self.assertEqual(data[0]['legs'][0]['mode'], 'bus')
        self.assertEqual(providers.italian_plans([record], day, 430), [])
        node['train']['description'] = 'Other'
        self.assertEqual(providers.italian_plans([record], day, 400), [])

    def test_expiry_vote_replacement_undo_and_signature(self):
        leg = dict(mode='bus', trip='11', stop='A', dep=420)
        server.tickets('it', date(2027, 1, 2), [dict(legs=[leg])])
        run = leg['key']
        now = int(run.split('.')[1])
        a = dict(device='a'*32, keys=[run], kind='full', run=run, ticket=leg['ticket'])
        b = dict(a, device='b'*32)
        with TemporaryDirectory() as folder, patch.object(mbta, 'DATA', Path(folder)):
            with self.assertRaises(ValueError):
                server.reports(dict(a, ticket='invalid'), now)
            with self.assertRaises(ValueError):
                server.reports(a, now - 3600)
            server.reports(a, now)
            self.assertEqual(server.reports(a, now)[run]['counts'], {'full': 1})
            self.assertEqual(server.reports(b, now)[run]['counts'], {'full': 2})
            self.assertEqual(server.reports(dict(a, kind='late'), now)[run]['counts'], {'full': 1, 'late': 1})
            self.assertEqual(server.reports(dict(a, kind='undo'), now)[run]['counts'], {'full': 1})
            self.assertEqual(server.reports(dict(device=a['device'], keys=[run]), now + server.TTL), {})
