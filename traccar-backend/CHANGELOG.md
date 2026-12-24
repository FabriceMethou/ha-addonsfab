# Changelog

## 1.2.25

- Ships MyLife360 app 1.4.0: phones offer it on their next start.

## 1.2.24

- **Weather warnings arrive in time.** A warning announced many hours before
  it starts was often never passed on. The family now hears about it within
  the hour before it starts.
- The same warning, sent again by the weather service every few hours, is told
  only once. Cancelled warnings are no longer told.

## 1.2.23

- Ships MyLife360 app 1.3.3: phones offer it on their next start.

## 1.2.22

- Ships MyLife360 app 1.3.2: phones offer it on their next start.

## 1.2.21

- **Fewer "has not been heard from" alerts.** A phone asleep on a table or in
  flight mode no longer worries everyone. The person's page still says so
  after an hour; the family is alerted after two hours, or after twelve when
  the phone was last seen at an airport or in the air.
- "Is back online" is only sent when the silence was announced.
- The crash list in the add-on's page shows checks that ended by themselves
  because the car drove on (needs the next version of the app).

## 1.2.20

- Ships MyLife360 app 1.3.1: phones offer it on their next start.

## 1.2.19

- Ships MyLife360 app 1.3.0: phones offer it on their next start.

## 1.2.18

- Ships MyLife360 app 1.2.10: phones offer it on their next start.

## 1.2.17

- Ships MyLife360 app 1.2.9: phones offer it on their next start.

## 1.2.16

- Ships MyLife360 app 1.2.8: phones offer it on their next start.

## 1.2.15

- Ships MyLife360 app 1.2.7: phones offer it on their next start.

## 1.2.14

- Ships MyLife360 app 1.2.6: phones offer it on their next start.

## 1.2.13

- Bubbles: someone can show their family only the area they are in (about
  2 km) for 1 to 24 hours. Their dot stays still within that area, with no
  speed or address; their arrivals at places and meet-ups, and their trips
  from the bubble's start, stay hidden while it lasts. Their own phone still
  sees everything. An SOS or a crash ends the bubble at once. Needs
  MyLife360 1.2.6 to start one.
- Share by link: someone can send a link (1 to 24 hours, at most five at a
  time) to a person outside the family, a friend picking them up. The page
  shows their first name and where they are on a map, nothing else, and
  updates by itself; it ends when the time is up or when they stop it.
  The link cannot be guessed and the server keeps no copy of it; the page
  is never cached or indexed. A bubble applies to it too.
- Speeding now follows the road's own limit, from OpenStreetMap: 70 in a
  town limited to 50 counts, 200 on an unlimited Autobahn does not (more
  than 10 km/h or 10 % over, whichever is more). Where the limit is not
  known, the old rule (over 130 km/h) still applies. The server asks
  OpenStreetMap's Overpass service about the road while someone drives,
  with the point only (no name), at most every 30 seconds per car.
- Weather warnings: when someone is in an area under an orange or red
  official warning (MeteoAlarm, Europe's weather services together), the
  family hears it once: "Orange warning for snow and ice where Alice is".
  Checked every 15 minutes; only a country code is sent, never a position.
  Works as is; a free MeteoGate key (new optional setting
  `meteogate_api_key`) gives higher usage limits.

## 1.2.12

- Ships MyLife360 app 1.2.5: phones offer it on their next start.

## 1.2.11

- The family now sees why someone's dot may be late, not only when they
  stop sharing: Battery Saver on, the phone putting MyLife360 to sleep, only
  an approximate location allowed, or location allowed only while the app is
  open. MyLife360 1.2.5 shows it with the steps to fix it and a "Remind"
  button. Older apps simply don't report it.
- A vague position far from the last one, sooner than anyone could travel
  there (the phone guessing from a distant mobile mast), no longer moves
  the dot or raises a false "left Home". It stays in the history.
- An SOS sent again by a phone whose first try got through (but whose
  reply was lost) no longer alarms the family twice.
- After a crash, the family hears what the person answered: "had a crash
  but is OK" (a notice, not an alarm) or "has been in a crash and asked for
  help". A silent SOS asks the family to text rather than call.
- Drives: the server now follows each drive (starts at 24 km/h, ends after
  6 minutes slower than 16 km/h; moving the car a few metres doesn't
  count). After each one, an alert "Alice finished a drive: 23 km in 25 min
  · top speed 128 km/h · a smooth drive"; on Sunday evening, each driver's
  week. Both are off on the phones until someone switches them on in
  Settings → Notifications.
- Sudden accelerations are counted next to hard braking and speeding.
- Flights name the airport: "Alice took off from Frankfurt Main Airport
  (FRA)", "Alice landed at Billund Airport (BLL)" (airport list from
  OurAirports, public domain). Each person can keep their flights to
  themselves in the app's Settings.
- "Locate now" asks one person's phone, and watching someone's page keeps
  their phone reporting every few seconds (for 10 minutes at most, and not
  when their battery is low or on Battery Saver).
- Quick notes: one tap sends "Call me when you can", "Charge your phone"…
  to one person only. A phone offline gets it when it reconnects (within
  half an hour); notes are not kept.
