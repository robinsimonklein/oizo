# How it works

Details of how Oizo works. For installation, see the [README](../README.md).

## Settings

Settings lists its sections in four groups for an administrator: the sites, each with its own page, what is set up once
(Frigate and MQTT, identification, integrations), what is done with the data and who sees it (export, shared links, users), and the
machine (retention and storage, system); then the account's own (notifications, password, passkeys, language,
appearance). For the other accounts, the shared links are among their own.
The version and the credits (`AboutOizo`) are for everyone: written at the end of the list on a phone, a page of its own
("About") from 768 px, where the list is a menu beside the open section.

Frigate, the MQTT broker, identification thresholds, the gap between two visits and retention are set in Settings
(administrators) and saved in the database (`setting` table). Default values are in the code; as long as a setting has
not been saved, it takes the matching environment variable if there is one (`OIZO_FRIGATE_URL`, `OIZO_MQTT_URL`,
`OIZO_MQTT_USERNAME`, `OIZO_MQTT_PASSWORD`, `OIZO_MQTT_TOPIC_PREFIX`): these variables only prefill. The broker
password is never sent back to the browser.

**Roles** (`shared/utils/account.ts`, stored in `user.role`): an administrator (`admin`) does everything; an
ornithologist (`user`, the default) sees everything and corrects it (species, visits, portraits, "I refilled it"); an
observer (`observer`) sees the same but only changes what is its own (favorites, notifications, password, passkeys,
language, the links it shared). The server decides (`server/utils/session.ts`): `requireSession` refuses an observer on
every route that writes, unless the route says it only touches the account's own data (`{ own: true }`), so that a new
route is closed to observers until someone opens it; `test/unit/roles.test.ts` goes through all of them. The interface
then leaves out what the account may not do, "To review" and its counter and reminder included. This has nothing to do with the
read-only Frigate below, which concerns the whole instance.

Settings › Users changes the role of another account (`PUT /api/users/:id/role`), never that of the last
administrator. The role is read again on each request, and the account's open tabs are told at once
(`{ type: 'account' }` in the events stream, to that account alone).

**Read-only Frigate** (Settings > Frigate and MQTT): nothing is written back to Frigate (species sub-labels) and no push
notification is sent, while detections are still received, identified and shown. It lets a test or staging instance
share the real Frigate and broker without polluting them. `OIZO_FRIGATE_READ_ONLY=true` forces it on whatever the saved
setting, and the switch is then locked. A "Read-only" badge appears at the top of every page while it is active. Keep
the broker account of such an instance read-only as well (`frigate/#`): Oizo then never publishes to it.

Plan a dedicated Mosquitto account for the application (read access to `frigate/#`, and to `oizo/devices/#` for the
devices of the "System" screen; write access to `frigate/+/detect/set` for the night pause, if you use it).

**Sites**: each Frigate camera is put on a site. A site's page (Settings, then its name) shows the image of its camera and
one row per setting with its value; each is saved on its own. "Add a site" starts from the Frigate camera that has no
site yet and, unless told otherwise, puts the new site where the first one is. A site can only be deleted once it has no
camera and no visit left. The site selector filters Today, Visits, Species and Statistics; it
only appears from two sites. The "System" screen says whether every component works (Frigate, MQTT, model, storage).

**Site position**: a site is placed on a map in the wizard, on the site's page in Settings, from the
reminder that Statistics shows while a site in view has none (an administrator places it right there, one site after
the other), and from the invitation on Today. The map is MapLibre with [OpenFreeMap](https://openfreemap.org) tiles (free, keyless), loaded only on the
screens that show it (`LazySiteMap`). A search finds a town or an address ([Photon](https://photon.komoot.io), asked by
the server: `/api/places`); "Use my position" takes the device's (https or localhost only); "Same place as" copies
another site's; the coordinates can still be typed, behind "Enter coordinates". The position is optional and never guessed: without one, the map
starts on the region of the browser's time zone (its city, found by the search), but only the user places the pin.
Placing it on the map, from the device or by a search keeps 5 decimals (about 1 m), so the pin stays where it was
dropped. Without WebGL, or when the map's style cannot be loaded (no internet), the coordinates take the map's place.
The browser loads the tiles itself, so OpenFreeMap sees the area shown; the server sends the position to Open-Meteo
and GBIF with 3 decimals only (about 100 m): enough for the weather and the species of the region.

**Accounts** (Settings > Users, administrators): there is no email and no open sign-up. An account is created from an
invitation, a link to send or a QR code to scan; the person chooses their username and password on `/invite`, is signed
in, and goes on to the first screens of an account (see Notifications). A forgotten password is replaced from a link too
(`/reset-password`), which signs the account out everywhere when it is used; until then the current password works.

Both links are rows of `account_link` (`server/utils/account-link.ts`):

- a link works once: its row is deleted as it is used, in one statement, so two requests at once cannot both have it. An
  invitation whose username turns out to be taken is put back;
- an invitation lasts 7 days, a password reset 24 hours; an account has one reset link at a time. They can be cancelled,
  and those of a deleted administrator, or of one who no longer is, stop working, as do those for a deleted account;
- the role is chosen with the invitation (observer unless another is picked) and read from its row: the page shows it
  but does not send it;
- only the SHA-256 of the token is stored, so the address is shown once, when it is created. The token is in the
  fragment of the address (`/invite#…`), which browsers send neither to the server nor in `Referer`, and the page sends
  it in the body of its requests: it appears in no log;
- the routes open to everyone (`/api/account-links/open`, `accept`, `reset`) take 20 calls a minute from an address.

Opened by someone already signed in, an invitation is not used: the page says so first. On an iPhone, the installed
application does not share the session of the browser: the help to install it says that the first launch asks to sign in
again, and with which username. In the browser of another application, which cannot install Oizo, the page asks to be
opened in the real one before the account is created.

## Detections and visits

The server subscribes to `frigate/events` on the configured broker, and reconnects when the setting changes. With
Frigate's address, history is re-read on every connection from the last known detection: nothing is lost while the
application is stopped, as long as Frigate keeps the event. An unknown camera creates its site. When Frigate does not
answer at that time, the catch-up keeps where it had to start from (`backfillFrom` in `setting`) until it succeeds,
whatever arrives in the meantime.

Detections are grouped into visits: a visit is a moment of activity on a site, whatever the species. It starts with a
bird and lasts as long as no bird has been missing for longer than the site's gap; several species at the feeder
together are one visit. A bird is there from its detection's start to the last frame Frigate saw it on (its end
comes a few seconds later, and the last frame is only known from MQTT). When the bird coming back is of the same
species as the last bird seen, the absence may last twice the gap: a great tit hidden behind the
feeder for a while is still the same moment, while a robin landing after the same pause opens a new one. Birds without
a species get no such tolerance.

The gap is automatic by default (Settings, "Identification and visits"). Every hour, and at start, each site's gap is
computed again from its own detections of the last 30 days (`server/utils/visit-gap.ts`, `site.visit_gap_seconds`):
the absences between consecutive birds (from the latest presence's end to the next arrival; overlapping birds leave
none) form two groups on a logarithmic scale, short ones within a visit (a few seconds) and long ones between visits
(minutes to hours). Otsu's method on their logarithm finds the boundary, kept between 20 s and 5 min. No value is
computed with fewer than 40 absences, or when the smoothed density of absences shows no real valley between the two
groups (at the valley, more than 70 % of the lower of the two peaks around it): absences spread evenly would split
too, but without a boundary worth following. A site without a value, and every site in manual mode, follows the gap
set by hand (60 s by default). A new value applies to the detections that arrive and to the visits they touch.

Past visits are only regrouped on request: in the advanced settings of the same page, "Compare" replays the saved rules over every site's
whole history and lists what would change (each set of detections the two groupings disagree on: the visits it forms
now, and how many it would form), without changing anything. "Regroup the history" then applies it in one
transaction. As with a late detection, a visit keeps its identifier (the largest group of its detections keeps it) and
the accounts it is a favorite of. Visits merged or split by hand (`visit.locked_at`) are never regrouped, neither by
the rules as detections arrive nor by the replay.

The species of a visit are computed from its
detections (`visit_species`): for each, its headcount (the most birds of that species seen at the same time; a bird
Frigate saw on a single frame counts too), its number of detections and the model's best confidence; the visit's own
headcount counts every bird. Birds the model could not name are listed apart. Lists show one bird of each species,
cropped on its own box, and the main image of a visit frames its bird.

A visit's page shows its video in the application's own player (play, speed down to a quarter, sound, full screen; with
the keyboard: space, the arrows for 5 s, `,` and `.` for one frame). Its controls lie over the bottom of the image and
fade while the video plays untouched; under the progress bar, a thin line per species shows its birds in its color (a
usual species its own, see "Colors of the species"), from arrival to departure (hatched while the species is to
review). Pointing at the bar names the birds there at that moment,
each with its image, and the species on screen at the moment played are named in a corner. Under the video, always in
view, the visit's species are listed one row each (`VisitTimeline`): its portrait, its name and scientific name, its
headcount and score, then its birds along the video, each a bar, birds of the same species there together one under the
other. Hovering a bar shows the bird, a click selects it and moves the video to its arrival, without playing it (to
correct that bird alone or split the visit there, in a card under its row), and a press or a drag beside the bars moves
the video. Once the page has scrolled past half of the video, the video floats small in the top right corner, over
the page that goes on passing under it, and goes back to its place when the page comes back up (`VideoDock`; both
moves are animated): the birds are corrected with their context in view. On a phone, too small for both, the video
instead stays at the top of the page, as wide as it, and what passes under it fades out over a few pixels. Small, the player only keeps its progress bar,
play and full screen. The page heads the video with when and where the visit took place, and ends with the weather and the sun's
course when it began; arrows in its bar go to the visit above or below in the list, as it
is filtered. The visits list goes day by day, each with its visits per hour, and says the hour or more without any bird
between two visits. It lists the latest 100 and goes on as its end is reached ("Older visits"), 100 at a time
(`/api/visits?limit=…`, up to 1,000); the calendar button (`DayPicker`: Nuxt UI's calendar, in a sheet on a phone) goes back to a day (`?day=2026-12-08`, the browser's day),
from which the list starts (`before`), and which a day of the statistics leads to.
While a video or the live view plays, the system's player (an iPhone's lock screen) names the birds and the site, or the
camera, with the bird's image, or the application's icon without one (`useNowPlaying`); through a shared link, the birds only. For a
reference recording it names the species and what is heard (song, call…). Without it, an iPhone shows the page's SVG icon, whose transparent corners it paints white.

On an iPhone, full screen is the system's own video player. Closing it, or coming back to the home screen app after a
while, makes the page refresh its touch handling (`useNativeFullscreen`), since WebKit can otherwise leave a home screen
app that no longer takes taps; the live view uses the same code.

The same address serves images, live view (go2rtc's H.264 stream over MSE, relayed by websocket, with an infinite
duration so that native players show it as live, cut after 5 min; iOS 17.1 or later on iPhone) and videos (HLS),
relayed by the application to signed-in accounts: the browser does not need to reach Frigate. They disappear with Frigate's retention.

When the camera's go2rtc stream has sound (AAC, Opus or FLAC), the live view carries it too: the browser asks for
the audio codecs it can play along with the video ones, and go2rtc adds the track it has. The live view always starts
from a tap, so it starts with sound, without a button for it. Browsers, Safari on iPhone first, only play a video
with sound when it is played during a tap, and the stream arrives well after the tap: the video element therefore
stays in the page between two live views, and the tap that starts one plays it right away, still empty, which unlocks
its sound for good. If the browser refuses the sound all the same, the live view starts muted rather than black, with
a "Tap for sound" label: a tap on the image turns the sound on.

The last still image stays until the live view shows its first one. A stream that fails, shows nothing within 10 seconds
or freezes for 6 is asked for once more, then the page says that the live view is unavailable. After its 5 minutes, it
says so over the image, with a button to resume. On an iPhone, both close the system's player first: it would hide what
the page says.

### Live updates

The home page, the visits list, a visit's page, the species and the statistics follow the visits as they happen. Each
signed-in browser tab holds one stream of server-sent events (`/api/events`, opened by `app/plugins/events.client.ts`),
which lives as long as its session. An event only says where visits changed (`{ type: 'visits', siteId, visitIds }`),
never what they hold: the page then asks its usual routes again, with its own rights. A visit's page only does so for
events that name it.

The server says so when a detection is saved or completed (a new bird, a bird that left) and when one is identified
(`server/utils/events.ts`). A site speaks at once, then at most once every 2 seconds, since Frigate completes a
detection with many messages; above 50 visits changed at once (a backfill), the event names none and means the whole
site. So does a change made by hand (a species corrected, a visit merged, split or removed), since its birds
may have moved to other visits: the account's other tabs and devices, and the other accounts, follow it. A favorite is
the account's own: only its tabs are told. Events stay in memory: one process, no broker.

