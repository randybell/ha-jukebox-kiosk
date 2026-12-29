# Changelog

All notable changes to Jukebox Card. Versions follow [semver](https://semver.org/).

## Unreleased

## 2.0.0 — 2026-12-29

- Shuffle now plays a playlist, album or artist in random order even when nothing was playing before.
- New: press and hold a playlist, album or artist to find **Shuffle** right after **Play now**. It opens the same Shuffle pop-up as the item's own page.
- The Shuffle button on Now Playing shows "Nothing to shuffle. Play something first." when there is no active queue.
- The press-and-hold menu for library items shows whole rows and a visible scrollbar when you can scroll. **Cancel** stays fixed at the bottom.
- While Repeat is on, tapping Autoplay shows "Turn off Repeat to use Autoplay." Autoplay stays as it was.
- On the Speakers tab, error messages and short questions in the status chip wrap so you can read the full text. The extra dots before **Undo** and **Add** are gone.
- When Music Assistant goes offline, the card keeps the player name that Music Assistant last gave it.
- Behind the scenes: removed unused code and screenshots, refreshed the Now Playing screenshots, and improved automated tests.

## 1.9.0 — 2026-12-27

- New: **Card height** in the card editor. Enter a number from 1 to 30 in **Rows (optional)** to set the card's height on a Sections dashboard. This lets you make a card taller than the 8 rows offered on Home Assistant's **Layout** tab. Existing card sizes keep working.
- New: the TV screensaver page can use a Jukebox Kiosk Media Player Entity. The page follows that entity when it switches speakers, and shows the new speaker's track, album art and lyrics.
- New: **Cover full screen (whole dashboard)** makes the screensaver cover the whole dashboard. It is off by default. Tap, click or press a key to close the screensaver. In YAML, use `screensaver_fullscreen: true`.
- New: **Now Playing URL** at the bottom of the card editor. Turn the page on, pick a **Player**, choose **Show lyrics**, and press **Copy** to copy the address.
- The option under **Settings → Devices & services → Jukebox Kiosk → Configure** is now called **Now Playing URL**. It was **TV screensaver page on the local network**. Your saved choice and existing addresses keep working.

## 1.8.0 — 2026-12-24

- New: you can change the order of the bottom tabs. In the card editor, drag the tab panels under **Tabs (drag to reorder)**. In YAML, use `tab_order`.
- New: you can rename any tab. Each tab panel in the editor starts with **Tab name**. In YAML, use `tab_labels`.
- New: **Header** switches for **Icon**, **Title**, **Player pills** and **Clock**. All four are on by default.
- New: **Custom icon (empty = default disc)** picks another Home Assistant icon for the header. **Title text (empty = Jukebox)** sets the header title.
- New: **Volume slider width (empty = default)** sets the width of the header volume slider, from 60 to 400 pixels.
- The card editor is reorganized. **Player** and **Start tab** are at the top. **Header** follows. The tab panels come next, in the tab order. Then come **Screensaver** and **Multi-card**.
- Each panel except **Multi-card** has its own on/off switch in its header.
- **Multi-card** is a fixed section at the bottom. It holds **Sync selected speaker across dashboard** and **Media Player Proxy (optional)**.

## 1.7.0 — 2026-12-24

- New: a **Media Player** you can add to Jukebox Kiosk. Open **Settings → Devices & services → Jukebox Kiosk** and choose **Add media player**. Each one creates a Media Player Entity and an **Active speaker** sensor.
- **Rename media player** changes the name of a Media Player.
- The Media Player Entity shows and controls the Music Assistant speaker that is active for it. Standard Home Assistant media cards can use it.
- The Media Player Entity serves artwork through Home Assistant's proxy, so the picture also loads on HTTPS pages.
- The **Active speaker** sensor shows the entity id of the active speaker.
- New card setting: **Media Player Entity** (`media_player_entity`). A linked card follows the Media Player Entity's active speaker. When you pick a speaker on the card, the Media Player Entity switches to it.
- All Jukebox cards linked to the same Media Player Entity share the selected speaker. Standard media cards set to it follow too.

## 1.6.0 — 2026-12-23

- New: **Header** is its own section. The **Sections** group now has seven switches. Turn **Header** off to hide the top bar with the player pills.
- New: a standalone Header card. Turn on only **Header**. It shows one header row, and on a Sections dashboard it starts at 12 columns by 1 row. It keeps the selected speaker in sync by default.
- New: **Header**, **Now Playing** and **Queue** sections in the card editor.
- The **Header** section has **Music source**, **Autoplay** and **Master volume**. All three are off by default.
- The **Now Playing** section has **Music source**, **Autoplay** and **Master volume**. All three are on by default. It also has **Playing on**, off by default.
- The **Queue** section has **Autoplay**, on by default.
- The **Radio - Autoplay** pill in the Header and on Now Playing now turns Autoplay on or off when tapped, like the pill on the Queue screen. Press and hold it to open **Autoplay from**.
- New: **Now Playing layout**, with **Full** and **Compact Narrow Card**. The Compact Narrow Card shows a small artwork, the title, artist and album, the progress bar, Previous, Play/Pause, Next and a compact volume row.
- New: **Show search box** in the **Library** section, on by default. Turn it off to hide the search box on the combined Library tab.
- **Keyboard display mode** now also applies to the built-in on-screen keyboard. With **Pop up on tap**, the keyboard slides up when you tap a search box.
- The pop-up keyboard is drawn above the whole dashboard, so a small card never clips it. A standalone pop-up Keyboard card no longer changes size when it opens.
- A narrow Search card in a short grid cell keeps room for the category chips and a few results.

## 1.5.0 — 2026-12-22

- New: a **Sections** group in the card editor. It has on/off switches for **Now Playing**, **Speakers / Zones**, **Library**, **Search**, **Queue** and **Keyboard**.
- A section that is off disappears from the card. When only one section is on, the bottom bar is hidden.
- You can put several jukebox cards on one dashboard, each with its own sections.
- New: **Sync selected speaker across dashboard**. It is off by default. When it is on, picking a speaker on one card also picks it on the other synced cards on the same page.
- New: a standalone Keyboard card. Turn on only **Keyboard** in **Sections**. It needs no player.
- The Keyboard card can be always on screen, or pop up when a linked search box is tapped.
- The **Keyboard type** list has a new choice, **Use the keyboard card** (`keyboard: card`). The card hides its own keyboard, and the Keyboard card types into the search box you tapped last.
- On a Home Assistant Sections dashboard, each jukebox card fits the grid cell it is given. You can resize cards and put them side by side.
- In a short grid cell, the built-in keyboard keys stay at least 48 px tall. In Queue search, the keyboard stays right under the search box.

## 1.4.0 — 2026-12-21

- New: a **Keyboard** setting in the card editor. Open the **Search** section and pick **On-screen keyboard** or **System keyboard** under **Keyboard**.
- **On-screen keyboard** is the default. The card works as it did in 1.3.0.
- **System keyboard** hides the built-in keyboard everywhere in the card. This covers the Library search box, the separate Search tab, **Search queue**, and **Filter** on the separate Library tab.
- With **System keyboard**, these boxes are normal text fields. Tap a box and the device's own keyboard opens. A physical keyboard works too.
- The list fills the space where the on-screen keyboard was.
- In YAML, use `keyboard: on_screen` or `keyboard: system`.

## 1.3.0 — 2026-12-20

- New: a TV screensaver page. It shows the Jukebox screensaver for one player in a browser or a TV overlay on your local network.
- The page is off by default. Turn on **TV screensaver page on the local network** under **Settings → Devices & services → Jukebox Kiosk → Configure**. No restart is needed.
- Open `http://<ha-host>:8123/api/jukebox_kiosk/tv?player=<player>`. Add `&lyrics=0` to hide lyrics on that TV.
- Only devices on your local network can open the page. It needs no sign-in.
- While playing, the page shows the art, clock, date, track, artist and lyrics. While paused, it adds "Paused". While idle, it shows the clock and date on black.
- The page updates by itself every 2 seconds.
- The screensaver on the touchscreen kiosk is unchanged.

## 1.2.2 — 2026-12-18

- An artist page now gets its albums and top tracks from Music Assistant for that artist. It no longer finds them with a search by name.
- An artist with no top tracks shows the artist's tracks instead, newest album first.
- Albums are listed newest release first. If a library artist has no albums in your library, the page shows the albums from a linked music service, the same way Music Assistant's own artist page does.
- **Search in** an artist and **Filter by** an artist use the same lists.
- If both lists fail, the page says "Couldn't load this artist. Check Music Assistant." and shows **Retry**.
- If one list fails, the other still shows. The failed list shows its own error and **Retry**.
- If the Jukebox Kiosk integration is older than the card, the albums say "Couldn't load the albums. Update the Jukebox Kiosk integration."
- Without the Jukebox Kiosk integration, an artist page still finds albums and tracks by searching, as before.

## 1.2.1 — 2026-12-05

- When a speaker isn't working, that speaker says "Not Available". Your other speakers keep working.
- **Stop Playback** is new in the press-and-hold pop-up of a speaker on Speakers / Zones. The rows are Join, Drop, Stop Playback, Clear queue, then Cancel.
- Stop Playback and Clear queue show only on a speaker that leads its group or plays alone, and only while it plays or is paused.
- A speaker that leads a group reads **Leads** with the group's name and the track. It reads the same under every pill.
- You can't change a speaker's volume while it plays or is paused in another group. A speaker on its own stays adjustable.
- The Speakers / Zones banner, the **In** and **Leads** lines, the **Start** question and Now Playing use the names from Music Assistant. A speaker you named in the card keeps your name.
- When a saved speaker is gone, the card moves to the speaker in use and says nothing about it.
- A speaker you just dropped from a group shows in Play on at once.
- The question before a station replaces your queue now looks at the speaker you picked.

## 1.2.0 — 2026-12-01

- The card and the Jukebox Kiosk integration must be updated together, through Marketplace. Clear queue needs a new command (`player_queues/clear`) that the 1.1.0 integration refuses: with the old integration the choice shows, and tapping it fails with a **Couldn't clear the queue** message.
- **Volume only** is gone. Every card works the way **Choose speakers** did. The **How speakers work** setting is no longer in the editor, and an old `speaker_mode` in a saved card is ignored (nothing is changed in your card).
- **Groups to play on** is the first setting in the editor's Speakers section. It lists the players the card may play on; empty means every player Music Assistant shows. Names come from Music Assistant. If the list is set but none of those is a Music Assistant player the card can play on, the card shows Home Assistant's warning instead of playing somewhere else.
- The header shows a row of player pills on every tab: the players that are playing or paused, and the selected one even when it has stopped, in name order. The selected pill is in the active color with its name and speaker count; a group has a group icon and a single speaker a speaker icon. **Playing on:** is no longer written in the selected pill (**Paused on:** and **Speakers:** still are). A tap on any pill only selects that player; nothing opens. Every tab, the queue and what you play follow the selected player, and the card remembers it on this device. Pills that do not fit on the one row are listed under **More**.
- The header pill no longer opens Speakers / Zones. Use the bottom bar, or the **Speakers** button next to Master Volume on Now Playing.
- **Play on** is the top row of the pop-up for a library item (Library, Search and item pages). A tap on a station opens the same pop-up; its **Open** choice opens the station sheet. The row shows **Play on:** and the selected player's name, and opens the list of the card's players inside the same pop-up. Picking a player asks first: **Play “<item>”?** with **Cancel** and **Play on <player>**. Nothing is selected or played until that button; it then selects that player, plays the item there and closes the pop-up. Cancel, Esc, or a tap outside changes nothing. The row shows once Music Assistant's player list is in.
- The Play on row, the pills and More replace the Play on chips and the Presets row of the old Speakers / Zones tab. Messages about what is playing name the selected player the way Music Assistant does.
- **Clear queue** is a choice in the press-and-hold pop-up of a speaker on Speakers / Zones, the last row above **Cancel**. It empties the queue that speaker plays now and stops it, like Music Assistant's app. For a speaker in a group that is the group's queue, so the group stops. There is no question first. It is not shown when that queue has no tracks, or before Music Assistant's live updates are in, and a speaker with nothing to join or drop still opens the pop-up when it has a queue to clear.
- With a single speaker selected, Speakers / Zones works like Music Assistant's app: that speaker leads its own sync. Press and hold a speaker Music Assistant offers to join it, or a speaker synced to the selected one to drop it. A speaker synced to another leader is moved (the question says **Add from** that leader); a speaker in another active group opens with Join greyed. Groups work as before.
- A speaker's line on the tab is the same under every pill. A single speaker that plays alone reads **Playing alone**, **Paused** or **Not playing** (with its title), also when it is the selected one, never **In** its own name. A speaker Music Assistant has put in an idle group that is switched on reads **In** that group, and one synced to another single speaker reads **In** that speaker. The name of a speaker in the selected group, or synced with the selected speaker, uses the same active color as the header pill.

## 1.1.0 — 2026-11-29

- A **Speakers / Zones** tab sits immediately after Now Playing when the card is set up with more than one speaker (the Player and the Speaker volume sliders). The Speakers pop-up is gone. The header **Playing on** pill and the **Speakers** button next to Master Volume open the tab. With only one speaker set up, there is no tab and no pop-up; the pill is status only. If a saved start tab of Speakers / Zones cannot be shown, the card opens Now Playing.
- Now Playing keeps only the Master Volume (the player's own slider and its mute). Speaker sliders, a volume row that uses the same name as the header **Playing on** pill, and grouping are on the tab. The tab does not show a title row or a small status line, Play on chips, or a Presets row; the header **Playing on** pill stays at the top of the card. Play and pause taps on Now Playing still do nothing while a group is coming back together after a leader change. When the list is taller than the tab, it scrolls in whole rows and shows Home Assistant's theme scrollbar.
- On the tab, a quick tap on a speaker row does nothing (the mute button and the slider still work). When the card can group speakers, press and hold a speaker, or use the context menu, to open the same press-and-hold sheet as Library and Queue. The sheet always lists Join and Drop; actions that don't apply stay in place, greyed, and do nothing. A speaker that is already in another group gets Join; it adds that speaker, and the question to confirm uses Add. A speaker in the group is labelled In or Leads, with the group's name. Short grouping messages (the top-right chip, Undo, and the optional confirm) stay, and they keep the same look and maximum height as the card's other pop-ups.
- The count in the header includes the other speakers synced to a leading speaker, not just that one speaker. When the card is set to always play on the chosen player, the pill says **N speakers synced**. The tab and the header count tell whether a speaker is in the group by the track that is playing, not only by its title, so two different tracks with the same name are not mixed up.
- The editor Start tab list includes **Speakers / Zones** only when that tab is shown. The editor label for the `rooms` setting is **Speaker volume sliders** (the setting key is unchanged). When dropping the leading speaker is not allowed, the card tells you to drop the other speakers first. The editor option **Removing the main speaker from a group** says **Don't allow: drop the other speakers first**.

## 1.0.1 — 2026-11-28

- The card and the Jukebox Kiosk integration must be updated together.
- The sleep timer has been taken off the card and the integration. The moon button is no longer on Now Playing. (#156)
- The favorites heart no longer appears on Library tiles, Library list rows, or search results. You can still add a favorite from an item's page, from **More Info** (a round heart in the header, on the Queue, on Tracks, and in search), from the station sheet, and from Now Playing.
- Now Playing takes play and pause from Music Assistant when the live updates are in. When a group starts playing again, Now Playing shows **Playing on** and the Pause button, not **Paused**, even if Home Assistant has not caught up yet.
- When you drop the lead speaker of a group, it leaves the list at once and the card stays usable. While the group is coming back together, or when you add that speaker back, Now Playing shows **Reconfiguring speakers…** with a spinner, and play and pause taps do nothing until that finishes.
- **Move** waits until the queue is active on the player you moved to before the card switches to it. If Move does not finish, the card stays on the player your card is set up with. (#104)
- You can Remove a track from a long queue even when it is further down than the first 1,000 upcoming tracks. Queue actions use the queue that is playing now. (#105)
- The speaker count in the header includes the other speakers synced to a leading speaker, not just that one speaker. (#101)
- The Speakers panel and the header count tell whether a room is in the group by the track that is playing, not only by its title, so two different tracks with the same name are not mixed up. (#105)
- A change to the Scale setting in the card's settings applies at once. (#161)
- When you leave the card and come back, the large-screen size is fitted again. (#160)

## 1.0.0 — 2026-11-24

- The card and the Jukebox Kiosk integration must be updated together. A card you already have keeps its speaker if that speaker is a Music Assistant player. A new card starts with no speaker: pick one under **Player** in the card's settings, or the card shows "Specify an entity from within the media_player domain".
- The card now finds speakers by their Music Assistant player id from Home Assistant's entity registry, instead of matching names. Only Music Assistant players are listed for rooms and targets; other media players are left out. A configured player that is not a Music Assistant player shows Home Assistant's entity warning. (#99)
- Speakers and the Queue screen now follow Music Assistant as soon as something changes, instead of the card checking over and over. Changes made in Music Assistant's own app show on the card without waiting. (#103)
- The Queue screen now follows the queue Music Assistant is actually playing on that speaker, the same way Music Assistant's own app does. If the speaker is idle, or is playing from another source (for example AirPlay or Spotify Connect) so there is no Music Assistant queue, the Queue screen says **Nothing queued on this speaker** instead of showing an error, and Autoplay is hidden. When a queue starts on that speaker, the Queue screen picks it up by itself. (#100)
- When Home Assistant loses its connection to Music Assistant, the header shows **Music Assistant is offline**. The speaker button in the header, the Speakers panel, the speaker rows and **More speakers** button on Now Playing, the Up next strip, and the Queue screen are greyed out and can't be used, and an open Speakers panel closes. Library and Search are unchanged. When Music Assistant comes back, the card reloads the speakers and the queue so they match what is playing now.
- On Now Playing in landscape, the album art is now sized from the actual size of its row, so it stays a fitted square and no longer overflows or gets clipped at the sides after the screen saver or Stage closes, or when the layout changes (for example full screen, turning the screen, or leaving the card and coming back). (#159)
- When Music Assistant keeps the queue going by itself, the Autoplay pill on the Queue screen now shows clearly on (filled with the theme's active color), and the **Radio - Autoplay** pill on Now Playing shows on to match. The pills still cannot be tapped in that state. (#157, #158)

## 0.9.3 — 2026-11-22

- In the Library, artist, album and playlist tiles no longer have the arrow button in the top-right corner, and neither do podcast tiles when the Jukebox Kiosk integration provides podcast episodes. Tapping the tile already opens its page, so the arrow did the same thing twice. The heart in the top-left corner stays, and the small arrow at the end of Library rows hasn't changed. (#151)
- On the Queue screen, the Autoplay pill now fills with the theme's active color when Autoplay is on, the same as on Now Playing.
- On the Queue screen, Repeat no longer greys out the Autoplay pill. Tapping it switches Music Assistant's Autoplay on or off even while Repeat is on.
- On the Queue screen, the small arrow next to the Autoplay pill is gone. Tap the pill to turn Autoplay on or off. When Music Assistant offers a choice of where Autoplay picks music from, press and hold the pill to open the **Autoplay from** pop-up. That pop-up now looks like the card's other pop-ups, with a **Cancel** row at the bottom (**Back** while choosing a playlist).
- On Now Playing, **Radio - Autoplay** is now a status pill only: it matches the size and lettering of the **Playing on** pill on the same row and fills in when Autoplay is on. Tapping it does nothing; turn Autoplay on or off from the Queue screen. It is still hidden while a radio station or other live stream plays, when the queue isn't active, or when Music Assistant doesn't offer Autoplay.

## 0.9.2 — 2026-11-20

- On Now Playing, the Autoplay button is now called **Radio - Autoplay**. It is no longer greyed out while Repeat is on or when Music Assistant keeps the queue going by itself: tapping it always switches Music Assistant's Autoplay on or off. It is still hidden while a radio station or other live stream plays, when the queue isn't active, or when Music Assistant doesn't offer Autoplay. The Queue's Autoplay button hasn't changed.

## 0.9.1 — 2026-11-20

- Each part of the card now has its own Rows or Tiles choice: each Library button (Playlists, Artists, Tracks, Genres, Radio, Albums, Podcasts and Audiobooks), the Queue, Discover, artist pages, album pages, playlist pages and search results. In the editor these are the Show … as settings. On a new setup, Playlists, Albums and Radio start as Tiles; everything else starts as Rows. (#146)
- Older setups keep their saved Library view choice for all eight Library buttons, unless you change one of them. That old choice is not copied into the new settings and does not change the Queue, Discover, pages or search results. If you never saved a Library view choice, Playlists, Albums and Radio change from Rows to Tiles. Discover now starts as Rows rather than side-scrolling strips of covers.
- Tiles across sets exactly how many tiles go across, from 1 to 8 (default 3), everywhere you choose Tiles. The Queue's playing and played tracks are tiles in the same grid as Up next: the playing track is highlighted, played tracks are dimmed, and Up next tiles carry their number.
- The sleep timer now uses Music Assistant's timer, with 15 minutes, 30 minutes, 45 minutes, 1 hour and 2 hours. The cover shows a moon and the time left. Open the choices while a timer runs to see Stops in and Cancel sleep timer. A timer started or cancelled in Music Assistant shows in the card too, including timers set there to stop at the end of a track, episode, audiobook or chapter. Music Assistant handles stopping playback; the card no longer runs a backup timer of its own. Without the Jukebox Kiosk integration, the sleep timer button on Now Playing is hidden, because that connection cannot set Music Assistant's sleep timer. (#44)
- Now Playing has an Autoplay button beside Playing on, outlined when off and filled when on. Like the Queue's Autoplay button, it is greyed and cannot be changed while Repeat is on. Both follow Music Assistant: hidden for an inactive queue, radio or another live stream, and shown as an on indicator that cannot be changed when Music Assistant keeps the queue going by itself.
- Continue listening in Discover has a clearer progress bar in both Rows and Tiles, with a solid background and an outline so it stays readable over the cover. Discover also keeps loading the later lists as you scroll.

## 0.9.0 — 2026-11-19

- Mute buttons now keep the last mute you set for each speaker while Home Assistant is disconnected, and send it once when the connection comes back, the same way volume already does.
- The Repeat button now switches only between Repeat off and Repeat entire queue. There is no repeat-one in the cycle. If the player is already on repeat-one (set somewhere else), the button shows as pressed, labelled Repeat single track, and a tap turns repeat off. The card no longer turns repeat-one into repeat-all on its own, and the server no longer rewrites a repeat-one command.
- The action buttons on track rows and on Queue rows are gone, and so is the `show_action_icons` setting. A tap or a press and hold on a row still opens its pop-up.
- The `coerce_repeat_one` and `show_action_icons` settings are gone. Old setups that still have them keep loading; the card ignores those keys, and the editor does not write them back.
- In the Queue pop-up, guests now get the same Play Now confirmation as admins, with Play Now greyed on the track that is playing, and the same Undo after Remove. When `queue_edit` is off, only Move up and Move down are greyed for that reason; Play Next and Remove follow `queue_play` for everyone.
- Genres is a search filter again, and a Library category button, when Music Assistant can search genres. It is in the default Library button row, and it is an optional chip if you set `search_categories`. Radio and Podcasts stay separate. Tapping a genre does not open a page: it adds a Genre filter, and the results are that genre's artists, albums and tracks in your library. Words you typed to find the genre are cleared; typing again searches inside the genre. Genres are searched in your library only. With `search_filters` off, a genre row or tile is plain text and does nothing.
- Selected chips, pressed keys and the Queue's playing row stay readable on dark themes.
- The press-and-hold pop-up is capped at the same height as the other pop-ups (the smaller of that ceiling and the space between the bars). Its buttons never shrink below 48 px; the art, text and gaps shrink instead.
- Tapping a tab or the Playing on button now closes an open pop-up.
- Side padding follows the card's own width, not the window, so a half-width card gets narrower padding.
- Spacing, corner rounding and borders follow Home Assistant's theme tokens. Uneven 1.5 px outlines are now 1 px, and selected rings are 2 px. A theme that changes those tokens changes the card too. Icon sizes follow the theme's icon size; at the default they look the same.
- Things you can't tap use Home Assistant's disabled colors. Quiet-but-tappable items share one dim look.
- Transitions follow Home Assistant's timings. If the device asks for reduced motion, the caret blink, the loading line, the busy and pending pulses, lyrics loading and the queue spinner stop; the press-and-hold progress still fills.
- The layout follows the card's size more smoothly. Controls are at least 48 px. The on-screen keyboard has seven letter keys a row, or ten once ten 48 px keys fit (the same point that adds the digit row). On a short landscape card the key height comes from the room left, so the keys end above the tab bar.
- On a card narrower than about 520 px, the Up next strip on Now Playing is left out; the Queue tab still shows what is next.
- The header keeps the height it had before (64 px on a wide card). The speaker status reads in order, with "Playing on:" first.
- The Library category buttons are never narrower than 48 px. The four sleep choices on the cover stay on one row. The More speakers button sits in its own strip under the speaker list.
- A touch on a result row no longer also presses the button that the newly opened page puts under your finger.
- The Play on and Presets chips in Speakers have their outline again.
- Messages share one toast look. The screensaver lyrics pill keeps its own look.

## 0.8.9 — 2026-11-18

- Album art on Now Playing and the screensaver now recovers on its own. If a picture won't load, the card tries the next picture it has for that track, then shows the no-art look. Each picture is tried only once per track, and everything starts fresh when the next track begins, so a picture that failed no longer keeps later covers blank.
- If you open your dashboard over plain http (not https), pictures with plain http addresses now show too. On https dashboards they are still left out, because the browser would block them.
- The clock in the top bar and on the screensaver follows the 12-hour or 24-hour setting and the time zone in your Home Assistant profile, the same way Home Assistant shows times. The screensaver date uses your profile's language and time zone too.
- The clock now changes right on the minute. It used to update every 15 seconds, so it could be up to 15 seconds late.
- In More Info, the Published date for podcast episodes and audiobooks uses the language and time zone in your Home Assistant profile. A date with no time of day shows exactly as written, so it no longer shows a day early in some time zones.
- In the Library, Filter by on an artist's page now finds all of that artist's albums and tracks in your library, up to 1,000 of each. It used to stop at the first 100.
- The "Stations by" lists on Library → Radio now open the Radio Browser provider by the id Music Assistant gives it. If Music Assistant won't allow that, for example for a guest, the card goes back to the way it opened them before.
- Jukebox Kiosk now waits up to 60 seconds for a lyrics lookup, the same as the card. It used to give up after 30 seconds, so a slow first lookup could fail.
- The `accent` and `font_base` settings are gone. Neither did anything any more. Old setups that still have them keep loading, and you can remove them.

## 0.8.8 — 2026-11-18

- In the card editor, the Player, Rooms and speaker pickers list only Music Assistant players, so you can't pick a player the jukebox can't use.
- On Now Playing, when there are more rooms than fit, the top volume slider for your player stays in place and only the room sliders scroll.
- In landscape, the screensaver clock is 10% smaller. Portrait is unchanged.
- In the card picker, the card is now called "Jukebox Kiosk", with the description "A touchscreen Jukebox music player for Home Assistant".
- The cleanup of the old Jukebox Card plugin now removes only the old card file itself. Other dashboard resources are left alone, even ones with a similar name.

## 0.8.7 — 2026-11-17

- Jukebox Kiosk now needs Home Assistant 2026.11.0 or newer, the version that brought the Marketplace.
- The three notices in Settings → System → Repairs that ask you to remove the old Jukebox Card plugin now send you to Settings → Marketplace. They used to say HACS, which Home Assistant 2026.11 no longer has.
- The card itself is unchanged.

## 0.8.6 — 2026-11-17

- The card no longer falls back to the "Everywhere" player on its own. Playing, shuffle, the queue, lyrics, the speakers panel and the player's own volume slider all use the player you picked in the card's settings. Each room's slider still controls that room.
- Messages such as "Playing … on …", and the "Playing on" line on Now Playing, use your player's name. They no longer say "Everywhere" unless that is the player you picked.
- When you add a new card, Player is filled in with the first Music Assistant player Home Assistant knows. If there is none, pick one in the card's settings.
- If the player you picked is no longer in Home Assistant, the card shows Home Assistant's usual warning, "Entity not available:" followed by the player's id, instead of the jukebox.
- **Upgrade note:** a card with no `entity:` line in its YAML used to play on Everywhere without saying so. It now shows the error "Specify an entity from within the media_player domain" until you pick a player. Open the card's settings and choose one under Player, or add `entity:` with your player's id to the YAML. Cards that already name a player work as before.

## 0.8.5 — 2026-11-16

- More of the card now follows your Home Assistant theme. With a see-through theme over a wallpaper, these parts used to show as solid black boxes. Now they use your theme's card color, the way the Queue list already did:
  - The Library lists, including search results and the track list on a playlist or artist page
  - The Open and heart buttons on Library tiles
  - The header that stays at the top while you scroll an artist page
  - On Now Playing: the volume panel, Up next, the More speakers button, the buttons over the album art, and the sleep timer strip
- The volume sliders use your theme's slider colors when your theme sets them. While you drag, the ring around the knob matches. If your theme doesn't set slider colors, the sliders look the same as before.
- Nothing moved or changed size.

## 0.8.4 — 2026-11-12

- Now Playing always follows your Home Assistant theme. The Background choice (Plain, Automatic, Full, Light, Dark and Off) is gone from the card editor, and so is the album-art background on Now Playing. Album art is now a background on the screensaver only, and the screensaver itself looks the same as before.
- The Large buttons switch is gone from the card editor.
- If your setup still has `backdrop` or `large_buttons`, nothing breaks: the card loads it without an error and ignores both, so you can remove them. If you had picked Dark or Off, Now Playing is now the plain theme card, and the screensaver shows album art.
- On the on-screen keyboard, the words on the bottom row (123, Space and Clear) are now the same size as the letters, and the backspace symbol grows with them.

## 0.8.2 — 2026-11-11

- The letters on the on-screen keyboard are bigger, in the Library, in Search and when you search the Queue. The keys keep their size, and on large landscape screens the letters grow a little more with the screen.
- The words on the bottom row of the keyboard (123, Space and Clear) are bigger too. The 123 and backspace keys are a bit wider, and Space and Clear are a bit narrower to make room.
- On an artist page, the "Filter by <artist>" button now stays in its place while that filter is on. It then reads "Clear filter by <artist>" with an X. A tap clears only the artist filter: the page stays open and any text you typed in the filter stays.
- Searching inside an artist (the "Search in <artist>" button) uses the same wording. While the search is limited to that artist, its page shows "Clear filter by <artist>", and a tap clears only the artist. Other artist pages still show "Search in <artist>".
- In portrait, the track on the screensaver is bigger (title and artist) and the clock is smaller. The date is a little bigger, and a long title may take two lines instead of being cut off. In landscape the screensaver is unchanged.

## 0.8.1 — 2026-11-11

- Now Playing no longer has the blurred album-art background by default. It is now a plain card in your Home Assistant theme colors, like Library and Queue, and the cover still shows in its own square. To get the album-art background back, set Background to "Automatic", "Full" or "Light" in the card editor, or set `backdrop: auto`, `backdrop: full` or `backdrop: light` in YAML. The new default is `backdrop: plain`. The other choices (`auto`, `full`, `light`, `static` and `off`) still work when you pick them.
- When you pick a background that shows album art, the art, its dark shade and the color behind it appear on Now Playing only. Library, Search and Queue use your theme colors alone, also on themes with see-through cards.
- The "Dark" background (`backdrop: static`) now really shows its flat fill in your theme's main color. It matches Home Assistant's own media control card: the fill is the theme's main color, and the text and icons use the theme's "text on primary" color, with no switching between black and white. "Off" is the same fill in gray, the way Home Assistant draws its media card when it is off. Now Playing looks the same with the Full or Light background when there is no art.
- The on-screen keyboard now uses Home Assistant's input and button colors. It no longer has a dark grey panel.
- The Library category buttons, the search boxes, the source buttons and the small tags and chips use Home Assistant's chip and input colors. A selected one has Home Assistant's soft highlight instead of a solid color.
- The selected tab at the bottom (Now Playing, Library, Queue) has a soft tinted background and a colored label, the way Home Assistant marks the selected item in its own sidebar. It uses the theme's "sidebar selected" color, which is the main color by default. It used to be a solid block.
- The cover buttons and the corner buttons on tiles are plain round buttons in your theme colors, with no dark fill and no blur.
- The speakers panel and "Up next" on Now Playing are solid theme cards with theme text.
- The card no longer draws its own black shadows (on the cover, the Play button, the slider knob and the selected Library category). It uses Home Assistant's card shadow only if your theme sets one.
- Pop-ups dim the screen behind them once, the way Home Assistant's own dialogs do. If your theme does not say how much, the card uses Home Assistant's own default (68% brightness). A theme that sets it, even to none, wins.
- Messages (toasts) look like Home Assistant's own.
- A cover with no picture shows a plain square in your theme's main color. A radio station with no logo shows the same square, and the colored radio-tower picture is gone.
- In the Queue, the artist line on the playing row is a lighter shade of the row's text color.
- The screensaver is unchanged.
- In the card editor, the Background choices now read: "Plain (default)", "Automatic", "Full", "Light", "Dark" and "Off". Dark and Off show no album art.

## 0.8.0 — 2026-11-11

- The card now follows your Home Assistant theme, the way Home Assistant's own cards do. Colors come from the theme, in light and in dark, on every screen. The card's corners, shadow and border come from the theme's card settings, and every pop-up uses the theme's dialog corners, shadow, maximum height and dimmed background. Text sizes, weights and line spacing come from the theme too. Buttons that are selected, such as the tab you are on, the Library category, the picked sources, the Play button and the playing row in the Queue, now use the theme's main color instead of white.
- The look changes after you update. The Inter and Plus Jakarta Sans fonts are gone, so the card uses your theme's font (Roboto with Home Assistant's default theme), and titles and the clock look plainer than before. The `fonts/` folder is no longer part of the card, and the card no longer downloads fonts.
- Now Playing: when nothing is playing or there is no art, the screen fills with the theme's main color with light text, the way Home Assistant's media player card looks when it is off or has no picture. The Static and Off backdrop choices look the same (Off in gray) instead of a dark gradient and plain black. With art, the dark shade and white text stay so the text is easy to read on any cover. The Library, Search and Queue screens now sit on the theme's card background instead of the blurred art, and the panels on them use the theme's secondary background color.
- The Now Playing title is now no larger than the biggest size in Home Assistant's text scale (40 px with the default theme). Before, it could reach 44 px.
- The screensaver is unchanged, except that it uses the theme's font, and its lyric lines use the theme's text weight and line spacing.
- `font_base` is still accepted, so old setups keep loading, but it no longer does anything. If you set it, you can remove it from your setup.
- The `--jb-…` style overrides, such as `--jb-panel-filter`, `--jb-surface` and `--jb-panel-solid`, whether set in a theme or with card-mod, are gone and no longer do anything. Change the colors in your Home Assistant theme instead.

## 0.7.20 — 2026-11-10

- New setting, Library lists (`library_view`), in the card setup under Library. It chooses how the top of every Library button is drawn: Rows (the default) or Tiles. A row is a list line with a small cover, the title and the line under it, the source badge, the heart, and an arrow where a tap opens a page. Tiles are a grid of big covers. Because Rows is now the default, Playlists, Artists, Albums and Radio show as lists instead of tiles until you pick Tiles. Artists are no longer round in the Library lists. It covers Playlists, Artists, Tracks and Radio (Favorites, More stations and the online station lists too), Albums, Podcasts and Audiobooks when you have added those buttons, and Genres in the older separate-tabs Library. With Tiles, Tracks and Genres become tiles too; they were always rows before. Any other value counts as Rows.
- New setting, Tile columns (`library_columns`), a whole number from 2 to 6, 3 unless you change it. It counts only with Tiles, and the card setup shows it only when Tiles is chosen. Before, the grid fitted as many columns as the width allowed. A number outside the range is brought to the nearest end, a number with decimals is rounded, and anything that isn't a number counts as 3.
- Not changed by these two: the pages you open (artist, album, playlist and podcast pages), search results, the Queue, the optional Library home screen, and the Discover rows, which keep their round artists.
- The row buttons (Add to queue, Play Next, Play Now, Start radio, Remove, Move up, Move down, More and a station's Play) are now hidden by default, on every row. That includes the track and episode rows on artist, album, playlist and podcast pages, which used to keep theirs. The Show Action Icons switch is gone from the card setup. `show_action_icons: true` in YAML still turns the buttons back on, and `false` still hides them. A later release will remove the option, and the buttons will stay hidden. The heart and the LIBRARY tag stay. Tapping a track, or pressing and holding a row, opens the pop-up with the same choices.
- Artist, album, playlist and podcast pages: tapping or pressing and holding a track or podcast episode now opens the pop-up, the same one as in the Library Tracks list: Add to queue, Play next, Play now, Start radio and More Info, then Cancel. Play now and Start radio still ask first. A podcast episode has no Start radio. A radio station on these pages still just highlights when tapped. Before, a tap only highlighted the row and its buttons did the work. The pop-up has no Remove, so Remove on those rows is there only with `show_action_icons: true`.

## 0.7.14 — 2026-11-10

- New setting, Show Action Icons (`show_action_icons`), in the card setup under Display, right after Large buttons. It is on by default, so nothing changes until you turn it off. Turned off, the row buttons are hidden in the Library lists and Search results (a radio station's Play button too), in the Queue and Queue search (Play Next, Play Now, Remove, Move up, Move down and the ⋯ button), and on the artist page's Albums rows (the column names above them go too). The heart and the LIBRARY tag stay. Tapping a track, or pressing and holding a row, still opens the pop-up. The track and episode rows on artist, album and playlist pages keep their buttons, because a tap there only highlights the row.
- The card now says "tracks" instead of "songs", to match Music Assistant. The Library button is Tracks, the tile on the optional Library home screen says "Every track", the search hints say tracks, the Queue says "No matching tracks", Play Now asks "The current track will stop.", the station question says "the tracks in the queue are cleared", the "already loading" messages say "That track", and the Light background choice in the card setup says "once per track".

## 0.7.13 — 2026-11-10

- Search results: the Add to queue, Play Next, Play Now and Start radio buttons on a result now work with a normal tap, not only a press-and-hold. Play Now and Start radio still ask first. A radio station's Play button still needs a press-and-hold.
- Artist page: the buttons on the Albums rows (Add to queue, Play Next, Play Now and Start radio) now work with a normal tap too. Play Now and Start radio still ask first.
- Queue: typing on a physical keyboard in Queue search now types into the search. Before, keys such as e, c, d, a and m went to Home Assistant's own shortcuts instead, such as its search bar.
- Tapping a song now opens the same pop-up as pressing and holding it: in the Library Songs list, in Search results, in the Queue and in Queue search results (and on song tiles in Discover rows). Radio stations are unchanged. Before, a tap in the Queue did nothing, a tap in the Library Songs list opened a small menu, and a tap in Search results only lit up the row.
- Library: the More button on a song row opens that same pop-up instead of the small menu.

## 0.7.12 — 2026-11-09

- The page for a single genre is gone, along with the Genres filter and genre results in Search and the Genres tile on the optional Library home screen. Old settings that ask for them are ignored. In the older separate-tabs Library, the Genres button is still there, but tapping a genre in its list now opens nothing.
- Queue: press and hold any song and the pop-up always lists Play Now, Play Next, Move up, Move down and Remove, in that order, then Cancel. Choices that can't be used for that song stay in place but are grayed out and do nothing.
- The speaker count in the top bar now matches the Speakers panel. A four-speaker group shows "4 speakers" instead of "1 speaker".
- Queue: Play Next in the pop-up is grayed out on the song that's already next, for guests as well as admins.
- Songs, podcast episodes and audiobooks now have a More Info choice in their pop-ups, just above Cancel. It opens a details screen in the same pop-up, and Back returns you to the choices. Songs show album, year, length, source and quality. Podcast episodes show the show, the episode number, the date it was published, length, time left (or "Played" once finished), source and quality. Audiobooks show author, narrator, publisher, the date it was published, length, time left (or "Played" once finished), source and quality. Anything that isn't known is left out, and time left only appears once you're partway through. If the only thing known is the source, More Info is grayed out.
- Start radio is grayed out in song, album, artist and playlist pop-ups when it can't be used, instead of disappearing. It's been taken off podcast, episode and audiobook pop-ups.
- Queue: pressing and holding a song in the Queue search results now opens the same pop-up, with the same choices and grayed-out rules.
- The top bar, the tab bar and the Library layout now follow the card's own size instead of the browser window's.
- Every pop-up is only as tall as its buttons need and stays between the top bar and the bottom tab bar, with one shared button and text size. Cancel comes right after the last choice.

## 0.7.11 — 2026-11-07

- Queue: press and hold a song to open the same large pop-up as everywhere else (Play now, Play next, Move up, Move down, Remove).
- Volume sliders move only when you slide sideways, so a stray touch or scrolling the page no longer changes the volume. A tap no longer jumps the volume to that spot.
- The "This will replace your queue" station confirm button now says Play instead of Replace.

## 0.7.10 — 2026-11-07

- Artist page: the Albums rows have icon buttons for Add to queue, Play next, Play now and Start radio, under a column header that stays in place while you scroll. There's no Remove or More on these rows.
- Search results and the artist page's Albums rows: the icon buttons now fire only on a press-and-hold of about half a second, so scrolling can't set them off. The row lights up while you hold it.
- Press and hold a row (anywhere off its buttons) or a Library cover tile to open a large, easy-to-tap options panel showing the item's art and name: Open, Add to queue, Play next, Play now, Start radio where it's offered, and Cancel. Stations get Open, Play now and Cancel. Tap outside the panel or Cancel to close it.
- Volume after the tablet wakes up: while Home Assistant is reconnecting, volume changes wait, and only the last one for each speaker is sent once it's back. Changes older than 30 seconds are dropped. You see a single "Reconnecting to Home Assistant…" note instead of a stack of grey error pop-ups. A quick tap on a volume slider now sends one change instead of two.

## 0.7.9 — 2026-11-07

- Radio: playing a station when the queue has songs now asks first ("This will replace your queue": Replace or Cancel). With an empty queue it plays right away. (#37)
- Search: each result offers Add to queue, Play next, Play now and Start radio, in that order. No Remove. Stations just Play. Podcasts and episodes have no Start radio. (#35)
- Library: the "Recently played" row at the top is gone, so results get the whole screen. (#33)
- Library: the Genres and Sort buttons are gone from the top. Lists keep their usual order (A–Z; radio stations most played first). (#34)
- Queue: the card only locks the song Music Assistant is already loading. If Music Assistant refuses a move, the song goes back, the arrows grey out, and the card says "That song is already loading, so it can't move right now." (#36, #36c)
- Library search: Recent searches are gone, so the on-screen keyboard no longer jumps when you start typing. Any old history is cleared. (#57)
- Now Playing (portrait): the album art no longer covers the title, badges or artist. (#55)
- Setup is simpler: a new card needs only the player. Quiet hours, the Lyrics tab, the editor's Autoplay switch and mass_queue support are removed; lyrics stay on the album art, full screen and the screensaver. The bar is Now Playing, Library, Queue. The editor uses plain wording. Removing a song that's already loading says "That song is already loading, so it can't be removed right now." (#58)
- Now Playing (landscape): with a big speaker group, the volume list scrolls inside its own box above the bottom bar, with a "More speakers" button, so every speaker can be reached. (#59)
- Removed setup options: `config_entry_id`, `favorite_entity`, `presets` and `backend`. The card finds Music Assistant by itself, the heart picks its own way (or hides), and speaker presets come from Music Assistant's own group defaults. Old YAML lines for these are ignored, so existing cards keep loading.
- If the Jukebox Kiosk integration doesn't say which Music Assistant to use, the card now looks it up the same way it does without the integration (needs an admin login), so Search and the Library keep working.
- Tests: a radio test that failed now and then for a test-only reason is fixed. No change to the card.

### Tested
- Known issue unchanged: removing an Apple Music favorite still sends a Dislike in Music Assistant 2.10.9 (re-checked 2026-11-07 against the Music Assistant 2.10.9 source; 2.10.9 is still the newest stable release, and the card's un-favourite path is unchanged in 0.7.9; see #52).

## 0.7.8 — 2026-11-07

- Queue: tapping a track no longer plays it; use the play icon.
- Queue: Move up/down icons now match the other icons.
- Now Playing: bigger Next/Previous buttons.
- Now Playing: sleep timer moved to the album art corner, away from Play/Pause.
- Now Playing: buttons and sleep timer choices fit on phones with large buttons.
- Lyrics: tap anywhere to go back to the player.
- Speakers: a clear Close button replaces the small X.
- Lyrics full screen: tap anywhere to go back; on-screen controls removed.
- Screensaver and full-screen lyrics are now one screen: album art fills the background, with "Tap to close".
- Every screen now closes the same way: tap anywhere, or a clear Close button. No more small X.

### Tested
- Tested live on the owner's system with Apple Music and TuneIn, on Music Assistant 2.10.9.
- Known issue unchanged: removing an Apple Music favorite still sends a Dislike in Music Assistant 2.10.9 (re-checked 2026-11-07, see #52).

## 0.7.7 — 2026-11-05

### Added
- **Sleep timer.** On Now Playing, Sleep offers Off, 15, 30 and 60 minutes. While it is on, the control shows the time left. Music Assistant's sleep timer is used when the player accepts it, so playback still stops if the kiosk screen sleeps. Otherwise the card pauses the player when the time is up.
- **Recently played.** On the Library tab, with an empty search box, a Recently played row sits above the categories. It shows the last items from Music Assistant and hides when there are none.

### Changed
- **Library keyboard.** Restores the v0.7.4 always-open on-screen keyboard on tablets and touchscreen monitors: 7 columns when narrow, 10 columns with a number row when wide. On a landscape tablet the keyboard sits on the left with search and results beside it; on a portrait tablet the keyboard sits under the results. The 0.7.5 filled 6×5 side grid is gone. Theme, colours and fonts are unchanged.
- **Search and tiles.** On a tablet or monitor the search box is full width and the source control sits under it. Playlist provider badges sit under the square artwork, and titles wrap. Play Next, Play Now and Remove each stay on one line, large enough to read on a touchscreen.
- **Radio stations.** Playing a station replaces the queue. A station row offers Play Now only. Songs, albums and playlists still have Play Next, Play Now and Remove.

## 0.7.6 — 2026-11-05

### Added
- **Search queue.** On the Queue tab, **Search queue** opens an on-screen keyboard that stays open. The list narrows to songs whose title, artist or album matches what you type. **Done** closes the search.

### Changed
- **Play Next, Play Now and Remove.** Song rows in the Library, in search, on a playlist or artist page, and on the Queue tab show the same three actions, each with an icon and those words, in that order. On a phone, and when the row is narrow, the three sit on their own line under the title.
- On the Queue tab, an action that cannot be used stays on the row, greyed out, instead of disappearing. **Remove** still offers **Undo**.
- In the Library, in search and on a detail page, **Play Next** and **Remove** run straight away. **Play Now**, and **Start radio** where that is offered, still ask first. **Add to queue** is no longer a button on the song row. The row button that used to say Replace queue now says **Play Now**.

## 0.7.5 — 2026-11-05

### Changed
- **Library keyboard.** On the combined Library tab the always-open keyboard is a full grid, 6 columns by 5 rows, with no empty keys. The bottom row of letters is Y, Z, 123, Space, Backspace and Clear. Space and Clear show as ␣ and ×. The apostrophe and the hyphen are on the 123 page, not with the letters. On a tablet or a wider screen the keyboard sits on the left, the search box and All sources sit just above the keys, and the category buttons and results sit on the right. On a phone held upright the keyboard sits at the bottom. On a phone turned sideways the keyboard stays on the left and the search box stays with the results. All sources reads All, or how many are on. Colours and fonts are unchanged. `library_keyboard: tap` and the separate Search tab keep the older keyboard.

## 0.7.4 — 2026-11-05

### Changed
- **Library tab buttons.** On the combined Library tab, Playlists, Artists, Songs, Genres and Radio are large buttons with an icon. The one you are in is solid white. The row of source buttons is now an **All sources** button beside the search box. Tap it to open the same choices under the box (All, Library, then each music service). You can still pick more than one. The button turns white while any is on: on a larger screen it shows their names (shortened if they do not fit); on a phone it says how many are on. Tap it again to close the row. The screensaver closes it too when `idle_clear_filters` is on (the default). Favorites and sort are small buttons at the end of the category row, on the library list: a heart for favorites only, and a button that cycles A–Z, Recently added and Recently played. Radio opens on Popular. Genres have no heart, and they cycle A–Z and Recently added. Those two buttons hide while you are typing, while a music service is chosen, while Search in an artist or album is on, or on a detail page. On a phone, and on a very short screen, the sort button is only the icon. Favorites and sort are no longer chips in a bar above the list. The separate Search tab still keeps its source buttons in a row under the box. The keyboard stays open by default.

## 0.7.3 — 2026-11-05

### Added
- **Keyboard always open on the Library tab.** The combined tab's on-screen keyboard is shown by default on every screen size (portrait tablets and phones included), with the search box, source buttons, category buttons, list and tab bar arranged around it; no Keyboard pill or hide handle. `library_keyboard: tap` (YAML only) restores the tap-to-open keyboard in portrait / on phones as a small-screen fallback.

### Fixed
- **The on-screen keyboard stays above the tab bar on short landscape screens.** At 1024×600 under the Home Assistant toolbar the Library keyboard ran under the tab bar (9 px, 21 px with `large_buttons`): the recents are hidden there, but their grid row and its gap were still taking space. That row is dropped, and with the source buttons on the keys are sized to the room left (36–46 px; they stay 46 px where there is room).
- README header shows the released version (no draft wording).

### Removed
- The `jukebox_kiosk/raw` admin diagnostic command (it forwarded any non-denied Music Assistant command for admins). Nothing in the card used it; the `admin` class stays reserved. Calls now get `unknown_command`.

### Development
- `test/fit.e2e.mjs` checks the 0.7.2 four-tab bar (Now Playing, Library, Queue, Lyrics) and the combined Library tab (search box, source buttons, category buttons, keyboard above the tab bar) on all 11 screen sizes, plus the integration backend.
- `test/v072.e2e.mjs` KB1–KB3 cover the always-open keyboard default and the `library_keyboard: tap` fallback.
- `npm run test:unit` runs every `test/unit/*.unit.mjs` (via `scripts/run-tests.mjs`); `npm run test:e2e` runs every browser suite; `npm run test:fit` runs the fit suite.
- Browser tests start their own static server on a free port (`test/serve.mjs`); `JB_PORT` picks a fixed port and fails clearly if it is taken, `JB_URL` / `JB_ROOT` point them at a running server. `CHROME` overrides the browser path everywhere, including `test/perf.mjs`.
- Screenshot scripts moved from `test/` to `tools/screenshots/` (`npm run shots`).
- CI: new `CI` workflow on push and pull request (unit, browser e2e, fit, pytest; Node 20, Python 3.14); the release workflow also runs the browser e2e and fit suites in Chrome and fails the release if they fail.

## 0.7.2 — 2026-11-04

### Changed
- **Search and Library are one tab.** The **Library** tab (`library_label`) now has the search box with the on-screen keyboard on top, a row of source buttons directly under it, and category buttons under those: Playlists (default), Artists, Songs, Genres, Radio. There is no Search tab and no tile home by default (`library_layout: combined`).
  - Empty box with source All or Library: the library list of the selected category. Typed text: results for that category and source only; with **All**, library matches first, then providers.
  - One provider with an empty box shows its folders (`music/browse`, admins) or an inline "Type to search …" hint; several providers show the hint. No popups.
  - The artist/album chip, **Clear filters** and `idle_clear_filters` stay. Clearing (by hand or on idle) also empties the box and resets the source to All.
- `library_home` defaults to `false` again and only applies with `library_layout: separate`; a 0.7.1 `library_home: true` gets the combined tab.

### Added
- **Source buttons (`search_sources`, default `true`).** An always-visible row of touch-sized chips under the search box (no dropdown): All, Library, then the search-capable music providers configured in Music Assistant, by display name (new `jukebox_kiosk/search_providers` command, class `read`, served from the MA client's provider list; mass_queue backend: MA `providers`).
  - Multi-select: All by default; tapping a provider turns All off and selects it, more taps add providers, tapping a selected one removes it, none left = All again, tapping All clears them. Status and placeholder name the selection ("Apple Music + TuneIn").
  - The selected providers go together in `music/search`'s `providers`; Library alone = library only; Library plus providers = library first, then those providers. With an empty box, one provider shows its browse (or a hint); several show the inline hint to type.
- **Genres button.** The genre list comes from `music/genres/library_items` (now allowed, class `read`); a genre opens its page.
- `library_layout` (default `combined`; `separate` = the 0.7.1 Library + Search tabs) and `library_categories` (default `[playlist, artist, track, genre, radio]`; `album`, `podcast`, `audiobook` by config). Both in the visual editor.

### Back-compat
- `default_tab: search`, a saved Search tab, and every "search" shortcut (e.g. Search stations) open the Library tab with the keyboard up, on the matching category. Configs need no change; `library_layout: separate` restores the 0.7.1 tabs and chip row.

## 0.7.1 — 2026-11-04

### Changed
- The Browse tab is now Library by default (`library_home` defaults to `true`; set `false` for the old Browse). The tab, the Library back button, the empty-queue and idle Now Playing hints and the editor follow the new default, and `library_label` renames the tab as before.

## 0.7.0 — 2026-11-04

### Added
- **Hearts everywhere (`hearts`, default `true`).** A favourite heart on Search and Library rows and tiles (tracks, albums, artists, playlists, radio), on playlist rows, in the header of album, artist and playlist pages, on Now Playing and on the radio station sheet. Hearts use Music Assistant favourites through the integration (`music/favorites/add_item` / `remove_item`; removing looks up the library id first). Every heart for the same item updates together. They need the `library` class; without it they are hidden, including on Now Playing. There is no confirmation when you remove a heart. The heart flips at once and flips back if Music Assistant refuses or the call fails. `hearts: false` keeps only the 0.6 hearts.
- **Search filters (`search_filters`, default `true`).** Artist and album pages in Search offer **Search in …**. The next searches stay inside it, shown as a removable chip (`Artist: … ✕`) with **Clear filters**. The Library gets a **Filter** button (type to narrow the list) and **Filter by** on artist pages.
- **Library first (`library_first`, default `true`).** Search lists your library matches first ("In your library"), then provider results ("From your providers") with copies of library items removed.
- **Idle reset clears filters (`idle_clear_filters`, default `true`).** When the screensaver comes on, the Search scope chips and the Library filters are cleared.
- **Library home (`library_home`, default off).** The Browse tab becomes **Library** (`library_label`) and opens on big shortcut tiles (`library_tiles`).
- **Autoplay (`show_autoplay`, default off).** Music Assistant's "don't stop the music" toggle in the Queue header, with a style picker (long-press), class `queue`.
- *(Off by default)* Search categories (`search_categories`, `search_default_category`) including genres, podcasts and audiobooks; genre pages; Browse › Radio "Stations by" country, language, tag (`radio_browse`, `radio_country`); a **Discover** chip with Music Assistant recommendation rows (`discover`).
- `radio_favorites_only` (default `false`): Browse › Radio **My stations** shows favourite stations only.

### Changed
- **Heart messages use the top-right status chip.** "Added … to favorites" shows in the 0.6.4 chip; a refused or failed heart shows there in the error style with ✕. The chip stays above the radio station sheet. Views no longer show their own heart toasts.
- A pending speakers question in the chip is no longer replaced (and answered "no") by a late status message; that message is held until the question is answered or times out.

### Includes 0.6.5
- Repeat is queue-level off ↔ all only, and `coerce_repeat_one` (default `true`). One implementation, merged from 0.6.5.

### Known issues
- Music Assistant 2.10.9 sends an Apple Music un-favourite as a *Dislike*. The card has no workaround; expected to be fixed in Music Assistant 2.11.

### Planned for a later version
- Joining a speaker to a dynamic group so that playback resumes on it.
- An admin form to add a radio station by URL.
- Playlist dedupe.
- "Playing from <playlist>" with a heart on Now Playing.

## 0.6.5 — 2026-11-03

### Fixed
- **Repeat one is never an option.** Repeat is a queue setting with two states: off and all ("Repeat queue", the whole queue). The button toggles off ↔ all; the old off → all → one → off cycle is gone, and the repeat-one icon was removed. A stray tap can no longer leave a group looping one song.
- **A player stuck on repeat one is fixed automatically.** If the player reports repeat "one" (for example set from another app), the card shows it as repeat queue and sends one `media_player.repeat_set {repeat: all}` to that player: once per detection after about 1.5 s, at most once a minute (so it can't loop if Music Assistant keeps reporting "one"), and only for a user with Playback permission. New option `coerce_repeat_one` (default `true`) turns this off.
- **Shuffle and repeat are queue-level only.** Both always go to the active target (the group or player the card is playing on, e.g. Everywhere), never to member speakers; the buttons are labelled "Shuffle queue" and "Repeat queue".
- The integration maps a forwarded repeat "one" to "all" if a repeat command is ever allowlisted (none is today; `player_queues/repeat` stays refused).

## 0.6.4 — 2026-11-01

### Changed
- **No popup in the middle of the card when grouping speakers.** Dropping a room, including the room that leads the group (for example Garage from Everywhere), now happens on tap. There is no centred "Drop …?" dialog.
- **One small status chip, top right.** Every grouping message ("Regrouping…", "Garage left", "Kitchen joined Indoor", "Moved to …") appears in one Black Frame chip under the header clock. It doesn't cover the clock or block taps elsewhere, hides after about 4 s, and a new message replaces the old one. It replaces the grouping toasts and the Undo bar. Undo stays in the chip while it shows. It is readable on a kiosk tablet, an iPad and a 390 px phone, and respects reduced motion.
- **Errors use the chip in an error style** (inverted white with an alert icon, about 6 s, with ✕), for example "Couldn't drop Garage: …".
- **The last room is non-modal.** Tapping the last room in a group shows "Garage is the last speaker in Everywhere · Pause" in the chip. Pause keeps the room and the queue, then "Everywhere paused · Undo" resumes. Ignoring the chip does nothing. Music Assistant stops and dissolves a group when its last speaker leaves, so the card still pauses instead of dropping.
- **Adding a speaker from another group** asks in the chip ("Garage stops what it is playing. · Add") instead of a dialog.

### Added
- `confirm_drop` (default `false`). `true` restores the 0.6.3 centred dialogs for drop, adding a speaker from another group and last-speaker. Also in the editor.

### Unchanged
- `leader_drop` (`allow` / `block`) works as before. Dialogs that aren't about grouping (the Start guard, queue Undo, other toasts) are unchanged.

## 0.6.3 — 2026-11-01

### Added
- **Now Playing speaker controls.** Each room row in the Now Playing volume card has a Drop / Add button. It uses the same confirm, Undo and Regrouping steps as the Speakers panel, and the panel stays closed. The volume card header has a Speakers button that opens the panel. Guests without the speakers class see the volumes only.
- **Station sheet for radio.** Tapping a radio station no longer plays it or replaces the queue. This covers Browse › Radio tiles (including Favorites), Search radio rows and Library home radio. Instead a sheet opens with the logo, name, description, provider (for example TuneIn), genre and stream quality. Music Assistant fills these in through the read-only `music/item_by_uri`, and empty fields are hidden. The sheet has a big Play button (this replaces the queue, as the old tap did), a heart for users with the library class, and Close. The Play icon on Search rows still works as before.

### Fixed
- **Speakers: the room that leads a group can be dropped and re-added.** With a dynamic Music Assistant sync group ("Enable dynamic members"), the leading room used to show a greyed "Leader" button, so it could not be removed (for example, the Garage speaker from Everywhere). `leader_drop` now defaults to `allow`. Drop asks first, then calls `players/cmd/set_members` on the group (never an ungroup of the speaker). Music Assistant hands the group to the other rooms, there are a few seconds of silence, and the queue plays on. The panel says "Regrouping…" until it does. Join adds the room back. `leader_drop: block` keeps the old behaviour.
- **The header pill no longer says "idle" while a group plays.** Home Assistant can report `group_members: []` for a playing Music Assistant group. The pill now counts the speakers from Music Assistant, or from the rooms playing the same title.
- **Un-hearting a radio station from search works.** Search often returns the provider copy of a station (for example `radiobrowser://…`). The heart now looks up the library id with `music/item_by_uri` before `music/favorites/remove_item`. A station that isn't in the library says so instead of failing. The Search heart and the station sheet share this logic.
- **Rooms in the playing group are no longer labelled "elsewhere".** The leading room reads "Leads the group".
- **A saved speaker target that no longer exists is forgotten with a notice.** Before, it was dropped silently. The pill also no longer labels a missing entity "Everywhere".

### Changed
- The header pill reads "Playing on: Everywhere · 3 speakers".
- The last room in a group can't be dropped, because Music Assistant would stop the group. Instead the panel offers to pause the group: the room stays in it and the queue is kept.
- While a dynamic group is idle, Join is shown greyed with a "start playback first" hint instead of being hidden.
- Dev mock: `every=dyn` makes Everywhere a dynamic sync group led by Garage, with `group_members: []` on its Home Assistant entity, which is the shape seen live.

## 0.6.2 — 2026-11-01

### Added
- **Heart on Search radio results.** Radio stations in Search results now have a favourite heart, so you can add or remove a station from your Music Assistant favourites without playing it. It needs the `library` permission, which guests have by default. Browse › Radio reloads after a change, and the row layout no longer wraps on narrow (390px) phone screens.

## 0.6.1 — 2026-11-01

### Fixed
- **Browse > Radio no longer lists keyword-search junk.** 0.6.0 fell back to `music_assistant.search` for the word "radio" when the library had no stations, which filled the grid with unrelated stations. Radio now shows **My stations**: favourite stations first, then the other stations in your Music Assistant library under **More stations**. Stations a provider adds to the library without marking them favourite still appear. With no library stations, Radio shows "No stations yet" and a **Search stations** button that opens Search.

## 0.6.0 — 2026-11-01

The card moves into a Home Assistant integration, **Jukebox Kiosk** (`jukebox_kiosk`), and no longer needs mass_queue. The repository becomes `randybell/ha-jukebox-kiosk` (HACS category integration).

### Added
- **Integration** `custom_components/jukebox_kiosk`: a config flow that picks the Music Assistant entry, guest permission options, and a `jukebox_kiosk/*` WebSocket API (`capabilities`, `ma` with an allowlist, `queue_items`, `item_tracks` with server-side paging, `unfavorite_current`, `subscribe_queue`). It serves and auto-loads the card, and removes old `/hacsfiles/ha-jukebox-kiosk-card/` resources with a Repairs issue.
- **Card backends**: `backend: auto | kiosk | mass_queue | native`. On `kiosk`, the server's feature flags hide controls the user may not use.
- Lyrics send Music Assistant the provider copy of the track, never a library item (asking for a library track writes to MA's database).
- No allowlisted MA command is still `TODO-VERIFY`. The last three passed read-only checks against MA 2.10.9, and `capabilities.todo_verify` is empty. Confirmed: `music/genres/overview` (`item_id`, `provider_instance_id_or_domain`=`library`, `limit` per row), and `music/podcasts/library_items` / `music/audiobooks/library_items` (user impersonation; `summary: false` for resume fields). New feature flags: `genre_overview`, `podcast_library` and `audiobook_library`.
- `music/item_by_uri` always gets `allow_update_metadata: false`. The allowlist refuses `allow_update_metadata: true` on every command, and nothing is sent to MA.
- Lyrics fallback: when `music/item_by_uri` returns the library copy of a track that is in the library, the card skips it and never sends it to `get_track_lyrics`. With no provider copy, the card shows "No lyrics found", because it has no direct LRCLIB path.
- Lyrics are fetched and displayed through Music Assistant only, and never stored. Lyric text is no longer written to `localStorage`; only "not found" markers are kept (`jukebox-card:lyrics:v2`, 1 day), and the old v1 cache with lyric text is deleted on load.
- THIRD_PARTY_NOTICES.md now credits the icon path data (Google Material Icons, Apache-2.0, full text included). The README has a note on music licensing for public or commercial venues, and on lyrics being fetched live through Music Assistant, never bundled.
- Tests: `test/unit/backend.unit.mjs`, `test/kiosk.e2e.mjs` (against `dev/mock-kiosk.js`), and pytest for the integration (including a default guest: favourites allowed, `set_members` / `transfer` / `stop` refused, volume through `media_player` services).

### Changed
- **Guest defaults** (every non-admin user, or the listed guest users): `read`, `playback`, `queue` and `library`. Guests can now favourite and unfavourite; `speakers` (Music Assistant grouping: `set_members`, `transfer`, `stop`) is off by default, so guests can't regroup. Volume and mute are unaffected: the card sends them as `media_player` services, which need no class. Entries that already saved `guest_classes` in their options keep them; the defaults apply to new entries and to options without the key. Change it under Settings → Devices & services → Jukebox Kiosk → Configure.
- The build goes to `custom_components/jukebox_kiosk/www/` and is committed. The card's `customElements.define` calls are guarded so a second copy doesn't throw.
- Workflows: `hassfest.yaml`, `hacs.yaml` (integration) and `release.yaml` (tests, bundle freshness check, `jukebox_kiosk.zip`).

## 0.5.1 — 2026-10-31

Docs and repo housekeeping for HACS: MIT license file, HACS validation workflow, README restructure, developer docs. No card changes.

Docs, license and workflow housekeeping for HACS default-store inclusion. No card change and no version bump.

### Changed
- **LICENSE** is the standard MIT text only, with `Copyright (c) 2026 Randy Bell`. The SIL Open Font License paragraph that used to follow it is removed so GitHub can detect MIT. Bundled fonts (Inter, Plus Jakarta Sans) stay OFL-1.1; that is already recorded in `THIRD_PARTY_NOTICES.md`, and each family's `LICENSE-*.txt` ships next to the font files.
- **README** order is intro, screenshots, requirements, install, configuration, options, troubleshooting and license. Screenshot paths are absolute URLs on `main`. The duplicated changelog list is now a link to `CHANGELOG.md`. Maintainer build, dev harness, tests and release steps moved to `docs/DEVELOPMENT.md`. The "Open questions" section and personal setup notes are removed.
- **Install:** HACS custom repository for now (default-store listing is pending). HACS downloads the release assets into `/config/www/community/ha-jukebox-kiosk-card/` and does not unzip `jukebox-card-fonts.zip`. Custom fonts load only after that archive is unzipped into `fonts/` next to the JavaScript, or `font_base` is set. Otherwise the card uses system fonts.
- **Validate workflow** added at `.github/workflows/validate.yml` (`hacs/action`, category `plugin`, no `ignore`).
- **Release workflow** comment only: HACS installs the release assets, not `dist/jukebox-card.js` from the git tree.

## 0.5.0 — 2026-10-31

### Added
- **Speakers panel**, opened by tapping the header status. Responsive at 390x844, 1280x800 and 1920x1080. It opens in the middle of the card, between the header and the tab bar, so it works inside the 0.4.2 fitted height (including the compact `short` / `tiny` layouts): the tab bar stays visible and a tab tap closes the panel; the panel scrolls when it is taller than the room.
  - `speaker_mode: fixed` (default): a per-room volume mixer only; every call still goes to `entity`, so a 0.4 config makes identical calls.
  - `speaker_mode: dynamic`: "Play on" target chips (remembered per device), join / drop / move with Music Assistant only (`mass_queue.send_command` → `players/cmd/set_members`, `player_queues/transfer`; never HA `media_player.join` / `unjoin`), players read with `players/all`. Static MA sync groups are shown as fixed. Start / move warnings name the groups that would lose speakers.
  - Leader drop: `leader_drop: block` (default) or `allow` (MA hands off / re-forms the group).
  - Optimistic changes with timeouts, a toast on failure and Undo.
  - Per-room now-playing line.
  - `presets` (rooms + volumes + optional target).
  - `quiet_hours` volume cap (guests by default), applied to the panel and Now Playing sliders.
  - `large_buttons`.
- **Permissions** (`grouping`, `grouping_users`, `guest_access`): guests get volume only. This is a UI lock, not security.
- **Queue row icons** for users who may group: Play now (confirmation "Play this now? The current song will stop." → `player_queues/play_index`), Play next (`player_queues/move_item`, `pos_shift = (current + 1) − index`), Move up / Move down, and Remove (`player_queues/delete_item`, no dialog, "Removed <title>. Undo" for 5 s; Undo = `player_queues/play_media` option `add` + `player_queues/items` + `move_item`, and the toast says when the place can't be restored). Never on the playing row. On phones Play next and Remove stay inline and ⋯ opens an action sheet with the rest. Without `mass_queue_entry_id` the 0.4 mass_queue services are used.
- Editor: a **Speakers** section and `large_buttons` under Display.
- **Tab bar redesign (segmented bar).** The bottom tabs are now real buttons on one rounded translucent track: equal segments with hairline dividers, 16 px labels (labels ellipsize instead of wrapping on wide cards, wrap to two lines on phones), and the active tab is a solid white segment with dark text and icon. Hover, pressed (`scale(.97)`) and keyboard focus states use only colour / transform transitions. Short (`data-fit=short`) and tiny (`data-fit=tiny`, icon + label in one row, icons only on phones) layouts are compacted, and `large_buttons` keeps larger tabs there too (60 px short, 52 px tiny, 80 px otherwise).
- **Tab bar keyboard support** (roving tabindex): the active tab is the one tab stop (`tabindex=0`, the others `-1`), and ←/→/Home/End switch tabs and move the focus ring with them. Switching tabs from the keyboard also closes the Speakers panel.
- Dev mock of Music Assistant (`dev/mock-ma.js`, placeholder ids only) with the live MA behaviour: set_members, transfer, play_index, move_item (buffered items raise, out-of-range is a silent no-op), delete_item (buffered items ignored), play_media add, items.
- Tests: `test/unit/speakers.unit.mjs`, `test/speakers.e2e.mjs`, screenshots `test/shots-v050.mjs` (including the segmented tab bar at 1024x666 below the HA toolbar, 1280x800 and 390x844).
- `test/speakers.e2e.mjs` section P: every Play now path (row icon, a played row's icon, the phone ⋯ sheet, the 0.4 long-press menu, a row tap, and the 0.4-service fallback) only jumps playback to that item in place: Music Assistant's queue keeps the same items in the same order, the card's rows match it, and nothing but `play_index` / `play_queue_item` is sent (no `play_media`, replace, clear, move or delete).
- The queue's phone action sheet scrolls inside the card when it is taller than the room (short screens with `large_buttons`).
- `test/fit.e2e.mjs` section F6: the Speakers panel, large-button mode, the queue ⋯ sheet, the Undo bar and the Play-now confirm all stay between the header and the tab bar, with no page scroll and the tab bar fully visible, at 1024x666 / 1024x600 / 1280x720 / 1280x800 / 844x390 / 390x844 / 390x600 below the HA toolbar.

- **Matches live Music Assistant 2.10.9** (checked 31 Oct; mock `&live=1` gives the live timings):
  - Dynamic groups: MA's own default member list (`config/players/get` → `group_members`) is offered as an "<Group> default" preset chip next to the card presets; if the config can't be read, only the card presets show. Current members still come from `players/all`.
  - Static groups never get `set_members` (MA answers 500 "does not support group commands").
  - HA entities carry `mass_player_id: null` and idle groups report another group's `active_queue`, so a target is matched to its MA group by name first and by `active_queue` only while it plays.
  - Dropping a group's leader: MA goes silent ~6 s before the next member leads; the panel says "Regrouping…" until it plays again (the header says "regrouping…" while a group buffers).
  - Queue: rows up to MA's buffered item (`player_queues/get` → `index_in_buffer`) are locked (no Play next / Remove, Move disabled, also in the long-press menu); Play next lands after the buffered row. If MA refuses a move (500 "already played/buffered") or ignores a delete, the toast says "That track is already loading" and the queue reloads.

### Fixed
- **Lyrics scrolled the wrong way when idle.** Lines now always move up, with new lines coming in from the bottom, on every surface. The Stage view no longer jumps down (a stale scroll position plus browser scroll anchoring made 177–185 of its moves go down). The screensaver now slides up instead of jumping (synced) or not moving at all (plain), because lines were replaced instead of kept and their flex sizing collapsed. Only `transform` is animated, with no blur; reduced motion and the `.rm` setting switch the slide off. Covered by direction tests on the overlay, Stage, Lyrics tab and screensaver, synced and plain (3+ line changes each, never down).

### Compatibility
- 0.4 configs load unchanged and make the same calls (fixed mode). Tapping a queue row and the long-press menu keep the 0.4 behaviour, except that the menu no longer offers Play next / Move / Remove on the track MA is already loading.
- Play now never re-sorts, replaces or clears the queue: it only moves playback to the chosen item (`play_index` / `play_queue_item`).

## 0.4.2 — 2026-10-31

Hotfix: the bottom tab bar was cut off on standard monitors.

### Fixed
- **Tab bar pushed below the fold.** The card was sized to the full viewport height (`100dvh`/`100vh`), but in a Home Assistant dashboard it starts below HA's fixed 56 px toolbar, so the tab bar ran 56 px past the bottom of the window (for example tabs at 643–722 px in a 1024x666 window). Viewport units grow with browser zoom-out, so zooming out (Cmd-minus) did not help. In 0.4.0 the page could still be scrolled to reach the tabs, but the wheel over the middle of the card is captured by its scroll areas (`overscroll-behavior: contain`, including the lyrics overlay once real lyrics load), so in practice the tabs could not be reached.
- The card now measures the space it really has: its top edge on the page against the visible viewport (`innerHeight`, `clientHeight` and `visualViewport`), re-measured on window and visual-viewport resize, orientation change, full screen changes, HA navigation, and a `ResizeObserver` on the page and the card's parent. The result is set as an internal CSS variable; there is no hard-coded toolbar height (HA's `--header-height` is only a fallback). Any padding below the card in a masonry or sections view is subtracted. Minimum height 320 px; safe-area insets are still respected. The `height` option still overrides it.
- In full screen and in kiosk mode with the toolbar hidden the card still fills the whole screen.
- Short viewports (under 700 px tall) get a slightly more compact header and tab bar, and under 560 px more compact again, so the header and tabs always stay fully visible while the middle shrinks or scrolls.
- Phones in landscape and other short, wide screens: the search keyboard sits beside the query and results instead of above them, so it is no longer clipped.
- Nothing changes at 1920x1080 (same layout, same large-screen zoom, same frame times).

### Tests
- New `test/fit.e2e.mjs` (`npm run test:fit`): the dev harness can emulate HA's toolbar, sidebar, kiosk mode and a masonry view (`?ha=toolbar|kiosk|masonry&sidebar=open|narrow|closed`). Checks that the header and every tab are fully visible and clickable with no page scroll on every tab (Search with the keyboard open) at 1024x666, 1280x720, 1366x768, 1440x900, 1280x800, 1920x1080, 390x844, 844x390, 820x1180, 1180x820 and 1024x600, with and without the toolbar and in full screen; with the sidebar open and closed; while resizing, rotating and hiding or showing the toolbar; and an emulated Mac Chrome check (1024x666, device scale 2, browser zoom 100 %, 80 % and 67 %). Screenshots go to `test/shots/v042/`.

## 0.4.1 — 2026-10-31

Credits, requirements and third-party notices, plus one small screensaver change.

### Changed
- **Screensaver lyrics status.** When screensaver lyrics are on but there are none to show, the screensaver now shows a small, translucent status line under the track info: "No lyrics", "Lyrics unavailable" or "Looking for lyrics…". It sits inside the drifting clock block, so it moves with the anti-burn-in drift (and the reduced-motion hop). It is hidden while lyrics are showing and when `show_lyrics` or `screensaver_lyrics` is off. Before, the screensaver showed nothing in these states.

### Docs and licensing
- README: new Requirements section (Home Assistant, Music Assistant and its integration, a Music Assistant player, mass_queue from HACS, and what works without mass_queue) and Credits section with a non-affiliation note.
- New `THIRD_PARTY_NOTICES.md`, generated by the build from `node_modules`: the bundled Lit packages (BSD-3-Clause) and the OFL fonts with their authors, each with its full license text. The release attaches it and also puts it in `jukebox-card-fonts.zip`.
- The minified bundle now keeps license comments (Lit's `@license` headers and a Jukebox Card banner).
- LICENSE: `Copyright (c) 2026 Randy Bell`; `package.json` gains `"author": "Randy Bell"`. Still MIT.
- Tests: e2e checks for the screensaver status line in each state; `test/shots-v041.mjs` takes its screenshots.

## 0.4.0 — 2026-10-31

### Added
- **Lyrics** from Music Assistant through mass_queue (`mass_queue.send_command`: `music/item_by_uri`, falling back to `metadata/get_track_lyrics`). Requires `mass_queue_entry_id`.
- Four lyrics surfaces sharing one store:
  - art overlay with a toggle at the top right of the art (remembered per device);
  - **Stage**: full-screen lyrics (Fullscreen API, WebKit fallback, fixed-overlay fallback); tap for controls and ✕, Esc closes;
  - a 5th **Lyrics** tab;
  - screensaver lyrics (previous / current / next line when synced, slow scroll when plain).
- Synced lyrics: current-line highlight and auto-centring from the interpolated position; **long-press** a line to seek (`media_player.media_seek`), with feedback. Taps do nothing.
- Plain lyrics: progress-proportional scroll, manual override, "Unsynced" chip.
- Radio: lyrics via `music/search` best match + `get_track_lyrics`; never seeks.
- States: "Looking for lyrics…", "No lyrics found", "Lyrics unavailable" (with Retry and a permission hint).
- Caching: memory LRU + localStorage keyed by URI (or artist|title for radio), 30-day positive / 1-day negative TTL, in-flight de-duplication, 60 s error back-off.
- Options: `show_lyrics`, `lyrics_tab`, `screensaver_lyrics`, `lyrics_seek`, `lyrics_offset_ms` (default 500); `default_tab: lyrics`.
- Editor: **Display** section with screensaver presets Off / 1 / 5 / 10 / 15 / 30 / 60 min plus Custom (any 0–1440 still loads; default 10), and a **Lyrics** section.
- Tests: lyrics unit tests (`test/unit/lyrics.unit.mjs`), lyrics end-to-end tests (`test/lyrics.e2e.mjs`), screenshots (`test/shots-v040.mjs`).

### Changed
- The editor no longer writes untouched defaults (`rooms: []`, `screensaver_minutes: 10`, lyrics switches) into YAML.
- The dev mock records read-only lyrics lookups in `window.__lyricsLog` instead of `window.__calls`.

### Compatibility
- Existing 0.3.x configs load unchanged; lyrics are on by default but need `mass_queue_entry_id`.

## 0.3.2
- Search results as list rows with Add to queue / Play next / Replace queue / Start radio; confirmations; detail pages with Play / Shuffle; phone layouts.

## 0.3.1
- Live API fixes: mass_queue track lists and paging, proxy-only player art, Radio Browser stations.
