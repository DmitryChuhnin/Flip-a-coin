# Decisions

Choices with a non-obvious alternative. Each entry says what was chosen and why the alternative
does not work.

## Outcome comes from a crypto RNG, not from the physics

`planToss` picks the side with `randomInt` over `crypto.getRandomValues` (rejection sampling, no
modulo bias) before anything is simulated. Physics only draws the flight. Letting the simulated
landing decide would make the odds depend on the model: hull shape, mass distribution, solver
tolerances and launch ranges. Close to fair for a symmetric coin, measurably uneven for shapes such as imperfect dice.
`Math.random` is not used for outcomes.

## The drawn coin is turned by a symmetry of its shape

After the simulation, `remapRotation` picks a rotation R from the coin's symmetry group (rotations
that map the convex hull onto itself) that brings the chosen face to where the landed face is. The
coin is drawn at `body · R`, so the silhouette, the contact with the table and the shadow at rest
match the simulated body exactly.

R is eased in during the part of the flight where the coin center is higher than its own
radius. Applying R from the first frame would visibly flip the resting coin before it leaves the
table; easing it in while airborne reads as a slightly faster spin and cannot intersect the table.

Several symmetries bring the chosen face up, each with its picture turned differently. The one that
shows the picture closest to upright for the player wins, the smallest turn breaks a tie. The
landed yaw stays as simulated, so the picture is upright only to within half the angle between two
such symmetries. Among equal turns the axis closest to the current spin wins. A d4 has no single
upright picture and takes the smallest turn. A d10 has one symmetry for each pair of faces, so its
number lands at any angle.

## Symmetry groups are derived from the vertices

`rotationGroup` (`src/math/symmetry.ts`) finds every rotation that maps a point set onto itself: a
rotation of a finite set is fixed by where two non-collinear points go, so it tries every image
pair with matching lengths and angle and keeps the rotations that permute the set. Hand-written
lists of 60 quaternions for the d12 and d20 cannot be reviewed by reading. `defineBody` still
checks every symmetry against the final hull and the face directions, and builds the remap table
(candidates for every landed and desired outcome) once per body instead of on every toss.

## A d4 outcome is the vertex that points up

A d4 rests on a face and is read at the top vertex, so its outcome directions (`faces[i].normal`)
are unit vertex directions: the negated normal of the face it rests on. `upFace` and the remap then
work unchanged, and a d4 lying flat has tilt 0. Using face normals would read the face on the table.
Each face prints the three values of its corners, each pointing at its own corner.

## The fallback is re-anchored by a symmetry and a yaw

`anchorTrajectory` relabels the recorded body frame by a symmetry S that takes the start's up
outcome to the recorded one, then turns the whole flight about the vertical so that its first frame
is the start pose. Turning the recorded flight by the full rotation from its first frame to the
start would tip a die whose start rests on another face, and it would land tilted. With S the rest
stays on a face of the hull.

The replay is not re-simulated, so two gaps are closed by hand between the first frame and the
first landing. The start's own tilt (a die leaning on a wall rests up to 10° off flat) is eased
out, so the body lands flat. The body drifts sideways just enough to keep its roll after landing
inside the walls: the recorded fallback rolls up to 1.7 units after it lands (2026-12-24), and
turned toward a nearby wall it would pass through it. While airborne a corner can still cross a wall by up to
about 0.2 units for a moment, as the spinning body grows wider than at rest.

## Dice launch lower

Dice use one `tumble` profile with a lower lift than a normal coin toss and a spin about a random
axis. At the coin's lift a d12 or d20 rises above `FLIGHT_CEILING`, the height the wide camera view
is fitted to. The in-frame test projects the hull at every shown pose for each body.

Dice see the same walls as the coin. They used to see them 0.15 units closer (`wallInset`) for a
camera that kept the walls in view only at table level; the camera views now frame the walls at
every height, and without the inset fewer die tosses are rejected.

## A die roll is capped at 3.5 s and not damped after landing

A die toss not settled within 3.5 s simulated (`settleWithinS`) is rejected like any unsettled
toss. Dice used to get extra damping from the first table impact, because at the earlier, lower
gravity a die balanced on an edge crept for seconds and a d12 rolled up to 5 s. At the present
gravity it changes nothing measurable: over 600 tosses of each die the longest roll was 1.6 to 3.1 s
without it and 1.5 to 3.0 s with it, and every toss settled (2026-12-24).
In another 430 d12 tosses one hit the cap. It was removed, as it
slowed a rolling die in a way no table does.