The same stream says when the detection listener's state changes (`{ type: 'status' }`: connecting, connected,
unreachable), which the Frigate settings show without asking every few seconds, and how far a model's download is
(`{ type: 'model' }`, once a second while it lasts, then when it ends or fails): the administration then asks for the
models' state again, in any tab that shows it.

It also says when a camera goes silent or comes back (`{ type: 'cameras' }`): every minute, the `monitor` task reads the
frames per second Frigate receives from each camera, and the home page writes "No image received" over the image of one
that gives none, since Frigate goes on serving the last it got. The same event tells that a camera's view got blurred or
hidden, or clear again (see "Obstructed view"). And it says when a job starts or ends
(`{ type: 'jobs' }`), for the list of the "System" screen. The history regrouped and the nightly purge announce every
site.

A comment goes through the stream every 25 seconds, so that no proxy closes it as idle, and checks the session. The
browser reconnects by itself after a cut (and the page every 15 seconds after a refusal, such as a proxy answering
while the server restarts), then fetches everything again, since events may have been missed. Every page still
fetches again every 5 minutes, whatever the stream says. A hidden page asks nothing, events or not, and fetches again
at once when shown: so does everything else that refreshes at intervals (`useRefresh`: the camera's image, the
weather). The same goes for a main tab kept aside while another is shown (see "Pages and their shell").
The "To review" queue is frozen on opening and does not follow the stream.

## Species identification

A bird is identified about 15 seconds after it left (`server/utils/identify-soon.ts`), the time for Frigate to write the
recording it is best identified on; a task passes every minute for what is left. Each is identified on a crop of its own bird, with the chosen model (see below).
Below 40 %, the detection stays "Unknown
species" ("Identification in progress…" while it waits its turn); below 70 % it is "to review" (the two
handles of the confidence bar, in the advanced settings of "Identification and visits"). The crop is made by the application from a full frame and the bird's box (`data.box` of the event, the box
at the snapshot's frame, kept in `detection.box`): Frigate's own crop is at least 300 pixels wide, half of a 640×360
detection frame, so birds side by side would all be identified on the same picture. The frame is the clean snapshot
(`snapshot-clean.webp` since Frigate 0.17, `snapshot-clean.png` before, then the snapshot without overlays), or better,
the same frame taken from the recording, at the record stream's resolution
(`/api/{camera}/recordings/{time}/snapshot.jpg`) when Frigate gives the snapshot's time (`data.snapshot_frame_time`,
Frigate 0.17 and later, kept in `detection.snapshot_at`). The recording's clock is not quite the detection stream's
(often half a second late), enough for a bird to have left its box: the frames around that time (every half second,
then every quarter if none matches) are compared with the snapshot, and one is only used if it passes two checks: the
grey likeness of the square around the bird (the same place), and the share of the box's colors found again (the bird
itself). The first alone is not enough: the background, which does not move, makes most of it, and a bird that flew
off, blurred and as bright as the grass behind it, left a frame 0.99 alike. Its colors went with it: 0.95 to 0.98 of
the box's colors are found again when the bird is there, even moved a little or behind rain drops, 0.54 to 0.88 when it
is gone. The shift found is remembered per camera and tried first. Without a box, Frigate's crop is used. The English (IOC) name and the score are written as a sub-label in Frigate, whatever the language of the
interface.

**The models** are Birder classifiers (Apache 2.0) of two regions. **Europe**: 707 species of Europe and the
Mediterranean (`eu-common`), in three tiers, light (regnet_y_1_6g, 44 MB), balanced (convnext_v2_tiny, 114 MB, the
default) and accurate (rope_vit_reg4_b14, 353 MB). **World**: the 1,486 bird species of iNaturalist 2021, the most
observed there, from every continent, in two tiers, balanced (hieradet_d_small, 141 MB) and accurate (rope_vit_reg4_b14,
356 MB); the European models stay the most accurate in Europe, and know some 300 species the world ones do not (many
warblers, mountain and Mediterranean birds). The world models are trained on all of iNaturalist 2021 (plants, insects
too): only the outputs of the birds are kept. A few of their classes are the same species since the IOC list merged
them (Crested caracara, American crow, Common redpoll, Great tit, Western flycatcher): their probabilities add up. Each
region has its list of classes (`server/database/classes/`), and `server/database/species.json` holds the species of
both, so that changing model keeps each species and its visits.

The "Model" panel shows one region at a time: the chosen model's, or, until it is installed, the one recommended for the
sites (`server/utils/model-region.ts`). For each placed site, the share of the GBIF observations around it (see below) that are of species a region's models know,
averaged over the sites; two species of the reference that are one taxon at GBIF (Feral and Rock pigeon, Common moorhen
and gallinule) count their observations once. Europe is recommended as soon as its models know 90 % of them, since they
are the most accurate where they apply: around Paris they do not know the Rose-ringed parakeet, and still know 96 % of
the birds, the world ones 99.6 %. Otherwise, the region that knows the most. Without a placed site, nothing is
recommended. Over a whole area, the European species make 99 % of the bird observations of Europe and the world ones
97 %; in the United States, 24 % and 99 %; in Australia, 7 % and 79 %; in Brazil, 4 % and 59 %.

A model is downloaded from the wizard or Settings > Identification and visits, into `models/` of the cache folder (next
to the database by default, see "Storage"), as `birds-<id>.onnx`: the id is the region, then the tier unless it is the
default one (`birds-europe-light.onnx`, `birds-europe.onnx`, `birds-world-accurate.onnx`…). Its
source, SHA-256 and version are in `server/database/models.json`: the file comes from the releases of the Oizo
repository (see `scripts/model/README.md`). It is checked (one output per class of its region) then loaded as a trial
before replacing the previous one, and the administration offers the update when `models.json` changes. A file can also
be imported by hand in place of the chosen model, at the bottom of the same panel; `scripts/model/` explains how to produce one. An installed model can be
uninstalled from the same page, except the one in use and the last one installed. Without a model, visits are recorded
without a species and will be identified once the model is installed.

**The suggested species** depend on the site. With its position, the application asks [GBIF](https://www.gbif.org) for
the bird species observed since 2015 within 25 km, at least 20 times, and the model only chooses among them. Without a
position, or if GBIF does not answer, no region is assumed and every species of the model is allowed (a position is
never guessed). Saving a new position waits 2 s at most for GBIF: a slower answer counts when it arrives, and every
species is allowed until then. Each species can be ticked or unticked by hand, per site. A site's list is the chosen model's: the
species its region knows; the observations are kept for every species of the reference, so a list follows a change of
model without asking GBIF again. The mapping between the species and GBIF is in `server/database/gbif.json`
(`node scripts/gbif/match.mjs` redoes it).

**What the site already knows** decides between the model's candidates when it hesitates, that is when none of them
reaches the "to review" threshold (`shared/utils/local-prior.ts`, `server/utils/local-history.ts`). Each site learns
from its own visits, with nothing to set:

- **Sightings**: a species counts once per visit where it is certain, set by hand or recognized above the threshold.
  Species the model is sure of count too: they are never asked about, so counting only the confirmations would make the
  most ordinary birds look as if they had never come.
- **Expectation**: a candidate's probability is multiplied by `1 + sightings / α`, and a species never seen keeps its
  own. `α` is the site's diversity, [Fisher's alpha](https://en.wikipedia.org/wiki/Diversity_index) (`S = α ln(1 + N / α)`
  for S species in N sightings): where the same few species keep coming a newcomer gives way more, where new ones keep
  turning up hardly at all. While every sighting was of another species, nothing changes.
- **Trust**: that factor is raised to a power between 0 (the image alone) and 1 (the history counts in full), learned
  from the birds set by hand after the model hesitated: each says which powers would have found it, with only what was
  known before its visit. The birds of one species in one visit weigh as one. The power used is the mean over all of
  them (Bayes, none favored to begin with), so one half until birds have been set by hand.
- **Sound, on trial**: what the sound heard during the visit would add is learned on the same birds, but not used yet
  (see "Birds heard"). The trust above is learned without it, so the identification is the same with or without the
  sound model.

The history only changes which species is suggested. The score shown and stored is the model's own for that species, so
it can be below the "Unknown species" threshold, the bird is still to review, and the model's other candidates are in
the menu. A species the model is sure of is never replaced, even the first time it comes, and a bird the image is not
enough to name stays unnamed. As a suggestion is not a sighting until someone confirms it, the history does not feed on
itself.

`node scripts/evaluate-local-prior.mjs <copy of db.sqlite>` measures it on an installation: it replays its visits in
order and says, for the birds set by hand after the model hesitated, how many the model alone had right, and how many
with the history. It only reads the file. People confirm a suggestion more readily than they correct it, so birds reviewed
after this came favor it a little: the ones reviewed before are the fairest measure.

**How common a species is in the sector** comes from the same GBIF observations, asked month by month
(`shared/utils/rarity.ts`, `server/utils/seasonal-rarity.ts`): its share of the bird observations within 25 km of a
site. **Common** from 0.5 %, **uncommon** from 0.05 %, **rare** below (a species GBIF never saw around the site
included); only uncommon and rare get a badge, wherever a species portrait or a visit's species is shown. Each site is
measured around its own position, since two sites can be on different continents. A month with fewer than 200 bird
observations says nothing, and a placed site without these monthly counts (from an older version) asks GBIF again at
start.

- **Species list and page**: the share over the whole year. A species seen on several sites keeps the site where it is
  the least rare (the most visited one at equal level). The species page draws its presence there month by month, the
  current month marked, and names the site when the species came to several placed sites.
