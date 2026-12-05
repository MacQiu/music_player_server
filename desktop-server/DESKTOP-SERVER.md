# Spectrum Desktop Server UI

The Spotify-inspired Vite + React desktop hub (`desktop-server/`) for managing your personal music library, importing audio, editing synced lyrics, and viewing analytics.

## Setup & Development

```bash
cd desktop-server
npm install
npm run dev      # http://localhost:3000 (proxies /api/* to Flask on :5000)
npm run build    # production build into dist/
```

To access the dev server from another device on the same LAN, run `npm run dev -- --host`.

## Key Features

- **Home (`DesktopHome.jsx`):**
  - Top 4 **Recently Played** horizontal cards and up to 5 **Recommended** tracks.
  - **Playlists**, **Artists**, and **Wrapped** sections each start capped at **4 cards** with a dashed **Show More** card in the 5th slot that loads **5 more** per click.
  - User playlists are ordered oldest-first (`created_at ASC`) so newly created playlists appear on the right next to **New Playlist**.
  - **Wrapped** playlists (`Your YYYY Playback`) are sorted **descending by year** (most recent on the left/top in both Home and Sidebar).
- **Uploading & Importing Audio (`UploadModal.jsx`, `AttachAudioModal.jsx`):**
  - 3-mode switcher: **Audio File** (`.mp3`/`.wav`), **From Link** (via `yt-dlp`), and **Placeholder** (metadata/cover only).
  - **From Link** includes a **Fetch** button (`POST /import/preview`) to pre-fill title, artist, album, and thumbnail preview before importing (`POST /import/url`).
  - Right-clicking any blank track (**Add Audio**) or existing track in Dev Mode (**Replace Audio**) opens `AttachAudioModal` with both **Audio File** and **From Link** (`POST /songs/<id>/audio/url`) modes across All Songs, Album, Artist, and Playlist views.
- **Playlist & Album Views (`PlaylistView.jsx`, `AlbumView.jsx`):**
  - Full-page hero header with a sticky bar that sits flush at the top of the scroll pane when scrolled past the cover.
  - Drag-and-drop track reordering, inline playlist renaming, and searchable add-song drawer.
  - Wrapped playlists are read-only and display per-song play counts and listening time.
- **Artist Profile (`ArtistView.jsx`):**
  - Hero banner with custom image upload, top tracks, and **Discography** album cards.
  - In **Developer Mode** (`Ctrl+Shift+D`), right-clicking an album card offers **Rename Album**, opening an in-app modal (closed only via **Save** or **×**) that updates all songs in the album, plus drag/arrow controls to reorder albums.
- **Lyrics, Queue & Player:**
  - Single shared `<audio>` element in `App.jsx`, right-side Now Playing / Queue panel, multi-set color-coded lyrics overlay and editor, and Developer Mode tools (`Ctrl+Shift+D`).

## Project Structure

```text
desktop-server/
├── vite.config.js          # Dev server (:3000) + /api proxy to Flask (:5000)
└── src/
    ├── App.jsx             # Root audio state, queue, playback resume
    ├── index.css           # Global theme and component styles
    ├── api/client.js       # REST client for Flask routes
    ├── constants/colors.js # 15-color singer palette for lyrics
    ├── components/         # DesktopLayout, Sidebar, DesktopPlayer, UploadModal,
    │                       # AttachAudioModal, useAttachAudio, PlaylistView,
    │                       # AlbumView, ArtistView, SongView, SongContextMenu,
    │                       # LyricsOverlay, LyricsEditor, NowPlayingPanel, GridCard
    └── pages/              # DesktopHome, DesktopLibrary, DesktopAnalytics,
                            # DesktopDevTools, Home, Library, Analytics, Sync
```