## Die numbers are a canvas atlas on a mesh equal to the hull

The die mesh is built from the same chamfered hull that Rapier collides with, so the rest pose and
the contact with the table match the simulation. Numbers are drawn into one canvas texture with a cell per face, sized
to keep about 220 texels per world unit, which stays sharp in the close-up on a phone. Glyph
geometry or per-face textures would add a font file or dozens of textures to the bundle.

Each label carries `maxWidth`, the widest text that stays on the cut face over the label's height
and underline. The canvas squeezes wider text to it, so a font with wider digits than expected
narrows the number instead of printing it onto the untextured bevel.

## The camera holds a close-up at rest and a per-toss view in flight

The field of view is the same in every view, the tilt is not (`TILT_DEG`): low in flight, where the
height of the toss has to show, steep at rest, where the top face has to be read. At 30° in both,
the face of a resting body was foreshortened to half its height. The camera never rolls.

At rest it frames the body from a fixed distance per unit of its reach (`closeUpParams`), below the
screen center, which leaves the space above to the rolled number. On a toss it moves to the view
that fits the whole planned flight (`flightCorners`, `fitView`), holds it, and moves back to the
close-up on landing (`LAUNCH_SHOT_S`, `SETTLE_SHOT_S`). The flight view and the wide view keep a wider margin at
the bottom, where the dice tray covers the scene. A tap during either move is ignored.

One fixed view cannot do both: the view that keeps any toss from anywhere on the table in frame
shows the coin at about a fifth of a portrait screen, and the close-up loses most flights at the
top edge. A camera that follows the body hides the rise it is meant to show. Under
`prefers-reduced-motion` the camera stays in the fixed wide view (`computeCameraParams`), at a tilt
between the two. The in-frame test checks every shown pose with the camera as it is at that moment.

## The studio has a sun shadow and a contact spot

The sun casts a shadow map over the play zone only (`SHADOW_EXTENT`). The shadow slides away from
the body as it rises and shows the shape and the turn of the body. The soft radial spot under the
body (`contactShadow.ts`) stays: at rest the sun's shadow falls to one side, and without the spot
the body looks as if it hovers. The scene used to have the spot alone, to save the shadow pass;
with the pass a flight ran at 60 fps with no slow frame on a desktop GPU with the CPU slowed 4 and 6
times (`?perf`, 2026-12-24). Phones were not measured.

The renderer tone maps (`NeutralToneMapping`), so highlights on the coin roll off instead of
clipping. The floor is left out (`toneMapped: false`): its color on screen is also the page
background, the theme color and the manifest color, and has to stay the same number.

The environment map reflects only on the item's standard materials. Set as `scene.environment`,
three.js r186 also applies it to the Lambert floor and washes it out. The room in it has dark walls
between the light panels: gold that reflects only white looks like paint. The flat coin faces carry
slightly domed normals for the same reason, as a flat mirror shows a single spot of the room.
The map is rendered on the GPU, so it is rendered again when the browser restores a lost WebGL
context: without it the coin comes back almost black.

## Settings are read field by field from localStorage

The chosen tab, die, sound switch and whether the first toss has happened are stored under
`flip-a-coin:settings`. `readSettings` checks each field on its own and gives the default for a
missing or unknown value, so a stored setting from an older version keeps the fields that are
still valid. Storage that throws or holds broken JSON gives all defaults, and a failed write is
ignored: the game then forgets the choice on reload but works.

The temporary `?item=` URL parameter that selected a die before the in-game tabs existed was
removed with them; old links open the coin or the last saved item.

## A new item replaces the old one halfway through the swap

The old model shrinks for the first half of `SWAP_S`, the new one grows for the second, and the
camera moves to the new close-up over the whole swap. The fallback flights for the new body are
recorded when the swap ends, not when it starts: recording runs the physics for whole flights and
would drop frames of the swap. A toss is ignored until then; an item picked during a swap is queued,
and only the last one picked is shown.

## Double-tap zoom and text selection are off, pinch zoom is not

`html` and `body` set `touch-action: manipulation`, which turns off double-tap zoom and keeps
pinch zoom. `#scene` keeps `touch-action: none`: the toss gestures need it, and it blocks zoom on
the scene too. The viewport has no `user-scalable=no` or `maximum-scale`: iOS Safari ignores
both, and on Android they take pinch zoom away from players who need it.

