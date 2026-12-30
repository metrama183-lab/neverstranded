# NeverStranded

**What if the bus to class shows up full — or never shows up at all?**

A student transit project for Cosmo Hacks 2026. Started 30 December 2026.

Our first design constraint: the first student at a stop should get a useful
answer even if nobody else has installed the app. Start with scheduled service,
show when to switch to a backup, and layer recent rider reports on top.
Never confuse a scheduled departure with proof that a bus arrived.

## Try it locally

Requirements: Python 3.11+ with SQLite and IANA time zones, Node 24+ with `node:sqlite`, npm.

```sh
npm ci
npm run setup   # download and index MBTA GTFS locally; also refreshes an older index
npm test
npm start
```

Open http://localhost:4173. No account, personal location or API key required.
Use `npm start`: the Node entry point manages accounts and launches the Python
transit worker on a private loopback port. Python alone cannot serve accounts.
The fictional demo and Italian search also work without the MBTA setup step.
Rebuild after edits. Reload once the new offline worker takes control.

1. The demo clock is fixed at 07:14. Class starts at 08:00. Mark A12 **Full**.
2. Instead of waiting for another A12 arriving at 08:19, leave at 07:26,
   walk five minutes, board B7 at 07:31 and arrive at 07:57. Undo to reset.
3. Try **I'm stranded** to skip a vehicle privately, without submitting a report.
4. For real schedules, choose **Plan a trip** → **MBTA** → **Try Nubian → Harvard**,
   or select two Italian stops. Dates and times use the operator's time zone.
5. Open **Network** to compare morning and afternoon outcomes and print the
   report. All sample data is fictional and local. Real networks never use it.

## Optional private accounts

Use the account icon or **Saved → Sign up**. Better Auth handles passwords,
session cookies and recovery. A signed-in rider can explicitly select guest
bookmarks to copy into their profile. This does not erase the local originals.
Up to 50 saved journeys and one commuter reminder sync across sessions on
the same server. Stale writes are rejected; sign out on shared devices.
Notification consent and route learning are not copied to another browser.

Local development (`localhost` only) works without SMTP. Addresses are
unverified in this mode. **Forgot password** writes the reset message into
`data/private/mail/` instead of sending it. Links expire after 15 minutes.
Treat the outbox, `auth.key` and SQLite databases as private, keep them out
of source control, and do not reuse the development database in production.

For a shared server, configure the following in a private `.env` or secret
store and restart. Never put secrets in `public/` or client-side code.

- `BETTER_AUTH_URL`: canonical HTTPS origin, behind a trusted reverse proxy
  preserving Host and overwriting forwarded client IP headers.
- `BETTER_AUTH_SECRET`: stable, randomly generated secret (32 bytes or more).
- `SMTP_URL` and `MAIL_FROM`: authenticated SMTP transport and verified sender.
  When configured, email signup requires confirmation before sign-in.
- Optional `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`, and `APPLE_CLIENT_ID`
  / `APPLE_CLIENT_SECRET` (Apple Services ID and current signed client secret).
  Register the respective callback URL `https://<host>/api/auth/callback/google`
  or `https://<host>/api/auth/callback/apple`. Apple requires a real HTTPS domain.
  Incomplete providers are hidden. Social accounts are not automatically linked.

## Before the bus arrives

The 28-day history groups buses by network, stop, route/service number,
half-hour and weekday vs weekend. A trip contributes one outcome only if at
least two browser IDs agree and outnumber the other **Full**, **No show** and
**I boarded** responses combined. Late and passed reports are not boarding
outcomes. At least five observed departures on three different days are required.
Only earlier, completed service days are included. No report is not a successful ride.

The app warns about high crowding when at least three and at least half the
observed departures were full. Three no-shows representing at least a third
flag recurring missed service. A lower-disruption option must have fewer than
one third negative outcomes, no current warning and an on-time arrival. The
rider chooses whether to switch. These are heuristics on voluntary reports,
not calibrated probabilities, passenger counts or verified cancellations.
Dashboard interventions are proposals for review, not timetable changes.

## Commuter mode and installation

Use the bell after finding a real trip. Optional learning remembers up to
eight route/time combinations and fourteen service dates each on the device.
Suggestions require two separate dates in the last four weeks, a matching
weekday and a nearby departure window. Turn learning off to erase that history.

Set one repeating reminder with selected weekdays and 5–30 minutes' notice.
Browser notifications require user permission and a running app. Browsers may
suspend background tabs. **Saved → Calendar** exports four weeks of fixed alarms
without stop names; import the file into a calendar for closed-app reminders.
Imported events do not update automatically and must be removed separately.

Installation requires localhost or HTTPS and browser support. Open **Info →
Install app**, or use **Share → Add to Home Screen** in iOS Safari. The MBTA
map lets riders compare options and inspect stops. FSE shows a schematic and
an optional external stop search instead of guessing map coordinates.

## Coverage and limits

- **Italy:** [Trenitalia](https://www.trenitalia.com/) journey search, filtered to
  solutions including [FS Sud Est](https://www.fssudest.it/). Up to ten results
  per query, including rail and walking links. The website interface is not a
  guaranteed public API. Coverage is partial; no FSE live positions or seat counts.
  Check provider terms and arrange access before wider rollout.
- **Boston:** [MBTA GTFS](https://www.mbta.com/developers/gtfs) buses with service
  dates, exceptions, direct journeys and one same-stop transfer. Up to 30 options
  within a three-hour departure window. Refresh the feed regularly. MBTA V3
  predictions and recent positions are best-effort for up to 20 trips. Maps use
  [OpenStreetMap](https://www.openstreetmap.org/copyright) and schematic stop links.
  Nearby-stop walks are optional estimates, not pedestrian directions.
- **Planning:** same-day only. Cutoffs apply to the returned options, not every
  possible service. A missed connection, full vehicle or cancellation can still
  leave no suitable backup. Verify with the operator before traveling.
- **Assistant:** a bilingual, on-device nearest-example classifier selects an
  intent. The planner computes all times. It does not track riders, generate
  schedules, or send their questions to a language model.

## Reports and privacy

The demo never publishes reports. In real searches the server accepts reports
from 15 minutes before to 45 minutes after the scheduled departure. A report
leaves the live view after 15 minutes or when voting closes, whichever is
earlier. Per-departure pseudonyms are pruned on the next reports or insights
request after voting closes. Counts without device IDs are pruned after the
28-day window on the same request paths. A signed-in account or guest browser
gets one replaceable vote per departure/boarding stop. The Python service
receives a pseudonym, not the email address or authentication cookie. A
single external report warns; two agreeing devices, or your own report, exclude
full, passed or missing rides. This is not identity verification or an official
cancellation. Report tickets are reissued by searching again after a server restart.

Guest schedules, routine, learned dates and bookmarks stay on the device
and can be cleared in Info. The guest timetable can reopen offline after the
first successful load. Signed-in bookmarks and the reminder live on the
server; the signed-in timetable and learned journeys stay in tab memory.
Reopening a private profile, new searches, maps, reports and predictions require a network.
Italian queries go through the server to Trenitalia. The browser requests tiles
when opening an MBTA map. No GPS permission is requested.

This is a local pilot, not a hosted service. Reports are shared only between
clients of the same server. A public pilot needs HTTPS, rate limiting, moderation,
provider clearance and a privacy review. Do not use the interface while driving.
No personal commutes, school names or student locations in source control.

Development uses AI assistance for research, implementation and testing.
