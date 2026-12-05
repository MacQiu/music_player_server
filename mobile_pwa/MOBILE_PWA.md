# Spectrum Mobile (Progressive Web App)

A browser-based port of the `mobile_expo/` app, built with Vite + React DOM and hosted on GitHub Pages. Install it to your iPhone's Home Screen and it behaves like a native app: it opens full screen, and it keeps working with no connection to the server for any songs you've downloaded.

The UI matches `mobile_expo/` screen for screen. The data comes from the same Flask backend (`app.py`).

## How it fits together

```
iPhone (Safari / Home Screen app)
   │  loads the app shell from  https://<user>.github.io/music_player_server/
   │  talks to the API at       https://<PC-IP>:5443   (home Wi-Fi only, while syncing)
   ▼
Flask server on your PC  (http :5000 for desktop/Expo, https :5443 for the PWA)
```

GitHub Pages is HTTPS-only, and Safari refuses to call a plain `http://192.168.x.x:5000` server from an HTTPS page. That is called mixed content. So `app.py` also serves HTTPS on port 5443 using a local TLS certificate (either via [mkcert](https://github.com/FiloSottile/mkcert) or a hardened [2-tier OpenSSL PKI](#https-certificates-hardened-2-tier-openssl-pki)), whose Root CA you trust once on the iPhone. The server only needs to be reachable while you download or sync; everything you've downloaded plays with the PC off.

## Prerequisites

- [Node.js](https://nodejs.org/) v20 or newer (only needed for local development)
- OpenSSL 3.x (for the hardened 2-tier PKI below) **or** mkcert (`winget install FiloSottile.mkcert`)
- The iPhone and PC on the same Wi-Fi network (or iPhone Personal Hotspot) when syncing

## Running the server for the phone

Set up `certs/cert.pem` and `certs/key.pem` using either the [hardened 2-tier OpenSSL PKI guide](#https-certificates-hardened-2-tier-openssl-pki) below or the mkcert steps in the README section "Progressive Web App (GitHub Pages)". After that it's just:

```bash
python app.py      # http :5000 and https :5443
```

The log line `HTTPS listening on https://0.0.0.0:5443` confirms HTTPS is on. If it says `HTTPS disabled`, `certs/cert.pem` or `certs/key.pem` is missing.

## HTTPS certificates (hardened 2-tier OpenSSL PKI)

### Why use a 2-tier PKI with Name Constraints?

When you install a custom Root CA on your phone, your phone normally trusts that CA to sign certificates for **any** website on the internet (your bank, email, etc.). If that private key were ever stolen, an attacker on the same network could intercept your traffic.

You can eliminate most of that risk using standard PKI best practices:

1. **Name Constraints (`nameConstraints`):** Restricts the CA so your phone will **only** accept certificates it signs for your specific local IP(s) or private LAN/hotspot subnets. Even if the CA key were stolen, your phone will reject any certificate it signs for `google.com` or any public site.
2. **2-Tier Hierarchy (Root CA → Intermediate CA → Server Cert):**
   - **Root CA (15 years, `pathlen:1`):** Installed on your phone. Its private key is moved to an offline USB right after setup and deleted from your PC. You only plug the USB back in every ~5 years to renew the Intermediate CA.
   - **Intermediate CA (5 years, `pathlen:0`):** Signed by the Root CA and kept passphrase-encrypted for yearly server renewals. Because `pathlen:0` is set, it can only sign end-entity server certs—never another CA.
   - **Server Cert (1 year, `CA:FALSE`):** Signed by the Intermediate CA and placed in `certs/cert.pem` (along with the intermediate cert) + `certs/key.pem`.
3. **Native Key Encryption (`-aes256`):** OpenSSL encrypts private keys directly with AES-256 and decrypts them only in RAM when you enter your passphrase. *(Avoid relying solely on double-clicking keys inside a 7-Zip GUI archive, which extracts an unencrypted copy into Windows `%TEMP%`. Using `.7z` with AES-256 + "Encrypt file names" is fine for an extra backup wrapper, as long as the key inside is already encrypted by OpenSSL.)*

| Layer | Lifetime | Signed By | Storage | When You Touch It |
| :--- | :--- | :--- | :--- | :--- |
| **Root CA** | 15 years | Itself | Offline USB (+ encrypted backup) | Only when renewing the Intermediate CA (~5 yrs) |
| **Intermediate CA** | 5 years | Root CA | Encrypted on PC or separate USB | Yearly when renewing `certs/cert.pem` |
| **Server Cert** | 1 year | Intermediate CA | `certs/cert.pem` & `certs/key.pem` | Loaded by `app.py` |

### Step 0: Remove any old custom CA & prep a clean folder

1. **Remove an older custom CA from your phone (if replacing one):**
   - **iOS:** *Settings → General → VPN & Device Management* → tap the old profile → **Remove Profile**.
   - **Android:** *Settings → Security & privacy → More security settings → Encryption & credentials → Trusted credentials → User* → tap the old CA → **Remove**.
2. **Create a working directory outside this git repo** so private keys can never be accidentally committed. Open PowerShell and run:
   ```powershell
   mkdir C:\Users\$env:USERNAME\pki-work
   cd C:\Users\$env:USERNAME\pki-work
   ```

### Step 1: Choose your allowed IPs / subnets

Certificates must match the exact IP address (or hostname) your phone connects to (port `:5443` is not part of the certificate).

- **OpenSSL syntax note:** Inline `nameConstraints` uses a colon (`:`) and `IP/SUBNET_MASK` notation (not CIDR `/24`).
- **Recommended (LAN + iPhone Personal Hotspot subnets):** Allows your home LAN subnet (e.g., `10.0.0.0/255.255.255.0` or `192.168.1.0/255.255.255.0`) and iPhone's Personal Hotspot subnet (`172.20.10.0/255.255.255.240`). This still blocks all public internet domains/IPs while letting you reissue `certs/cert.pem` if DHCP gives your PC a new local IP later.
- **Strictest (single IP(s) only):** Use `/255.255.255.255` for each exact IP (e.g., `permitted;IP:10.0.0.122/255.255.255.255, permitted;IP:172.20.10.5/255.255.255.255`). If you do this, set a DHCP reservation in your router so your PC's LAN IP doesn't change.

### Step 2: Create the Root CA (15 years)

Adjust the `nameConstraints` line below to match your LAN/hotspot subnets (or exact IPs):

```powershell
@'
[req]
distinguished_name = dn
x509_extensions = v3_root_ca
prompt = no

[dn]
CN = Spectrum Music Root CA

[v3_root_ca]
subjectKeyIdentifier = hash
authorityKeyIdentifier = keyid:always,issuer
basicConstraints = critical, CA:TRUE, pathlen:1
keyUsage = critical, keyCertSign, cRLSign
nameConstraints = critical, permitted;IP:10.0.0.0/255.255.255.0, permitted;IP:172.20.10.0/255.255.255.240
'@ | Set-Content root.cnf
```

Generate the AES-256 encrypted Root private key (choose a strong passphrase) and self-signed Root certificate:

```powershell
openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:prime256v1 -aes256 -out root-ca.key
openssl req -x509 -new -key root-ca.key -sha256 -days 5475 -config root.cnf -out root-ca.crt
```

### Step 3: Create the Intermediate CA (5 years)

Create `intermediate.cnf` with the same `nameConstraints` (enforcing constraints on both the Root and Intermediate ensures compatibility across all TLS stacks):

```powershell
@'
[req]
distinguished_name = dn
prompt = no

[dn]
CN = Spectrum Music Intermediate CA

[v3_intermediate_ca]
subjectKeyIdentifier = hash
authorityKeyIdentifier = keyid:always,issuer
basicConstraints = critical, CA:TRUE, pathlen:0
keyUsage = critical, digitalSignature, keyCertSign, cRLSign
nameConstraints = critical, permitted;IP:10.0.0.0/255.255.255.0, permitted;IP:172.20.10.0/255.255.255.240
'@ | Set-Content intermediate.cnf
```

Generate the encrypted Intermediate key (use a *different* passphrase), create a CSR, and sign it with the Root CA:

```powershell
openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:prime256v1 -aes256 -out intermediate-ca.key
openssl req -new -key intermediate-ca.key -config intermediate.cnf -out intermediate-ca.csr

openssl x509 -req -in intermediate-ca.csr -CA root-ca.crt -CAkey root-ca.key `
  -CAcreateserial -sha256 -days 1825 -extfile intermediate.cnf `
  -extensions v3_intermediate_ca -out intermediate-ca.crt
```

### Step 4: Air-gap the Root CA

Move these files onto a USB drive (and keep a second encrypted backup—USB flash drives can fail over time):
- `root-ca.key` (the private key)
- `root-ca.crt`
- `root-ca.srl`
- `root.cnf`

Then **delete `root-ca.key` from your PC** (you can leave `root-ca.crt` in `pki-work` since it is public and useful for verification). Unplug the USB—you won't need it again until the Intermediate CA nears expiration in 5 years.

### Step 5: Issue the server certificate (1 year)

In `server.cnf`, list every exact IP address you use to reach `app.py` (e.g., your home Wi-Fi IP and your iPhone hotspot IP) under `subjectAltName`:

```powershell
@'
[req]
distinguished_name = dn
prompt = no

[dn]
CN = 10.0.0.122

[v3_server]
subjectKeyIdentifier = hash
authorityKeyIdentifier = keyid:always,issuer
basicConstraints = critical, CA:FALSE
keyUsage = critical, digitalSignature
extendedKeyUsage = serverAuth
subjectAltName = IP:10.0.0.122, IP:172.20.10.5
'@ | Set-Content server.cnf
```

Generate the server private key (unencrypted so `app.py` can start unattended) and sign it with the **Intermediate CA**:

```powershell
openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:prime256v1 -out server.key
openssl req -new -key server.key -config server.cnf -out server.csr

openssl x509 -req -in server.csr -CA intermediate-ca.crt -CAkey intermediate-ca.key `
  -CAcreateserial -sha256 -days 365 -extfile server.cnf `
  -extensions v3_server -out server.crt
```

Build the full certificate chain (leaf cert first, then intermediate) and copy the pair into the repo's gitignored `certs/` directory:

```powershell
Get-Content server.crt, intermediate-ca.crt | Set-Content fullchain.pem

$repoCerts = "C:\Users\$env:USERNAME\Documents\GitHub\music_player_server\certs"
New-Item -ItemType Directory -Force -Path $repoCerts | Out-Null
Copy-Item fullchain.pem "$repoCerts\cert.pem"
Copy-Item server.key    "$repoCerts\key.pem"
```

### Step 6: Verify the chain & install on your phone

1. **Verify locally with OpenSSL:**
   ```powershell
   openssl verify -CAfile root-ca.crt -untrusted intermediate-ca.crt server.crt
   # Expected: server.crt: OK
   ```
   *(Optional security test: temporarily sign a test cert with `subjectAltName = DNS:google.com` and run `openssl verify`—it should fail with `permitted subtree violation`, proving your Name Constraints work.)*
2. **Install *only* `root-ca.crt` on your phone** (never transfer `intermediate-ca.crt` or any `.key` file to your phone—the server sends the intermediate automatically via `certs/cert.pem`):
   - **iOS:** AirDrop or transfer `root-ca.crt` to the iPhone → open it → *Settings → General → VPN & Device Management* → **Install**. Then enable full trust at **Settings → General → About → Certificate Trust Settings** → toggle **ON** for `Spectrum Music Root CA`.
   - **Android:** Transfer `root-ca.crt` → *Settings → Security & privacy → More security settings → Encryption & credentials → Install a certificate → CA certificate*.
3. **Start the server:** Run `python app.py` and confirm it logs `HTTPS listening on https://0.0.0.0:5443`.

### Renewing certificates later

- **Server cert expired or PC IP changed (every ~1 year):** Update `subjectAltName` in `server.cnf` if needed, then re-run **Step 5** using `intermediate-ca.key` and restart `python app.py`. You do **not** need the Root USB or any changes on your phone.
- **Intermediate CA expired (every ~5 years):** Plug in the Root USB, point `-CAkey` directly at the key on the USB drive (no need to copy it back to your laptop's disk), re-run the `openssl x509 -req` command from **Step 3**, unplug the USB, and then re-run **Step 5** to rebuild `certs/cert.pem`.

## Local development

```bash
cd mobile_pwa
npm install
npm run dev        # http://localhost:5173/music_player_server/ (also exposed on your LAN)
npm run build      # type-check + production build into dist/
npm run preview    # serve dist/ locally, including the service worker
```

The dev server runs over http, so in a desktop browser you can point it at `http://localhost:5000` directly. On the phone, use the GitHub Pages build with `https://<PC-IP>:5443`.

The base path defaults to `/music_player_server/`. You can override it with the `PWA_BASE` environment variable, e.g. `PWA_BASE=/ npm run build`.

## Deploying to GitHub Pages

The workflow at `.github/workflows/deploy-pwa.yml` builds `mobile_pwa/` and publishes `dist/` to Pages. It runs automatically on pushes to `main` that touch `mobile_pwa/**`, and you can also run it by hand from the Actions tab.

One-time setup: go to the repo's **Settings → Pages**, then under **Build and deployment** set **Source** to **GitHub Actions**.

The workflow sets `PWA_BASE` to `/<repo name>/`, so a renamed repo or a fork still deploys correctly.

## Installing on the iPhone

1. Open `https://<user>.github.io/music_player_server/` in **Safari**.
2. Enter the server URL (`https://<PC-IP>:5443`, e.g. `https://192.168.1.42:5443`) on the setup screen. You can change it later under **Sync → Server Settings**.
3. Tap **Share → Add to Home Screen**, then launch Spectrum from the Home Screen icon.

Install it to the Home Screen and always launch it from there. Safari can evict the storage of sites that aren't installed after about 7 days without a visit. An installed web app, with persistent storage granted, keeps its data.

## Offline and persistence design

Everything is stored in IndexedDB (database `spectrum`), and the app asks the browser for persistent storage (`navigator.storage.persist()`) at startup.

| Data | Where | Notes |
|------|-------|-------|
| App shell (HTML/JS/CSS/fonts/icons) | Service worker precache (Workbox) | The app opens with no network at all |
| Server URL, songs, playlists, artists, analytics, wrapped | `kv` store | Shown instantly at launch; refreshed whenever the server is reachable |
| Playlist details | `kv` store (`mp_cached_playlist_<id>`) | Any playlist you've opened once works offline |
| Downloaded audio | `audio` store (Blobs) | Played through an object URL, with no network involved |
| Covers and artist images | `images` store | Cached the first time each image is shown; refreshed once per session |
| Lyrics (sets, text, colors, legend) | `lyrics` store | Cached when a song is downloaded and whenever lyrics are viewed online |
| Play logs | `playlogs` store | Queued offline; flushed in batches to `POST /sync` on reconnect |
| Playback position + full queue | `kv` (`mp_resume`) | Saved continuously; restored (paused) on the next launch |

**Downloading:** use **Sync → Download All for Offline**, or select songs in Library or a playlist and tap **Download**. You must be connected to the server while downloading. The **Device Storage** card on the Sync tab shows how much space is used and whether storage is persistent.

**Offline playback:** when the server isn't reachable, only downloaded songs can play. Songs that aren't downloaded are skipped automatically. Server-side actions are disabled while offline, including uploads, edits, playlist changes and lyric edits.

**Reconnect:** the app pings the server every 15 seconds, and also when the app comes back to the foreground. Once the server is reachable again it flushes queued play logs, refreshes all data, and re-caches covers and lyrics for downloaded songs.

## Project structure

```
mobile_pwa/
├── index.html                  # iOS meta tags (standalone, status bar, safe areas)
├── vite.config.ts              # base path + vite-plugin-pwa manifest/service worker
├── public/                     # app icons
└── src/
    ├── main.tsx                # fonts, theme, persistent-storage request
    ├── App.tsx                 # server setup, tab shell, modal layer
    ├── theme.css               # all styling (mirrors mobile_expo/constants/theme.ts)
    ├── api/client.ts           # backend API calls
    ├── contexts/
    │   ├── DataContext.tsx     # songs/playlists/artists/analytics, online state, downloads
    │   └── PlayerContext.tsx   # <audio> playback, queue, shuffle/repeat, Media Session, resume
    ├── navigation/Navigator.tsx# tabs + modal stack wired to browser history (swipe back works)
    ├── storage/                # IndexedDB: db, songStorage, lyricsCache, playlogQueue
    ├── components/             # MiniPlayer, CoverImage, SongRow, SelectionBar (portaled),
    │                           # Sheet, AddToPlaylistOverlay, EditSongSheet, ...
    ├── hooks/                  # useMultiSelect, usePress (long-press), useCachedImage
    └── screens/                # Home, Library, Analytics, Sync, Player, Queue, Lyrics,
                                # Upload, Settings, Playlist, Artist, Album
```

## UI & Library Behavior

- **Home screen (`Home.tsx`):** Recently Played (4 tracks), Recommended (up to 5 tracks), and horizontal rows for **Playlists**, **Artists**, and **Wrapped** — each starting at **4 cards** with a dashed **Show More** card that loads **5 more** per tap. User playlists appear oldest-first (`created_at ASC`), while **Wrapped** playlists are sorted **descending by year** (most recent first) on both Home and Library.
- **Song rows:** Track duration (`m:ss`) is displayed to the left of the `...` menu button across Library, Playlist, Artist, and Album screens (hidden on blank tracks and during multi-select).
- **Multi-select & playlists:** `SelectionBar` is portaled to `document.body` above `MiniPlayer` and `TabBar` so batch actions (**Add to Playlist**, **Download**, **Delete Local**, **Remove**) are never obscured. Read-only **Wrapped** playlists are excluded from all "Add to Playlist" sheets.

## Differences from the Expo app

| Expo | PWA |
|------|-----|
| `expo-router` | State-based tabs + a modal stack synced with `history` |
| `expo-audio` | One persistent `HTMLAudioElement` + Media Session API |
| AsyncStorage / `expo-file-system` | IndexedDB (`idb`) |
| `react-native-chart-kit` | `recharts` |
| `react-native-draggable-flatlist` | `@dnd-kit` |
| Document/image pickers | `<input type="file">` |
| Slider | `<input type="range">` |
| Ionicons | `react-icons/io5` (same icon set) |

## iOS limitations

- **Background audio** works when you lock the phone or switch apps. Lock-screen controls and artwork come from the Media Session API. If you **force-quit** the app, audio stops; the next launch restores the song, position and queue, paused.
- **Autoplay:** iOS only allows audio that a tap started. The app unlocks its audio element on your first tap, so after that, skipping to the next song and auto-advancing work normally.
- **Storage quota:** Safari gives an installed web app a large share of free disk space, but it is not unlimited. Check the Device Storage card if downloads start failing.
- **Downloads need the server:** a download can't continue in the background once you leave the app, so keep the app open until a batch finishes.

## Troubleshooting

**"Connection failed" with an `http://` URL.** The page is HTTPS, so Safari blocks http servers. Use `https://<PC-IP>:5443`.

**Connection fails with the https URL.** Check these in order:
1. The phone is on the same Wi-Fi as the PC (not cellular, not a guest network).
2. `python app.py` is running and logged `HTTPS listening on https://0.0.0.0:5443`.
3. Open `https://<PC-IP>:5443/ping` in Safari. A certificate warning means the Root CA isn't fully trusted on the phone (check **Certificate Trust Settings**), or the certificate wasn't made for this IP (re-run Step 5 of the OpenSSL guide or the `mkcert -cert-file …` step). A timeout means Windows Firewall is blocking port 5443:
   ```powershell
   New-NetFirewallRule -DisplayName "Spectrum HTTPS" -Direction Inbound -LocalPort 5443 -Protocol TCP -Action Allow -Profile Private
   ```
4. The PC's IP hasn't changed since you made the certificate (`ipconfig`).

**The app shows an old version after a deploy.** The service worker updates in the background. Close the app fully and reopen it, and the new version loads.

**Downloads disappeared.** This usually means the app was used from a Safari tab instead of the Home Screen icon, and Safari evicted the site's storage. Install it to the Home Screen and download again.