- **Visit, and the species of a period in the statistics**: the share at that date (not the reading's), blended with the
  nearest month so that the 30th and the 1st do not differ. A species common over the year but uncommon or rare then is
  **out of season**. The statistics judge in the browser, from the counts the stats send (`StatsData.sectors`), at the
  middle of the period and around each site the species came to, keeping the least rare one.
- **Public link of a site**: the share over the year, as in the species list.
- **"Rare here" notification**: rare in the sector at the visit's date, out of season included; without the monthly
  counts, fewer than 50 observations around the site over the years. Never for a species ticked by hand.

Species names: [IOC World Bird List](https://worldbirdnames.org) 15.2, CC BY 3.0 license.

## Correcting and sorting

A visit with a species to review asks about it in that species' row under its video, one species at a time (another
species to review is asked about from its own row): the birds concerned as the model saw them (a click plays the video from 2 s before the bird's arrival, which often tells it apart), then the
model's species, which "That's right" confirms. A menu holds its other guesses and the most frequent species on the
site, which correct it in one gesture, the palette to pick another, and "Not a bird". Each species comes with a picture
to compare with: one of its birds seen here that is certain (set by hand, or the model was sure), otherwise its
reference photo. The palette shows the reference photo of each species too, larger when hovered (tapped on a touch
screen), with its author and license; a tap on the photo does not pick the species. The species set by
hand goes to the visit's birds the model suggested as that species (or left unnamed) and that were not set by hand yet
(`detection.reviewed_at`), and to their sub-label in Frigate: the visit's other species are left as they are. A species
set by hand is no longer changed by the model. Birds taken for the same species may not all be: among several, a click
on one of them keeps the answer to that bird alone, and the others stay to review. A bird set by hand does not vouch
for the others of its species: the species stays to review until each of its birds is set by hand, or the model was
sure of one. "Correct this bird's species", on a bird selected in the timeline, corrects that bird alone; the pencil
of a settled species changes all its birds, those set by hand too, or one of them when it has several.

A bird whose species changes by hand is grouped again, as when the model names it: become the species of the bird that
left last, it may join that neighboring visit, as a returning bird of the same species would have (see "Detections and visits"). The
page then follows the bird to the visit it is in now. A visit merged or split by hand keeps its birds.

A species the model is sure of is never asked about, but a person can vouch for it too: the discreet tick in its row
(not while the visit is still being identified) confirms its birds as above, in one gesture. A species set by hand,
whether it was to review or sure, then shows a tick that says who confirmed it and when (`detection.reviewed_by`,
`detection.reviewed_at`; a shared link shows neither), and offers to undo a confirmation made by mistake: the birds
confirmed as the model's species (they keep its score) go back to the model's word, and to review if it was not sure,
with the model's confidence again on their sub-label in Frigate. A correction is not undone this way: the pencil picks
another species. Confirming a sure species adds nothing to what the history and the sound's weight learn from, which
leave out the birds the model was sure of, nor to the sightings, where a sure species already counts. Like any species
set by hand, it keeps the visit's video beyond retention and counts for the "checked birds only" export.

Reference photos come from Wikimedia Commons, chosen once for every installation by `scripts/species-photos.mjs` and
listed in `server/database/photos.json` (file, author, license): the species' Wikidata image, preferred first, when it
is a JPEG photo under a free license, at least 250 px wide, whose name does not say it shows an egg, a nest, a young
bird, a specimen or a drawing, otherwise the English Wikipedia article's lead image under the same conditions, and a
few chosen by hand (`OVERRIDES`). A species without one (about 2 %, mostly renamed genera unknown to Wikidata) shows an
icon. The server downloads a photo from Commons the first time it is asked for (`/api/species/:id/photo`, three at a
time, a failure not retried for an hour) and keeps two WebP versions in the cache folder (`species-photos/`): a 120 px
square for lists and the whole photo, 500 px wide. A list asks for dozens of squares at once: the first time, each
answers right away that it is still downloading (503) and the page asks for it again a little later, showing the icon
meanwhile. Held until the download, they would take all the connections a browser opens to a server, and the species
picked would wait behind them. Without access to Commons, the icon stays.

**Where a species lives** is a map on its page (`SpeciesRangeMap`), after its songs and calls. The ranges are those of
the [iNaturalist Open Range Map Dataset](https://www.inaturalist.org) (CC BY 4.0), which a model estimates from its
observations. They are free to reuse and need no key, unlike those of BirdLife and eBird, but have two flaws that
`scripts/ranges/` makes up for:

- **Many are wrong** in one version of the model or another: the range of a species living from Europe to the Bering
  Strait often loses its main part, or gains the whole world. `match.mjs` compares each with where GBIF has
  observations of the species: the latest version that holds 80 % of them, without being larger than the places around
  them, is written to `server/database/ranges.json`. The few species wrong in every version (the skylark) have no map,
  nor have those iNaturalist holds for the same as another.
- **All seasons are together.** `seasons.mjs` works them out for the species that migrate at least in part (AVONET, and the siskins), on
  a grid of cells of 2.8°, from GBIF's observations: the share of all the birds observed around a place that are of the
  species, which makes up for how many people observe there, in June and July, from December to February, and between.
  Under 8 % of what it is in the other season, the species is counted as absent; seen 12 times more in spring or autumn
  than in both, as on passage. A place with too few observations takes the season of the nearest ones, or none
  ("Season not known"). The result is in `server/database/range-seasons.json`. Summer and winter are those of the
  northern hemisphere, everywhere on the map, which the page says.

It stays an estimate, less sure where few people observe, and the page says that too.

The page asks for the map when it comes into view (`/api/species/:id/range`). The server downloads the range the first
time (a few hundred KB, a failure not retried for a minute), so iNaturalist's storage sees the server's address and a
species, never the browser nor a site's position; GBIF is asked nothing for it, the seasons ship with the application.
The server leaves out the specks a model puts far from the rest (under 1 % of the range, over 1,500 km away), smooths
the outline and keeps what is left (some 10 to 30 KB) in the cache folder (`species-ranges/`); `RANGE_VERSION` is bumped
when it is drawn differently. The page draws it over the land (`app/assets/world-land.json`, from Natural Earth by
`scripts/ranges/land.mjs`): no tiles, no map service. A wide range is given with the seas it spans: only the land is
colored, except for a species of the sea or the coasts. The view is framed on the range, never closer than a continent.
The projection is Equal Earth (`server/utils/world-map.ts`), whose areas compare.

What waits is counted next to "Visits" in the navigation, in the side column as on the phone's tab bar
(`/api/visits/review-count`, for the selected site, asked again as visits change), and a visit or a species to review
is marked by a question mark, never by a dot: dots are the species' colors. The bar over a visit's page says when it
began (the time alone on a phone, where the day is on the line below), the one over a species' page its name.

The "To review" queue (`/visits/review`) runs through the species to review, each with its visit's video played from
its first bird and the same question in one line under it, with the keyboard: Enter confirms, `1` to `3` pick another suggested
species, `/` opens the palette, → skips, `x` removes ("Not a bird").

From a visit's page: the star makes it a favorite of the account, which no other account sees (`favorite`
table; visits merged, split or regrouped keep the favorites of each account); the "…" menu merges it with the
visit just after or just before it on the same site, named by its time and species and placed as in the list (the newer
one above; none of another day is offered), or removes it; "Split the visit here" on a selected bird splits the visit right before it. A merged or split
visit is no longer grouped automatically (`visit.locked_at`). Removed detections stay in the database
(`detection.dismissed_at`) so that Frigate does not bring them back, and follow retention.

## Statistics

The page opens on the season, and also shows the last 7 days or 12 months. The season is the meteorological one (from
1 December, March, June or September), named after the hemisphere of the site; the 12 months are calendar ones, the
current one included, so that a winter is never cut in two on 1 January. A season or a year starts with the very first
visit when that came later (`shownStart`). The period opens on what stands out (species seen for
the first time, otherwise the largest group of one species, otherwise the most seen one), then its figures: visits,
species and peak headcount. During the first week of a feeder every species is a first: none is told as new
(`newSince`). The overall peak adds up the visits of a site that overlap in time: 3 blue tits and 2 great tits at the
feeder together make 5.

The charts are drawn in plain HTML (`StackedBars`), without axes and with their values on hover, so
that a finger scrolling the page on a phone goes through them. Visits over time have a bar per day up to 31 days, per
week up to 18 weeks (7 days counted back from today, so that the last bar is a whole one), then per month
(`periodBars`). A bar leads to the visits list at its last day; the busiest day is written under them. Arrival hours go
from an hour before the first arrival (or sunrise) to an hour after the last one (or sunset), with the night tinted
after the period's mean sunrise and sunset at the first placed site; under them, the busiest hour and the usual time of
the first bird relative to sunrise. Both are stacked by the main species of each visit (the one with the most birds):
six species have a color, the others are gray. There is no legend: the species' portraits, the most present first, carry
the colors, with their visits, how much they changed, and their marks (new, uncommon or rare in the
sector). A phone shows the first six and the colored ones until asked for all.

"By weather", closed at first, holds the visits per daylight hour depending on rain or snow, on temperature, and on how
far the day was from the seasonal normal (much colder, colder, normal within 1 °C, milder, much milder beyond 5 °C),
with the period's mean gap under it; a kind of weather with fewer than 5 hours behind it is in gray. Above it, a grid
gives the hours of the eight most present species.

**Colors of the species** (`speciesColors`, `assignColorSlots` in `shared/utils/stats.ts`). A usual species holds one
of the six colors for good (`species.color`), so that it is the same in the day's chart, in the statistics and along a
visit's video. Every 10 minutes (`species-colors` task), the free colors go to the most seen species that have none,
once they have come 3 times (a bird named once by mistake takes none). A holder keeps its color whatever its rank, so
colors do not move as the ranking does: with the six held, only a species seen twice as often as the least seen holder
takes its place, and a species left without a visit gives its color back. On a screen, the holders present keep their
color and the others take those left, the most present first; the species beyond six are gray.

**Comparisons** (`comparisonWindow`, `compareSpecies` in `shared/utils/stats.ts`). There is nothing to choose: 7 days are
compared with the 7 before, a season or 12 months with the same ones a year earlier, since birds follow the seasons,
always over the same length as the period so far: on 21 December, the winter's first 21 days are compared with 1–21
December of the year before. When the feeder came during the window compared with, only the days since count, brought to
the same length; with less than half of the window left, or no visit in it, nothing is compared and nothing is said. The
comparison is fetched from the same endpoint (`/api/stats?since=…&until=…`), its end moved on the hour only. The visits
carry their change in percent, and so does each species seen notably more or less often: a change of at least 25 % in
visits, on at least 5 visits in one period or the other. The species that did not come back are named under the others.

**Life list.** The species tab sorts the species by visits, last seen, name, or by arrival: then they are listed year by
year, the latest first, numbered in the order they first came, with the day of their first visit on the site (or on all
sites). Once the notebook spans several years, its heading says how many species are new this year.

## Today

The home page tells the day as a thread. At its top, always, the camera of the selected site (otherwise the most
recently active one), with the birds that are there written over it. Under it, the weather in one
line (`WeatherStrip`), which leads to the weather page: the sky as a colored icon (Meteocons), the temperature and the
wind. At dawn and dusk (from civil dawn to half an hour after sunrise, and the reverse in the evening, `twilightAt`), the
light of the sky shows in its corner, on the side of the sun, and the time of the sunrise or sunset replaces the wind.
Without a position, an administrator finds an invitation to place the site there (`SitePositionInvite`), and the others
nothing. It is about the site whose weather the page follows: another one gets it once selected.

On a wide screen (the `detail` breakpoint, 1100 px), the day goes under the camera, and all of the weather stands next to
them in a card (`SiteWeather`, the content of the weather page) instead of the line. It stays in view as the day is
read, up to its end when it is taller than the window. Without a position, the invitation is a card in its place, or there is a single
column for who cannot place the site.

**The day** (`shared/utils/day.ts`, computed in the browser, whose time zone it follows) goes from midnight to midnight,
as in the visits list, so both give the same count. Until civil dawn it is still the day before, unless a bird already
came in the night. All sites count together when none is selected, each entry naming its site, with the sun of the site
whose camera is shown. Its title counts the visits and the species; the line under it says how long ago the last bird
left, then, from half an hour before sunset (18:00 without a position), how the day compares with the one before up to
the same time.

**The thread** (`dayThread`) goes from the latest visit to the first, a visit in progress on top, with the sunrise at its
time. Passages of the same single species on a site less than 30 minutes apart are told together, with up to three
photos.

One visit at most is the highlight of the day (`dayHighlight`), shown in large with the reason under its photo. The first
reason that applies wins, and the longest visit of those that share it:

1. a species seen for the first time on the site (from 7 days after the site's very first visit on: before, every
   species is a first);
2. a species back on the site after 3 weeks or more (`LONG_ABSENCE`);
3. a species rare in the site's sector at that date (`shared/utils/rarity.ts`);
4. several species, together, then one after the other;
5. the longest visit.

The first three come from `/api/visits/standouts`, each visit being judged on its own site, and count from the first
visit of the day; the other two need three visits. Only the visit that brought a new or returning species is told as
such, not the next ones. A species that is still doubtful (neither confirmed by a person nor sure for the model) is no
reason, a visit in progress or without an image cannot be the highlight.

**Before the first visit**, the title says when the first bird usually comes: the median of the first visits of the last
14 days, rounded to ten minutes, once at least 5 of them had one (`usualFirstVisit`). Ten minutes past that time, it
says instead that no bird has come yet. Below comes the day before in a few lines (`DayRecap`): how many visits and from
when to when, its highlight, and its species with their visits. When the day before had none either, the page says so
and leads to the last visit known.

## Seed reserve

Where the camera sees the seeds of a feeder (a hopper's window, a tube, a tray), Oizo can tell when they run out. On
the site's page in Settings, an administrator traces, with the reserve full, a zone that holds nothing but seeds: four
corners placed freely, then dragged to follow the reserve in perspective (any shape without a hollow). A camera that does not see them
has no such zone, and nothing else stands in for it: fewer visits can have many other causes. The site needs a position,
since the reserve is only read by daylight.

Every 5 minutes, the `reserve` task measures Frigate's latest image (`shared/utils/reserve.ts`). The zone is cut into
4 × 4 parts that follow its shape; each has its fine detail (spread of the Laplacian, high on seeds and low on a bare
back) and its color relative to the rest of the image, which cancels the color of the light. The median of an hour leaves out the birds.
During the day that follows the tracing, each hour becomes the reference of what full looks like at that solar hour.

Afterwards each part is compared with the closest hour known. **No threshold is set on the image**: the only number
chosen is the false alerts accepted, one a year. From it, from how much the part varies over a day while full and from
the number of hours known follows how far it must move (one-sided Student prediction interval). So a camera with
changing light asks for a clearer change, and a few hours of reference ask for more than a whole day:

- a part that lost its detail is empty; a part that only changed color is too, once it has lasted a whole day, since
  direct sun does the same for an hour or two;
- while the camera's view is known to be obstructed, the reserve is not read. Sooner than that, when the image around the
  zone lost its own detail (condensation, drops, broken image), the hour is skipped, and an hour learned in that state
  is left out of the reference;
- if most parts could not be told from the plainest surface of the image, the zone is said to be unreadable, and Oizo
  learns it again each day.

The level is the share of parts that still look full. It goes down when two hours in a row agree, and up only when it
comes back closer to full than to where it was. **Empty** is no part left. **Low** is a delay rather than a level: at
the pace since it was filled, what is left lasts less than a day (known after a first whole day). Today then shows an
alert, with a button "I refilled it" that anyone of the household can press, and the notification goes out.

A low or empty reserve that comes back up was filled: the pace starts over, and the reference is renewed hour by hour as
each is found full. "I refilled it" forgets the reference and learns it again from now on, which takes a few hours of
daylight: use it after changing the kind of seeds. After moving the camera or the feeder, trace the zone again.

Measured on a week of a real garden (December, 419 images, with sun, rain, drops and condensation on the lens): no
false alert with three different days as the reference, and a day of condensation as the reference was found unreadable
rather than trusted. The reserve was not emptied during that week; emptying was simulated by
covering the seeds with the hopper's bare back from the same images, and was followed down to empty.

## System

The "System" screen (administrators) first says whether everything works, then shows one card per machine the
installation runs on, with its processor, memory, temperature and storage now. The detail is one tap away: a machine's
page (`/settings/system/devices/<id>`) has its charts, and the background jobs have theirs (`/settings/system/jobs`).

"Everything is working" (`SystemVerdict`) is only said once everything has been read. Otherwise the screen lists what
does not, each line leading to the page that says more: a device that no longer reports, a temperature from 80 °C, a
storage from 92 % or a memory from 95 % (`deviceProblems` in `app/utils/device-health.ts`), a camera that gives no
image, a folder that cannot be used, the jobs whose last run failed (on one line). Frigate and the MQTT broker come
first (`connectionProblems` in `app/utils/connections.ts`), and "not configured" is told from "unreachable", which
gives the reason; then a missing model. Without Frigate, its machine and its cameras are not listed as well: only the cause is said. The
state is read again every minute while the screen is open, and as soon as the broker's changes. A busy processor is never
a problem: it is what it is there for. Before these limits, a figure that gets close turns orange on its card.

A device is one machine, and gives what it has: a measurement it does not report is simply not shown. Its page plots,
over the last hour, 24 hours or 7 days, only what helps: the machine's processor (with Oizo's own share on top of it),
memory and temperature; the storage only over a week, since it barely moves in a day; the identification queue
(detections waiting for a species, which grows when the classifier or Frigate falls behind); the detectors' inference
time and the graphics or neural processors' load (one series each); the frames per second of every camera on one chart.
Under them, the figures that are not curves: version, uptime, storage, reconnections; for Oizo's own machine, the visits
kept since the first one, and where the database, the media and the cache are.

| Device                          | How it is read                                             | What it gives                                                                                                                     |
| ------------------------------- | ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| The server running Oizo         | By the application itself, every minute (`monitor` task)   | Processor, memory and disk of the host, its temperature when it has a sensor; Oizo's own processor share, memory, database, media |
| The machine running Frigate     | Frigate's `GET /api/stats`, every minute (same task)       | Processor and memory of the machine, the recordings disk, the detectors' inference time, each camera's frames per second          |
| Any other device, with an agent | The device publishes on the broker, on `oizo/devices/<id>` | Processor, memory, disk, temperature, time since start-up                                                                         |

Limits to know:

- Frigate does not know the temperature of its machine's processor, only that of what it computes with (Coral,
  some graphics processors). To get it, run the agent on that machine too: it shows as a device of its own.
- A virtual server has no temperature sensor.
- In Docker, the application reads the host's processor and memory, and the disks its volumes are on. On a server
  shared with other applications, "Oizo itself" tells its own share apart.
- A camera that cannot run a script (an off-the-shelf IP camera) only shows through Frigate: its frames per second,
  and how many times Frigate had to connect to it again over the last hour.

The page of the background jobs lists what the application does by itself (`trackJob` in `server/utils/jobs.ts`). The
jobs whose last run failed come first, with the reason, what it changes for the visits and the time of the next try.
Then those that go well, each with what it is for; one unfolds to say how often it runs, how long its last run took and
its last failure since the start. Last, those that lack something to have anything to do (a model, a site's position, a
station: `jobNeeds`). A job that goes through several things (sites, birds, cameras) goes on when one fails, and calls
`reportFailure`: the run then counts as failed, with the reason, rather than passing for a success.

A job can be started without waiting for its turn (`POST /api/jobs/<name>/run`). It looks for its work again and never
replays a past run, so birds deleted or images gone from Frigate meanwhile are left alone. As the page may be out of
date, nothing is started when the job is already running, has nothing to do, or went well since the failure to try
again. What failed is tried at once, given up or not (below). Two jobs cannot be started by hand (`RUNNABLE_JOBS`): the
purge, which deletes, and the notifications. All of this is kept in memory, so it starts empty after a restart.

**Failures of one bird or one visit** (`server/utils/retries.ts`): a species, a copy or a listening that fails is tried
again after 1 minute, 10 minutes, 2 hours, then a day, and given up after the fifth try. Frigate being unreachable does
not count as a try. After the third, nothing waits for it any more (the visit's review, its notification, its sound).
The page of the background jobs counts what is to be tried again and what was given up, which starting the job by hand
gives another chance. That leaves alone what was removed, named by hand or copied since, what Frigate no longer has, the
videos past their retention, and what is more than 30 days old. One video that cannot be read does not hold back the
listening of the others.

**The agent** is anything that publishes a JSON message on `oizo/devices/<id>`, on the broker Oizo already listens to:
`examples/device-agent/` has a shell script that does it every minute, an installer that sets it up as a systemd
service in one command, a compose service for a machine that runs Docker, and describes the message.
The identifier is the last level of the topic (letters, digits, `-` and `_`, 64 at most; `oizo` and `frigate` are
taken). Every field is optional: `name`, `cpu` (percentage of the whole machine), `memory` and `disk`
(`{ "used", "total" }` in bytes), `temperature` (°C), `uptime` (seconds), `metrics` (a number by name of your own). Anyone on the broker can publish: a message
that is not a plausible report is ignored, as is a 33rd device. The topic does not follow the Frigate topic prefix.

The history is kept by the server, from the first report, whether or not a screen is open. Each report writes its
measures (`metricsOf` in `shared/utils/device.ts`: a name, an instance such as a camera or a detector, a value) once
per minute in `device_metric`, kept a day, and into `device_trend`, which averages them by slice of ten minutes
(sum and count, updated as the minutes come, so that no job has to fold them) and keeps them a week; the nightly purge
removes the older rows. A day or less is read from the minutes, a week from the slices; charts average them again by
slices of 1 minute, 5 minutes and 30 minutes (one hour, 24 hours, 7 days). A chart shows from the first measure, on the
whole of its span (`chartTimes`): it fills from the right, and a time without measures stays empty, except a hole of
less than 3 minutes (a restart), which is closed. The history is in the database, so a restart loses none of it. Adding a measure to a device is adding it to
`metricsOf` and to `DEVICE_CHARTS` (`app/utils/device-charts.ts`): no table changes. An agent can add its own, which
get a chart each (see `examples/device-agent/README.md`). A device that has not reported for
3 minutes is shown offline, with its last values; an agent's device that is gone can then be forgotten (it comes back
if it reports again). The screen follows the reports live, over server-sent events (`GET /api/devices/events`): each
one updates the figures and adds its point to the charts (`useDevices`, `useDeviceHistory`).

## Night pause

Birds sleep at night, but a dark image is noisy: Frigate takes the noise for movement and keeps its processor busy
looking for birds in it. A site can have its cameras' detection turned off at night (on its page in Settings, off
by default), from 45 minutes after sunset to 45 minutes before sunrise, computed every day from the site's position
(`nightPauseAt()`, `shared/utils/sun.ts`). Nothing is paused without a position, nor around a polar day or night.