`body` turns off text selection (`user-select` with the `-webkit-` prefix for Safari) and the iOS
long-press menu on text and images (`-webkit-touch-callout: none`). `input`, `textarea` and
`[contenteditable]` stay selectable: Safari inherits `-webkit-user-select: none`, and a field
that cannot be selected takes no typing. The game shows no text meant to be copied.

## The game font is bundled with the build

Baloo 2 at weights 700 and 800, Latin subset only, comes from `@fontsource/baloo-2` and is
served with the game. A font from a font CDN adds a third-party request on every visit and is
missing offline. Baloo 2 has no Cyrillic, so the stack continues with the Cyrillic subset of
Nunito 700 (`@fontsource/nunito`), a rounded face of similar weight. The browser takes from it
only the glyphs Baloo 2 lacks. The service worker precaches it for every player, about 17 kB.

## The language follows the browser's first preferred language

Russian when `navigator.languages[0]` is `ru` or `ru-*`, English for everything else
(`src/strings.ts`). A Russian further down the list does not count: the first entry is what the
reader picked for the browser itself. There is no language switch; the sound switch is the only
setting. A Russian page points its manifest link at `manifest.ru.webmanifest` and sets the iOS
home screen title, so the installed app is named in Russian too; both manifests share one `id`. Unit tests pin the language to English (`src/testing/englishBrowser.ts`) because Node
reports the machine's locale.

## The game works offline through its own service worker

The build emits `sw.js` (`serviceWorker` plugin in `vite.config.ts`, source in
`src/pwa/serviceWorker.ts`) that lists every built and public file. Install precaches all of
them, then files in scope are answered from the cache first and a page load from the network
first, with the cached page as the fallback. A page whose worker failed to register still runs
online.

- The page comes from the network so that a deploy shows at the next launch. Answered from the
  cache, it showed only at the launch after that: the new worker installs in the background
  while the old one serves the old page. Offline, on an error status or a redirect, or when the
  network is silent for `PAGE_TIMEOUT_MS`, the cached page answers.
- The page request asks the server every time: the second argument to `fetch` sets
  `cache: 'no-cache'`, whatever cache mode the launch came with. In the launch's own mode Chromium
  counts a page served with `Last-Modified` as fresh by heuristic unless the response has
  `Pragma: no-cache`, an `Expires` that is a date or `0`, or `Cache-Control` with `max-age`,
  `no-cache`, `no-store` or `must-revalidate`; `Cache-Control: public` alone does not rule that
  out, nor does an `Expires` it cannot parse. Chromium sets the lifetime once per response,
  to a tenth of the gap between its `Date` and `Last-Modified`. Both rules are from its `main`
  source as of 2026-10-16; older Chromium versions were not checked. Its `main` lets
  `Cache-Control: immutable` cancel `Pragma: no-cache` only under the `kCacheControlImmutable`
  feature, which is disabled by default. Firefox rules the heuristic
  out with `max-age`, any `Expires`, `no-cache`, `Pragma: no-cache` or `no-store`, not with
  `must-revalidate`, and caps it at a week (its `main` source, 2026-10-17). From Firefox 145 on,
  `Pragma: no-cache` counts next to `Cache-Control` unless that has `immutable`; in 144, 140 and
  ESR 140 it does not count when the response has any `Cache-Control`. Both come from
  `NoCache_locked` at the release tags, read 2026-10-17: the change landed in 145 under bug
  1937766, whose milestone 140 marks only a test. Older versions were not checked. Within the
  heuristic lifetime the
  HTTP cache answers without a request, and a deploy shows only at the launch after next, as from
  the worker's cache. With `no-cache` an unchanged page costs one request answered with 304. The
  second argument also makes the server see `Sec-Fetch-Mode: same-origin` and the worker's URL as
  `Referer`. The request itself, not its URL, goes to `fetch`: it keeps the redirect mode
  `manual`, and the redirect fallback depends on it.
- The page from the network is not cached. Under the old worker it belongs to the new build, and
  the old worker fetches the new build's files from the network because its cache lacks them;
  the cache stays one consistent build for offline launches.
- Network first costs two things the cached page did not. On a slow network a launch waits for
  the page up to `PAGE_TIMEOUT_MS`. On the first launch after a deploy the files new in that
  build come only from the network: if one fails to download, that launch shows an empty page or
  the engine error, and Reload goes to the network again, although the old build is complete in
  the cache. The cached page avoided both and showed a deploy only at the launch after next.
- A new worker does not call `skipWaiting`: it takes over once every tab of the old version is
  closed. An open old page still loads the physics chunk and the wasm lazily: with an early
  switch, those the new build changed are not in the new cache, and the server keeps the previous
  build's files only for a while (README, "Deploy").
