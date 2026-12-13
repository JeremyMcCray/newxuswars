# Nexus Clash

A 1v1 online lane war that runs entirely in the browser, in the spirit of
tug-of-war custom maps such as Nexus Wars: you never control a unit. You spend
minerals on buildings, every building sends out a free wave of its unit on a
timer, and the waves march down one of two lanes and fight on their own. Break
the other Nexus to win.

It is a static site (plain HTML, CSS and JavaScript, no build step), so it can
be hosted on GitHub Pages as is.

## Put it on GitHub Pages

1. Create a repository on GitHub and push the contents of this folder to it
   (`index.html` must be at the top level of the repository).
2. In the repository, open **Settings > Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**, pick your
   branch (usually `main`) and the `/ (root)` folder, then save.
4. After a minute or so the game is live at
   `https://<your-user>.github.io/<your-repo>/`.

The empty `.nojekyll` file tells GitHub Pages to serve the files untouched.

## Play

- **Host a match** opens a room and shows a five-character code and an invite
  link. Send either one to your opponent. The match starts when they join.
- **Join** takes the code. Opening an invite link joins automatically.
- **Practice against the computer** needs no connection (Easy, Normal, Hard).
- **How to play** in the menu explains the rules and the controls.

To try it on your own computer, double-click `index.html`, or serve the folder
(`python -m http.server`) and open `http://localhost:8000`.

## How the game works

| | |
|---|---|
| Income | Paid every 10 s. Starts at 20. Each production building adds about 1 per 25 minerals of its cost. |
| Reactors | Income only, no units. Up to four, each upgradable three times (16, 32, 64, 128 income). |
| Lanes | Two, with a water channel between them in the field and a spine wall at each base's gates. The build grid is two blocks of 5 x 4 plots: the upper block feeds the top lane, the lower block the bottom lane. Units and pad turrets only fight what is in their own lane; inside a base the lanes meet. Lane length is `WORLD_W` in `js/data.js`: the bases keep their size, so a wider world only adds open ground. |
| Waves | Buildings of one type fire together: 20 s units on every 20 s mark, 30 on 30, 40 on 40. Units leave from their own building, so placement decides who arrives first. |
| Supply | 70. Once you are capped, money goes into research, reactors, turrets and swapping buildings (selling returns 40%). |
| Units | Twelve, in three tech tiers. Light or armored, ground or air, each with clear counters. Hover a card in the game for the numbers. |
| Unit upgrades | Every unit type has two upgrade paths of two steps each (24 paths, 48 steps). Choosing a path locks the other one for that unit type. A step is bought once, costs 125/250, 150/300 or 200/400 by the unit's tech tier, and applies to every unit of that type, living ones included. Click a production building to buy. Set `D.UPGRADE.exclusive` to `false` in `js/data.js` to allow both paths. |
| Turrets | Two pads in front of each base, one at the mouth of each lane. Ahead of them each base starts with one forward turret on the end of its spine wall: it covers both lanes, and once destroyed it cannot be rebuilt. |
| Research | Weapons (+10% damage per level) and Plating (-8% damage taken per level), five levels each. |
| Orbital strike | Two per match. 600 damage to enemy units in a wide circle after a 2.5 s warning. |
| Overtime | From 12:00, units deal growing bonus damage to turrets and the Nexus so matches cannot stall. |

All numbers live in `js/data.js`. Change them there and both players get the
new rules (bump `D.VERSION` so mismatched copies refuse to pair).

## Graphics

The battlefield is a small 3D diorama rendered with [three.js](https://threejs.org).
The two lanes cross a land bridge between two walled bases, parted by a water
channel, with a lagoon behind it, open water in front, forest on the headlands and a ringed planet over the
mountains. Units and buildings are low-poly with glowing team-color parts, and
the scene has soft shadows, bloom, a miniature-style focus falloff, smoke,
scorch marks and debris. Every model is built in code in `js/models.js`, and the
terrain, ground texture, water and sky are generated in `js/render3d.js` (there
are no image or model files), so recolouring or reshaping anything is a matter
of editing a few lines.

- The light follows the match clock: afternoon at the start, golden hour around
  4:30, sunset around 8:30, and night by 12:00, when overtime begins and the
  light turns red. Add `?tod=9` (minutes) to the address to pin a time of day.
- The battlefield fills the window and the HUD floats over it. The top bar shows
  both Nexus health bars, the clock and a marker for where the armies are
  meeting. Each unit card shows how many of that building you own and a
  countdown to its next wave.
- Scroll to zoom in on the fight, drag or use the arrow keys to pan, Space resets.
- Quality steps down by itself (resolution, then shadows and focus blur, then
  bloom) if the frame rate is low. Add `?q=mid` or `?q=low` to the address to
  force it.
- Browsers without WebGL 2 get the original flat renderer automatically.
  Add `?r=2d` to force it.

## How online play works

GitHub Pages only serves files, so the two browsers talk to each other
directly over a WebRTC data channel, set up with [PeerJS](https://peerjs.com).

- The free public PeerJS server is used only to introduce the two browsers.
  After that the game traffic is peer to peer.
- The simulation is deterministic lockstep. Only build commands are sent; each
  browser simulates the same 20 ticks per second. Commands run 0.3 s after you
  click, which hides normal internet latency.
- Once a second the two sides compare a checksum of the whole game state. If
  they ever differ, the host re-sends its state and play continues.
- A few strict networks (some offices, schools and mobile carriers) block
  peer-to-peer traffic. If two players cannot connect, one of them switching
  networks usually fixes it.
- The public PeerJS server is a free community service. To run your own, start
  a [PeerServer](https://github.com/peers/peerjs-server) and set
  `NET.PEER_OPTIONS` at the top of `js/net.js`.

Add `?net=local` to the address to connect two tabs of the same browser
without any server (useful for testing changes).

## Files

```
index.html        page, menus and HUD markup
css/style.css     interface styles
js/data.js        every number: units, costs, timings, map
js/sim.js         deterministic simulation (the rules)
js/ai.js          computer opponent
js/net.js         sessions, lockstep netcode, PeerJS transport
js/models.js      3D models for every unit and structure, built from code
js/render3d.js    3D renderer: terrain, sky, time of day, camera, effects, portraits
js/render.js      flat fallback renderer and small glyph icons
js/ui.js          HUD: scoreboard, cards, tooltips, mouse and keyboard
js/main.js        menu flow, hosting and joining, end screen
js/sfx.js         synthesized sound effects
vendor/           PeerJS 1.5.5 (MIT); three.js r187 with post-processing, bundled into one
                  script (MIT). three-entry.js lists what the bundle contains:
                  npx esbuild three-entry.js --bundle --format=iife
                  --global-name=THREE --minify --outfile=three.bundle.min.js
fonts/            Chakra Petch (SIL Open Font License)
tests/            Node scripts, not needed by the site
```

## Tests

With Node installed, from this folder:

```
node tests/lockstep.js          netcode under latency, jitter and a forced desync
node tests/balance.js duel      every unit against every other at equal cost
node tests/balance.js paths     every finished upgrade path against the plain unit and against the other path
```

## Credits

Game code and art are original to this project. Nexus Clash is a fan-made game
inspired by the tug-of-war genre and is not affiliated with or endorsed by
Blizzard Entertainment. PeerJS and three.js are MIT licensed; Chakra Petch is
licensed under the SIL Open Font License (see `vendor/` and `fonts/`).
