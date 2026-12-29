# Jukebox Kiosk (`ha-jukebox-kiosk`)

A touchscreen Jukebox music player for Home Assistant

> This README covers the integration and the card bundled in it. Since 0.7.9 the card works only through the Jukebox Kiosk integration (or, with fewer features, the official Music Assistant integration); mass_queue support is gone.

Jukebox Kiosk is a Home Assistant integration that ships the **Jukebox Kiosk** card, a Lovelace card for a Home Assistant + Music Assistant jukebox kiosk. It also gives the card its own WebSocket API to Music Assistant.

- **One install.** Setting up the integration serves the card from `/jukebox_kiosk_static/jukebox-card.js` and loads it on every dashboard. You don't add a resource, and there are no font files to install.
- **Its own Music Assistant API.** The integration borrows the connection the official Music Assistant integration already holds and exposes it as `jukebox_kiosk/*` WebSocket commands. It forwards only an allowlist of Music Assistant commands, and every one is checked against the calling Home Assistant user (see [Permissions](#permissions)).
- **Every card feature through one integration.** Queue reading and editing (Play Now, Play Next, Move, Remove with Undo), album/artist/playlist/podcast track lists with server-side paging, lyrics, speaker grouping and transfer, and favourites.
- **Live updates.** Speakers and the Queue screen follow Music Assistant as soon as something changes, instead of the card checking over and over.

The card's element is still `custom:jukebox-card`, so existing dashboards keep working. Version history is in [CHANGELOG.md](CHANGELOG.md), and building and tests are in [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

## Screenshots

> Playlists, Albums and Radio start as tiles. Artists and Tracks start as rows. Each part of the card has its own Rows or Tiles setting. Since 0.8.0 the card follows your Home Assistant theme, so colors, corners and fonts come from the theme, in light and in dark. Since 0.8.4 Now Playing always follows the theme too: it has no album-art background and no option for one (album art is a background on the screensaver only).

> The pictures in this README show version 2.0.0 in a light theme and a dark theme, using Home Assistant's default theme and font. Playlists and Radio appear as tiles. Artists, Tracks and search results appear as rows. The header shows the selected player and how many speakers it uses, such as **Test Group · 3 speakers**. The Queue has no buttons on its rows. The Screensaver pictures show landscape. In portrait, the screensaver has a bigger track and a smaller clock.

**One Library tab, keyboard always open.** The on-screen keyboard stays open on every screen size. Below the search box is an **All sources** button. Tap it and a row opens under the box: All, Library, then each music service set up in Music Assistant. You can turn on more than one. The button names the ones you picked and gets Home Assistant's soft selected highlight while any is on. Tap it again to close the row. Big buttons pick Playlists, Artists, Tracks, Genres or Radio, and the one you are in has the soft selected highlight. A **Favorites** button (a heart) at the end of the category buttons shows favorites only. There is no Keyboard pill and no hide handle. An empty box lists your library; typing searches that category, library first.

| Library playlists as tiles, light theme | Library playlists as tiles, dark theme |
|---|---|
| ![Library playlists as tiles, light theme](https://raw.githubusercontent.com/randybell/ha-jukebox-kiosk/main/docs/library-light-090-1024x712.png) | ![Library playlists as tiles, dark theme](https://raw.githubusercontent.com/randybell/ha-jukebox-kiosk/main/docs/library-dark-090-1024x712.png) |

| Library, typing, light theme | Library, typing, dark theme |
|---|---|
| ![Library, typing, light theme](https://raw.githubusercontent.com/randybell/ha-jukebox-kiosk/main/docs/library-typing-light-090-1024x712.png) | ![Library, typing, dark theme](https://raw.githubusercontent.com/randybell/ha-jukebox-kiosk/main/docs/library-typing-dark-090-1024x712.png) |

| All sources open, light theme | All sources open, dark theme |
|---|---|
| ![All sources open, light theme](https://raw.githubusercontent.com/randybell/ha-jukebox-kiosk/main/docs/library-sources-light-090-1024x712.png) | ![All sources open, dark theme](https://raw.githubusercontent.com/randybell/ha-jukebox-kiosk/main/docs/library-sources-dark-090-1024x712.png) |

| Library search, Spotify only, light theme | Library search, Spotify only, dark theme |
|---|---|
| ![Library search, Spotify only, light theme](https://raw.githubusercontent.com/randybell/ha-jukebox-kiosk/main/docs/library-provider-light-090-1024x712.png) | ![Library search, Spotify only, dark theme](https://raw.githubusercontent.com/randybell/ha-jukebox-kiosk/main/docs/library-provider-dark-090-1024x712.png) |

| Now Playing, light theme | Now Playing, dark theme |
|---|---|
| ![Now Playing, light theme](https://raw.githubusercontent.com/randybell/ha-jukebox-kiosk/main/docs/now-light-090-1024x712.png) | ![Now Playing, dark theme](https://raw.githubusercontent.com/randybell/ha-jukebox-kiosk/main/docs/now-dark-090-1024x712.png) |

| Queue, light theme | Queue, dark theme |
|---|---|
| ![Queue, light theme](https://raw.githubusercontent.com/randybell/ha-jukebox-kiosk/main/docs/queue-light-090-1024x712.png) | ![Queue, dark theme](https://raw.githubusercontent.com/randybell/ha-jukebox-kiosk/main/docs/queue-dark-090-1024x712.png) |

| Screensaver, light theme | Screensaver, dark theme |
|---|---|
| ![Screensaver, light theme](https://raw.githubusercontent.com/randybell/ha-jukebox-kiosk/main/docs/screensaver-light-090-1024x600.png) | ![Screensaver, dark theme](https://raw.githubusercontent.com/randybell/ha-jukebox-kiosk/main/docs/screensaver-dark-090-1024x600.png) |

The Screensaver looks the same in both themes: the current art fills the background, with white text. Only its font comes from the theme.

## Requirements

- **Home Assistant 2026.11.0** or newer.
- **[Music Assistant](https://music-assistant.io)** 2.10 or newer, and the official **Music Assistant** integration (`music_assistant`) set up in Home Assistant. Jukebox Kiosk uses that integration's connection, so it has no server URL or token of its own.
- **A Music Assistant player** to play to. Group players such as `media_player.test_group` work too.
- mass_queue is **not** used. The card no longer knows it; you can uninstall it.

> **Music licensing and lyrics.** Jukebox Kiosk plays whatever your Music Assistant providers give it; it ships no music and no lyrics. Personal streaming subscriptions are usually for private listening only, so a public or commercial venue (a bar, shop, gym or event) needs music services and performance licenses that cover public playback. Lyrics are fetched live through Music Assistant's metadata providers when you open them; they are never bundled, and the card keeps lyric text in memory only.

## Install

### Marketplace (custom repository)

1. Go to **Settings → Marketplace** and select **Add from link** in the upper-right corner. Enter `https://github.com/randybell/ha-jukebox-kiosk` (or `randybell/ha-jukebox-kiosk`) and select **Add**. The Marketplace works out the type by itself. Adding a custom repository needs a GitHub connection, and the Marketplace asks you to connect one if you haven't yet.
2. Open **Jukebox Kiosk** in the list and select **Install**, then **Install** again in the dialog. If Home Assistant asks for a restart (a repair under **Settings → System → Repairs**), restart it. New versions show up under **Settings → Updates**.
3. **Settings → Devices & services → Add integration → Jukebox Kiosk**, then choose your Music Assistant entry.
4. Add `type: custom:jukebox-card` to a dashboard (see [Configuration](#configuration)).

### Manual

Copy `custom_components/jukebox_kiosk/` (from the repository or the `jukebox_kiosk.zip` release asset) into `/config/custom_components/`, restart, then follow steps 3–4.

### Coming from the old Jukebox Card plugin (0.5.x)

The integration finds dashboard resources that point at the old card file and removes them, so the card doesn't load twice. Marketplace serves plugins from `/local/community/ha-jukebox-kiosk-card/jukebox-card.js`. Since 0.8.8 only the old card file itself counts, at that address or at the older Marketplace address `/hacsfiles/ha-jukebox-kiosk-card/jukebox-card.js`. Adding something like `?v=1` to the end of either address makes no difference. Other resources are left alone, even ones with a similar name. After removing the old resources, the integration raises a Repairs issue that asks you to remove the old **Jukebox Card** plugin under **Settings → Marketplace**. The issue stays, also across restarts, until the old plugin files are gone. YAML-mode resources can't be edited automatically; the Repairs issue lists the line to delete. Card configs keep working as they are. `mass_queue_entry_id` is ignored unless you set `backend: mass_queue`.

## Backends

The card picks its backend by itself; you don't set anything. The resolved backend is shown on the element as `data-backend`. There is no option for it (since 0.7.9); an old `backend:` line in YAML is ignored.

| Backend | Uses | Notes |
|---|---|---|
| picked automatically | `kiosk` if `jukebox_kiosk` is loaded, otherwise `native` | |
| `kiosk` | `jukebox_kiosk/*` WebSocket commands | Every feature. What the server doesn't allow for this user is hidden, or greyed in the hold pop-up (see below). |
| `native` | the official `music_assistant` services only | Search, Browse grid, transport, volume and playing music. No queue tab, track lists, lyrics or grouping. |

On the kiosk backend the card asks `jukebox_kiosk/capabilities` once per connection. It hides what the server reports as unavailable: Undo, the remove-favourite heart (`unfavorite`), grouping on the Speakers / Zones tab (`speakers`) and lyrics (`lyrics`). Queue actions are in the hold pop-up; the Queue rows have no buttons. When `queue_edit` is off, Move up and Move down stay in the pop-up, greyed, and do nothing — they are not hidden. Play Now, Play Next and Remove stay in the pop-up too. When `queue_play` is off, Play Now is greyed. When both are off, Play Now, Play Next, Move up, Move down and Remove are all greyed. Guests follow the same greying as admins: `queue_edit` off greys only Move up and Move down; Play Next and Remove still work when `queue_play` is on. The capabilities also carry the Music Assistant entry id (`ma_entry_id`), which is how the card finds Music Assistant for every user, admin or not.

## Permissions

Admins can do everything. In the integration's options (**Settings → Devices & services → Jukebox Kiosk → Configure**, form "Guest permissions") you choose:

- **Guest users**: these users get guest rights even if they are admins. This is handy for a kiosk login.
- **Treat every non-admin user as a guest** (default on): when this is off, non-admins get every class except `admin`.
- **What guests may do**: any of the classes below. `admin` can never be given to guests.

| Class | Allows | Guest default |
|---|---|---|
| `read` | queue, search, browse, lyrics | ✅ |
| `playback` | play and add music, jump in the queue | ✅ |
| `queue` | reorder, remove, undo, Clear queue (`player_queues/clear`, new in 1.2.0) | ✅ |
| `library` | favourite / unfavourite (hearts on Now Playing, item pages, More Info, and the radio station sheet), playlists | ✅ |
| `speakers` | Music Assistant grouping: join / drop speakers (`players/cmd/set_members`), stop playback (`players/cmd/stop`). | — |
| `admin` | reserved; no command needs it since 0.7.3 (the `jukebox_kiosk/raw` diagnostic command was removed) | never for guests |

**Volume needs no class.** Volume and mute (the Master Volume on Now Playing and the speaker mixer on the Speakers / Zones tab) are sent as Home Assistant `media_player.volume_set` / `volume_mute` services, not through the integration, so a guest without `speakers` keeps the mixer. Without `speakers` the card hides grouping and the server refuses `set_members`, `transfer` and `stop`.

**Existing entries keep their saved choice.** The defaults apply when the integration is added (they are written into the entry's options) and when the options have no `guest_classes` key at all. An entry that already saved a list, for example one added from an earlier 0.6.0 draft with read, playback, queue and speakers, keeps exactly that list until you change it under **Configure**.

The server enforces these on every command. Hiding a control in the card is a convenience only; the card's own `grouping` option is still not a security boundary.

**Not per user.** Music Assistant passes the Home Assistant user only on search, library listings and `play_media`. Recently played, favourites and recommendations are shared by everyone on the Music Assistant server.

## Checked Music Assistant commands

No allowlisted command in `MA_COMMANDS` (`custom_components/jukebox_kiosk/const.py`) is still marked `TODO-VERIFY`. Each one is confirmed by the `music-assistant-client` signatures, by a live read, or by a read-only check against Music Assistant 2.10.9. `jukebox_kiosk/capabilities` therefore returns an empty `todo_verify` list. The last commands confirmed, all with read-only checks, were:

- **`music/genres/overview`** takes `item_id`, `provider_instance_id_or_domain` (default `library`) and `limit`, which is applied per row (default 25). It returns rows for Artists, Albums, Tracks and Playlists, whose ids are `genre_<type>`.
- **`music/podcasts/library_items`** and **`music/audiobooks/library_items`** take `favorite`, `search`, `limit` (500), `offset` (0), `order_by` (`sort_name`), `provider`, `genre` and `played_only`. They also take the keyword-only arguments `summary` (default true), `collapse_collections` and `reachable_via`. Send `summary: false` when you need `fully_played` and `resume_position_ms`. Both commands pass the Home Assistant user to Music Assistant, like the other library listings.
- **`music/item_by_uri`** is read-only only while `allow_update_metadata` is false, so the integration always sends `false`. It refuses any other value, and it refuses `allow_update_metadata: true` on every allowlisted command. For a track in your library, this command returns the library copy (provider `library`), even when you ask with a provider URI.

**Lyrics.** On the kiosk backend the card never sends a library track to `metadata/get_track_lyrics`, because Music Assistant would write to its library. It uses the provider copy in the queue (`current_item.media_item`) instead. If that isn't there, it looks up each provider mapping with `music/item_by_uri`, without `allow_update_metadata`. If the lookup returns the library copy, the card skips it. The card doesn't fetch from LRCLIB directly, so when it finds no provider copy it shows "No lyrics found".

## Configuration

> The card reference below was written for 0.5.x. Wherever it still names a `mass_queue.*` action, read the matching `jukebox_kiosk/*` command: that is what the card sends since 0.7.9. Track lists are paged by the server 100 at a time.

**A new card starts with no speaker.** When you add the card, pick a Music Assistant player under **Player**. If you save without one, the card shows Home Assistant's error "Specify an entity from within the media_player domain". The card finds the Music Assistant entry through the integration, and the heart finds a way to favourite by itself.

**A player is required.** The card plays on the player you picked (`entity`), or on the one you select in the header (see Groups to play on). It never falls back to a player Music Assistant does not show. A card with no `entity`, or with an entity that is not a media player, shows Home Assistant's error "Specify an entity from within the media_player domain" until you pick a player. Before 0.8.6, a card with no `entity:` line quietly played on `media_player.everywhere`.

Add the card to a dashboard. A single **panel** view is the layout it is built for. Entity ids in the example are labeled `example:`. `entity` is required. Other keys you leave out use the defaults in [Options](#options).

```yaml
# Example configuration. Entity ids below are examples; replace them with yours.
views:
  - title: Jukebox
    path: jukebox
    type: panel
    cards:
      - type: custom:jukebox-card
        entity: media_player.test_group                # required; example: Music Assistant group player; the starting player
        rooms:                                         # example
          - { name: Room 1, entity: media_player.room_1 }
          - { name: Room 2, entity: media_player.room_2 }
          - { name: Room 3, entity: media_player.room_3 }
        screensaver_minutes: 10
        default_tab: now                               # now | speakers | browse | search (separate layout) | queue
        show_lyrics: true
```

The rest of this section is how each part of the card behaves.

### Themes

Since 0.8.0 the card follows the Home Assistant theme you use, the way Home Assistant's own cards do. 0.8.1 finished the job on light themes.

- **Colors, light and dark.** Text, backgrounds, lines and highlights come from the theme. Light and dark themes both work on every screen, also on themes with see-through cards. Buttons, chips, tags, the search boxes and the on-screen keyboard use Home Assistant's chip and input colors: a chip has an outline and no fill, a search box has Home Assistant's input fill, and the keyboard has no dark grey panel. A selected chip (the Library category, picked sources, the Queue choices) has Home Assistant's soft selected highlight, not a solid color. The tab you are on is marked the way Home Assistant marks the selected item in its own sidebar: a light tint of the theme's "sidebar selected" color (the main color by default) with that color for the label. The Play button, the playing row in the Queue, the heart and active shuffle and repeat use the theme's main color.
- **Corners, shadow and border.** The card takes them from the theme's card settings. The card draws no black shadows of its own (not on the cover, the Play button, the slider knob or the selected Library category); it uses Home Assistant's own card shadow only if your theme sets one. Pop-ups use the theme's dialog corners, shadow and maximum height, and they dim the screen behind them once, the way Home Assistant's own dialogs do. If your theme does not say how much, the card uses Home Assistant's own default (68% brightness); a theme that sets it, even to none, wins. Messages (toasts) look like Home Assistant's own.
- **Fonts.** The card uses the theme's fonts and its text sizes, weights and line spacing. With Home Assistant's default theme that is Roboto. The Inter and Plus Jakarta Sans fonts are no longer bundled, the `fonts/` folder is gone, and the card no longer downloads fonts. Titles and the clock look plainer than before. `font_base` no longer does anything, and since 0.8.9 it is no longer a setting at all; old setups that still have it keep loading, and you can remove it.
- **Now Playing title.** It can't be larger than the biggest size in Home Assistant's text scale (40 px with the default theme).
- **Now Playing.** It is a plain card in your theme's colors, like Library and Queue, and the cover shows in its own square. There is no background option for it any more (since 0.8.4, there are no Background or Large buttons settings in the card editor). An old config that still has `backdrop` or `large_buttons` keeps working: the card loads it without an error and ignores both keys, so you can remove them. Album art is a background on the screensaver only.
- **No picture.** A cover with no picture, and a radio station with no logo, show a plain square in the theme's main color. The colored radio-tower picture is gone.
- **Panels on Now Playing.** "Up next" is a solid theme card with theme text. Speaker volume sliders live on the Speakers / Zones tab, not on Now Playing.
- **Screensaver and Stage.** They stay black with white text. Only their font comes from the theme.
- **Card-specific color settings.** There are none. Old `--jb-…` style overrides (from a theme or card-mod) no longer have any effect. Change the colors in your Home Assistant theme instead.

After updating, the card looks different: fonts and colors now come from your theme, and Now Playing has no album-art background.

### Reduced motion

With `prefers-reduced-motion: reduce` (Android: Settings → Accessibility → Remove animations), the screensaver turns off its Ken Burns zoom and its continuous drift. To still protect the panel from burn-in, the clock block jumps to a new position every 60 s with no animation (`step-end`), cycling through 10 spots over 10 minutes.

### Large screens (1920x1080)

The layout is designed around a 1280x800 tablet. On larger screens the whole card is zoomed (CSS `zoom`, set from a `ResizeObserver`) so the art, text and touch targets grow, rather than spreading out with empty space. At 1920x1080 the zoom is 1.35, which gives the 1280x800 layout's proportions at full resolution. Popover menus correct their position for the zoom (`localRect` in `src/shared.ts`; test 15k). Use `scale: 1` to turn this off, or a number to force a size. A change to the Scale setting in the card's settings applies at once. When you leave the card and come back, the large-screen size is fitted again.

### Acting on a row

Since 0.9.0 the buttons on list rows (Add to queue, Play Next, Play Now, Start radio, Remove, Move up, Move down, More and a station's Play) are gone. To act on a track, tap it or press and hold it: both open the large pop-up with the choices. A station's **Play** is on the station panel: tap the station to open it.

What stays: the LIBRARY tag, and the Genres list arrow in the older separate-tabs Library (if you use it). Favourite hearts are not on Library tiles, Library list rows, or search results; they remain on an item's page, on **More Info**, on the station sheet, and on Now Playing.

### Now Playing

- **Art.** The card never loads the player's absolute `entity_picture` (`http://<ma-host>:8095/imageproxy?…` is mixed content on an https dashboard and unreachable off the LAN). It uses, in order: `entity_picture_local` (HA's relative `/api/media_player_proxy/…` URL), a relative `entity_picture`, the current mass_queue item's `media_image`, then the placeholder. The same order feeds Now Playing and the screensaver. Since 0.8.9 each picture is tried only once per track: if one fails to load, the card moves on to the next one, then the placeholder (on the screensaver, the no-art background), and starts fresh when the next track begins, so a picture that failed never keeps later covers blank. Item images are used only when they are https, `data:image` or relative, and, since 0.8.9, plain http when the dashboard itself is open over plain http. On an https dashboard plain http pictures are left out, because the browser would block them.
- **Display.** Now Playing is a plain card in your theme's colors, like Library and Queue, and the cover shows in its own square. The tab shows the art, title, artist · album, a provider badge from the URI scheme and **Playing on** with the name of the player your card is set up with. Since 1.6.0, **Playing on** is hidden unless you turn on **Playing on** in the editor's **Now Playing** section (`now_playing_show_playing_on: true`).
- **Seek bar.** Tap or drag it to send `media_player.media_seek {seek_position}`. The time label follows the drag.
- **Transport.** All transport calls target `entity` only:

  | Button | Call |
  |---|---|
  | Previous | `media_previous_track` |
  | Play / pause | `media_play` or `media_pause`, chosen from Music Assistant's live playback state when the live updates are in, otherwise from Home Assistant |
  | Next | `media_next_track` |
  | Shuffle queue | `shuffle_set {shuffle}` on the player the card is playing on (its Music Assistant queue) |
  | Repeat | `repeat_set {repeat}` on the same player. The button switches only between **Repeat off** and **Repeat entire queue**. There is no repeat-one in the cycle. If the player is already on repeat-one (set somewhere else), the button shows as pressed, labelled **Repeat single track**, and a tap turns repeat off. |

  Shuffle and repeat are queue settings: they always go to the active target (the group or the player your card is set up with), never to individual member speakers, and there is no per-track or per-row shuffle or repeat.
  Since 2.0.0, tapping Shuffle queue on Now Playing when there is no active queue shows "Nothing to shuffle. Play something first."
  Active shuffle and repeat use your theme's main color with a dot under them (on a solid main-color screen they use the theme's light text color); inactive ones are dimmer. The UI updates optimistically and reconciles when HA reports the new state.
- **Heart.** The heart adds the playing track to Music Assistant's favourites through the integration (`jukebox_kiosk/favorite_current`, needs the `library` class), or, on the native backend, presses the player's own Music Assistant "Favorite current song" button, found on the player's device. A filled heart removes it with `jukebox_kiosk/unfavorite_current`. When the card has no way to favourite, the heart is hidden. You can also add a favorite from an item's page, from **More Info**, and from the station sheet; there is no heart on Library tiles, Library list rows, or search results. There is no option for the Now Playing heart (since 0.7.9); an old `favorite_entity:` line in YAML is ignored.
- **Reconfiguring speakers.** When you drop the lead speaker of a group, it leaves the list at once and the card stays usable. While the group is coming back together, or when you add that speaker back, play and pause taps on Now Playing do nothing until that finishes.
- **Radio - Autoplay.** Since 0.9.1 an Autoplay indicator sits next to "Playing on"; since 0.9.2 it is called **Radio - Autoplay**. Since 0.9.3 it was a status pill only, the same size and lettering as the Playing on pill on the same row: it was filled with your theme's main color when Autoplay is on, and tapping it did nothing. Since 1.6.0 it works like the Queue's pill: a tap turns Autoplay on or off. It shows when the server supports Autoplay and the queue is active, and is hidden while a radio station or other live stream plays. Before 1.6.0, you turned Autoplay on or off on the Queue screen: tap the **Autoplay** pill to switch Music Assistant's Autoplay on or off, including while Repeat is on. The Queue's pill is also filled with your theme's main color when on. When Music Assistant offers a choice of where Autoplay picks music from, press and hold the pill to open the **Autoplay from** pop-up, which looks like the card's other pop-ups and ends with **Cancel** (**Back** while choosing a playlist); there is no separate arrow next to the pill. When Music Assistant keeps the queue going by itself, the Queue's Autoplay pill and the **Radio - Autoplay** pill on Now Playing both show clearly on (filled with the theme's active color) and cannot be tapped.
- **Autoplay and Repeat (2.0.0).** While Repeat is on, tapping Autoplay shows "Turn off Repeat to use Autoplay." Autoplay stays as it was. This works in the Header, on Now Playing and on the Queue tab. Turn off Repeat before changing Autoplay.
- **Now Playing controls (1.6.0).** The editor has a **Now Playing** section. **Music source**, **Autoplay** and **Master volume** are on by default. Turn one off to hide that part. In YAML these are `now_playing_show_source`, `now_playing_show_autoplay` and `now_playing_show_volume`.
- **Playing on (1.6.0).** The **Playing on** switch is off by default, so the "Playing on" pill is hidden. Turn it on to show the pill. In YAML: `now_playing_show_playing_on: true`.
- **Compact Narrow Card (1.6.0).** **Now Playing layout** offers **Full** and **Compact Narrow Card**. **Full** is the default. In YAML: `now_playing_layout: compact_narrow`.
  - The Compact Narrow Card shows a small artwork beside the title, artist and album. Below that is the progress bar, with the elapsed time and the remaining time. Previous, Play/Pause and Next are centered. A compact Master volume row sits at the bottom.
  - It has no Music source, Autoplay, "Playing on", Shuffle, Repeat, favorite heart, Lyrics, Full screen, Speakers button or Up next.
  - Turn off **Master volume** to hide its volume row.
  - While Compact Narrow Card is chosen, the editor shows **Music source**, **Autoplay** and **Playing on** off and unavailable. Your saved choices for **Full** are kept.
  - Any other layout value shows "jukebox-card: now_playing_layout must be one of full, compact_narrow."
- **Up next strip.** It shows the next queue item and "+ N more". Tapping it opens the Queue tab. On a card narrower than about 520 px the strip is left out; the Queue tab still shows what is next.
- **Volume:**
  - **The player's own slider** (the Master Volume, named after the player your card is set up with) stays on Now Playing and sends `volume_set` to `entity`. When the Speakers / Zones tab is showing, a **Speakers** button next to it opens that tab.
  - **Each speaker** lives on the Speakers / Zones tab and sends `volume_set {volume_level}` to **that speaker's entity only**. The tab also has a volume row for the whole player or group. It uses the same name as the selected pill in the header.
  - **Many speakers.** When the speakers don't fit on the Speakers / Zones tab, only the speaker list scrolls, in whole rows, and the theme scrollbar shows that there is more to scroll. The player's own slider on Now Playing stays put.
  - Slide sideways to change the volume: the slider waits for a short sideways movement before the number follows your finger. A tap, a stray touch or scrolling up and down does not change it. This applies to Now Playing and the Speakers / Zones tab; the seek bar is unchanged.
  - While you drag, the card sends at most one call every 200 ms, and always sends the final value on release.
  - Tapping a speaker icon sends `volume_mute {is_volume_muted}` to that entity. If Home Assistant is disconnected, the card keeps the last mute for each speaker and sends it once when the connection comes back, the same way volume already does.
  - The card never joins or unjoins players.
- **Layouts.** In landscape the art is on the left, sized from the actual size of its row so it stays a fitted square after the screen saver or Stage closes, or when the layout changes (for example full screen, turning the screen, or leaving the card and coming back). In portrait the art sits on top. Phone layout applies at ≤520 px. Since 0.7.12 the top bar, the tab bar and the Library layout follow the card's own width rather than the browser window's, so a narrow card in a wide window (such as the card editor preview) is laid out as a narrow card.

### Queue

- **Reading.** The queue comes from `jukebox_kiosk/queue_items {entity_id, limit_before: 1, limit_after: queue_limit (1–1000)}`, and the card follows Music Assistant's live updates instead of checking over and over. If the speaker is idle, or is playing from another source so there is no Music Assistant queue, the Queue screen says **Nothing queued on this speaker** instead of showing an error, and Autoplay is hidden.
- **Layout.** The previous track is dimmed. "Now playing" is the highlighted row, filled with your theme's main color, then a numbered "Up next" list. "+ N more in Music Assistant" appears when the queue is longer than the list. With **Show Queue as** set to Tiles (since 0.9.1), every track is a tile in one grid, **Tiles across** wide: the track playing now is highlighted, tracks already played are dimmed, and Up next tiles carry their number. Tap and press and hold work the same as on rows.
- **Tapping a row.** Since 0.7.13, tapping a track opens the same large pop-up as pressing and holding it (see below). Before that a tap did nothing. A radio station in the queue is the exception: tapping it still does nothing.
- **Row actions.** Tap or press and hold a track row to open the large pop-up. Since 0.7.12 it always lists **Play Now**, **Play Next**, **Move up**, **Move down** and **Remove**, in that order, then **More Info** (see the press-and-hold pop-up under Library), then **Cancel**. A choice that can't be used for that track stays in its place, greyed, and does nothing: for example Play Next and Move up on the track that is already next, Move down on the last track, and Play Now, Play Next, Move up, Move down and Remove on the track playing now. Guests get the same list and the same greying, including Play Now greyed on the track playing now. A radio station in the queue has no More Info.

| Queue press-and-hold options, light theme | Queue press-and-hold options, dark theme |
|---|---|
| ![Queue press-and-hold options, light theme](https://raw.githubusercontent.com/randybell/ha-jukebox-kiosk/main/docs/queue-popup-light-090-1024x712.png) | ![Queue press-and-hold options, dark theme](https://raw.githubusercontent.com/randybell/ha-jukebox-kiosk/main/docs/queue-popup-dark-090-1024x712.png) |

- **Search queue.** **Search queue** in the header opens a box and an on-screen keyboard that stays open. Since 1.4.0, `keyboard: system` opens the box without the on-screen keyboard, and the device's own keyboard types into it (see [Keyboard](#keyboard-140)). The list shows tracks whose title, artist or album contains what you type. Press and hold a track in the results (since 0.7.12), or tap it (since 0.7.13), to open the same pop-up as a normal Queue row, with the same choices and the same greyed-out rules. With a physical keyboard, typing goes into the search (since 0.7.13): letters, digits and punctuation are typed and Backspace deletes, so keys such as e, c, d, a and m no longer set off Home Assistant's own shortcuts (its search bar, Assist and so on). This applies only while Queue search is open on the Queue tab, and Esc is left to the card. **Done** closes the search and clears it.
- **Header.** The Queue tab badge shows how many items are left, and the header says how many are up next.
- **Autoplay pill (1.6.0).** The editor has a **Queue** section with an **Autoplay** switch, on by default. Turn it off to hide the Queue's Autoplay pill. In YAML: `queue_show_autoplay: false`.
- **Play Now, Play Next and Remove** go through `jukebox_kiosk/ma` with the MA queue id. They appear in the hold pop-up, not on the rows. When `queue_play` is off, Play Now is greyed in the pop-up and does nothing. When `queue_edit` is off, Move up and Move down stay in the pop-up, greyed; Play Next and Remove still work when `queue_play` is on, for guests as well as admins.
  - **Play Now** asks first, "Play this now? The current track will stop.", then sends `player_queues/play_index {queue_id, index: queue_item_id}`. It only moves playback to that item: the queue keeps its items and order, and nothing is replaced, cleared or moved. Guests get the same question, and Play Now is greyed on the track that is playing for them too.
  - **Play Next** sends `player_queues/move_item {queue_id, queue_item_id, pos_shift: (current + 1) − index}`, no dialog. It is greyed on the row that is already next, on the track playing now, and on tracks that have already played, for guests as well as admins. If MA has already buffered the next track it ignores the move and the card shows MA's order again.
  - **Move up / Move down**: no dialog.
  - **Remove** sends `player_queues/delete_item {queue_id, item_id_or_index: queue_item_id}`, no dialog, and shows "Removed <title>. Undo" for 5 s. Guests get the same Undo. **Undo** re-adds the track's URI (`player_queues/play_media {queue_id, media: uri, option: add}`), finds the new row (`player_queues/items`) and moves it back (`move_item`). If it can only be re-added at the end, or not at all, the toast says so. When `queue_play` is off and `queue_edit` is on, Remove has no Undo. Remove is greyed on the track playing now, on tracks already played, and on the track Music Assistant is already loading. You can also Remove a track from Library or Search even when it is further down than the first 1,000 upcoming tracks. Queue actions use the queue that is playing now, and Undo pages the rest of the queue.
  - A choice that cannot be used stays in the pop-up, greyed. It is not hidden.
  - The track Music Assistant is already loading (the one after the playing track, near its end) can't be moved or removed: Play Next, Move up, Move down and Remove are greyed in the pop-up. If MA refuses a move anyway the toast says "That track is already loading, so it can't move right now."; a refused or ignored Remove says "That track is already loading, so it can't be removed right now." The queue reloads either way.

### Speakers (0.5.0)

- **Speakers / Zones tab.** When the card is set up with more than one speaker (the Player and the Speaker volume sliders), a **Speakers / Zones** tab sits immediately after Now Playing. It replaces the Speakers pop-up completely: that pop-up is gone. The bottom bar and the **Speakers** button next to Master Volume on Now Playing open the tab, not a pop-up (the header pill no longer does). With only one speaker set up there is no tab and no pop-up. If a saved start tab of `speakers` cannot be shown the card opens Now Playing instead. Now Playing keeps only the Master Volume (the player's own slider and its mute). Speaker sliders, a volume row for the whole player or group, and grouping are on the tab. That volume row uses the same name as the selected pill in the header. The tab does not show a title row, a small status line, or Play on chips; the header pills stay at the top of the card. On a full-size card the speaker list can show up to three columns, then two, then one, and it scrolls in whole rows. A quick tap on a speaker row does nothing (the mute button and the slider still work). When the card can group speakers, press and hold a speaker, or use the context menu, to open the same press-and-hold sheet as Library and Queue. It lists Join and Drop; the ones that don't apply right now stay in place, greyed, and do nothing. **Stop Playback** and **Clear queue** come after them, just above **Cancel**, when they apply (see below). A speaker that is already in another group gets Join; it adds that speaker, and the question to confirm uses Add. A speaker in the group shows as **In** <group>. A speaker that leads shows as **Leads** <group> with the track after it, the same under every pill. A speaker you did not name in the card shows its Music Assistant name. You can't change a speaker's volume while it plays or is paused in another group. A speaker on its own stays adjustable. A speaker that isn't working reads **Not Available** on its row. You can't change its volume or mute. The count in the header includes the other speakers synced to a leading speaker, not just that one speaker. The tab and the header count tell whether a speaker is in the group by the track that is playing, not only by its title, so two different tracks with the same name are not mixed up. Short grouping messages (the top-right chip, Undo, and the optional “ask before dropping” confirm) are not the old Speakers pop-up; they stay, and they keep the same look and maximum height as the card's other pop-ups.
- **Music Assistant is offline.** When Home Assistant loses its connection to Music Assistant, the header shows **Music Assistant is offline**. The speaker button in the header, the Speakers / Zones tab, the Master Volume on Now Playing, the Up next strip, and the Queue screen are greyed out and can't be used. Library and Search are unchanged. When Music Assistant comes back, the card reloads the speakers and the queue so they match what is playing now. Since 2.0.0, if Music Assistant goes offline, the card keeps the player name it last received from Music Assistant.
- **Header pills and More (1.2.0).** The header shows a row of player pills on every tab: the players that are playing or paused, plus the selected one even when it has stopped, in name order. The selected pill is in the active color with its name and speaker count; a group has a group icon and a single speaker a speaker icon. A tap on any pill only selects that player; nothing opens. Every tab, the queue and what you play follow it, and the card remembers it on this device. Pills that don't fit on the one row are listed under **More**. Since 1.6.0 the header row never wraps, so **More** always stays on that one row.
- **Play on (1.2.0).** The top row of the pop-up for a library item (Library, Search, item pages; a tap on a station opens the same pop-up, and its **Open** choice opens the station sheet) shows **Play on:** and the selected player's name, and opens the list of the card's players in the same pop-up. Picking a player asks first: **Play “<item>”?** with **Cancel** and **Play on <player>**. Only that button selects the player, plays the item there and closes the pop-up; Cancel, Esc or a tap outside changes nothing. The row shows once Music Assistant's player list is in.
- **Stop Playback and Clear queue (1.2.1).** Press and hold a speaker on the tab. **Stop Playback** and **Clear queue** are the last two rows above **Cancel**, in that order. They show only on a speaker that leads its group or plays alone, and only while it plays or is paused. **Stop Playback** stops the music. **Clear queue** empties the queue that speaker plays now and stops it, with no question first. It is hidden when that queue has no tracks. Clear queue needs the 1.2.0 integration: the 1.1.0 integration refuses `player_queues/clear`, and the card then says **Couldn't clear the queue**.
- **Groups to play on.** The `targets` setting, first in the editor's Speakers section. It lists the players the card may play on; empty means every player Music Assistant shows. The pills, More and Play on use this list, with Music Assistant's names.
- **Joining and dropping.** (Every card works this way since 1.2.0.) Joining and dropping use Music Assistant only: `jukebox_kiosk/ma` with `players/cmd/set_members` and `player_queues/transfer` (never `media_player.join` / `unjoin`). The target is remembered per device. Players come from Music Assistant's live updates. A static MA sync group is shown as fixed (no join/drop). Each speaker shows what it is playing. Changes are optimistic and time out. Every grouping message (joined, left, Regrouping…, errors, Undo) appears in one small status chip at the top right, under the header clock; it never covers the rest of the card, hides itself after about 4 s, and a new message replaces the old one. **Undo** in the chip works while it shows. Errors use the same chip in an inverted (white) style and stay a little longer. Drops happen from the hold pop-up, with no centred dialog unless you ask for one; a question that does need an answer (adding a speaker from another group, or the last speaker) is asked in the chip with one action button and ✕, and ignoring it does nothing. `confirm_drop: true` brings back the centred dialogs. Any speaker can be dropped and re-added, including the one that leads the group: it leaves the list at once and the card stays usable. The card asks Music Assistant to remove it from the group (`players/cmd/set_members` on the group, never an ungroup of the speaker). While the group is coming back together, or when you add that speaker back, play and pause taps on Now Playing do nothing until that finishes. `leader_drop: block` keeps the leading speaker in the group; drop the other speakers first. The last speaker in a group can't be dropped (MA would stop and dissolve the group): choosing Drop shows "<Speaker> is the last speaker in <Group>" in the chip, next to **Pause**; Pause keeps the speaker and the queue, and "<Group> paused" with **Undo** resumes. While the group is idle, Join stays in the hold sheet, greyed, until you start playback.
- **Status chip text (2.0.0).** On the Speakers tab, error messages and short questions in the status chip wrap onto more lines. You can read the full text. The chip no longer puts a separator dot between the message and its **Undo** or **Add** button.
- **Permissions are a UI lock, not security.** `grouping` / `grouping_users` / `guest_access` only hide or disable controls in this card. Anyone with dashboard access can still call the same services from elsewhere in Home Assistant. Use HA users and dashboards to restrict access.
- **Editor:** a Speakers section. The Start tab list includes **Speakers / Zones** (right after Now Playing) only when that tab is shown. If a saved start tab of `speakers` cannot be shown, the card opens Now Playing instead. It lists Groups to play on (first), who may change speakers, extra people, everyone else, **Removing the main speaker from a group** ("Allow: the music keeps playing on the other speakers after a short pause" / "Don't allow: drop the other speakers first") and the ask-before-dropping switch.

| Speakers / Zones tab with speaker volumes, light theme | Speakers / Zones tab with speaker volumes, dark theme |
|---|---|
| ![Speakers / Zones tab with speaker volumes, light theme](https://raw.githubusercontent.com/randybell/ha-jukebox-kiosk/main/docs/speakers-light-090-1024x712.png) | ![Speakers / Zones tab with speaker volumes, dark theme](https://raw.githubusercontent.com/randybell/ha-jukebox-kiosk/main/docs/speakers-dark-090-1024x712.png) |

### Library (search and browse in one tab)

- **One tab.** Since 0.7.2 the **Library** tab (`library_label`) is where you browse and search; there is no Search tab and no tile home by default (`library_layout: combined`).
- **Show search box (1.6.0).** The editor's **Library** section has **Show search box**, on by default. Turn it off to hide the search box on the combined Library tab. The category buttons stay. In YAML: `library_show_search: false`.
- **Search box, with All sources below it.** The box uses the on-screen keyboard and searches on every keystroke (see [How search behaves](#how-search-behaves)). Since 1.4.0, `keyboard: system` uses the device's own keyboard here instead (see [Keyboard](#keyboard-140)). **All sources** sits below the box. Tap it to open a row under the box: **All** (the usual choice), **Library**, then the music services set up in Music Assistant, using the names you gave them. A service that is not available is left out. On a tall screen the row wraps when there are many. On a phone or a short screen like 1024x600, it stays on one line that scrolls sideways. It does not cover the screen. Tap **All sources** again to close the row.
  - **Picking more than one.** Tapping a service while All is on selects just that service. Tapping more adds them. Tapping a selected one turns it off. When none is left, it goes back to **All**. Tapping **All** clears the others. While any are picked, the button gets Home Assistant's soft selected highlight. On a larger screen the button shows the names (shortened if they do not fit); on a phone it says **All** or how many are on. The open row never shortens a name. On one line, scroll it sideways to see the rest. The line under the box is hidden. With `library_keyboard: tap`, and on the separate Search tab, a larger screen shows the names on the button (for example "Apple Music + TuneIn"), shortened if they do not fit, a phone says **All** or how many are on, and the line under the box names the selection.
  - `search_sources: false` hides the button and the row.
- **Category buttons.** Big buttons with an icon and a name: Playlists (where the tab opens), Artists, Tracks, Radio, and Genres when Music Assistant can search genres (Genres is in the default `library_categories` row). The one you are in has the soft selected highlight. Albums, Podcasts and Audiobooks appear only if you list them in `library_categories`, which also sets the order. Radio and Podcasts stay separate buttons.
- **Favorites.** On the library list (nothing typed, and All or Library chosen) a **Favorites** button (a heart) sits at the end of the category buttons. It shows favorites only; it does not add a favorite to a row or tile. There is no sort button (since 0.7.9): lists keep their usual order, A–Z, and radio stations most played first. The heart is hidden while you are typing, while a music service is chosen, while Search in an artist or album is on, or on a detail page. Favorites is no longer a chip in a bar above the list.
- **Empty box, All or Library alone:** the library list of the selected category. The Genres list (on the combined tab when the backend can search genres, and on the older separate-tabs Library layout) comes from `music/genres/library_items`. There is still no genre page. Tapping a genre adds a genre filter, shown as a removable **Genre: <name>** chip with **Clear filters**; the results are that genre's artists, albums and tracks in your library. Words you typed to find the genre are cleared; typing again searches inside the genre. The status line says the search is in your library only. With `search_filters: false`, a genre row or tile is plain text and does nothing.
- **Typed text:** results for the selected category and source only. With **All**, library matches come first ("In your library"), then provider results ("From your providers"); **Library** shows library matches only; providers send one `music/search` with all of them in `providers`; **Library** plus providers shows library matches first, then those providers.
- **Provider with an empty box:** one provider shows its folders (`music/browse <provider>://`, admins) or an inline hint "Type to search <provider>"; several providers show the inline hint ("Type to search Apple Music + TuneIn") — never a popup.
- **Filters.** "Search in <artist / album>" adds the artist/album chip and **Clear filters** next to the box. Tapping a genre adds a **Genre: <name>** chip the same way. While an artist filter is on, that artist's page shows **Clear filter by <artist>** with an X in place of **Search in <artist>** (or **Filter by <artist>**), and a tap clears only the artist filter: the page stays open and any typed text stays. Clear filters also empties the box and puts the source back to All. If the All sources row is open, it stays open. The screensaver, with `idle_clear_filters` on (the default), clears the same things and also closes that row.
- **Old configs.** `default_tab: search`, a saved Search tab or any "search" shortcut opens the Library tab with the keyboard up. `library_home: true` from 0.7.1 is ignored (no tiles). `library_layout: separate` brings back the 0.7.1 Library + Search tabs (tile home with `library_home: true`, the 0.7.1 chip row). On that Search tab the source buttons stay in a row under the box.

| Library artists, light theme | Library artists, dark theme |
|---|---|
| ![Library artists, light theme](https://raw.githubusercontent.com/randybell/ha-jukebox-kiosk/main/docs/library-artists-light-090-1024x712.png) | ![Library artists, dark theme](https://raw.githubusercontent.com/randybell/ha-jukebox-kiosk/main/docs/library-artists-dark-090-1024x712.png) |

| Search in Abba with the Artist: Abba chip, light theme | Search in Abba with the Artist: Abba chip, dark theme |
|---|---|
| ![Search in Abba with the Artist: Abba chip, light theme](https://raw.githubusercontent.com/randybell/ha-jukebox-kiosk/main/docs/library-artist-clear-light-090-1024x712.png) | ![Search in Abba with the Artist: Abba chip, dark theme](https://raw.githubusercontent.com/randybell/ha-jukebox-kiosk/main/docs/library-artist-clear-dark-090-1024x712.png) |

| Genre: Jazz filter, light theme | Genre: Jazz filter, dark theme |
|---|---|
| ![Genre: Jazz filter, light theme](https://raw.githubusercontent.com/randybell/ha-jukebox-kiosk/main/docs/library-genre-filter-light-090-1024x712.png) | ![Genre: Jazz filter, dark theme](https://raw.githubusercontent.com/randybell/ha-jukebox-kiosk/main/docs/library-genre-filter-dark-090-1024x712.png) |

| Library track rows, light theme | Library track rows, dark theme |
|---|---|
| ![Library track rows, light theme](https://raw.githubusercontent.com/randybell/ha-jukebox-kiosk/main/docs/library-tracks-light-090-1024x712.png) | ![Library track rows, dark theme](https://raw.githubusercontent.com/randybell/ha-jukebox-kiosk/main/docs/library-tracks-dark-090-1024x712.png) |

#### Library list details (all layouts)
- **Categories.** On the combined tab the buttons are the ones above. On the separate Library tab the chips are Playlists, Albums, Artists, Tracks, Radio, Podcasts and Audiobooks.
  - Each call is `music_assistant.get_library {config_entry_id, media_type, favorite?, limit, offset, order_by}` with `return_response`.
  - At start the card makes one `limit: 1` call per category and **hides the categories that are empty**, such as Radio, Podcasts and Audiobooks when the library has none.
- **Favorites and sort.** On the combined tab there is only the **Favorites** button (a heart) at the end of the category buttons, and no sort button (since 0.7.9). On the separate Library tab they stay in the bar above the list: a **Favorites** toggle, and a sort chip. The cycle is A–Z (`name`), then Recently added (`timestamp_added_desc`), then Recently played (`last_played_desc`). Radio starts on Popular (`play_count_desc`; `get_library` has no popularity order, so this is your own play count), then A–Z, Recently added and Recently played. Genres use A–Z and Recently added, and have no Favorites control.
- **Layout: rows or tiles.** Since 0.9.1 each part of the card has its own Rows or Tiles setting (`library_views`): each Library button (Playlists, Artists, Tracks, Genres, Radio, Albums, Podcasts and Audiobooks), the Queue, Discover, artist pages, album pages, playlist pages and search results. In the editor each one is **Show … as** (for example **Show Playlists as**), with the choices **Rows** and **Tiles**.
  - On a new setup, Playlists, Albums and Radio start as Tiles. Everything else starts as Rows.
  - **Rows** are list rows: a small square cover, the title, the line under it (such as the artist or the owner), the source badge, and an arrow where a tap opens a page. Rows have no row buttons and no favourite heart. A tap or a press and hold does the same as on the matching tile.
  - **Tiles** are big covers in a grid. `library_columns` (**Tiles across** in the editor) sets how many tiles go across: a whole number from 1 to 8, default 3, and the card shows exactly that many. It counts for every part set to Tiles, and the editor always shows it. A number outside the range is brought to the nearest end (0 becomes 1, 9 becomes 8), a number with decimals is rounded (4.4 becomes 4), a number written in quotes such as "4" is accepted, and anything else, including an empty value, counts as 3. The editor does the same and drops a value that is not a number.
  - The Radio setting covers Favorites, More stations and the online Radio Browser station lists. The folders in Radio Browser stay rows. Podcast pages and the optional Library home screen stay as they were.
  - Queue as Tiles: every track in the queue is a tile in one grid. The track playing now is highlighted, tracks already played are dimmed, and the tracks under Up next carry their number.
  - Discover as Rows shows each Discover row as a list; as Tiles, as a grid. The side-scrolling strips of covers are gone. In both, Continue listening shows how far you are into each podcast episode or audiobook with a progress bar that is easy to read on any cover. In search results as Tiles, artists are round.
  - Older setups: the 0.7.20 `library_view` setting is not changed or removed. While it is set, all eight Library buttons follow it, unless you pick a different choice for one of them. It does not change the Queue, Discover, pages or search results. Saving in the editor stores only the choices you changed. A value other than `rows` or `tiles` is ignored. No setting stops the card from loading, whatever is typed.

  ```yaml
  library_views:
    playlist: tiles       # playlist, artist, track, genre, radio, album, podcast, audiobook,
    queue: rows           # queue, discover, artist_page, album_page, playlist_page, search
    discover: tiles
  library_columns: 4      # tiles across, 1 to 8, default 3
  ```

  Pages are cached per category, favorite and sort, and load more on scroll.
- **Tap never plays.** Artists, albums, playlists (and podcasts) open the detail view described under Search, with the same buttons and confirmations. On album, artist, playlist and podcast pages a tap or a press and hold on a track or episode opens the large pop-up (since 0.7.20; see below). On an artist page, press and hold an album row to open the pop-up for that album. **A tap on a track in the Tracks list opens the large pop-up** (since 0.7.13), the same one that pressing and holding the row opens, in both the combined and the older separate-tabs Library layout. The old small menu is gone for tracks. A tap on a track also opens the pop-up in Search results and in the Queue, and on track tiles in Discover rows. Since 0.7.20 a tap or a press and hold on a track or podcast episode on an artist, album, playlist or podcast page opens it too. It lists Add to queue, Play next, Play now, Start radio and More Info, then Cancel, the same as in the Tracks list (there is no Remove), and Play now and Start radio still ask first. A podcast episode has no Start radio. A radio station row on those pages is still only highlighted by a tap. A tap on a station opens the station panel with its details, a heart where allowed, Play and Close; Play asks "This will replace your queue" (Cancel / Play) when the queue has tracks. **Press and hold** (since 0.7.10) opens a large options panel with the item's art and name: Open (when the item has a page), Add to queue, Play next, Play now, Start radio, and Cancel. Since 0.7.12 Start radio is always listed on track, album, artist and playlist pop-ups; when that item can't start a radio it stays in its place, greyed, and does nothing. Podcast, episode and audiobook pop-ups have no Start radio. Tracks, podcast episodes and audiobooks also get **More Info**, just above Cancel (since 0.7.12). More Info changes the same pop-up to a details view; **Back** returns to the choices. It shows only what Music Assistant already sent with the item, and leaves out any line that is unknown. Tracks show Album, Year, Length, Source and Quality. Podcast episodes show Show, Episode (the episode number), Published (a date such as "Nov 1, 2026"), Length, Left, Source and Quality. Audiobooks show Author, Narrator, Publisher, Published, Length, Left, Source and Quality. Left is the time remaining, and only appears once you're partway through; it reads "Played" when the episode or book is finished. Episodes and audiobooks show no description. More Info is greyed and does nothing when no line other than Source has anything to show (a source on its own doesn't count). Album, artist, playlist, whole-podcast and station pop-ups have no More Info, and More Info is not a button on the rows. Stations get Open, Play now and Cancel. Since 0.7.12 every pop-up is only as tall as its buttons need and stays between the top bar and the bottom tab bar, with one shared button and text size, so all pop-ups look alike. The press-and-hold pop-up uses the same height ceiling as the others (the smaller of that ceiling and the space between the bars). If the choices would not fit, the buttons never shrink below 48 px; the art, text and gaps shrink instead. Tap outside the panel or Cancel to close it.
- **Shuffle in the press-and-hold menu (2.0.0).** Press and hold a playlist, album or artist in Library. The menu has **Shuffle** right after **Play now**. Search results and albums on an artist page have the same choice. It opens the same Shuffle pop-up as the **Shuffle** button on the item's own page.
- **Scrolling in the press-and-hold menu (2.0.0).** In Library, Search and on item pages, the menu shows whole rows. When there are more choices than fit, a visible scrollbar shows that you can scroll. **Cancel** stays fixed at the bottom.
- Tapping an audiobook in Library → Audiobooks opens a menu with Play Now, Play Next, Remove and Cancel.
- **Radio.** Browse > Radio lists `get_library {media_type: radio}`. Favorites appear first, followed by other library stations. If there are none, the card shows "No stations yet" with a **Search stations** button and a hint to search by name; it no longer fills the grid with a search for "radio". With `radio_favorites_only`, only favorites appear, and an empty list says "No favorite stations yet". Station names are trimmed (Radio Browser pads some with tabs), every station has a **Radio** badge, and a station with no logo or a dead logo gets a radio-tower image. A tap does not play the station: it opens the station panel with its details, a heart where allowed, Play and Close. Play asks "This will replace your queue" (Cancel / Play) when the queue has tracks, then sends `play_media {media_id: radiobrowser://radio/…, media_type: radio, enqueue: replace}` to your player (`entity`), never with `radio_mode`.
- **Drill-down.** Tapping an artist, album or playlist tile (since 0.9.3 tiles have no › button), the › arrow at the end of their rows, or Open in the menu opens a detail page:
  - a back button, Play, Shuffle, Add to queue and Start radio (`radio_mode: true`, tracks / artists / albums only), and a track list. Tapping or pressing and holding a track opens the pop-up (since 0.7.20; before that a tap only highlighted the row).
  - tracks come from `jukebox_kiosk/item_tracks {uri, page, page_size: 100}`. Each row shows its duration, and the header shows the count and total time ("9 tracks · 43 min", with "+" while more pages may follow)
  - long lists are paged by the server: the next page loads when you scroll to the end or tap **Load more tracks**
  - since 1.2.2 an artist page gets its albums from `jukebox_kiosk/item_albums {uri}`, newest release first, and its top tracks from `jukebox_kiosk/item_tracks`. It asks Music Assistant for that artist, not a search by name
  - without the integration (native backend), albums and artists fall back to a search, labelled "matched by search", and playlists show a note that the integration is needed
  - if an artist page can't load both lists, it says "Couldn't load this artist. Check Music Assistant." with **Retry**. If one list fails, the other still shows, and the failed list has its own error and **Retry**. An older integration that can't list an artist's albums shows "Couldn't load the albums. Update the Jukebox Kiosk integration."
- **Search's Open action** jumps to the same detail page.
- **Target.** Every `play_media` goes to the selected player: the one picked in the header pills or in a Play on row, else the one you used last on this device, else the `entity` setting. The speaker slider players are volume targets.

| Library radio stations as tiles, light theme | Library radio stations as tiles, dark theme |
|---|---|
| ![Library radio stations as tiles, light theme](https://raw.githubusercontent.com/randybell/ha-jukebox-kiosk/main/docs/library-radio-light-090-1024x712.png) | ![Library radio stations as tiles, dark theme](https://raw.githubusercontent.com/randybell/ha-jukebox-kiosk/main/docs/library-radio-dark-090-1024x712.png) |

### Favourites (hearts)

*(0.7, 1.0.1)* With the Jukebox Kiosk backend, there is no favourite heart on Library tiles, Library list rows, or search results. You can still add a favorite from an item's page (the header and the track rows), from **More Info** (a round heart in the header, on the Queue, on Tracks, and in search), from the station sheet, and from Now Playing. A filled heart means the item is a Music Assistant favourite; tapping it adds or removes it through the integration (`music/favorites/add_item` / `remove_item`). Every heart for the same item updates at once.

- Needs the `library` permission class. Without it the hearts are hidden, including the one on Now Playing.
- No confirmation when you remove a heart. The heart flips immediately; if Music Assistant refuses or the call fails it flips back and the top-right status chip shows the error (with ✕). Successful changes show a short "Added … to favorites" in the same chip. There are no popups in the middle of the screen.
- `hearts: false` hides the hearts on item pages and **More Info**. It does not hide the Now Playing heart. The station sheet still has a heart.

| Library Radio with the favorites heart filter, light theme | Library Radio with the favorites heart filter, dark theme |
|---|---|
| ![Library Radio with the favorites heart filter, light theme](https://raw.githubusercontent.com/randybell/ha-jukebox-kiosk/main/docs/library-favorites-light-090-1024x712.png) | ![Library Radio with the favorites heart filter, dark theme](https://raw.githubusercontent.com/randybell/ha-jukebox-kiosk/main/docs/library-favorites-dark-090-1024x712.png) |

### Screensaver

- **Start.** After `screensaver_minutes` with no touches or keys, a full-screen overlay appears: the current art with a slow Ken Burns zoom, and a big clock, date and the current track, all drifting slowly (240 s loop) to avoid burn-in.
- **Reduced motion.** No zoom and no drift; the clock block jumps to a new spot every 60 s instead.
- **Portrait.** Since 0.8.2, in portrait the track (title and artist) is bigger and the clock is smaller, so what is playing leads; the date is a little bigger and a long title may take two lines.
- **Landscape clock.** Since 0.8.8 the clock in landscape is 10% smaller than before, with or without lyrics on the screensaver. Portrait is unchanged.
- **Clock and date.** Since 0.8.9 the clock, in the top bar and on the screensaver, follows the 12-hour or 24-hour setting and the time zone in your Home Assistant profile, the same way Home Assistant shows times. The screensaver date uses your profile's language and time zone too. The clock changes right on the minute (it used to update every 15 s, so it could be up to 15 s late).
- **Wake.** A tap wakes it. The tap is swallowed, so it never presses whatever is underneath, and the overlay fades out over 350 ms.

#### Full-screen screensaver (1.9.0)

- **Turn it on.** In the card editor, open **Screensaver** and turn on **Cover full screen (whole dashboard)**. In YAML, set `screensaver_fullscreen: true`.
- **Default.** This option is off by default. The screensaver then covers only its own card.
- **What it shows.** The same screensaver covers the whole dashboard and appears above the other cards.
- **When it starts.** It starts after the time set in **Screensaver after**, which is 10 minutes by default. Tapping, clicking, scrolling and pressing keys anywhere on the dashboard restart that wait.
- **Close it.** Tap the screen to close it. Pressing a key on a keyboard also closes it. That first action only closes the screensaver. It does not press anything underneath.
- **Several cards.** Only one full-screen screensaver shows on a dashboard at a time. The first card to reach its time opens it.
- **Screensaver off.** Setting the screensaver time to `0` turns off both kinds of screensaver.
- **Standalone cards.** A standalone Header card and a standalone Keyboard card do not open this screensaver.

### TV screensaver page (1.3.0)

Since 1.3.0 the integration can show the Jukebox screensaver as its own web page for one player. A TV overlay that can open a web address, or any browser on your local network, can show it. The page needs no sign-in. The screensaver on the touchscreen kiosk is unchanged. Since 1.9.0, this page is called **Now Playing URL** in the settings. The address of the page is the same as before.

- **Turn it on.** Open **Settings → Devices & services → Jukebox Kiosk → Configure**. Turn on **Now Playing URL** and save. Before 1.9.0, this option was called **TV screensaver page on the local network**. It takes effect right away, with no restart. The option is off by default. While it is off, the page answers "Forbidden". Since 1.9.0, you can also turn it on from the card editor, in **Now Playing URL**.
- **Local network only.** Only devices on your local network can open the page. A request from outside your local network gets "Forbidden". Home Assistant Cloud remote access is refused too.
- **Address.** Open `http://<ha-host>:8123/api/jukebox_kiosk/tv?player=<player>`. `<ha-host>` is your Home Assistant address on the local network. `<player>` is a Music Assistant `media_player` entity id, such as `media_player.room_1`, or a Music Assistant player id.
- **Media Player Entity.** Since 1.9.0, `<player>` can also be a Jukebox Kiosk Media Player Entity, such as `media_player.jukebox_test`. The page shows the active speaker of that entity. When the active speaker changes, the page switches to the new speaker by itself, with its track, album art and lyrics. You do not need to reload the page.
- **No active speaker.** If the Media Player Entity has no active speaker yet, the page shows the clock and date on black. It shows the same screen when that speaker is unavailable. Once a speaker is active and playing, the page shows that speaker's music.
- **No lyrics.** Add `&lyrics=0` to the address to hide lyrics and the lyrics status line on that TV.
- **While playing.** The page shows the album art background, the clock, the date, the track and the artist, with the same slow drift as the kiosk screensaver. Synced or plain lyrics show when there are lyrics. The "Tap to close" line is not shown. Taps, clicks and keys do nothing.
- **While paused.** The same screen shows, with "Paused" after the artist.
- **While idle.** When nothing is playing, or the player is not available, the page shows a black background with the clock and date.
- **Unknown player.** If the player is missing or unknown, the page shows the clock and date on black.
- **Updates.** The page updates by itself every 2 seconds. A track change shows the new track, art and lyrics without reloading the page. If Music Assistant or Home Assistant is briefly unreachable, the last screen stays until it is back.
- **Clock.** The clock and date use Home Assistant's own language and time zone.

#### Copy the address from the card editor (1.9.0)

Open the card editor and expand **Now Playing URL**. It is the last section, below **Card height**.

- **Enable Now Playing URL.** This switch turns the page on and off. It is the same setting as **Now Playing URL** under **Settings → Devices & services → Jukebox Kiosk → Configure**. It applies to the whole integration and takes effect right away. If the change fails, the switch goes back and shows "Could not change Now Playing URL. Try again."
- **Player.** Pick a Music Assistant player or a Jukebox Kiosk Media Player Entity. It starts with the player the card is configured with. If the card has no player, it starts with the first player in the list. To make the page follow speaker switches, pick a Jukebox Kiosk Media Player Entity here.
- **Show lyrics.** This switch starts off. The address then ends in `&lyrics=0`. Turn it on to get an address that shows lyrics.
- **Copy.** Press **Copy** to copy the address shown below these settings. The editor shows "Copied". If copying fails, it shows "Could not copy. Select the address and copy it yourself." Open the copied address in a browser on your local network, such as the browser on a TV.
- **Not saved in the card.** The **Player** and **Show lyrics** choices in this section only change the address. They do not change the card's saved settings.

### Keyboard (1.4.0)

Since 1.4.0 the card has a **Keyboard** setting. You can use the built-in on-screen keyboard or the keyboard of the device. Since 1.5.0 there is a third choice, **Use the keyboard card** (see [Standalone Keyboard card](#standalone-keyboard-card-150)).

- **On-screen keyboard** (`keyboard: on_screen`) is the default. The card works as it did in 1.3.0. A card with no `keyboard` line uses this.
- **System keyboard** (`keyboard: system`) hides the built-in keyboard everywhere in the card. It also hides the "Keyboard" button that brings the on-screen keyboard back.
- **Where it applies.** System keyboard changes the search box on the combined Library tab and on the separate Search tab. It also changes **Search queue** on the Queue tab and **Filter** on the separate Library tab.
- **Typing.** With System keyboard, each of these boxes is a normal text field. Tap the box and the device's own keyboard opens. A physical keyboard works too. Letters keep the case you type them in.
- **Space.** The list fills the space where the on-screen keyboard was.
- **Clear button.** The ✕ button in the search box still clears the text. The ✕ button in the separate Library tab's filter box still clears the filter.
- **Enter and Esc.** On the Library and Search boxes, Enter searches the typed text again. Esc clears the text. On Queue search, Esc closes the search.
- **Visual editor.** Since 1.5.0, open the **Keyboard** section and pick **On-screen keyboard**, **System keyboard** or **Use the keyboard card** under **Keyboard type**. In 1.4.0 this was **Keyboard** in the **Search** section.
- **Keyboard display mode (1.6.0).** Since 1.6.0, **Keyboard display mode** also applies to the built-in on-screen keyboard on the Library tab, the Search tab, Queue search and the separate Library tab's filter. **Always on screen** keeps the keyboard in place. **Pop up on tap** hides it until you tap a search box. Then it slides up from the bottom of the screen. The hide handle closes it. A tap outside it or Esc also closes it. The typed text stays. This works with **On-screen keyboard**. **System keyboard** and **Use the keyboard card** are not changed by it.

### Flexible dashboard layouts (1.5.0)

Since 1.5.0 you can build your own jukebox dashboard from pieces. You can turn sections of a card on and off, put several jukebox cards on one dashboard, add a Keyboard card, and size each card on the Home Assistant Sections grid.

#### Sections

- **Switches.** Since 1.8.0 each editor panel has its own on/off switch in its header. **Header** has one. Each of the six tab panels has one: **Now Playing**, **Speakers / Zones**, **Library**, **Search**, **Queue** and **Keyboard**. Before 1.8.0 these switches were together in a **Sections** group.
- **Defaults.** Header, Now Playing, Speakers / Zones, Library, Search and Queue are on. Keyboard is off. In YAML these are `show_header`, `show_now_playing`, `show_speakers`, `show_library`, `show_search`, `show_queue` and `show_keyboard`.
- **Header.** Since 1.6.0, turn **Header** off to hide the top bar with the player pills. The card then starts with its content.
- **Off means gone.** A section that is off disappears from the card and leaves no gap.
- **One section.** When only one section is on, the bottom bar is hidden. The card shows that section only.
- **Search.** On the combined Library tab, Search is part of the Library tab. Turn **Search** off to make the Library tab browse-only, with no search box. Turn **Library** off and leave **Search** on to get Search as its own section.
- **Now Playing with other sections off.** When Speakers / Zones is off, the Speakers button on Now Playing is hidden. When Queue is off, the "Up next" panel on Now Playing no longer opens the Queue.
- **Start tab.** The **Start tab** list in the editor shows only the sections that are on. If the saved start tab is off, the card opens the first section that is on. Since 1.8.0, **Start tab** is at the top of the editor, next to **Player**. With no saved start tab, the card opens the first tab that is on, in the tab order.
- **All off.** If every section is off, the card shows "jukebox-card: At least one section must be enabled."

#### Tab order and tab names (1.8.0)

- **Order.** In the editor, the six tab panels are listed under **Tabs (drag to reorder)**. Drag a panel by its drag handle to move it. The bottom tab bar follows that order.
- **YAML.** The order is `tab_order`, a list of tab ids: `now`, `speakers`, `browse`, `search`, `queue` and `keyboard`. The default order is Now Playing, Speakers / Zones, Library, Search, Queue, Keyboard.
- **Missing tabs.** Tabs left out of `tab_order` follow the listed ones, in the default order. Unknown or repeated ids are ignored.
- **Error.** A `tab_order` that is not a list shows "jukebox-card: tab_order must be a list of section tabs."
- **Names.** Each tab panel starts with **Tab name**. The label shows the default name, for example **Tab name (empty = Queue)**. Type a new name to rename that tab. Leave it empty to use the default name.
- **YAML names.** Custom names are saved under `tab_labels`, with the same tab ids. For example, `tab_labels: { queue: Up next }`. A blank name uses the default name.
- **Library.** A Library name saved the old way with `library_label` still works. When you save in the editor, that name moves into `tab_labels`.
- **Long names.** A long tab name stays on one line and ends in "…".
- **Error.** A `tab_labels` that is not a set of names shows "jukebox-card: tab_labels must be a set of section tab names."

#### Header customization (1.8.0)

- **Switches.** The **Header** panel has switches for **Icon**, **Title**, **Player pills** and **Clock**. All four are on by default. In YAML: `header_show_icon`, `header_show_title`, `header_show_players` and `header_show_clock`.
- **Custom icon.** While **Icon** is on, **Custom icon (empty = default disc)** lets you pick a Home Assistant icon, such as `mdi:music`. In YAML: `header_icon`. Empty uses the default disc icon. A value that is not text shows "jukebox-card: header_icon must be an icon name."
- **Title text.** While **Title** is on, **Title text (empty = Jukebox)** sets the header title. In YAML: `title`. Empty shows **Jukebox**.
- **Volume slider width.** While **Master volume** is on, **Volume slider width (empty = default)** sets the width of the header volume slider in pixels. In YAML: `header_volume_width`. The range is 60 to 400. Values outside it are moved to the nearest end. Empty uses the default width. A wide slider shrinks to fit, so the header never runs past the card.

#### Standalone Header card (1.6.0)

- **Make one.** Turn on only **Header**, using the switch on the **Header** panel. In YAML, set the other six `show_` options to `false`. The card shows only the header row.
- **Size.** On a Sections dashboard it starts at 12 columns by 1 row. With no height set, it is only as tall as the header row.
- **Speaker sync.** A standalone Header card keeps the selected speaker in sync with the other synced cards on the same page by default. Set `sync_player_across_dashboard: false` to turn sync off for it.
- **Pop-ups.** The **More** pop-up and the **Autoplay from** pop-up open over the screen, so the one-row card never clips them.

#### Header, Now Playing and Queue controls (1.6.0)

- **Header.** The editor has a **Header** section with **Music source**, **Autoplay** and **Master volume**. All three are off by default. In YAML: `header_show_source`, `header_show_autoplay` and `header_show_volume`.
  - **Music source** shows the music service of the playing track. It is hidden while nothing plays.
  - **Autoplay** shows the **Radio - Autoplay** pill.
  - **Master volume** shows a mute button, a volume slider and the volume percentage for the selected speaker.
- **Now Playing.** The editor has a **Now Playing** section with **Now Playing layout**, **Music source**, **Autoplay**, **Master volume** and **Playing on**. See [Now Playing](#now-playing).
- **Queue.** The editor has a **Queue** section with **Autoplay**, on by default.
- **Autoplay pill.** Since 1.6.0 the **Radio - Autoplay** pill in the Header and on Now Playing works like the Queue's pill. A tap turns Autoplay on or off. A short message says "Autoplay on" or "Autoplay off". When Music Assistant offers a choice of where Autoplay picks music from, press and hold the pill to open **Autoplay from**.

#### Several cards on one dashboard

- **Side by side.** You can put several jukebox cards on one dashboard, each with its own sections. For example, put Now Playing next to Queue next to Library.
- **Separate cards.** Each card keeps its own open section. A physical keyboard types into the card you tapped last.
- **Remembered speaker.** With the sync option off, each card on a shared page remembers its own selected speaker, also after a reload. A card alone on its page remembers its speaker as before.

#### Sync selected speaker across dashboard

- **Option.** The card editor has **Sync selected speaker across dashboard** in the **Speakers** section. In YAML it is `sync_player_across_dashboard`. It is off by default.
- **On.** Picking a speaker on one card with this option on also picks it on the other cards on the same page that have it on.
- **Not in the list.** A card that cannot play on that speaker keeps its own speaker.
- **Off.** A card with this option off keeps its own speaker.
- **Header card.** Since 1.6.0, a standalone Header card has sync on by default. See [Standalone Header card](#standalone-header-card-160).
- **Media Player Entity.** Since 1.7.0, cards linked to the same Media Player Entity also share the selected speaker. See [Media Player Entity](#media-player-entity-170).

#### Standalone Keyboard card (1.5.0)

- **Make one.** Add a jukebox card and turn on only **Keyboard**, using the switch on the **Keyboard** panel. In YAML, set `show_keyboard: true` and set the other `show_` options to `false`. A Keyboard card has no header unless you set `show_header: true`. Since 1.6.0, with **Always on screen**, `show_header: true` shows the header above the keys. A Keyboard card needs no **Player**.
- **What it does.** The Keyboard card shows the built-in keyboard. It types into a search box on another jukebox card on the same page. That other card must use **Use the keyboard card**.
- **Always on screen.** This is the default (`keyboard_display: always`). The Keyboard card is always shown. With no height set, it is only as tall as its keys.
- **Pop up on tap.** With `keyboard_display: popup`, the Keyboard card takes no space on the dashboard. It slides up from the bottom when you tap a linked search box. Tap outside it, or press the hide handle, to close it. Esc also closes it and keeps the typed text. Since 1.6.0 the pop-up is drawn above the whole dashboard, so a small card never clips it. Opening it does not change the size of its grid cell.
- **Editor.** The editor's **Keyboard** section has **Keyboard display mode**, with **Always on screen** and **Pop up on tap**.
- **Keyboard as a tab.** If **Keyboard** is on together with other sections, Keyboard becomes a tab in that card's bottom bar.

#### Use the keyboard card

- **Choice.** Since 1.5.0 the **Keyboard type** list has a third choice, **Use the keyboard card**. In YAML it is `keyboard: card`.
- **What changes.** The card hides its own built-in keyboard. Its search and filter boxes keep the usual look, and the list fills the freed space. This applies to the Library search box, the separate Search tab, **Search queue** and **Filter** on the separate Library tab.
- **Typing.** Tap a search box to choose it. The box gets a colored outline. The Keyboard card then types into that box. When you tap another linked box, typing moves there. A physical keyboard also types into the box.
- **No box tapped.** If no box has been tapped yet, the Keyboard card types into the first linked box that is ready.
- **No Keyboard card.** If there is no Keyboard card on the page, you can still type with a physical keyboard.

#### Dashboard grid sizing

- **Sections grid.** On a Home Assistant Sections dashboard, you can resize a jukebox card and put cards side by side. Each card fits the grid cell it is given.
- **Default size.** A card with several sections starts at 12 columns by 8 rows. A card with one section starts at 6 columns by 6 rows. A Keyboard card starts at 12 columns and is only as tall as its keys. Since 1.6.0, a standalone Header card starts at 12 columns by 1 row.
- **Short cells.** In a short grid cell, the built-in keyboard keys stay at least 48 px tall. If the content does not fit, it scrolls inside the card. In Queue search, the keyboard stays right under the search box.
- **Narrow Search cards.** Since 1.6.0, a narrow Search card in a short grid cell keeps room for the category chips and a few results. The search screen scrolls inside the card when everything does not fit.
- **Masonry and panel views.** On a masonry dashboard, and on a panel view, the card keeps its usual height.

#### Card height in rows (1.9.0)

- **Where.** In the card editor, open **Card height**, below **Multi-card**. Enter a number in **Rows (optional)**.
- **Why use it.** Home Assistant's **Layout** tab stops at 8 rows. This field lets you make the card taller without editing YAML.
- **Values.** Enter a whole number from 1 to 30. The editor rounds a decimal to the nearest whole number. A number below 1 becomes 1. A number above 30 becomes 30.
- **YAML.** The editor saves the number as Home Assistant's own `grid_options.rows`:

```yaml
grid_options:
  rows: 12
```

- **Default.** The field is empty by default. Clear it to go back to the normal sizing from Home Assistant's **Layout** tab.
- **Existing cards.** A card that already has `grid_options.rows` shows that number in the field. A card with `rows: auto` shows an empty field and keeps `auto` until you change this field. Changing the rows keeps the other settings under `grid_options`, such as `columns`.

#### Example layout

Three cards side by side on a Sections dashboard, with the selected speaker in sync, plus a Keyboard card below:

```yaml
type: sections
sections:
  - type: grid
    cards:
      - type: custom:jukebox-card
        entity: media_player.test_group
        show_speakers: false
        show_library: false
        show_search: false
        show_queue: false
        sync_player_across_dashboard: true
        grid_options:
          columns: 4
          rows: 6
      - type: custom:jukebox-card
        entity: media_player.test_group
        show_now_playing: false
        show_speakers: false
        show_library: false
        show_search: false
        sync_player_across_dashboard: true
        grid_options:
          columns: 4
          rows: 6
      - type: custom:jukebox-card
        entity: media_player.test_group
        show_now_playing: false
        show_speakers: false
        show_queue: false
        keyboard: card
        sync_player_across_dashboard: true
        grid_options:
          columns: 4
          rows: 6
      - type: custom:jukebox-card
        show_keyboard: true
        show_now_playing: false
        show_speakers: false
        show_library: false
        show_search: false
        show_queue: false
        grid_options:
          columns: 12
```

The first card shows Now Playing, the second shows Queue, and the third shows Library. The Keyboard card below types into the Library search box.

### Media Player Entity (1.7.0)

Since 1.7.0 you can add a named **Media Player** to Jukebox Kiosk. Each one creates two entities: a **Media Player Entity** and an **Active speaker** sensor. The Media Player Entity always shows and controls the Music Assistant speaker that is active for it. Standard Home Assistant media cards can use it too. Jukebox cards that are linked to it keep the same selected speaker.

#### Add and rename a Media Player

- **Add.** Open **Settings → Devices & services → Jukebox Kiosk**. Choose **Add media player**. Type a **Name** and save. The new Media Player Entity and Active speaker sensor appear under that name.
- **Rename.** Open the Media Player in **Settings → Devices & services → Jukebox Kiosk** and choose **Rename media player**. Type the new **Name** and save. Home Assistant confirms with "Media player renamed."
- **Name errors.** An empty name shows "Enter a name." A name that another Media Player already uses shows "A media player with this name already exists."
- **Several players.** You can add more than one Media Player. Each one keeps its own active speaker.

#### What the Media Player Entity does

- **Follows the active speaker.** It copies the state of the active Music Assistant speaker. That includes play, pause, volume, mute, the track title, artist, album, position and duration, shuffle, repeat and group members.
- **Controls.** Play, pause, next, previous, seek, volume, mute, shuffle, repeat, play media, source, clear playlist, join and unjoin are sent on to the active speaker.
- **Attributes.** It adds `active_entity_id` with the active speaker, `active_player_id` with its Music Assistant player id, and `subentry_id`.
- **Unavailable.** It is unavailable when no speaker is active yet. It is also unavailable when the active speaker is unavailable.
- **Artwork.** Music Assistant often gives artwork as a plain `http://` address. Browsers block such pictures on an HTTPS page. When the speaker has a Home Assistant proxy picture, the Media Player Entity uses that. Otherwise it serves the picture through its own Home Assistant proxy address, `/api/media_player_proxy/`. HTTPS pages can load both. Relative and `https://` artwork addresses stay as they are.
- **After a restart.** The Media Player Entity remembers its active speaker after a Home Assistant restart.
- **Now Playing URL.** Since 1.9.0, the [TV screensaver page](#tv-screensaver-page-130) can use a Media Player Entity and follow its active speaker.
- **Queue.** Since 1.9.0, Jukebox Kiosk queue requests that name a Media Player Entity use the queue of its active speaker.

#### Active speaker sensor

- **State.** The sensor's state is the entity id of the active speaker, such as `media_player.room_1`. It is empty when no speaker is active yet.
- **Attributes.** It shows `active_entity_id`, `active_player_id`, `active_speaker_name`, `available`, `media_player_entity_id` and `subentry_id`.

#### Media Player Entity card setting

- **Setting.** Since 1.8.0, the card editor has **Media Player Proxy (optional)**, under **Multi-card**. Before 1.8.0 it was **Media Player Entity**, right below **Player**. The picker lists only Jukebox Kiosk Media Player Entities. In YAML it is `media_player_entity`, for example `media_player_entity: media_player.jukebox_test`. It is empty by default.
- **Linked card.** A card with this setting follows the active speaker of that Media Player Entity. When you pick a speaker on the card, the card tells the Media Player Entity. The Media Player Entity then switches to that speaker.
- **Several Jukebox cards.** All Jukebox cards linked to the same Media Player Entity follow the same speaker, also across dashboards. Cards linked to a different Media Player Entity are not affected. A card without the setting works as before.
- **Not in the list.** A linked card that cannot play on the active speaker keeps its own speaker.
- **Standard media cards.** A standard Home Assistant media card set to the Media Player Entity shows and controls the active speaker. When a linked Jukebox card picks another speaker, that media card follows.
- **First speaker.** When the Media Player Entity has no active speaker yet, the first linked card sets its own selected speaker as the active one.
- **Saved speaker.** A linked card does not save its own selected speaker on the device. It always follows the Media Player Entity.
- **Failed switch.** If the switch fails, the card goes back to the Media Player Entity's real active speaker.
- **Errors.** A value that is not a `media_player` entity shows "jukebox-card: media_player_entity must be a media_player entity."

#### Card editor layout (1.8.0)

Since 1.8.0 the card editor is arranged like this, from top to bottom:

1. **Player** and **Start tab**.
2. **Fixed features**, with the **Header** panel.
3. **Tabs (drag to reorder)**, with the six tab panels in the tab order. Each tab panel starts with **Tab name**.
4. **Screensaver**, with the screensaver time and screensaver lyrics. Since 1.9.0, it also has **Cover full screen (whole dashboard)**.
5. **Multi-card**.
6. **Card height**, since 1.9.0, with **Rows (optional)**.
7. **Now Playing URL**, since 1.9.0, at the bottom.

The **Header**, tab and **Screensaver** panels each have an on/off switch in their header. **Multi-card**, **Card height** and **Now Playing URL** have no such switch. A panel that is off cannot be opened. **Multi-card** holds **Sync selected speaker across dashboard** and **Media Player Proxy (optional)**. The **Display** section is gone. **Start tab** moved to the top. The screensaver settings moved to **Screensaver**. **Lyrics** is now inside **Now Playing**.

### How search behaves

- **Searches on every keystroke, backspace included, from 1 character.** There is no debounce and no minimum length.
- **The call:**
  ```
  hass.callService('music_assistant', 'search', {config_entry_id, name, limit, media_type: [artist, album, track, playlist, radio, audiobook, podcast]}, undefined, false, true)
  ```
- **Newer results always win.** Every request gets a sequence number, and a reply that is older than the results on screen is dropped. Dropped replies are still cached.
- **No blank flash.** The old results stay on screen until the new ones arrive. A thin hairline under the query bar shows a search is loading.
- **Cache.** Up to 100 queries are kept for 5 minutes (LRU). Backspacing back to an earlier query shows its results instantly, without a new call.
- **Slow Music Assistant.** If a reply takes more than `slow_ms` (800 ms), the card keeps one call in flight and queues only the latest query. Keystrokes in between are merged into that one.
- **Results.** They are grouped as Artists, Albums, Tracks, Playlists, Radio, Audiobooks and Podcasts, with filter chips. Genres is its own group and filter when Music Assistant can search them (on the combined tab, when Genres is among the category buttons; on the separate Search tab, when `search_categories` includes `genres`, or when those chips are unset). Radio and Podcasts stay separate. **Empty groups and their chips are hidden**, so Radio (when no radio provider answers), Audiobooks and Podcasts don't show. Radio items get a **Radio** badge, a 'Live radio' subtitle, and no Start radio action. Each item has a provider badge taken from its URI scheme, because MA items have no provider field (`library://…` → LIBRARY, `apple_music://…` and `apple_music--XXXXXXXX://…` → APPLE MUSIC).
- **Every result is a list row**: art (round for artists) or an icon, title, subtitle (provider badge, type, artist / album; on phones the track length joins the subtitle). Titles truncate with an ellipsis; rows are at least 56 px tall.
- **Row actions.** Tap or press and hold a row to open its pop-up. Each choice below sends the listed command. Playlists, albums and artists have **Shuffle** right after **Play now**.

  | Button | What it sends | Confirmation |
  |---|---|---|
  | Add to queue | `play_media` with `enqueue: add` (to the end of the queue) | none; it runs at once |
  | Play next | `play_media` with `enqueue: next` | none; it runs at once |
  | Play now | `play_media` with `enqueue: replace` | "Replace the current queue? This clears what's playing for everyone." Cancel / Replace |
  | Shuffle | Turns Shuffle on, then plays the playlist, album or artist and replaces the queue | "Shuffle “<name>” now? This replaces the current queue for everyone." Cancel / Shuffle |
  | Start radio | `play_media` with `enqueue: replace, radio_mode: true` | "Start radio from “…”? This replaces the current queue for everyone." Cancel / Start radio |

  Start radio is listed for tracks, artists, albums and playlists. It is not listed for radio stations, podcasts, episodes and audiobooks. A radio station row opens the station panel; **Play** there asks "This will replace your queue" (Cancel / Play) when the selected speaker's queue has tracks. Add to queue and Play next send at once. Play now and Start radio send nothing until you confirm; Cancel, Esc or tapping outside sends nothing.
- **Tapping a row never plays.** An artist, album, playlist (or podcast) opens its detail view in place. Since 0.7.13 a tap on a track opens the large options panel described under Library, the same one that pressing and holding the row opens (before that the row was only highlighted). A station row opens the station panel, and an episode or audiobook row is only highlighted. Press and hold a row to open the panel for any kind of result.
- **Detail views** (from Search, Browse or Enter on the top result): Back, Play, Shuffle, Add to queue and, where the seed is supported, Start radio. Play and Shuffle replace the queue, so they ask first; Add to queue does not. Since 0.7.20 a tap or a press and hold on a track or podcast episode opens the large pop-up (Add to queue, Play next, Play now, Start radio for tracks, More Info, then Cancel; there is no Remove). Since 0.8.9 the Published date in More Info (podcast episodes and audiobooks) uses the language and time zone in your Home Assistant profile. A date with no time of day (such as `2026-11-09`, `2026-11` or `2026`) shows exactly as written in every time zone, so it no longer shows a day early. Press and hold an album row on an artist page to open the pop-up for that album. A tap on an album row inside an artist opens that album.
  - **Play** sends `play_media … enqueue: replace`; if the player is shuffling it first sends `media_player.shuffle_set {shuffle: false}` (awaited) so the list plays in order.
  - **Shuffle** sends `media_player.shuffle_set {shuffle: true}` to the player, waits for it, then `play_media … enqueue: replace`. Music Assistant applies the queue's shuffle flag as it loads the new items, so the whole album / playlist / artist plays in random order using documented services only (no client-side reordering of URIs). Since 2.0.0, Shuffle also works when there is no active queue. The card turns Shuffle on again after the music starts playing.
  - Track lists come from the integration. Since 1.2.2 an artist page with the integration gets its albums and top tracks from Music Assistant for that artist, not from a search by name. Without the integration (native backend), albums and artists fall back to a search, labelled "matched by search" with a note; playlists say that the integration is needed for their tracks (Play / Shuffle still work).
- **Service call:** `music_assistant.play_media {media_id: <uri>, media_type, enqueue[, radio_mode]}` with target `{entity_id: <entity>}`.
- **Recents.** After a play or opening a detail view, the query is saved to localStorage (`jukebox-card:recents:v1`, up to 8). Tap a chip to search it again; hold a chip 0.7 s to remove it.
- **Hardware keyboard:**

  | Key | Action |
  |---|---|
  | Letters, digits, punctuation | Type (shown uppercase) |
  | Backspace | Delete a character |
  | Esc | Close the confirmation or menu, then leave a detail view, otherwise clear the query |
  | Enter | Open the top result's detail (or highlight a track); never plays |

  Ctrl, Alt and Meta shortcuts are ignored. Queue search takes the same keys since 0.7.13 (see [Queue](#queue)).
- **On-screen keyboard:**
  - Seven letter keys a row, or ten once ten 48 px keys fit (the same point that adds the digit row). Keys stay at least 48 px wide when they fit. On a short landscape card the key height comes from the room left, so the keys end above the tab bar. Since 0.8.2 the letters are one step bigger (and grow a little more on large landscape screens), and so are the words on the bottom row. Since 0.8.4 those words (`123`, Space and Clear) use the same text size and weight as the letters, and the backspace icon grows with them. `123` / `#+=` and backspace are a bit wider than before, Space is the widest key, and Space and Clear are a bit narrower to make room.
  - `123` / `#+=` switches to symbols.
  - Holding backspace clears the query.
  - Keys fire on release (pointerup), so a touch that slides off a key does not type.
  - On the combined Library tab the keyboard is always shown, on every screen size (no hide handle, no "Keyboard" button): the search box, the All sources button, the category buttons and the list sit around it, and a guest can just start typing. On short phones the keys get smaller and the status line under the search box is dropped so a row of the list stays visible. `library_keyboard: tap` is an optional fallback for small screens (see [Options](#options)).
  - With `library_keyboard: tap`, and on the separate (0.7.1) Search tab, you can hide the keyboard in portrait with its handle; a "Keyboard" button brings it back.
- **Focus.** With the on-screen keyboard, no keyboard ever pops up: there is no input, textarea or contenteditable element anywhere. Since 1.4.0, `keyboard: system` is the exception: the search and filter boxes are real text fields that keep focus (see [Keyboard](#keyboard-140)). Every button is `tabindex=-1` and calls `preventDefault` on pointerdown, except the active bottom tab (0.5.0), which is the tab bar's one keyboard stop: ←/→/Home/End switch tabs. A focusin guard blurs anything editable.


**Radio, audiobooks and podcasts.** These groups (and their filter chips) are hidden whenever they come back empty. With Radio Browser in Music Assistant, stations appear in search results (`radiobrowser://radio/<uuid>`) and in Browse > Radio. Try it in the harness with `?radio=1` or `?radio=lib`.

### Lyrics

Lyrics come from Music Assistant's own metadata (its LRCLIB provider, with Genius as an optional fallback) through the Jukebox Kiosk integration; without it the lyrics surfaces say "Lyrics unavailable".

- **Lookup.** `jukebox_kiosk/ma {command: "music/item_by_uri", args: {uri}}`; lyrics are read from `metadata.lrc_lyrics` / `metadata.lyrics`. If both are empty the card calls `metadata/get_track_lyrics {track: <provider copy>}`, which answers `[plain, lrc]`.
- **Radio.** For a station, the card searches `music/search` for the stream's artist + title, takes the best track match (exact title first, then prefix; "(Live)" / "Remastered" variants rank below the plain title) and asks `get_track_lyrics` for it. Radio lyrics never seek.
- **Surfaces** (all share one store, so a track is looked up once):
  - **Art overlay**: the lyrics toggle at the top right of the art; remembered per device (`localStorage`, `jukebox-card:lyrics-overlay:v1`).
  - **Stage**: the expand button next to it opens a full-screen lyrics view (Fullscreen API, WebKit fallback, or a fixed overlay where fullscreen is not allowed). Tap to show the transport controls and ✕; Esc or ✕ closes it.
  - **Screensaver**: previous / current / next line for synced lyrics, a slow scroll for plain lyrics (`screensaver_lyrics`). With no lyrics to show, a small translucent status line ("No lyrics", "Lyrics unavailable", "Looking for lyrics…") sits under the track info and drifts with the clock.
- **Synced lyrics** highlight the current line from the interpolated player position (plus `lyrics_offset_ms`) and keep it centred. **Long-press** a line for 0.55 s to send `media_player.media_seek {seek_position}` to `entity`; the line flashes and a toast confirms it. A plain tap does nothing, so scrolling never seeks.
- **Plain lyrics** scroll in proportion to the track's progress and show an **Unsynced** chip. Scrolling by hand pauses the auto-scroll for a few seconds.
- **States**: "Looking for lyrics…", "No lyrics found", and "Lyrics unavailable". Failures back off for 60 s; there is never more than one lookup per track in flight.
- **Wait.** The card waits up to 60 s for a lookup. Since 0.8.9 the Jukebox Kiosk integration waits the same 60 s for Music Assistant's `metadata/get_track_lyrics` (first lookups can be slow); every other command still times out after 30 s.
- **Lyrics come only from Music Assistant.** The card fetches and displays them through Music Assistant and never stores or redistributes lyric text. Lyric text stays in memory (an LRU of 50 tracks) for the page session only, and a reload fetches it again. `localStorage` (`jukebox-card:lyrics:v2`, 100 tracks, keyed by URI or by `artist|title` for radio) only remembers "not found" markers, with no text, for 1 day. The old `jukebox-card:lyrics:v1` cache, which held lyric text, is deleted on load.
- **Look**: the current line is bold and bright, and the others are dimmer. On the Stage and the screensaver the text is white. The lyrics use your theme's font.

## Options

Entity ids in the [configuration example](#configuration) are examples. The defaults in this table are the card's defaults.

| key | default | |
|---|---|---|
| `entity` | *(required)* | The player the card starts on when nothing else is selected yet. The selected player (see Groups to play on) takes over transport, its own volume slider, the queue and every `play_media`. Since 0.8.8 the editor's picker lists only Music Assistant players. A new card has no speaker until you pick one. Missing, or not a media player: the card shows "Specify an entity from within the media_player domain". A player that is not a Music Assistant player, or that isn't working, reads **Not Available** (see [Troubleshooting](#troubleshooting)). Since 0.8.6 there is no default; before that it was `media_player.everywhere` |
| `rooms` | `[]` | `[{name, entity, icon?}]`, or bare entity ids (the name then comes from Music Assistant). Each speaker gets its own volume slider on the Speakers / Zones tab. The editor label is **Speaker volume sliders** (the setting key is unchanged). Since 0.8.8 the editor's picker lists only Music Assistant players. A speaker that is not a Music Assistant player is left out |
| `screensaver_minutes` | `10` (0–1440) | Idle minutes before the screensaver. `0` turns it off. The editor offers Off, 1, 5, 10, 15, 30, 60 and Custom; any 0–1440 value from YAML still loads |
| `browse_limit` | `60` (1–500) | Items per Browse page (infinite scroll pages by `offset`) |
| `queue_limit` | `200` (1–1000) | Upcoming items requested from `jukebox_kiosk/queue_items` (`limit_after`); out-of-range values are clamped |
| `limit` | `8` (1–50) | Search results per type. 1-character queries always use 5 |
| `default_tab` | `now` | `now`, `speakers`, `browse`, `search` (separate layout only) or `queue`. An unknown tab, or `speakers` when the Speakers / Zones tab is not shown, opens Now Playing. Since 1.5.0, `keyboard` opens the Keyboard tab. If the start tab's section is off, the card opens the first section that is on. Since 1.8.0, with no saved start tab, the card opens the first tab that is on, in the tab order |
| `tab_order` | default order | *(1.8.0)* Left-to-right order of the bottom tabs, as a list of `now`, `speakers`, `browse`, `search`, `queue` and `keyboard`. Tabs left out follow in the default order. Unknown or repeated ids are ignored. A value that is not a list shows "jukebox-card: tab_order must be a list of section tabs." In the editor: drag the tab panels under **Tabs (drag to reorder)** |
| `tab_labels` | default names | *(1.8.0)* Custom tab names, for example `{ queue: Up next }`. A blank name uses the default name. A value that is not a set of names shows "jukebox-card: tab_labels must be a set of section tab names." In the editor: **Tab name** at the top of each tab panel |
| `show_header` | `true` | *(1.6.0)* `false` hides the header bar with the player pills. With only **Header** on, the card is a standalone Header card. In the editor: the switch on the **Header** panel |
| `header_show_source` | `false` | *(1.6.0)* `true` shows the music service of the playing track in the header. Hidden while nothing plays. In the editor, under **Header**: **Music source** |
| `header_show_autoplay` | `false` | *(1.6.0)* `true` shows the **Radio - Autoplay** pill in the header. In the editor, under **Header**: **Autoplay** |
| `header_show_volume` | `false` | *(1.6.0)* `true` shows a mute button, a volume slider and the volume percentage for the selected speaker in the header. In the editor, under **Header**: **Master volume** |
| `header_show_icon` | `true` | *(1.8.0)* `false` hides the header icon. In the editor, under **Header**: **Icon** |
| `header_icon` | default disc | *(1.8.0)* A Home Assistant icon for the header, such as `mdi:music`. Blank uses the default disc icon. A value that is not text shows "jukebox-card: header_icon must be an icon name." In the editor, under **Header**: **Custom icon (empty = default disc)** |
| `header_show_title` | `true` | *(1.8.0)* `false` hides the header title. In the editor, under **Header**: **Title** |
| `header_show_players` | `true` | *(1.8.0)* `false` hides the player pills in the header. In the editor, under **Header**: **Player pills** |
| `header_volume_width` | default width | *(1.8.0)* Width of the header volume slider in pixels, 60 to 400. Values outside the range are moved to the nearest end. Empty or not a number uses the default width. In the editor, under **Header**: **Volume slider width (empty = default)** |
| `header_show_clock` | `true` | *(1.8.0)* `false` hides the clock in the header. In the editor, under **Header**: **Clock** |
| `now_playing_layout` | `full` | *(1.6.0)* `full` or `compact_narrow`. Any other value shows "jukebox-card: now_playing_layout must be one of full, compact_narrow." In the editor, under **Now Playing**: **Now Playing layout**, with **Full** and **Compact Narrow Card**. See [Now Playing](#now-playing) |
| `now_playing_show_source` | `true` | *(1.6.0)* `false` hides the music service badge on Now Playing. In the editor, under **Now Playing**: **Music source** |
| `now_playing_show_autoplay` | `true` | *(1.6.0)* `false` hides the **Radio - Autoplay** pill on Now Playing. In the editor, under **Now Playing**: **Autoplay** |
| `now_playing_show_volume` | `true` | *(1.6.0)* `false` hides the Master volume row on Now Playing. In the editor, under **Now Playing**: **Master volume** |
| `now_playing_show_playing_on` | `false` | *(1.6.0)* `true` shows the "Playing on" pill on Now Playing. The Compact Narrow Card never shows it. In the editor, under **Now Playing**: **Playing on** |
| `show_now_playing` | `true` | *(1.5.0)* `false` hides the Now Playing section. In the editor: the switch on the **Now Playing** panel |
| `show_speakers` | `true` | *(1.5.0)* `false` hides the Speakers / Zones section. In the editor: the switch on the **Speakers / Zones** panel |
| `show_library` | `true` | *(1.5.0)* `false` hides the Library section. In the editor: the switch on the **Library** panel |
| `show_search` | `true` | *(1.5.0)* `false` hides Search. On the combined Library tab, the Library becomes browse-only, with no search box. In the editor: the switch on the **Search** panel |
| `show_queue` | `true` | *(1.5.0)* `false` hides the Queue section. In the editor: the switch on the **Queue** panel |
| `queue_show_autoplay` | `true` | *(1.6.0)* `false` hides the Autoplay pill on the Queue screen. In the editor, under **Queue**: **Autoplay** |
| `show_keyboard` | `false` | *(1.5.0)* `true` adds the Keyboard section. With every other section off, the card is a standalone Keyboard card and needs no `entity`. If every section is off, the card shows "jukebox-card: At least one section must be enabled." In the editor: the switch on the **Keyboard** panel. See [Flexible dashboard layouts](#flexible-dashboard-layouts-150) |
| `media_player_entity` | *(empty)* | *(1.7.0)* A Jukebox Kiosk Media Player Entity. The card follows its active speaker, and picking a speaker on the card switches it. All cards linked to the same Media Player Entity share the selected speaker. A value that is not a `media_player` entity shows "jukebox-card: media_player_entity must be a media_player entity." Since 1.8.0, in the editor, under **Multi-card**: **Media Player Proxy (optional)**. See [Media Player Entity](#media-player-entity-170) |
| `sync_player_across_dashboard` | `false` | *(1.6.0)* A standalone Header card has sync on by default; set `false` to turn it off there. *(1.5.0)* `true` keeps the selected speaker in sync with the other jukebox cards on the same page that also have it on. Since 1.8.0, in the editor, under **Multi-card**: **Sync selected speaker across dashboard** |
| `keyboard_display` | `always` | *(1.5.0, standalone Keyboard card)* `always`: the Keyboard card is always on screen. `popup`: it slides up from the bottom when a linked search box is tapped. *(1.6.0)* With **On-screen keyboard**, `popup` also makes the built-in keyboard on Library, Search, Queue search and the separate Library tab's filter a pop-up that opens when a search box is tapped. Any other value shows "jukebox-card: keyboard_display must be one of always, popup." In the editor, under **Keyboard**: **Keyboard display mode**, with **Always on screen** and **Pop up on tap** |
| `library_only` | `false` | Search only the MA library |
| `search_filters` | `true` | v0.7 filters. An artist page in Search offers **Search in JJ Grey** (an album page: **Search in** that album); the next searches stay inside it, shown as a removable chip (`Artist: JJ Grey ✕`) with **Clear filters**. Tapping a genre adds a **Genre: <name>** chip the same way, and the results are that genre's artists, albums and tracks in your library. Library gets a **Filter** button (type to narrow the list) and **Filter by** on artist pages (that artist's albums / tracks). While that filter is on, the button reads **Clear filter by <artist>** and clears only the artist filter, in Library and in Search. Since 0.8.9 the Library's **Filter by** reads the artist's library albums and tracks 100 at a time, up to 1,000 of each, not just the first 100. `false` hides all of it: a genre row or tile is then plain text, with no Filter pill, and tapping it does nothing |
| `idle_clear_filters` | `true` | When the screensaver comes on (`screensaver_minutes`), the Search scope chips (`Artist: … ✕`) and the Library filters are cleared, so the next person starts from everything. `false` keeps them until ✕ / Clear filters |
| `library_first` | `true` | Search lists your library matches first ("In your library"), then provider results ("From your providers") with copies of library items removed. Applies to scoped searches too. `false` keeps Music Assistant's order |
| `slow_ms` | `800` | Search replies slower than this switch on in-flight limiting |
| `height` | fits the window | Card height. By default the card fills the space from its top edge to the bottom of the window (below the HA toolbar, minimum 320 px); set a fixed value such as `700px` to override. Since 1.5.0, a card in a Home Assistant Sections grid cell with a row count fills that cell instead |
| `grid_options.rows` | *(empty)* | *(1.9.0)* Height of the card in rows on a Home Assistant Sections dashboard. This is Home Assistant's own layout setting, so existing cards keep their saved rows. In the editor, under **Card height**: **Rows (optional)**, a whole number from 1 to 30. Leave it empty to use the normal **Layout** tab sizing. See [Card height in rows](#card-height-in-rows-190) |
| `scale` | `auto` | Large-screen zoom. `auto` scales the whole UI by min(width/1420, height/800) once that is ≥ 1.15 (1920x1080 → 1.35, capped at 1.8). A number forces it; `1` turns it off. A change applies at once. When you leave the card and come back, the large-screen size is fitted again |
| `title` | `Jukebox` | Brand text in the header. Since 1.8.0, in the editor, under **Header**: **Title text (empty = Jukebox)** |
| `show_lyrics` | `true` | Master switch for lyrics: art overlay toggle, Stage and screensaver lyrics |
| `screensaver_lyrics` | `true` | Previous / current / next line (synced) or a slow scroll (plain) on the screensaver |
| `screensaver_fullscreen` | `false` | *(1.9.0)* `true` makes the screensaver cover the whole dashboard. `false` keeps it inside the card. A value that is not `true` or `false` shows "jukebox-card: screensaver_fullscreen must be true or false." In the editor, under **Screensaver**: **Cover full screen (whole dashboard)**. See [Full-screen screensaver](#full-screen-screensaver-190) |
| `lyrics_seek` | `true` | Long-press (0.55 s) a synced line to seek there. Never on radio |
| `lyrics_offset_ms` | `500` (−5000–5000) | Shift for synced lyrics; positive shows lines sooner |
| `speaker_mode` | *(ignored)* | Since 1.2.0 every card works the way `dynamic` did; whatever is saved here is ignored and not changed. See [Speakers](#speakers-050) |
| `targets` | all MA players | Groups to play on: `[{entity, name?}]` or entity ids the card may play on; empty means every player Music Assistant shows. Since 0.8.8 the editor's picker lists only Music Assistant players |
| `grouping` | `admins` | Who may join and drop speakers on the Speakers / Zones tab (not Move up or Move down on the queue): `admins`, `everyone` or `nobody`. This does not change the Queue pop-up: guests still get the same Play Now confirmation as admins, with Play Now greyed on the playing track, and the same Undo after Remove. **A UI lock, not security** |
| `grouping_users` | `[]` | Extra users (name or user id) treated like admins for the above |
| `guest_access` | `volume` | Everyone else on the Speakers / Zones tab: `volume` or `none` (read only) |
| `leader_drop` | `allow` | Dropping the leader of a playing group: `allow` (the speaker leaves the list at once; play and pause on Now Playing do nothing until the group comes back together), or `block` (the leading speaker stays; drop the other speakers first) |
| `confirm_drop` | `false` | `true` asks in a centred dialog before a drop, adding a speaker from another group, or pausing the last speaker (the 0.6.3 behaviour). `false` (default) drops from the hold pop-up and shows a small status chip top-right with Undo; a question about adding a speaker from another group, or the last speaker, is asked in the chip |
| `hearts` | `true` | *(0.7, 1.0.1)* A favourite heart on item pages, **More Info**, the station sheet and Now Playing. There is no heart on Library tiles, Library list rows, or search results. See [Favourites (hearts)](#favourites-hearts). Needs the Jukebox Kiosk backend and the `library` class. `false` hides the hearts on item pages and **More Info**; it does not hide the Now Playing heart. The station sheet still has a heart |
| `radio_favorites_only` | `false` | *(0.7)* Browse › Radio **My stations** lists favourite stations only. Default: favourites first, then the other library stations |
| `keyboard` | `on_screen` | *(1.4.0)* `on_screen`: the built-in on-screen keyboard types into the search and filter boxes. `system`: the built-in keyboard is not shown anywhere in the card. The search box on the Library tab and on the separate Search tab, **Search queue**, and **Filter** on the separate Library tab become normal text fields. The device's own keyboard types into them. *(1.5.0)* `card`: the built-in keyboard is hidden, and a standalone Keyboard card on the same page types into the search and filter boxes. Any other value shows "jukebox-card: keyboard must be one of on_screen, system, card." Since 1.5.0, in the editor, under **Keyboard**: **Keyboard type**, with **On-screen keyboard**, **System keyboard** and **Use the keyboard card**. See [Keyboard](#keyboard-140) |
| `library_keyboard` | `always` | *(0.7.3, combined Library tab)* `always`: the on-screen keyboard is always shown on every screen size. `tap`: optional fallback for small screens: in portrait and on phones the list shows first and tapping the search box opens the keyboard (landscape tablets keep it on the left either way) |
| `library_show_search` | `true` | *(1.6.0)* `false` hides the search box on the combined Library tab. The category buttons stay. In the editor, under **Library**: **Show search box** |
| `library_layout` | `combined` | *(0.7.2)* `combined`: one Library tab with the search box, the All sources button and the big category buttons (no Search tab). `separate`: the 0.7.1 Library + Search tabs |
| `library_categories` | `[playlist, artist, track, genre, radio]` | *(0.7.2)* Category buttons in order; also `album`, `podcast`, `audiobook` |
| `library_views` | see right | *(0.9.1)* `rows` or `tiles` for each part: `playlist`, `artist`, `track`, `genre`, `radio`, `album`, `podcast`, `audiobook`, `queue`, `discover`, `artist_page`, `album_page`, `playlist_page`, `search`. Unset = Tiles for `playlist`, `album` and `radio`, Rows for the rest. Any other value is ignored. In the editor: **Show … as**. See [Library](#library-search-and-browse-in-one-tab) |
| `library_view` | *(unset)* | *(0.7.20; older setups)* `rows` or `tiles` for all eight Library buttons at once. The editor no longer shows it and leaves it in place. A Library button with its own `library_views` choice follows that instead |
| `library_columns` | `3` | *(0.7.20; 1 to 8 since 0.9.1)* Tiles across, a whole number from 1 to 8, for every part set to Tiles. Numbers outside the range are brought to the nearest end, decimals are rounded, anything that is not a number counts as 3. In the editor: **Tiles across** |
| `search_sources` | `true` | *(0.7.2)* On the combined Library tab, the **All sources** button below the search box (All, Library, then your Music Assistant services; you can pick more than one). On the separate Search tab those buttons stay in a row under the box. `false` hides them. Jukebox Kiosk backend |
| `library_home` | `false` | *(0.7; only with `library_layout: separate`; was `true` in 0.7.1)* The Library tab opens on big shortcut tiles |
| `library_tiles` | see right | *(0.7; only with `library_layout: separate` and `library_home: true`)* Tiles in order: `playlist`, `artist`, `album`, `radio`, `search`, `track`, `podcast`, `audiobook`, `discover`; each an id or `{tile, label}`. An old `genre` tile is ignored (since 0.7.12). Unset = playlist, artist, album, radio, search (plus discover when `discover` is set) |
| `library_label` | `Library` | *(0.7)* The Library tab's name. Since 1.8.0, `tab_labels` can name it too, and a name in `tab_labels` wins. The editor saves the Library tab name in `tab_labels` |
| `search_categories` | unset | *(0.7, off by default)* Search category chips, in order: `tracks`, `artists`, `albums`, `playlists`, `radio`, `podcasts`, `audiobooks`, and `genres`. `genres` is optional and is shown only when the backend can search genres. Unset keeps the 0.6 search, which also searches genres when the backend can. Radio and Podcasts stay separate |
| `search_default_category` | `all` | *(0.7)* Chip selected when Search opens |
| `discover` | off | *(0.7)* `true` or a list of Music Assistant recommendation rows (`recently_played`, `favorite_radio`, `provider:item_id`, ...) shown as a **Discover** tile in the Library (the first chip on Browse with `library_home: false`). Jukebox Kiosk backend only |
| `radio_browse` | off | *(0.7)* `true` or a list of `popular`, `country`, `language`, `tag`: "Stations by" modes on Library → Radio (Radio Browser provider). Since 0.8.9 these lists open the Radio Browser provider by the id in Music Assistant's provider list; if Music Assistant refuses that (for example for a guest), or lists no Radio Browser provider, the card uses the plain `radiobrowser://` path as before. Hidden on the native backend |
| `radio_country` | HA's country | *(0.7)* Two-letter code the Country mode opens on |

*(0.7.9)* The card ignores several old options, including `config_entry_id`, `favorite_entity` and `backend`. The card always finds the Music Assistant entry itself (through the integration, else an admin lookup), the heart always works out who adds the favourite, and the backend is always automatic. Leftover lines for them in YAML are simply ignored.

*(0.8.9)* `accent` and `font_base` are gone too. Neither did anything any more (`accent` had only `mono`, and `font_base` had done nothing since 0.8.0). Old setups that still have them keep loading; the card ignores them, and you can remove them.

*(0.9.0)* `show_action_icons` and `coerce_repeat_one` are gone. An old config that still has either one loads without an error; the keys are ignored, and the editor does not write them back.

The visual editor shows on-screen wording only. Since 1.8.0 it is arranged from top to bottom as **Player** and **Start tab**, **Header**, the tab panels under **Tabs (drag to reorder)**, **Screensaver** and **Multi-card**. Since 1.9.0, **Card height** and **Now Playing URL** follow **Multi-card**. The **Header**, tab and **Screensaver** panels each have their own on/off switch. Each tab panel starts with **Tab name**. **Header** holds the header switches, **Custom icon (empty = default disc)**, **Title text (empty = Jukebox)** and **Volume slider width (empty = default)**. **Now Playing** holds **Now Playing layout**, its display switches and **Lyrics**. **Speakers** holds the speaker settings (see [Speakers](#speakers-050)). **Library** holds the Library settings, including **Show search box**, **Views (Rows / Tiles)** and **Radio**. **Search** and **Keyboard** (**Keyboard type** and **Keyboard display mode**) hold their own settings. **Screensaver** holds the screensaver time, screensaver lyrics and, since 1.9.0, **Cover full screen (whole dashboard)**. **Multi-card** holds **Sync selected speaker across dashboard** and **Media Player Proxy (optional)**. **Card height** holds **Rows (optional)**. **Now Playing URL** lets you turn on the TV screensaver page and copy its address. There is no Lyrics tab. Quiet hours were removed in 0.7.9.


## Known issues

- **Apple Music: removing a heart can mark the song as disliked.** In Music Assistant 2.10.9, un-favouriting an Apple Music item is sent to Apple Music as a *Dislike*. The card doesn't work around it; it is expected to be fixed in Music Assistant 2.11. Until then, remove Apple Music favourites in the Music app if this matters to you.
- While the status chip is asking a speakers question (for example that a speaker will stop what it is playing, with Add), a heart message ("Added … to favorites", or a heart error) is held behind it. If the question is answered quickly the message shows afterwards; otherwise it is dropped. The heart itself (and a rollback after an error) still updates immediately.

## Planned for a later version

Not in 0.7.x: joining a speaker to a dynamic group so playback resumes on it, an admin form to add a radio station by URL, playlist dedupe, and "Playing from <playlist>" with a heart on Now Playing.

## Troubleshooting

- **The card says "Specify an entity from within the media_player domain".** The card has no player, or the one in `entity` is not a media player. A new card starts with no speaker, so you will see this until you pick one. Open the card's settings and pick one under **Player**, or add `entity:` with your player's id to the YAML. Since 0.8.6 the card no longer plays on `media_player.everywhere` by itself.
- **The card says "Not Available".** One of your speakers can't be found or isn't working in Music Assistant. Its pill turns grey and says "Not Available". Your other speakers keep working. Check that speaker in Music Assistant. If all of your speakers are out, the whole card says "Not Available".
- **The card says "Custom element doesn't exist: jukebox-card".** Make sure Jukebox Kiosk is set up (not only installed), then reload the browser. Fully Kiosk may need **Clear cache**.
- **The card loads twice, or shows the old version.** An old Marketplace resource is still there. Its address is `/local/community/ha-jukebox-kiosk-card/jukebox-card.js`. Older installations may use `/hacsfiles/ha-jukebox-kiosk-card/jukebox-card.js`. See the Repairs issue, or delete it under **Settings → Dashboards → Resources**.
- **Play Now, Play Next, Move or Remove are greyed in the hold pop-up, or the heart or grouping is missing, for one user.** Move up is greyed on the track that is already next, and Move down on the last track; both are greyed on the playing track and on a track Music Assistant is already loading, and also when `queue_edit` is off. Play Now is greyed when `queue_play` is off. Guests follow the same greying as admins: `queue_edit` off greys only Move up and Move down; Play Next and Remove still work when `queue_play` is on. A missing heart means no `library` class (see [Permissions](#permissions)).
- **Lyrics say "Lyrics unavailable".** Music Assistant has no lyrics provider enabled, or the user lacks `read`. Music Assistant won't fetch lyrics for library tracks, so the card asks for the provider copy of the track.
- **No album art.** The card never loads the player's absolute `entity_picture` (mixed content on https). It uses `entity_picture_local`, then a relative `entity_picture`, then the queue item's image (https, or plain http on a plain http dashboard). A picture that fails to load is skipped for the rest of that track and tried again on the next one.

## License

[MIT License](LICENSE). Copyright (c) 2026 Randy Bell.

The icon path data is Apache-2.0 (Google Material Icons), not MIT. [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) lists everything bundled, with full license texts.

### Credits

- **[Music Assistant](https://music-assistant.io)** ([GitHub](https://github.com/music-assistant)) does the real work: library, players, search, queue and metadata. Jukebox Kiosk talks to it through the official [Home Assistant integration](https://www.home-assistant.io/integrations/music_assistant/) and [music-assistant-client](https://github.com/music-assistant/client).
- **[Home Assistant](https://www.home-assistant.io)**: the platform and dashboard.
- **Lyrics**: [LRCLIB](https://lrclib.net) (and optionally [Genius](https://genius.com)) are Music Assistant metadata providers. Music Assistant fetches the lyrics, and neither the integration nor the card contacts them. Lyrics remain the copyright of their owners.
- **Inspiration**: [mass_queue](https://github.com/droans/mass_queue) (Music Assistant Queue Actions) by [droans](https://github.com/droans), which powered the card up to 0.5.x and shaped this API, and **Kiosk MA Cards**. No code from either is included.
- **[Lit](https://lit.dev)** by Google LLC, BSD-3-Clause, is bundled into `jukebox-card.js`.
- **Icons**: the UI glyph paths come from, or are adapted from, [Google Material Icons](https://github.com/google/material-design-icons) (Apache-2.0); see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

This project is not affiliated with or endorsed by Music Assistant, Home Assistant, WiiM, Apple or Genius. All trademarks belong to their owners.