The order goes through the broker (`frigate/<camera>/detect/set`, `OFF` then `ON`): the live view, motion and
recordings go on. Everything else Frigate detects on the camera is paused with the birds.

**Back in the morning**: Frigate remembers a detection turned off, even across its own restarts, so Oizo makes sure of
it (`server/utils/night-pause.ts`):

- every minute, and as soon as it starts, the `night-pause` task compares what the time asks for with what Frigate says
  (`detection_enabled` in `/api/stats`), and gives the order again until Frigate has followed it;
- a pause is only asked on a connection of its own that left the broker a last will: if Oizo stops, crashes or loses the
  network, the broker turns the detection back on within about a minute and a half. It is paused again when Oizo is
  back, if it is still night;
- if the detection is still off 10 minutes after the end of the pause, administrators are notified.

Oizo only turns on what it turned off (`camera.detection_paused_at`): a detection already off at dusk is left as it is.
Turned on by hand during the night, it is paused again within a minute: turn the option off instead. When Frigate does
not follow (the broker account may not write to its topics), the camera says so in the settings and goes on detecting.
Nothing is sent in read-only mode.

## Obstructed view

Condensation, raindrops, frost, snow or dirt in front of a lens blur the image or hide part of it: Frigate still
receives it, but misses birds. Every 5 minutes, the `camera-view` task reads the last image of each camera
(`server/utils/camera-view.ts`, `shared/utils/camera-view.ts`) and the home page says over it when the view is
obstructed, with the probable cause. Administrators are notified.

**What is measured**: the fine detail of the image (spread of the Laplacian), cell by cell on a grid of 8 by 6, averaged
on a logarithmic scale. Over the whole image, the busiest part would hide the rest: a lens fogged on one side would
barely show.

**What it is compared to**: the camera's own clear days, never a value set in advance, since a clear view depends on
the camera, its stream and what it films. For each day (by the sun), the lowest detail that lasted is kept
(`camera_view`), over the last 30 days. The view is obstructed when today's is too low to be one more of those days: a
one-sided prediction interval (Student), whose only setting is the number of false alerts accepted, one a year per
camera if its days look alike. The more the clear days differ, and the fewer they are, the further the detail must
fall. In practice nothing is reported during the first days.

**What lasts**: a reading counts for the best of the last half hour, so a bird on the lens, someone at the feeder or a
broken image changes nothing. The view is clear again at the first clear reading.

**The reference follows by itself**: each clear day enters it, and leaves it 30 days later. A day obstructed at some
point is left out. On the site's page in Settings, under its camera, an administrator can have it learned
again from nothing, after moving or cleaning the camera for example.

**The probable cause** comes from the site's weather: snow in the 12 hours before, then, over the last 3 hours, rain,
fog, or a dew point that reached the coldest air temperature (condensation, or frost below 0 °C). It only words the
message, and decides nothing.

Limits to know:

- Only by daylight, so only for a site placed on the map, and not for a camera Frigate gets no image from.
- An image can lose its detail with a clean lens: thick fog, or a garden white with snow. The first such day may be
  reported.
- A lens that gets dirty over weeks takes the reference down with it, and is not reported.
- A camera already obstructed while its first days are learned makes a poor reference: learn it again once clean.

## Weather and sun