- The install fails, and the old version stays, when the page at the scope URL is redirected or
  does not load this build's entry script. Chrome refuses a redirected response for a page load,
  and a stale page from a cache in front of the server belongs to another build than the files
  the install caches: an offline launch would load an entry script the cache lacks. The server
  must answer `/flip-a-coin/` with the page itself, not a redirect.
- Content-hashed files are copied from the previous cache, so an update downloads only what
  changed. The page, the manifest and the icons keep their names across builds and are always
  downloaded again, bypassing the HTTP cache; a copied page would point at the old build.
- The cache name hashes the worker's code with its file lists, the page and the public files.
  Activation deletes the game's older caches and no others. Dotfiles in `public/` are not
  precached: a server that refuses them would fail every install.
- `vite-plugin-pwa` (Workbox) would cover the same with a large dependency tree tied to Vite
  versions; precache, cleanup and the page fallback are about 75 lines here.

## The manifest id is a path from the origin

Both manifests set `id` to `/flip-a-coin/`, while `start_url` and `scope` are `./`. The browser
resolves `id` against the origin of `start_url`, not against the manifest's URL, so `./` would
give `https://microverse.space/`, the origin root shared with the other apps on the site. Apps
with one id are one app to the browser: installing one replaces the other's name, icon and start
URL. The id follows `base` in `vite.config.ts`.

## The maskable icon is a file of its own

`icon-192.png` and `icon-512.png` are `public/icons/icon.svg` rendered without its background
square; `icon-maskable-512.png` and `apple-touch-icon.png` keep it. Desktop browsers show the
plain icon unmasked, and with the background it is a lilac square. Android crops the maskable
icon to its own shape, so the square has to be filled, with the coin inside the safe zone, a
circle of 80% of the side. iOS fills a transparent touch icon with black.

## The `?perf` panel ships in the production build

`?perf` on the page URL adds a panel with the frame rate and the toss planning time
(`src/perf/`). The 60 fps target is checked on a phone against the deployed game, where DevTools
need a cable and a desktop browser; behind `import.meta.env.DEV` the panel would not exist there.
Without the parameter it costs about 1 kB gzipped (measured 2026-10-16) and runs nothing.

- The panel counts the intervals between its own animation frames, which is what the player
  sees, not the time a render call takes.
- Every visibility change clears the last frame, so neither the pause nor a frame the browser
  scheduled before the tab hid counts as one long frame.
- The flight numbers run from the first frame stamped after the tap handler to the next state.
  The frames before it wait for the plan, which the handler runs; the panel shows them on their
  own as `tap frame`. The end of the handler, not the next frame, closes the tap: Chromium
  stamps a frame with its vsync time even when it runs after the handler, and skips the vsync
  the handler overran, so the first frames after a tap look on time and the delay shows later.
  The tap frame thus counts whole vsync periods: a handler that ends between a vsync and that
  frame's callback adds a period, also when no frame was dropped. Closing the tap on the
  callback's time instead would hide a plan that delays a frame by less than a period.
- `prepare` shows only the first call per body: the engine records a body's fallbacks once, and
  a later call for an item switched back to returns at once.

## three.js is a chunk of its own

three.js is about 550 kB minified, one module the first frame needs, so splitting it further
gains nothing and the chunk size warning limit is 600 kB. It lives in its own chunk, which keeps
its name across releases that change only the game code and is then copied by the service
worker instead of downloaded.

## Sounds are synthesized, not recorded

The coin's ring and clink are a few decaying sine partials, a die's knock is a short band-passed
noise burst over a low thump (`src/audio/sound.ts`). Each table hit recorded in the toss plays at a
volume set by its approach speed, with the pitch varied by a few percent so a bounce series does
not repeat one sample. Recorded samples would need a file per sound and size, a licence kept next to
each, and a download before the first toss.

Browsers start audio only inside a user gesture, so the first tap both unlocks audio and tosses.
The unlock listeners (`src/audio/gestures.ts`) run in the capture phase, before the tap reaches the
game, on the press and on the release: Chromium on a touch screen grants the activation only on
`pointerup`, Safari on `touchend` and `click`. The launch sound of a toss that started while audio
was still locked waits for the context to run and is dropped at the toss's first table hit, at its
rest or at the next launch, so it never plays over a later toss. A context the browser closed is
replaced on the next gesture.

