# NeverStranded

**What if the bus to class shows up full — or never shows up at all?**

A student transit project for Cosmo Hacks 2026. Started 30 December 2026.

Our first design constraint: the first student at a stop should get a useful
answer even if nobody else has installed the app. Start with scheduled service,
show when to switch to a backup, and layer recent rider reports on top.
Never confuse a scheduled departure with proof that a bus arrived.

## Try it locally

Requirements: Python 3.11+ with SQLite and IANA time zones, Node 22+, npm.

```sh
npm ci
npm run setup   # download and index MBTA GTFS locally; also refreshes an older index
npm test
npm start
```

Open http://localhost:4173. No account, personal location or API key required.
The fictional demo and Italian search also work without the MBTA setup step.
Rebuild after edits. Reload once the new offline worker takes control.

1. The demo clock is fixed at 07:14. Class starts at 08:00. Mark A12 **Full**.
2. Instead of waiting for another A12 arriving at 08:19, leave at 07:26,
   walk five minutes, board B7 at 07:31 and arrive at 07:57. Undo to reset.
3. Try **I'm stranded** to skip a vehicle privately, without submitting a report.
4. For real schedules, choose **Plan a trip** → **MBTA** → **Try Nubian → Harvard**,
   or select two Italian stops. Dates and times use the operator's time zone.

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
expires after 15 minutes; expired rows are pruned on the next request. One
random browser ID gets one replaceable vote per departure/boarding stop. A
single external report warns; two agreeing devices, or your own report, exclude
full, passed or missing rides. This is not identity verification or an official
cancellation. Report tickets are reissued by searching again after a server restart.

The last schedule and bookmarks stay on the device and can be cleared in Info.
After the first successful online load, the app shell and last timetable can
reopen offline. New searches, maps, reports and predictions require a network.
Italian queries go through the server to Trenitalia. The browser requests tiles
when opening an MBTA map. No GPS permission is requested.

This is a local pilot, not a hosted service. Reports are shared only between
clients of the same server. A public pilot needs HTTPS, rate limiting, moderation,
provider clearance and a privacy review. Do not use the interface while driving.
No personal commutes, school names or student locations in source control.

Development uses AI assistance for research, implementation and testing.