For a placed site, the `weather` task asks [Open-Meteo](https://open-meteo.com) (free, keyless, CC BY 4.0) for the
weather every 15 minutes (`minutely_15`, falling back to hourly data where the area has none), stored in the
`weather` table. The first time, it goes back to the site's oldest visit
(92 days at most); a moved site starts over from zero. Each visit shows the weather of the quarter hour it started in (or of its hour for older data), and the stats compare
activity per hour of daylight depending on rain and temperature (quarter hours are merged into hours there).

### Seasonal normals

Birds feed more when it is colder than usual for the season, not only when it is cold: 5 °C is mild in January and
cold in May. So the `weather` task also fetches, once per placed site (again when it moves), the daily mean temperature
of 1991–2020 from Open-Meteo's [historical API](https://open-meteo.com/en/docs/historical-weather-api) (ERA5
reanalysis, in the area's local days; a single request of about 80 of the 10,000 daily calls allowed). The normal of a
calendar day is the mean of the days within a week of it over those thirty years, so one cold spell does not stand out;
29 February has its own. They are stored in `climate_normal` (366 rows per site).

A day's gap is its mean temperature minus the normal of its date, both from Open-Meteo: a station in a garden measures
its own corner, warmer or cooler than the area, so its readings are left out of the comparison. The weather page compares the
whole day, the forecast for the hours to come included (`/api/sites/:id/normal`, with the browser's day); the stats
only count days that are over, with most of their hours known. Within 1 °C, a day is close to normal.

### Local weather stations

Open-Meteo stays the base for every placed site. A local station linked to a site (on its page in Settings)
replaces Open-Meteo's values, field by field, for what it measures: temperature, humidity, rain and wind. Everything
else (snow, cloud cover, the sky) keeps coming from Open-Meteo, and so does any field the station has no reading for.
The merge happens when reading: a visit takes the station reading whose period contains its start (and shows "via
Netatmo"), the stats take the hour's mean (total for rain).

Each station brand is an adapter in `server/utils/weather-sources/` (fields it measures, period of a reading, listing
and fetching readings), declared in `index.ts`; the connection to its service lives in Settings › Integrations
(`server/utils/integrations/`): the connected services then the others, each with a page of its own (`integrations/[provider].vue`). It has the three
steps to connect it (`IntegrationSteps`), and the reason when a connection fails; once connected, what the service gives
now (the latest reading of each site's station, or the latest observations sent) and its settings. The `weather-stations` task fetches new readings every 10 minutes into
`weather_station_reading`; a new station catches up on the site's visits (92 days at most). A failing station keeps
its last error (shown in the settings) and never stops Open-Meteo.

Netatmo: create an app on [dev.netatmo.com](https://dev.netatmo.com/apps/createanapp#form), add the redirect URI shown in Settings ›
Integrations › Netatmo, paste its client ID and secret there, then "Connect to Netatmo", which saves them (OAuth, `read_station` scope). Readings
come from `getmeasure` at 30 minutes, for the outdoor module (temperature, humidity), the rain gauge and the
anemometer. Tokens are kept in the database; Netatmo rotates the refresh token on every refresh.

Sunrise and sunset are computed locally (`suncalc`): a visit is placed "25 min after sunrise", and the stats give the
usual time of the first bird relative to sunrise. A moment is said relative to the nearer of the two around it: after
sunrise until the middle of the day, then before sunset; after sunset until the middle of the night (halfway to the
next sunrise, not midnight), then before sunrise.

A visit's page draws the sun on its arc at the moment the visit began (`SunArc`). Around sunrise and sunset the sky
lights up behind the arc, from the horizon and around the sun, with colors that follow its actual height (`suncalc`): an
ember glow under a night blue in twilight, amber then gold under a day blue while it is low, with a touch of rose in
between (more at dawn than at dusk), nothing at night or once it is 10° high. Every fade follows a smooth curve, since
the eye sees a line where a linear one stops.

### Weather page

`/weather`, opened from the home page (on a wide screen it leads back there, where `SiteWeather` already shows all of
it), is about the site whose camera the home page shows: the temperature and the sky
in large with the gap with the seasonal normal, then the next hours. At dawn and dusk (`twilightAt`), the time of the
sunrise or sunset replaces that gap, and a light glow colors the top corner on the side of the sun (`twilightGlow`,
which the home page's line uses too): the left in the morning, the right in the evening.

The birds of the day follow: how many visits and how warm it was when they came (`visitTemperatures`), then the day's
temperature as a curve from dawn to dusk, solid until now and dashed for the forecast, with the birds along it at the
time they came; those too close to stand side by side share one portrait and a count (`birdMarks`). The wind, the
humidity, the rain since midnight and the sunrise and sunset end the page.

All of it comes from the `weather` table (`/api/sites/:id/weather/hours`), stations included for the hours that are past:
the `weather` task's request covers the next day too, so that the evening has hours to show.

## Sending to iNaturalist

A species of a visit can be sent to [iNaturalist](https://www.inaturalist.org) as an observation, from the visit's
page: next to a bird, iNaturalist's logo in gray opens the sending window. It shows to administrators only, once the
connection is set up. Nothing is ever sent by itself: iNaturalist does not take what a
machine posts on its own, so each observation is asked for by a person, one species of one visit at a time, and under
its species only once a person has confirmed that species (set by hand). A species the model is sure of is confirmed in one gesture,
from its row on the visit's page, and the person who did it is kept with it: "confirmed" then takes the place of the
model's confidence under the name, with who and when, and the way back. A visit in
progress or a bird without an image cannot be sent, and neither can a visit of a site without a position.

A bird nobody confirmed can be sent under its genus, or its family, to ask iNaturalist's community which species it is.
The window opens on the species for a confirmed bird and on the genus for the others, whose species cannot be chosen.
The genus and the family come from iNaturalist (`server/utils/inaturalist-taxa.ts`, kept a month), and the window names
the species of that genus the model hesitated between. Such an observation says nothing of the species, neither in its
taxon nor in its note, and changes nothing here: the bird stays to be reviewed. What was told is kept with it
(`taxon_rank`, `taxon_name`).

The window (`InaturalistModal`) shows the photos and four lines, each opening in place: identification, note, sound and
projects. As it opens, it is ready to send: a confirmed bird takes two presses.

An observation carries the species (iNaturalist's taxon, found by scientific name; a species iNaturalist names
otherwise is refused rather than guessed), the time of the bird whose image represents the species, the site's
position, a note (`observationNote`, in the language of who sends it: the person's own text first, then that the photo
comes from a feeder camera, and that the species was checked by the observer or that only the genus or family is sure)
and two photos, from the best frame Frigate has at full size, otherwise from the copied snapshot (`observationPhotos`). The bird
close comes first, since iNaturalist shrinks what it receives and shows the first photo in its lists; then the bird in
its surroundings, framed as the cards of the home page, for its size and posture. That second one is never the whole
image, which may show the house while the position is obscured, and is left out when the bird fills the image. The "+"
beside the photos offers others (`InaturalistPhotos`, `server/utils/inaturalist-video.ts`): moments of the visit's
video spread over the bird's presence, a few at first, all with "More images from the video". Up to 10 are sent, in the
order they were pressed. They are framed as the surroundings are, around the place of the bird's best image, for the same
reason: a bird that moved away may be out of some of them. They are cut when the window asks for them, kept in the cache
folder (`inaturalist-photos/`) until sent, and removed with the video. An
observation one of whose photos cannot be added is taken back at once. The position is obscured by default (a random
point in an area of about 20 km): a feeder is at home. Settings › Integrations also offers "open" (the exact position)
and "private" (none). The three choices carry the words of iNaturalist's own geoprivacy menu in each language
(`config/locales/` of its repository, the menu of an observation's edit page), so that a word means the same in both:
in French, "masqué" is obscured, not private.

An observation can also be added to projects of iNaturalist. Settings › Integrations › iNaturalist holds the default
ones, chosen among those the connected account joined (`users/<login>/projects`, asked each time the menu shows).
Collection projects are left out: they gather matching observations by themselves and take none. The window starts from
the default projects each time it opens, and what the person changes there holds for what they send before closing it.
Each project is asked once the observation stands on its photo (and its sound, which a project's rules may want): when
one refuses it, the observation stays, the window names that project, and the row keeps only those that took it. By
iNaturalist's own default, the managers of a project the account joined see the true position of what it adds there,
obscured or not; that is set on iNaturalist, in the membership of the project. The export leaves projects to
iNaturalist's uploader, which offers them for all the photos at once.

A sound can go with the photo (`server/utils/inaturalist-sound.ts`). It does by itself when the sound model heard the
species in that visit (a window at `HEARD_SCORE` or more, see "Media"), and can be left out. Otherwise it is left out
unless the person attaches it, since it may be another bird or a voice in the garden. The "Sound" line opens on the
spectrogram of the whole visit (`InaturalistPassage`), with a handle at each end of the passage to send: either end moves,
or the whole passage, of a second or more, and it can be listened to. Moving it attaches it. A plain band stands for the
spectrogram until it is drawn, or when it cannot be.

The passage proposed, when the species was heard, is the stretch of overlapping windows around the best one, whenever
it was in the visit (birds often sing as they arrive or leave), with 1.5 seconds on each side, at most 15 seconds
centered on the best window. When it was not, it is the whole video, or its first 30 seconds: Frigate often sees a bird
after it called on its arrival, so the time it was seen is no guide. The observation's note says that the species was
heard only if it was within the passage sent, otherwise that the sound may be of another bird.

The passage is cut from the visit's video (its copy, otherwise Frigate's cut) with its AAC sound
copied as is into an M4A file (`observation_sounds`, which takes WAV, MP3 and M4A), kept in the cache folder
(`inaturalist-sounds/`) until sent and removed with the video. The sound is added once the observation stands on its
photo: when the video is gone or iNaturalist refuses the sound, the observation stays and the window says the sound is
missing. Its note then also says the sound comes from the feeder's microphone. A visit without sound, or whose video is
gone, is sent with its photos only. The period export ("Export") stays photos only:
iNaturalist's CSV import takes no sound.

What was sent is kept in `inaturalist_observation`, tied to the detection whose image was sent, so it follows that
bird through a merge or a split. The logo on the bird's row is then green, for every account, and opens its details
(`VisitObservation`): what iNaturalist's community says, the day, the projects and the way to the observation. "Remove",
for administrators, deletes it on iNaturalist (asked twice). A species already sent cannot be sent again, and neither can a bird corrected after it was
sent: a species counts as sent when an observation was sent as that species, or when the bird it was sent with is of
that species now (it is the same bird; its observation is updated instead, or removed first). After
a split, each part of the visit keeps the observations of its own birds, so the other part can send its own. Sending
is for administrators only, and one iNaturalist account serves the whole installation.

What the community says (`server/utils/inaturalist-community.ts`) is read from iNaturalist's public API, without the
account, when a visit's or a species' page shows an observation, and kept five minutes in memory: the grade, who
identified it, the number of faves and comments. When iNaturalist does not answer, the page shows what was sent
without it. The
identifications are read next to the species the bird has here now (`communityOpinion`), a subspecies counting as its
species and a mere genus as no opinion, unless its author said they disagree. A seal marks Research Grade. An
exclamation mark says that more people see something else than confirm it, so a single opposite opinion is enough when no
one confirmed, while a lone one among confirmations is only counted in the details. When they agree on a species the
application knows, "Correct to..." gives it to the birds of the row, for those who may correct. Nothing is ever
corrected by itself.

The species' page counts its birds' observations in one line under "At your place", on the selected site, with how many
are at Research Grade or disputed (`SpeciesObservations`; one sent under its genus or family is never disputed). It leads to the observation, or to iNaturalist's search on
all of them, and does not show for a species without any.

A bird corrected here after it was sent stays as it was on iNaturalist until an administrator says otherwise: the
exclamation mark shows, the details name the species iNaturalist holds, and "Update iNaturalist" adds the account's
identification as the new species, which takes the place of the one before (`identifyOnInaturalist`); the observation
and what others said of it stay. "Correct to..." does both at once for an administrator, since the answer came from
iNaturalist; for an ornithologist it only corrects here.

For an observation sent under a genus or a family, the community's species are answers, not disagreements: a speech
bubble on the logo says there is one, the details name the species most people give with how many do, and "Confirm..."
(or "Correct to...") settles the bird as that species, telling iNaturalist at once when an administrator does it. A bird
confirmed here in another way offers "Update iNaturalist", which gives the observation its species. The exclamation mark
only shows when the bird was corrected to a species outside the genus told.

Administrators are notified of what others say of the observations sent (`inaturalist-reactions` task, every hour,
`server/utils/inaturalist-reactions.ts`): another species than the one the bird has here, or a disagreement without a
species; the species of a bird sent under its genus or family, unless a person settled on it here already; a comment,
with its first words. The notification opens the visit. A confirmation, a genus that holds the species, a species
someone already gave, and what the observer or the connected account wrote are not notified. The observations are read
from the public API, 100 per request and one request a second at most (iNaturalist asks for less than 60 a minute).
Each keeps the time of the latest reaction looked at (`inaturalist_observation.reactions_seen_at`), so nothing is said
twice, and an outage only delays. An observation whose bird was deleted here is not followed.

An observation deleted on iNaturalist itself is forgotten here within the hour, and its bird can be sent again
(`inaturalist` task, `forgetDeletedObservations`). iNaturalist gives the list of what the connected account deleted
(`observations/deleted`), asked since two days before the oldest observation still kept here, so an outage leaves no gap. Only that list
counts: an observation that does not answer, a failed call or one sent from another iNaturalist account keeps its link.
The list stops at 500 deletions: beyond, the oldest observations keep their link. Nothing is asked when nothing was
sent.

Connection (`server/utils/integrations/inaturalist.ts`): as for Netatmo, each installation uses its own application.
Create one on [iNaturalist](https://www.inaturalist.org/oauth/applications/new) with the redirect URI shown in
Settings › Integrations › iNaturalist, paste its application ID and secret, then "Connect to iNaturalist" (OAuth authorization
code, `write` scope). iNaturalist only lets accounts of some standing create an application. The OAuth token buys a
short-lived API token (24 hours), asked again when needed; a token iNaturalist no longer knows ends the connection,
said in the settings. Observations go out in the name of that one account, whoever is signed in to Oizo.

## Data

Three locations, by kind of data:

| Location                       | Variable            | Content                                                                         | Backup     |
| ------------------------------ | ------------------- | ------------------------------------------------------------------------------- | ---------- |
| `/data` (`.data/` in dev)      | `OIZO_DB_FILE_NAME` | `db.sqlite` (visits, settings, sites, accounts, species, weather, integrations) | Always     |
| `media/` (default: in `/data`) | `OIZO_MEDIA_DIR`    | Images and videos copied from Frigate (see "Media")                             | As needed  |
| `cache/` (default: in `/data`) | `OIZO_CACHE_DIR`    | Identification model (`models/`), Nitro's disk cache (`nitro/`: resized images) | Not needed |

`OIZO_DB_FILE_NAME` moves the database (the rest follows). `OIZO_APP_SECRET`, required, is the root secret: sessions
and the encryption of stored secrets derive their keys from it (`server/utils/secrets.ts`); do not change it
afterwards, or everyone is signed out and the connected services are forgotten. By default everything is in `/data`;
`compose.yaml` puts the cache on a second volume, so that backing up `/data` leaves it out, and
`examples/compose.separate-volumes.yaml` shows the split into three volumes. Nitro's cache (`useStorage('cache')`, `defineCachedFunction`) is mounted on disk
in `cache/nitro` by `server/plugins/00.storage.ts`: it survives restarts. Every night (4:15 am), the purge applies
retention.

**Changing one of these locations on an existing installation**: the application moves nothing by itself. Stop the
container, move the files from the old folder to the new one yourself (the database, `media/` or the cache), then start
again. Otherwise the application starts from an empty folder: with a new database, there
are no more visits or accounts; with an empty media or cache folder, the old images, videos and the model are missing.
At startup, it writes this to the logs (a new database, images or the model not found while the database mentions
them), the "System" screen says it too, and the page of Oizo's own machine there shows the paths.

## Export

Settings > Export (administrators) downloads the observations of a period, to keep them or hand them to a naturalist
platform. Every format starts from the same observations (`shared/utils/export.ts`):

- **Which birds.** Only those whose species is settled: set by hand (`detection.reviewedAt`), or, unless the export asks
  for checked birds only, recognized at the "sure" threshold or above. Birds dismissed as "not a bird", and species
  without a scientific name, are left out. The summary says how many birds were left out.
- **One observation per species, per day and per site.** Days are those of the browser's time zone (`tz`), from `from`
  to `to` included, a year at most. The community of a naturalist platform does not want the same tit fifty times a
  day.
- **Its photo.** The best bird of the observation: one whose images were copied, the sharpest (`photoScore`), then one
  set by hand, then the one the model is surest of. Its crop (`crop.jpg`, from the recording when Frigate had it) is
  the photo; otherwise its snapshot cropped on its box. Its time is the observation's.

The formats are listed in `EXPORT_FORMATS`; each one answers `/api/exports/<format>` (the download) and
`/api/exports/<format>/summary` (what it would hold, shown before downloading). The next ones: a plain CSV, Darwin Core,
Faune-France.

### iNaturalist

Unlike "Sending to iNaturalist", it needs no iNaturalist application (which iNaturalist does not grant to everyone)
and takes a whole period at once. It is a ZIP archive for iNaturalist's own tools, written as it goes
(`server/utils/zip.ts`, files stored without compression):

- `photos/<day>_<scientific-name>.jpg` (plus the site when there are several): EXIF date and time with their offset,
  EXIF GPS position of the site, and the scientific name as XMP keyword (`dc:subject`), with the observation's
  description. The web uploader (Observations > Upload) reads all three: each photo becomes an observation already
  named, dated and placed. The position there is exact: the uploader's Geoprivacy obscures it.
- `observations.csv`, for the CSV import (Observations > Import): its eight columns in order (the importer reads them by
  position), the date as `YYYY-MM-DD HH:MM:SS` local time, the geoprivacy of the iNaturalist integration (Settings >
  Integrations, also offered in the export's options: one setting for sending and exporting, obscured by default), and the tags `Oizo` and the photo's file name, to match the two up. Photos cannot go through
  the CSV.

The description of an observation says it comes from a fixed feeder camera, how many times the species was seen that
day and how many birds at once, and whether the species was checked by hand or only suggested by the model (with its
confidence).

## Notifications

Web Push (PWA): each account enables notifications on its device in Settings > Notifications (on iPhone, Oizo must
first be added to the home screen, iOS 16.4 or later). VAPID keys are created when first needed and kept in the
database (`setting`, key `vapidKeys`), without any environment variable; the private key is sealed with a key derived
from `OIZO_APP_SECRET`, like the other stored secrets. If it no longer opens (the root secret changed, or a pair stored
in plain by an older version), a new pair is created and every device subscribes again.

A device's subscription is bound to the session it was registered with: signing out, a revoked session or a password
reset forgets it, and the application registers it again with its new session when it opens. Only the browsers' push
services (Google, Mozilla, Microsoft, Apple) are accepted as endpoints, and a device that does not answer within 10
seconds counts as a failed delivery.

A Nitro task (`notify`, every minute) spots settled visits (sure or confirmed species, no new detection for the visit
gap) and queues a notification for each subscribed account that chose that type:

- **Evening summary** (on by default): the day's visits and species, what stands out, the busiest hour, an hour after
  sunset at the sites' position, and nothing on a day without visits. When the account's quiet hours start before that
  (summer evenings), it goes out just ahead of them, up to an hour before sunset; otherwise it waits for their end.
  Without a placed site, or where the sun does not set, it comes at 8 pm in the account's time zone
  (`server/utils/evening-summary.ts`);
- **Every visit** (off by default): each visit once settled, whatever its species, named when it is certain. At most one
  message every 10 minutes: the visits settled meanwhile are grouped ("3 visits", with their species). A visit
  announced by another type is not announced again, and leaves the queue if it was still waiting. A visit whose birds
  are being identified waits for their names, up to 5 minutes, and one merged or split by hand is left out;
- **New species**: never seen on the site. Those of one visit make one message ("3 new species", with their names and
  the rare ones to check), which also waits up to 5 minutes for all its birds to be identified. A species announced by
  mistake, corrected since, is announced again when it really comes;
- **Rare here**: rare in the sector at that time of year (see the suggested species), back after 7 days or more;
- **First of the season**: back after 30 days or more, at the start of a meteorological season (depending on the
  site's hemisphere);
- **Back after an absence**: seen again after 14 days or more, whatever the season ("Blue tit is back"), when the
  visit is neither a new species, nor rare, nor the first of the season;
- **Visits to review**: at least 5 waiting, once a day;
- **Seeds running out**: the reserve of a feeder is low, then empty, once each until it is filled (see Seed reserve);
- **iNaturalist** (administrators): someone reacted to an observation sent (see "What the community says" under Sending
  to iNaturalist);
- **Health** (administrators): MQTT cut, Frigate unreachable, a silent camera, a camera no longer analyzed or not back from its night pause, for
  more than 10 minutes, one alert per outage. A camera is silent when it is attached to a site and enabled in Frigate's configuration, but
  Frigate receives no frame from its stream (`camera_fps` at 0 in `/api/stats`, checked every 5 minutes with Frigate).
  It is no longer analyzed when its frames arrive but the detection goes through less than 5% of them (`process_fps`):
  the live view works, no bird is detected, and restarting Frigate is the way out. Detection turned off in Frigate is
  a choice, not an outage, unless Oizo turned it off for the night and it is not back 10 minutes after the pause.
  While Frigate itself is unreachable, its own alert covers the cameras. A view blurred or hidden (see "Obstructed
  view") is announced too, at most once a day per camera, and waits for the end of the quiet hours.

Anti-spam: a unique key per account and per event (`notification.key`), one reason at most per species of a visit (an
older visit that comes in late does not turn a new species into one that is back), quiet hours per account (10 pm to 7 am by
default, only outages get through), and beyond 3 pending notifications a single grouped message goes out ("4
updates": the first three titles, then how many more).

**What a tap opens.** The page the notification is about: the visit, the list for several visits, "To review" for the
reminder, Today for the summary and grouped messages, System for an outage. On Android and Windows, the service worker
moves the open window there, or opens one. An iPhone does not always tell the service worker about a tap (never when
Oizo was opened from its icon, [WebKit bug 268797](https://bugs.webkit.org/show_bug.cgi?id=268797)): Apple devices are
therefore sent a [declarative](https://webkit.org/blog/16535/meet-declarative-web-push/) message, whose address the
system opens itself (iOS 18.4 or later). It takes a whole URL, so each device registers the application's address with
its subscription (`push_subscription.origin`, else `OIZO_AUTH_URL`). What remains, reported to WebKit: after hours in
the background, iOS may bring Oizo back on the page it was on. A visit merged or removed since then says so, with a way
to the list.

**First screens of an account** (`/onboarding`): after signing in for the first time (and after the wizard, `/welcome`,
for the administrator of a new instance), each account goes once (`user.onboarded_at`) through what this browser can do,
one thing per screen: install Oizo (see below), enable the notifications (the switches of the two types above, and the
button that asks for the permission, right on the tap as iOS requires), create a passkey. On an iPhone outside the
installed application, where Web Push does not exist, the notifications are left out; the screens are then only put
off for that browser, and show up again in the installed application. The same choices stay in Settings.

**Installing on a phone** (`useInstall`): on a phone or a tablet, in a browser over https, Oizo offers to be installed:
on the first screens, then on Today (`PhoneSetupBanner`) until it is answered, once per browser; Settings keeps the
way to do it. Chrome and Samsung Internet hand their own prompt to the page (`beforeinstallprompt`), which the button
opens. Elsewhere (every browser of an iPhone, Firefox) no page can start it: the button opens a short help
(`InstallHelpModal`), which depends on the platform (`shared/utils/install.ts`). The browser other applications open
their links in cannot install anything: the help says to open the page in the real one first. Its words are those of
the system's menus in each language (Safari on iOS 27: the menu next to the address, Share, View More, Add to Home
Screen). In the installed application, the same place on Today then offers the notifications, once, to an account that
went through its first screens on another device.

**Before a permission**: the system asks only once, and a refusal can only be undone in its settings. What it is for is
therefore said first, in a sentence, with a button that brings the system's question (`PermissionModal`, or the screen
itself on `/onboarding` and the banner on Today). There are two: the notifications, and the position of the device, to
place a site. Already allowed, nothing is explained again; already refused, the page says where to allow it.

**What a notification shows.** iOS keeps only the title and the body of a Web Push notification, under the
application's icon and name: no picture, no icon of our own, no buttons (`image`, `icon`, `badge`, `actions` and `tag`
are ignored, and Declarative Web Push adds none of them). The title holds on one line, the body on about four before it
is expanded. So the texts are written for iOS first:

- a visit's notification has the species' name alone as title ("Eurasian blue tit"), and its body says what happened,
  where and when ("Back at Garden feeder after 19 days away. Visit at 8:12 AM.");
- times are those of the event in the recipient's time zone (their notification settings), since iOS only shows when
  the notification arrived, which can be hours later after quiet hours;
- with a single site, the texts leave its name out ("Back after 19 days away…"), which only takes room;
- what iNaturalist's community says comes before who said it ("Rather Marsh tit? (ana, iNaturalist)"), with a comment
  cut at 80 characters and a login at 20;
- the reminder of visits to review names the two species the model hesitates on most, and counts the others.

Where the device can (Android, Windows), a visit's notification also shows the crop of the visit's best detection of
the species (`notification.image`), as large icon and as picture. The images are behind the session: the service worker
(`service-worker/sw.js`) fetches the photo with it and hands it over as a `data:` URL, waits 5 seconds at most, and goes without
on failure; it does not even try on Safari, which shows no picture. The badge of Android's status bar
(`public/badge-96.png`) is the favicon's bird in white on transparency, as Android only keeps its shape.

## Media

Frigate is only an intermediary and purges its events: every minute, the application copies (`server/tasks/media.ts`)
the three images of each finished detection (full frame, crop, thumbnail, 50 to 350 KB in total, depending on how close
the bird is) and the video of each visit finished for 2 min (a few MB; copied again if the visit is merged or split).
They are served from this storage, and from Frigate while they are not copied yet. Detections that still exist in
Frigate at first startup are caught up the same way.

**A bird Frigate kept no image of**: Frigate only keeps a snapshot of a bird it saw move, so one it confirms just as it
flies off has none, although the camera filmed it. The application then takes its photo from the recording
(`server/utils/recording-photo.ts`), where Frigate's last message says the bird was (its `box`, in pixels of the
detection stream, kept in `detection.last_box`; the stream's size comes from `GET /api/config`). The frames from 1 s
before that moment to half a second after are compared, in that box, with the scene once the bird has gone (otherwise
5 s before it came), and the one that differs most is the photo; when none differs enough, the bird stays without an
image. With its photo, it is identified and shown like any other. This needs Frigate's recordings, and only works for
birds received since the box is kept.

**Where a video starts**: a visit's video is Frigate's cut from a little before its first bird to 2 s after its end
(`VIDEO_TAIL`), so that the bird's arrival, and what was heard of it, is in it. Frigate records all the time and keeps,
whatever else it drops, the seconds before each detection (`pre_capture`, 5 s by default, up to 60): the video starts
that long before, the shorter of alerts' and detections' setting for the camera, read in Frigate's configuration
(`GET /api/config`, `server/utils/pre-roll.ts`, read again every 5 minutes, every minute while Frigate does not answer,
Frigate's default before it ever answered). A copied video keeps the pre-roll it was cut with (`visit.clip_pre_roll`;
empty for videos copied before it was kept, all cut 2 s before), so that changing Frigate's setting moves no mark on
the videos already copied. The visit's page is told it (`preRoll`) and places each bird from there; the spectrogram
and the sounds heard are in seconds of the video itself, so they follow it.

**Recordings of a video**: Frigate's video of a visit joins its recordings end to end, skipping what was not
recorded, so the player, the timeline and the saved video's overlay need the list of those recordings
(`GET /api/{camera}/recordings`) to put each moment at the right place. It is asked once, when the video is copied, and
kept with it (`visit.clip_recordings`): a visit's page does not wait for Frigate, and the gaps stay known after Frigate
has purged its recordings. Videos copied before the list was kept, or while Frigate did not answer, get it from the
same task, 50 a run. A video not copied yet asks Frigate on each request, waiting 3 s at most; without an answer, the
video is taken as having no gap.

**Birds against their video**: Frigate dates its recordings to the second and its detections by another clock, so a
video can be up to about a second away from the times of its birds, by an amount that changes from one recording to the
next: a mark would show once the bird has gone. The application measures it on the copied video
(`server/utils/video-shift.ts`, with `ffmpeg`): each bird's snapshot is looked for in the frames around its time (1.5 s
before to 0.75 s after), and how far its frame is becomes the bird's shift (`detection.video_shift`), which moves its
marks in the player, the timeline, the review and the saved video. Nothing is concluded from a bird that stood still,
as many frames are alike, nor from a match at the edge of what was looked at: such a bird takes the median of its
visit's others, or of the camera's 20 latest measured (`visit.video_shift`). The times shown stay Frigate's. Videos
copied before are measured by the same task, 10 a run, the latest first; without `ffmpeg`, or while a video is not
copied, its birds are placed at their own times.

**The scene** (`GET /api/detections/:id/scene.webp`) is what the photos of visits show (home page and cards of the species
page): the bird with what it is on, where the crop, made for small squares, would fill the card with it. It is a 4:3
frame of the full image, centered on the bird as far as the image allows and 65% of its height, so that the cards of a
camera are all at the same scale; tighter on a distant bird, wider on one too close to fit (`sceneFrame`). It is cut on
request, then kept in the cache once the image is copied. Without the bird's box, the card shows the crop.

**The crop** (`crop.jpg`) is cut as for identification (see "Species identification"), from the recording's frame when
it can be had, and kept at that frame's resolution: as large as the bird is in it (up to 1080 pixels on a 1080p
recording, three times what a 640×360 detection stream gives), never enlarged. Lists ask for it reduced (`?w=320`),
resized once then kept in the cache; before it is copied, it is cut at the width asked. Once copied, it gets a score as
a portrait (`detection.photo_score`, `server/utils/photo-score.ts`): its sharpness around the bird once brought to the
size a portrait is shown at (so a small crop, enlarged, scores low), halved for an image without color (infrared). Crops
copied before the score existed are scored by the same task, 300 a run. A species' images (its portrait in the lists,
the top of its page, its gallery) are those of its birds surely of the species first (set by hand, or above the "to
review" threshold), then the best scored, then the best recognized; an image pinned by hand comes first. The species
page shows its portrait large and round at its top, its names under it, rather than stretched across the page. Under
its figures come its latest visits (eight at most, `limit` on `/api/visits`), a row of cards to swipe through: each
shows the species' own best image of that visit, not the visit's, which may be another species'. The row
(`CardRow`, on Nuxt UI's carousel) only moves sideways, and a vertical swipe that starts on it scrolls the page.

Folder: `media/` next to the database (so in `/data`), or `OIZO_MEDIA_DIR` for another volume (see "Data"). Settings >
Retention and storage: video copying, retention of the videos (30 days by default, except confirmed visits and
favorites), retention of the visits (all kept by default), and size used. A visit that is a favorite of at least one
account is never deleted by either, nor are its birds, images and copied video; without any favorite left, it follows
retention again. A video that was not copied lasts as long as Frigate's recordings, favorite or not. Images follow the
retention of visits. Order of magnitude: 100 detections a day, 10 to 20 MB of images; ~1 MB per
10 s video visit, so ~30 GB for 30 days at 1,000 visits a day.

**Keeping a video**: a finished visit's "…" menu saves its video (`app/composables/useVideoExport.ts`), named after
the visit's moment (`oizo-2026-12-15-1432.mp4`). On a phone or a tablet it is handed to the system's share sheet, the
only way a web page has to put a video in the gallery ("Save Video" on iOS); with a mouse it is downloaded. A modal
(`VideoExportModal`) shows the wait with a spinning loader, and closing it cancels the download. When getting the video
took longer than the browser remembers the press, the same modal offers to save it with one more press on a large
button.

The file (`/api/visits/:id/video/export.mp4`, signed-in accounts only: a shared link does not give it) is the copy, or
the same cut asked from Frigate while it is not copied, with an overlay burnt in (`server/utils/video-export.ts`): the
species on screen in the top left corner, a pill each with its color and the number of its birds, as the player names
them; the day and time in the bottom left corner, in the browser's time zone and the account's language, jumping over
what was not recorded; right after it, in a pill of its own, the weather when the visit began (the sky as the
interface's small icon, drawn with a moon by night, then the temperature; nothing for a site that is not placed);
the application's name in the bottom right corner, as a watermark (no pill, white at 65 %
opacity, a little larger than the rest). Sizes follow the video's height (text at 2.6 % of it), discreet yet readable
on a phone held upright; the text is in the interface's font, Geist Medium, bundled with
the server (`server/assets/fonts/`, with its license; on macOS, where sharp only draws with the system's fonts, it is
in the system's sans-serif unless Geist is installed). The overlay is drawn as images (sharp, `server/utils/video-overlay.ts`)
each shown for its part of the video, and laid over it by `ffmpeg`, which encodes the result (H.264, sound kept as it
is): a few seconds for a short visit, about a quarter of its length for a long one in 1080p on a recent machine, one
video at a time. The file made is kept a day in the cache (`exports/`), in case it is asked again. `ffmpeg` and
`ffprobe` come with the Docker image; on a machine without them, or when the encoding fails, the video is given as it
is, without overlay.

**Sound**: a camera whose stream carries sound (a microphone next to it, recorded by Frigate) gives videos with
their sound. The player starts with its sound when it is pressed to play (or a bird of the timeline is), on a visit's
page, in the "To review" queue and on a shared link alike: the press lets the browser play the sound. If the browser
refuses it all the same, the video plays muted rather than not at all, and the speaker button turns the sound on. Once
started, the video keeps the sound as it was left. The video saved from a visit keeps its sound as it is.

**Spectrogram**: under the video of a finished visit whose video has sound, its spectrogram (`VisitSound`), laid out
along the same time as the player's bar: a press or a drag moves the video there, a line follows it. It is folded,
showing the names heard (see "Birds heard" below), unless a species heard is also one of the visit's, as seen on the
video (identified, corrected or confirmed: `seen` in the answer), the sound having then helped tell that bird. A press
folds or unfolds it, until the next visit. Nothing is shown for a video without sound
(an old visit, a camera without a microphone). The page asks `GET /api/visits/:id/sound` (or its shared link's
`/api/public/:token/visits/:id/sound`), and the server draws it the first time (`server/utils/spectrogram.ts`): `ffmpeg`
takes the sound out of the copied video (or out of Frigate's cut while it is not copied), brought to 24 kHz mono; a
column every 512 samples (~47 a second, at most 16,383, a WebP image's limit, almost 6 minutes: a longer visit's
columns each keep the loudest of those they gather), a row every 47 Hz up to 12 kHz. Each frequency's median level, the feeder's own noise, is taken away, what
rises less than 9 dB above it is left out, and 42 dB fill the scale. The grid is kept as a grayscale WebP image (a
hundred KB or so for a minute) with what places it in the video (where the sound starts, its length), in the cache
(`spectrograms/<visit>/`), and goes with the video. The page draws it in the interface's color, from 500 Hz to 11 kHz,
more opaque where louder: colors and contrast change without computing anything again. `SPECTROGRAM_VERSION` is bumped
when the grid is computed differently; it is then drawn again from each kept video. Without `ffmpeg`, no spectrogram.

**Habits at the feeder**: a species' page sums up its visits in three tiles (`SpeciesHabits`): how long after sunrise it
comes (the median of its first visit of each day), the lowest and highest temperatures on its arrivals, and how many of
its visits were in rain or snow, out of those whose weather is known. A tile without data (a site with no position, no
weather) is left out, and the section without any.

**Reference songs and calls**: a species' page plays a few recordings of it (`SpeciesSounds`): its song, a call,
drumming, an alarm call or a flight call, four at most, one of each. They say how the species sounds in general and are
marked as made elsewhere, so as not to be taken for what the microphone heard here. Nothing is
downloaded before a press on play, which unfolds the recording: its author and its license, linked to its page, and its
spectrogram, computed as a visit's with four times the columns, which goes by under a fixed mark while it plays (a drag
goes to another moment).
They are chosen once for every installation by `scripts/species-sounds.mjs` and listed in
`server/database/sounds.json` (source, author, license, excerpt):

- **Wikimedia Commons** first, for the recordings of xeno-canto copied there. xeno-canto itself asks each user for a
  key, and most of its recordings are under non-commercial licenses; those on Commons are under a free one (CC BY-SA). What they hold and their quality rating come from xeno-canto's dataset on GBIF: rated C or better,
  of a single kind, best rated first.
- **iNaturalist** for a species with neither song nor call there (the marsh tit, the tree sparrow): recordings of
  research-grade observations under CC0, CC BY or CC BY-SA. One is kept only if the sound model clearly hears the
  species in it. What it holds is known when the observer's note starts with it ("Song.", "Call."); the others are only
  called "Recording".

A long recording is cut to the 20 seconds where the sound model hears the species best (its beginning, for the
species outside Europe on Commons). The server downloads a recording the first time it is asked for
(`/api/species/:id/sounds/<key>.m4a`, a failure not retried for a minute), cuts the excerpt with `ffmpeg`, brings its
peak just under full scale and writes it as AAC, which every browser plays, iPhones included. It stays in the cache folder (`species-sounds/`) with its spectrogram. Without a recording for the species, the section
is not shown; without `ffmpeg` or internet access, a press says that the recording cannot be loaded.

**Birds heard**: with the sound model installed (Settings > Identification and visits, or the last step of the
welcome wizard, offered when Frigate records the sound of a camera), the application listens to each finished visit's
sound and keeps which species were heard, and when (`server/utils/sound-analysis.ts`, task `sound` every minute). The
model is [BirdNET+ V3.0](https://github.com/birdnet-team/birdnet-V3.0-dev) (K. Lisa Yang Center for Conservation
Bioacoustics, Cornell Lab of Ornithology, and Chemnitz University of Technology), whose weights are under the Apache 2.0
license: its FP16 ONNX export (174 MB) is downloaded from [Zenodo](https://zenodo.org/records/24362980) as the
identification models are (`models.json`, `sound` entry: address, SHA-256, version; checked by scoring a moment of
silence), into the cache folder as `sound-birdnet.onnx`. It runs with the same engine as the identification (ONNX
Runtime), loaded for each visit then let go, since it takes some 700 MB, on half the machine's cores.

- **What is listened to**: the visit's video, its copy or Frigate's cut as for the spectrogram, once the visit has
  ended for 2 minutes; when videos are copied, a visit waits for its copy (unless the copy gave up), so as not to ask
  Frigate twice. A visit is listened to again when its interval changes (merged, split) or the model is updated
  or what a listening keeps changes (`visit.sound_started_at`, `sound_ended_at`, `sound_model`: the model's version
  and the listening's, `LISTENING_VERSION`). It also waits for the visit's birds to be identified, since their
  candidates are part of what is kept. The latest visits come first, then the older ones,
  those of before the model was installed included. A run stops starting new visits after 50 seconds. A video without
  sound, or that Frigate no longer has, counts as listened to, with nothing heard.
- **How**: `ffmpeg` brings the sound to 32 kHz mono, the model's rate; it is cut into windows of 3 seconds, one every
  1.5 seconds (the length BirdNET's own scripts use, and the overlap its authors suggest), scored 16 at a time. Each of
  the model's outputs is a species of the reference or nothing (`server/database/classes/sound.json`, made by
  `node scripts/sound/match.mjs <labels.csv>` from the model's label file: by scientific name, then by English name
  for the few the two lists file under other genera; 1,769 of the 1,788 species). The scores are independent per
  species, several birds can be heard at once, and are not probabilities.
- **What is kept** (`visit_sound`): per window, the species scoring 0.1 or more, with the window's times in seconds of
  the video. The full model scores at most 0.04 on silence: faint songs are kept, and noise is not. For each species
  the image saw among the visit's birds (their candidates), its best window is kept too, however low: what the sound
  said of it, even a faint call, can be weighed and weighed again.
- **What is shown**: under the spectrogram, one line per species heard among those the site's identification may
  suggest (the sound says nothing of a species the image cannot name), best first, with the moments it was heard along
  the same time; a press goes there. A species counts as heard from 0.25, the threshold BirdNET's authors suggest to
  start with, until one measured on each installation replaces it.
- **On trial** (`shared/utils/local-prior.ts`, `server/utils/sound-trial.ts`): the species heard do not change the
  identification yet. For each bird the image hesitated on (as the site's history judges it: best candidate between
  the "Unknown species" and "to review" thresholds, others with it), each candidate's probability, already weighed by
  the history, is multiplied by `(1 / (1 - s)) ^ w`, `s` its best score of the visit. A species not heard keeps its
  own (`s = 0`): silence never counts against a species, a bird can stay quiet; and the sound only reorders the image's
  own candidates, a species only heard never replaces the bird filmed. The weight `w`, between 0 (the sound does not
  count) and 1, is learned with a trust of its own from the birds set by hand whose candidates were heard, as the
  history's trust (Bayes, none favored to begin with): one half, provisional, until such birds exist. The sound panel
  of a visit with hesitant birds says, with a flask, what the sound would suggest instead (or that it suggests the
  same), the weight, and among the birds reviewed by hand whose species was heard, how many the identification had
  right without the sound and with it, each judged with only what was known before its visit: what is needed to decide
  whether to use it. Not shown through a shared link. The sound is weighed over the whole visit, not the moments the
  bird was there: a song of another bird of the visit can raise a candidate, which the learned weight accounts for.

**Optimized images**: Nuxt Image (`oizo` provider, `app/providers/oizo.ts`) requests
`/api/detections/:id/snapshot.jpg?w=640&f=webp`, and the endpoint resizes with IPX/sharp (`server/utils/image.ts`) from
the copied original, which stays intact. Served widths: 160, 320, 640, 960, 1280; immutable browser cache. No public
`/_ipx`: images stay behind the session. An image not copied yet is relayed as is from Frigate.

**Shared links** (`server/utils/share.ts`, `share` table): a random token opens a visit or a site at `/s/:token`, read
only and without an account, never with the coordinates. A **visit** is shared in one press, without options
(`useShareLink`, `POST /api/visits/:id/share`): the first press makes its link, the next ones give the same, whoever
shares it. It shows the time, does not expire, and works for a visit without a species too. On a phone or a tablet the
system's share sheet opens; with a mouse, or when the sheet is missing or refused, the link is copied: there the button
(`VisitShareButton`) reads "Copy the link", then "Link copied". Safari only lets
a page copy during the press, so the clipboard is given the link before the server has answered; if the browser still
refuses, a message offers to copy it with one more press. A **site** (administrators) keeps its
options: a place, the times, the camera's live image, an end. Settings › Shared links lists the links the account may
revoke: all of them for an administrator, those of the visits for an ornithologist, its own for an observer.

A shared visit lists its birds (`VisitTimeline`) with or without a video. On a phone, a shared site shows its six most
seen species, the others behind "See all", so that the latest visits stay close. Read outside the application, these
pages carry the credits that their data's licenses ask for (`SourceCredit`): Open-Meteo next to the weather, the IOC
World Bird List in the footer.

**Link previews**: a shared link's pages are rendered on the server with the tags that messaging apps and social
networks read (Open Graph, X cards; `app/composables/useSharePreview.ts`, texts in `shared/utils/share.ts`). A visit:
its species as the title, then its day and where the sun was (not an hour: the server would write it in its own time
zone, not the site's; neither without times), the site and the link's place, how long it lasted and the weather. A
site: its type (unless its name says it) and place, its visits and species since its first visit, the three species
seen most, its live image. The image is the visit's own (its cover), or the best image of the most seen species of the
site, framed by `/api/public/:token/detections/:id/preview.jpg`: 1200×630 (the 1.91:1 that platforms show large,
announced in the page), cut around the bird so that their own crop does not lose it, JPEG at quality 85. It is made
from the recording's frame that matches the snapshot, found as for the crop (often several times the snapshot's
pixels: a 640×360 snapshot would only be enlarged), then kept in the cache; while Frigate cannot give it (unreachable,
no recording any more), from the snapshot, made again on each request. Platforms do not wait long for an image: the
endpoint waits 4 s for Frigate, then answers with the snapshot, and keeps the recording's when it comes. It is made
ahead when the link is created. Without an image, the application's icon. `robots.txt` lets crawlers into `/s/` and
`/api/public/` only (some preview platforms honor it); the pages still ask not to be indexed.

## Tests

Two sets: `test/unit/` for server and shared logic, on a temporary SQLite database created from `schema.ts`, with
Frigate, GBIF, Open-Meteo and the model simulated; `test/nuxt/` for components, in the application's environment.

## Pages and their shell

The application's pages are rendered in the browser (`routeRules` in `nuxt.config.ts`): the server sends the same page
for all of them, a shell with the application's scripts, and the data follows from the API. Only shared links (`/s/…`)
are rendered on the server, for the previews of messaging apps, which read the page without running it.

The service worker (see "Moving to a new version") keeps that shell and the version's scripts and styles on the device
(Workbox's precache): opening the application, or any of its pages, takes them from there at once. The shell changes
with the build, so it is listed with the files, and comes again with each version. The largest libraries, which few
pages use (MapLibre for the sites' map, hls.js for videos outside Safari), are left out of the list (their files are
named `on-demand-…`, `vite` in `nuxt.config.ts`): they are kept once a page has fetched them, as are the interface's
texts in the languages read. The icons are part of the scripts (`icon` in `nuxt.config.ts`; an icon whose name is put
together by the code is listed there), and the font is in the list: neither arrives after the page. The worker keeps no
data: the page always asks the server for it, and shows what it last knew meanwhile (below). The server sends the files compressed (`compressPublicAssets`), and once fetched,
the browser keeps them under their name: a new version only brings the files that changed. The account the device was signed in
with is kept too (`localStorage`, without its token, the `httpOnly` cookie stays the proof), so that the pages open
without waiting for the server, which confirms the session behind them; signed out meanwhile, the page asks for the
sign-in again (`app/plugins/auth.ts`).

**Windows and sheets** (`ResponsiveModal`): a window in the middle of a computer's screen is, below 768 px, a sheet that
slides up from the bottom (Nuxt UI's `Drawer`) and is dragged down to close; from inside a list, only once the list is
back at its top. Confirmations (`ConfirmModal`) put two large buttons at the bottom of the screen. What is dragged inside a
sheet (the map, the corners of the seed zone) carries `data-vaul-no-drag`, or the sheet would follow the finger. iOS slides its keyboard over the
page without resizing it, which would hide the bottom of a sheet: `keyboard-inset.client.ts` keeps the height it covers
in `--keyboard-inset`, and the sheet stands above it. On a phone the species' search does not take the focus by itself,
so that the list shows whole before the keyboard is asked for.

An address that leads nowhere, or a page that fails, shows `app/error.vue`, in the reader's language, with the way back to
Today.

**Menus** stay menus on a phone, as on iOS: below 768 px their rows are 44 px high and they grow out of their button
(`app.config.ts`, `dropdownMenu`). The buttons at the top of a page look the same as on a computer but answer over 44 px,
through an invisible margin (`touch-targets`, in `main.css`), as do the small buttons of the player, of the birds' lines
and of the sites. The review's buttons are 44 px high, without the keyboard's hints.

Nothing jumps while data arrives:

- a main tab opens on the last answer this device got, which the server's new one replaces (`useKeptFetch`, Nuxt's `useFetch` with an addon). It is kept in
  `localStorage` (the list of visits as it opens, today, the species, the season's statistics, the sites and cameras, the
  weather for an hour), for the account, language, site and build it was given to: a new version never reads
  what an older one kept, and signing out, or a session found to have ended, erases all of it. What is said of the
  present moment (a bird there right now, a camera that sees nothing) waits for the server;
- a visit or a species opens on what the list it comes from already says (time, names, picture), and the rest follows.
  Opened again before the application closes, it is found whole (kept in memory only);
- without any answer yet, a skeleton of the same shapes and sizes stands in for the content (`LoadingSkeleton`), never
  the message of an empty list. It takes its room at once but only shows after 150 ms (`--animate-skeleton`), so that a
  quick answer does not make it blink. What comes later than the rest (a visit's sound, a species' badges and latest
  visits) has its room kept too;
- the four main tabs (Today, Visits, Species, Statistics) are kept aside when another is shown (`keepalive`), and found
  again as they were left, scroll and filters included. Kept aside, they ask nothing and stop their live view and
  videos; shown again, they fetch their data behind what they show (`useActive`, `useRefresh`, `useEvents`).

On a phone (below 768 px), the page itself scrolls, between a title bar and a tab bar that stay in view (`app.config.ts`,
`dashboardGroup`): touching the status bar of an iPhone then goes back to the top, and Safari folds its own bar away.
iOS does neither for a box that scrolls inside the page. The window being one for every page, `page-scroll.client.ts`
keeps where each list was left. On wider screens, each panel scrolls on its own.

The tab bar floats over the page (`AppTabBar`): translucent, with what passes behind it blurred, and a fade under it. It
stands `--tab-bar-gap` above the bottom of the screen (`main.css`), where toasts start from too, and keeps its own place
at the end of the page, so that the last lines are never left behind it.

## Versions

The version is in `package.json`, shown in Settings, under "About" (`runtimeConfig.public.version`). To release:
`npm version <patch|minor|major> --no-git-tag-version`, commit, then tag `vX.Y.Z`; the tag triggers the Docker image
build on GHCR.

**New version available** (`server/utils/release.ts`, `GET /api/release`, administrators only): "About" in the
settings names the version and links to its release notes, and its entry in the menu has an "Update" badge. When an administrator opens the settings, the
server asks GitHub for the latest release, at most every 6 hours (1 hour after a failure), and compares it with its own
version: nothing about the instance is sent, not even that version. Without an answer, nothing is shown. Oizo only says
so: updating is pulling the new image (see the [README](../README.md#updating)).

### Moving to a new version

An open page does not move to a new version by reloading at any moment. An installed application is rarely started
again: the phone brings back the page it kept, sometimes for days. So the service worker tells the page.

The worker (`/sw.js`, built from `service-worker/sw.js` by `@vite-pwa/nuxt`, `pwa` in `nuxt.config.ts`) carries the
list of the application's scripts, styles and font and the build's identifier, which the build writes in it: it changes with
every build. It keeps that version's scripts and styles and the application's shell (see "Pages and their shell");
media, data and shared links always come from the server. The browser fetches it again on each load, and the page
asks for it each time it is shown again (`app/plugins/update.client.ts`). A new worker fetches what changed while the
current one is in use, then waits, and the page knows a new version is there (`$pwa.needRefresh`). Once it takes
over, what the other versions kept goes.

The page then moves to it without interrupting anyone:

- on the next change of page, which becomes a full load once the new worker has taken over (the current one would give
  the shell of the version being left);
- or as soon as it is hidden, by reloading, unless a video is playing (on iPhone the native player hides the page), the
  page is in full screen, or a field is being filled.

Nuxt's own check stays as a second way: an open page asks for the build's identifier every hour, and reloads on the
next change of page.

The page's first route is never held back (the page would stay blank until the new worker takes over), and a page that
was just loaded for a new version is not loaded again for one for a minute: a worker that never takes over cannot make
the page load itself over and over.

In development (`pnpm dev`), the worker only runs with `OIZO_DEV_SERVICE_WORKER=true`: the development server gives a
new one at each start, and it goes through each of the server's hundreds of modules. Without it, a worker that an
earlier run left in the browser is removed, with what it kept, and the page loads again once
(`app/plugins/dev-service-worker.client.ts`).