The rest sound plays and the result shows when the body stops moving visibly (`stillSinceS` in
`src/physics/frames.ts`), not at the end of the recording: the engine keeps recording while it
confirms rest, 0.3 to 0.6 s in practice. That tail holds the last creep of the body, so it still
plays in the `result` state; cutting it would make the body jump to its final pose.

A browser without Web Audio, or one that refuses to start it, leaves the game silent with no error
(`data-audio` on `<body>` is `unavailable` or `locked`). On iOS the ring/silent switch mutes Web
Audio; the game keeps it that way, as sounds of a game, not media. Vibration is one short pulse on
the first hit of a toss; Safari on iOS has no `navigator.vibrate`. The sound switch turns off both,
and mutes sounds already playing.

## Prerecorded animations are not used

A fixed set of baked flights repeats visibly after a few tosses, and every flight would have to
start from one fixed rest pose. Each toss is simulated from where the coin lies.

## A coin resting on its edge is rejected and re-simulated

A coin has two outcomes, so a rest pose tilted more than 10° (leaning on its edge or against a
wall) is not a result. The same limit applies to a die on an edge or against a wall. `planToss`
rejects it, as well as a flight that has not settled after 6 s simulated (3.5 s for dice), and simulates again with
a new launch. After three rejections it plays a fallback trajectory, moved to where the body lies
and remapped to the chosen outcome. Under `prefers-reduced-motion` the fallback is a separate,
lower recording (`reducedFallback`), so a rejected toss does not rise higher than the reduced
profile allows.

Both fallbacks are recorded once per body (`engine.ts`), right after the physics engine loads for
the body on screen or when a new item is put on the table. Recording all seven bodies up front would cost every page load for
bodies that are never tossed.

A flight is also rejected when the remap needs a turn but the coin spends less than 0.2 s above its
own radius: the turn would have no airborne stretch to hide in.

## Physics world scale

The coin is about 1.2 units across, so a unit is about 2 cm and real gravity would be about 490
units/s². A toss 3 units high would then last 0.2 s, too short to follow, and a flight of real
length would leave the frame. `GRAVITY` in `src/physics/frames.ts` keeps an apex of about 3 units
and gives a coin flight of about 0.7 s. The earlier value of 20 gave over a second, and the coin
seemed to float.

## The body spins up while it rises

A toss starts from the resting pose. At full spin from the first step the far edge strikes the
table and throws the body up, so the height of a toss depended on its spin. `SpinUp`
(`src/physics/simulate.ts`) turns the body itself until it has risen to `releaseHeight`, with the
spin growing with the height, and then hands it to the solver at the full spin. An edge or spinner
toss is tipped onto the coin's edge during the same rise.

## A hard landing does not sink into the table

The solver lets a fast edge into the table for a step before it pushes it out: with one step per
recorded frame a coin sank up to 0.20 units, with two up to 0.12 (200 tosses, 2026-12-24). The
recorded height is raised by whatever the lowest hull point is still below the table. The correction is in the record
only; the simulated body is not moved.

## Rapier wasm is a separate file in production

`@dimforge/rapier3d-compat` ships its wasm inlined as base64, which runs unchanged in Node for unit
tests but gzips poorly. A build-only plugin in `vite.config.ts` moves the blob into a `.wasm` asset
that the same `init()` fetches. The build fails if a Rapier update moves the entry file or changes the inlined call.
The physics chunk is loaded with a dynamic import, so the scene renders before it arrives.

## A model takes its size and launch from the procedural item

`modelBody` (`src/models/`) checks a model against the procedural item of the same name, which
it would replace. Models come in any size, glTF counts in meters and the game does not (see
"Physics world scale"), and the launch profiles, close-up camera and walls are tuned to the
procedural sizes, so the model is scaled to the procedural reach. Density, launch profiles and the
touchdown height on an edge come from the procedural item; the height lying on a face comes from
the model's hull. The model starts with the same outcome up, without the turn about the vertical
that a procedural die gets for reading its number: where a model prints it is not known.