- The family list says since when someone is at a place ("At Home since
  15:10").
- Morning check-in: someone who turns it on (in the app's Settings) lets
  the family know at 10:00 each day whether their phone has moved this
  morning, or since when it hasn't.
- Meet-ups: someone can ask chosen people in their circles to meet at a
  point and time, with a note. Only those invited see it; the server marks
  who has arrived (within 150 m, from two hours before the time). A meet-up
  disappears three hours after its time, or when its organiser ends it.

## 1.2.10

- Ships MyLife360 app 1.2.4: phones offer it on their next start.

## 1.2.9

- Ships MyLife360 app 1.2.3: phones offer it on their next start.

## 1.2.8

- Moving to a new phone works when the new app was already joined on that
  phone (for example with the family code): the transfer code used to be
  refused with "already enrolled as someone else". The stray earlier entry
  is set aside (kept in Traccar as "… (replaced)").
- With a transfer code, the new phone keeps the old phone's name; there is
  no need to type it again.

## 1.2.7

- Ships MyLife360 app 1.2.2: phones offer it on their next start.

## 1.2.6

Best with MyLife360 app 1.2.2.

- The Traccar admin token no longer appears in the add-on log (each request
  URL was logged, and Traccar's session URL carries the token).
- Faster fresh positions when someone opens the app:
  - a phone whose connection was down when the request was sent is asked
    again as soon as it reconnects (within 2 minutes);
  - the family list uses the backend's newest position when Traccar's copy
    is behind.

## 1.2.5

- The driving report's top speed was always 0. For any period longer than a
  day, Traccar's trip report leaves the top speed out; it is now read for
  each drive over that drive's own time.

## 1.2.4

Best with MyLife360 app 1.2.1.

- **Traccar down no longer means no alerts.** Positions are processed as soon
  as they arrive and queued for Traccar's history, which catches up when
  Traccar is back. `/health` reports `degraded` and how many positions wait.
- **Revoke a lost phone** from the new *MyLife360* panel in Home Assistant's
  sidebar, which also lists phones, circles and recent alerts.
- **"Has not been heard from for an hour"**: a phone that is sharing but
  stops reporting (switched off, flat battery, no coverage) raises an alert,
  and "is back online" when it reports again.
- **"Landed"**: a flight found in positions sent after landing becomes one
  alert.
- A phone whose clock is days ahead no longer freezes on the map.
- Positions from simulated-location apps are flagged to the family.
- **One-time enrolment codes** from the panel: each works once, for 7 days,
  so the family code no longer has to travel through chats.
- The panel lists what the phones' crash check felt (near misses and checks
  started), to tune its thresholds.
- Optional phone number per member for a *Call* button.
- For the app's day timeline: addresses on request (`/geocode`, through
  Traccar's geocoder, remembered per place) and finer day routes.
- Positions carry what Android says the person is doing (driving, walking,
  cycling, still); it is shown live and kept in Traccar.
- The driving report lists each speeding and hard-braking event.
- Device tokens are stored hashed; existing phones keep working.
- Limits on uploads, live connections and crash reports per phone.
- Devices that never enrolled in MyLife360 no longer raise alerts.
- Removed the unused `traccar_osmand_url` and `traccar_admin_user_id` options.
- The add-on image is pinned to Home Assistant's Alpine 3.24 base and
  installs its packages in a virtualenv: the unpinned `latest` base had moved
  to Alpine 3.24, where the old image would no longer build. Dependencies
  updated (FastAPI, Uvicorn, httpx, websockets, sse-starlette, aiosqlite).

## 1.2.3

Best with MyLife360 app 1.2.0 built on or after 29 September.

- A trip saved while the phone had no data (a flight, a tunnel, abroad) no
  longer replays on the map when the phone reconnects. Every position is
  still stored in the history, so the trip shows on the member's page, but
  only the newest moves the marker.
- Positions older than the last one were skipped entirely; they now go into
  the history too.

## 1.2.2

- No more "took off" alerts on the autobahn or on a TGV: a flight now needs
  350 km/h, above any car or high-speed train and below any cruising plane.

## 1.2.1

- The driving report no longer fails with a server error when Traccar is
  slow to compute trips: reports get 25 seconds instead of 10, and if
  Traccar still cannot answer, the week's speeding and braking counts are
  shown with a note instead of an error.

## 1.2.0

Requires MyLife360 app 1.2.0.

- The backend now decides: arrivals, departures, SOS, crash checks, low
  battery, flights, speeding and hard braking are detected on the server and
  delivered even when the app is closed.
- Phones post positions to the backend (`POST /positions`) with their token;
  the backend forwards them to Traccar on the LAN. The public OsmAnd port is
  no longer needed.
- Circles have an owner and are joined only with an invitation code. Any
  enrolled phone could previously add itself to any circle.
- Live updates reach only the phone's circles. The 1.1.0 filter did not
  recognise the stream's own messages and passed every position to every phone.
- Places can be created, edited and deleted from the app, and belong to a circle.
- Moving to a new phone uses a transfer code. Enrolling with an existing
  member's name no longer takes over their device.
- New: alerts history (`/alerts`), SOS and check-ins, sharing status,
  driving reports (`/driving`), app updates served from `/share/mylife360`.
- A global brake on wrong enrolment codes.
- Removed `/events` (replaced by `/alerts`).

## 1.1.0

- Enrolment requires `enrolment_code`.
- Reads are scoped to the caller's circles.
- Wi-Fi mappings are scoped to circles.