A model without a `faces` property is rejected rather than given faces from its geometry with
values in order: those values would announce a number other than the one printed on the model.
The model's symmetries are the rotations that map the corners of its hull onto each other to 1e-3 of
the reach; each must also map the normals onto each other to 1e-3. Each is averaged with the
products that should equal it until they form an exact group, and the corners and normals are
averaged over the group, so `defineBody` gets an exactly symmetric body and keeps its own
tolerances. Without this the normal check, 1e-6, bound first: a rotation found on the corners
carried their error, corners off by 1e-6 of the reach failed, and so did a d20 made from Blender's
Ico Sphere, whose vertex table is rounded to three decimals of 200, up to 1.4e-5 of the radius.
`rotationGroup` still builds each rotation from two pairs of corners, so it carries the error of
four: corners moved by 1e-4 of the reach in random directions pass on every procedural item, also
with normals computed from the moved mesh, at 3e-4 some meshes of every item fail, and at 1e-3 all
do (measured 2026-10-17), so corners pass up to about 2e-4. Fitting each rotation to all its corners
would move that limit toward 1e-3; the measured one already passes the rounding of mesh tools. An
origin off the hull's center of mass fails the same way: moved by 2e-4 of the reach in seven
directions every item aligns, from 5e-4 none does (2026-10-17). The two errors add up. Of 300 meshes
of each item with the corners 1e-4 off and the origin moved off the mesh's own center of mass in a
random direction, 2 (d8) to 60 (coin) are rejected at 1.9e-4, 0 to 8 (coin) at 1.5e-4, and one coin
at 1e-4. Corner errors move the center of mass too: with the corners 1e-4 off, by up to 1.72 times
their size on the coin, 1.23 on d4 and 0.53 on d20 in 2,000 meshes each, and by 2.01 on one coin in
20,000, which gets the origin message with its origin left at the symmetric center. With the corners
2e-4 off, 23 of 300 coins do (2026-10-17). Averaging moves the hull's center of mass onto the origin
unless all the symmetries keep one direction, so the origin is checked on the hull as given, to 2e-4
of the reach. Checked on the aligned hull, every item passed with its origin 2.5e-4 off, and only an
offset the symmetries keep was caught, as a coin's along one of its flip axes, which from 1e-3 of
the reach keeps that flip and the offset (2026-10-17). Points closer together than 1e-5
of the reach are merged first: split vertices a little apart would be corners closer together than
2e-3 of the reach, which are rejected, as rotations found to 1e-3 could take one for the other.
Corners are the hull points where three sides meet, hull triangles turned less than 1e-3 rad from
each other making one side, so an engraved number does not break the symmetry. Their number is
capped at 256: finding and checking the rotations costs the square of the corner count per rotation,
and a round coin of 256 corners and 256 rotations takes 0.35 s in Node (2026-10-17). Grouping the
triangles into sides costs the triangle count times the side count, 37 s for a smooth mesh of 60,000
points, so it stops at 508 sides, the most that 256 corners allow.

Averaging keeps a side flat only where a symmetry turns it in place, and none turns a side of the
d10, so the rest check counts the hull points within 1e-3 of the reach of the lowest one as the
side. With its starting outcome up the model must rest on such a side with its center of mass above
it, and a tilt of less than 5° about an edge of the side must not bring the center of mass over that
edge. Face directions that point at corners pass the symmetry checks: an octahedron with a cube's
six directions, and a d4 whose normals point at its truncated tips, as when a script skips or
repeats the Z-up turn. So do a coin sheared until its center of mass is beyond its base and a
pyramid on a tip lower than 1e-3 of the reach. No toss rests with any of them up, and a test shows
that recording the fallback toss fails for the first three. The 5° comes from recording the fallback
tosses (2026-12-24): the procedural items have 19° (d20) to 83° (coin), a d4 standing on a truncated
tip 1°; octahedra with cut tips fail at least one of the two tosses up to 13° and pass from 15°; dice
whose flat sides are shrunk as by bevels fail at least one from 19° (d6), 16° (d12) or 12° (d8, d20)
down, with a few passes below, the lowest a d20 at 7.8°. No body at 5.9° or below recorded either
toss. So the check rejects tips, and a model between 5° and about 20° can pass it and still
fail to record a fallback toss, which the game has to handle when it loads models.

Normals are read in the glTF scene's frame, not converted from Blender's: their frame depends on
the script that wrote the property, which the file's `asset.generator` does not name, and on a d6
or d8 normals turned by the Z-up swap of Blender's exporter pass every check while naming
the wrong sides. A file that does not parse rejects with an `Error` that has the loader's error
as its cause, since the loader throws RangeErrors of its own on a truncated file.

Nothing imports the loader yet. The service worker precaches every file of the build, lazily
loaded chunks too, so a loader chunk without model files would only add a download for every
player. Once it is imported, the `three` chunk group in `vite.config.ts` has to leave out
`three/examples/`, which it matches now, or GLTFLoader lands in the chunk the first frame needs.
