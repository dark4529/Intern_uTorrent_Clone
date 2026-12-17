# uTorrent Clone

A BitTorrent client with a web interface modelled on uTorrent. It compresses a file, cuts it into pieces,
shares it through a magnet link, and lets the other side download all of it or only chosen episodes.
The BitTorrent engine is written from scratch; no torrent library is used.

| Technology | Used for |
|---|---|
| Angular 11 | Web interface |
| Node.js 16, TypeScript | Client, tracker, compression, API |
| MySQL / MariaDB | Torrents, files and priorities, trackers, jobs, settings |
| MongoDB | Torrent metadata, piece history, logs, speed samples, the tracker's list of peers |

## Local version and Vercel version

Both run the same code. Locally, each part runs directly on your computer. On Vercel, all parts run
together in one container.

    Local     browser --> http://localhost:3001              client peer1 --+-- tracker
              browser --> http://localhost:3002              client peer2 --+   MySQL, MongoDB

    Vercel    browser --> https://utorrent-clone.vercel.app
                            |  one container
                            gateway (password) --> client peer1 --+-- tracker
                                               --> client peer2 --+   MariaDB, MongoDB

| | Local | Vercel |
|---|---|---|
| Address of peer1 | http://localhost:3001 | https://utorrent-clone.vercel.app |
| Address of peer2 | http://localhost:3002 | https://utorrent-clone.vercel.app/peer2/ |
| Where everything runs | Your computer | One container at Vercel |
| Databases | Your MySQL and MongoDB | MariaDB and MongoDB inside the container |
| Password | None; reachable only from this computer | Yes, because it is on the internet |
| Data | Kept | Deleted when the container stops: after 5 minutes without visitors, or with a new version |
| File size | 20 GB | Small files only. A 600 MB sample series is included |
| Other computers as peers | Possible, see "Security and limits" | No. Vercel accepts only web requests from outside |
| Start | `npm start` | By itself, with the first visitor |

**Why a container?** Vercel's own Node.js versions start at 22, and its normal functions are meant for short
requests. A container brings its own Node.js 16 and can run several programs that keep working together.

**Where the difference is in the code:**

- `Dockerfile` builds the container, `scripts/container.sh` starts the databases and the application in it.
- `server/src/gateway.ts` exists only for Vercel. It asks for the password and passes `/` to peer1 and
  `/peer2/` to peer2.
- `BROWSE_ROOT` limits the file picker to the sample folder, and `LOCAL_ONLY` stops the clients from
  contacting anyone outside the container. Both are set in the `Dockerfile`.

## Running it

Requirements: Node.js 16, MySQL or MariaDB, and MongoDB, all running directly on the computer. Newer
versions of Node.js can run the program, but Angular 11 cannot be built with them.

1. Copy `.env.example` to `.env` and set the database connection.
2. `npm run setup` (once: installs packages and builds)
3. `npm start`

This starts three programs. The databases are created automatically.

| Program | Web interface | Other ports | Databases |
|---|---|---|---|
| peer1 | 3001 | 6881 (peers over TCP, DHT over UDP) | `utorrent_peer1` in MySQL and MongoDB |
| peer2 | 3002 | 6882 | `utorrent_peer2` in MySQL and MongoDB |
| tracker | | 6969 (HTTP and UDP), 6970 (DHT) | `utorrent_tracker` in MongoDB |

## Demo

Generate the data beforehand. Existing files are never overwritten.

    npm run generate -- --size 20GB --ratio 20 --out samples/sample-20gb.bin
    npm run generate -- --size 2GB --episodes 6 --out "samples/My Series"

1. **Compress and share (peer1).** File > Create New Torrent > Browse to the file > Create. The dialog
   shows 20 GB becoming about 1 GB, then the hashing. Click Copy Magnet URI.
2. **Download (peer2).** File > Add Torrent from URL, paste the link. The file list appears after a
   moment, because it is not in the link: peer1 sends it. Click OK.
3. **Watch.** The Pieces tab fills up, Peers shows the connection, Logger shows each step. The finished
   `.gz` is extracted automatically.
4. **One episode.** Share `samples/My Series` the same way. On peer2 click Select None, tick one episode,
   OK. Only the pieces of that episode turn green.
5. **Vercel.** Open the Vercel address and enter the password. Share `My Series` there, open `/peer2/` in a
   second tab and download one episode with the magnet link. Here both clients run at Vercel.

Transfers on one computer take seconds. Set a download limit in Options > Preferences to see more. The
20 GB demo needs about 42 GB of disk. To repeat it, remove the torrent with "Also delete the downloaded
files" on peer2 first.

| Step, 20 GB file | Measured |
|---|---|
| Generate | 47 s |
| Compress and hash | 31 s, 21,474,836,480 to 1,073,385,468 bytes (20:1) |
| Download | 8 s, 1024 pieces of 1 MB |

## How it works

**Compression.** The file is cut into *chunks* of 4 MB. Worker threads compress them in parallel with
DEFLATE, each into its own gzip block. Each block stores its size, so extraction runs in parallel too. The
result is a normal `.gz` file. The ratio depends on the data: the generator mixes random bytes with
repeated text to reach 20:1, while videos or zip files hardly shrink. Compressing a second time hardly
helps, because the repetition is already gone (`npm run compress -- <file> --passes 3` shows it).

**Pieces and blocks.** The compressed data is cut again into equal *pieces* (16 kB to 16 MB, depending on
the size). The SHA-1 hash of every piece goes into the metadata. Over the network a piece travels in
*blocks* of 16 kB. A piece is saved only if its hash matches, otherwise it is downloaded again.

**Magnet link.** `magnet:?xt=urn:btih:<info-hash>&dn=<name>&tr=<tracker>`. The info-hash is the SHA-1 of
the metadata (names, sizes, piece hashes). The link contains no data and no file list. The client asks the
tracker and the DHT who has this hash, gets the metadata from a peer and hashes it. If the result is the
info-hash, the metadata is genuine, and with it every piece hash.

**One episode.** Each file covers a known range of pieces. Files that are not selected get priority 0, and
their pieces are never requested. Each episode is compressed separately; in one common archive, episode 3
could not be opened without the data before it. A piece shared by two episodes is needed whole to check
its hash, so the extra bytes are kept in the state folder.

**Which piece first.** Rarest first, so that no piece disappears from the swarm. *Endgame*: the last blocks
are requested from several peers at once.

**Who gets uploads.** Tit-for-tat: every 10 seconds the peers that give the most get the upload slots. One
slot rotates every 30 seconds so that new peers get a chance.

**Tracker and DHT.** The tracker only keeps a list of who has which info-hash, never files. The DHT is the
same list spread over the clients themselves, and works without a tracker.

## The code, step by step

### Sharing a file

1. `create-dialog.component.ts` sends `POST /api/v1/jobs`. Files picked with Upload are first sent in 4 MB
   slices (`api.service.ts` to `uploads.ts`).
2. `JobRunner.run()` in `jobs.ts` goes through the files and calls `compressFile()` in `codec.ts`.
3. `WorkerPool.ordered()` in `pool.ts` gives the chunks to the threads (`worker.ts`) and returns the results
   in order. At most two tasks per thread wait, so memory use stays small for any file size.
4. The threads hash the pieces. `buildInfo()` in `metainfo.ts` creates the metadata and its info-hash.
5. `Session.addCreated()` in `session.ts` saves it and starts seeding. `buildMagnet()` creates the link.

### Downloading from a magnet link

1. `AddUrlDialogComponent` sends `POST /api/v1/torrents`. `Session.addMagnet()` calls `parseMagnet()` and
   creates a `Torrent` that waits for the file selection.
2. `Torrent.tick()` runs every second: `announceTo()` asks the trackers, `searchDht()` the DHT, and
   `connectMore()` connects to the peers found.
3. `PeerSession` exchanges the handshake. `onMetadataMessage()` collects the metadata and checks it
   against the info-hash.
4. `add-dialog.component.ts` shows the files. OK calls `setFilePriority()` and starts the transfer.
5. `fill()` asks `PieceManager.nextBlock()` what to request. `onBlock()` receives the data.
6. `finishPiece()` checks the hash, `Storage.writePiece()` writes to disk, and `sendHave()` tells the other
   peers that this piece is now available here.
7. When a file is complete, `queueExtraction()` calls `decompressFile()`.

### Updating the screen

The server sends its state every second over one open connection (`GET /api/v1/stream`, server-sent
events). `store.service.ts` keeps it and informs the dialogs through an RxJS `Subject`. Each open tab loads
its own details once a second with an RxJS timer (`tabs/polling-tab.ts`).

## Every file

### Server (`server/src`)

| File | Purpose |
|---|---|
| `main.ts` | Starts one client: databases, session, web API |
| `tracker-main.ts` | Starts the tracker and a DHT node that everybody knows |
| `config.ts` | Reads and checks `.env` |
| `session.ts` | All torrents of one client: add, remove, settings, extraction, restore after a restart |
| `jobs.ts` | Create New Torrent: compress, hash, start seeding |
| `uploads.ts` | Receives browser uploads, which can resume after an interruption |
| `errors.ts` | Error type whose text may be shown to the user |
| `disk.ts` | Free disk space, which Node.js 16 cannot tell by itself |
| `gateway.ts`, `gateway-main.ts` | Only on Vercel: password, and forwarding to the two clients |
| `api/server.ts` | REST API, live stream, access check |
| `api/views.ts` | Turns internal objects into the JSON the interface needs |
| `bencode/bencode.ts` | Bencode, the data format of torrents |
| `torrent/magnet.ts` | Reads and writes magnet links |
| `torrent/metainfo.ts` | Reads and writes `.torrent` files, makes file names safe, chooses the piece size |
| `compression/format.ts` | Layout of the `.gz` blocks |
| `compression/codec.ts` | Compresses and extracts a whole file |
| `compression/pool.ts` | Distributes work to the threads |
| `compression/worker.ts` | Code inside a thread: compress, extract, SHA-1 |
| `engine/torrent.ts` | One torrent: finds peers, requests, checks, saves and seeds pieces |
| `engine/peer-session.ts` | One connection: messages, choke and interest state |
| `engine/wire.ts` | Handshake and message format |
| `engine/piece-manager.ts` | Chooses the next block and collects blocks into pieces |
| `engine/selection.ts` | Rarest-first and sequential order |
| `engine/choker.ts` | Tit-for-tat |
| `engine/storage.ts` | Maps pieces to files on disk |
| `engine/bitfield.ts` | One bit per piece: have it or not |
| `engine/rate.ts` | Speed limits and speed measurement |
| `discovery/tracker-client.ts` | Asks trackers over HTTP and UDP |
| `discovery/dht.ts` | DHT node (Kademlia) |
| `tracker/server.ts` | Tracker: answers over HTTP and UDP |
| `tracker/swarm-store.ts` | The tracker's list of peers in MongoDB |
| `db/mysql.ts` | MySQL tables and queries |
| `db/mongo.ts` | MongoDB collections; history expires by itself |
| `tools/generate.ts` | Generates test data with a chosen compression ratio |
| `tools/compress.ts` | Compression on the command line |
| `tools/args.ts` | Sizes and progress line for the tools |

`server/test` contains 20 tests. `units.test.ts` checks single parts, `swarm.test.ts` runs real transfers,
including a peer that sends false data. Start them with `npm test`.

### Interface (`client/src/app`)

| File | Purpose |
|---|---|
| `app.module.ts` | Lists all components, pipes and modules |
| `app.component.*` | Window: menus, toolbar, sidebar, status bar, drag and drop |
| `torrent-list.component.ts` | Main list and its right-click menu |
| `details.component.ts` | Lower pane with the tabs |
| `tabs/files-tab`, `info-tab`, `peers-tab`, `trackers-tab`, `pieces-tab`, `speed-tab`, `logger-tab` | One tab each |
| `tabs/polling-tab.ts` | Base class of the tabs: reloads the data regularly |
| `tabs/piece-data.ts` | Decodes the piece map sent by the server |
| `dialogs/create-dialog` | Create New Torrent |
| `dialogs/add-dialog` | File selection before a download |
| `dialogs/folder-picker` | Browses the disks of the computer |
| `dialogs/preferences-dialog` | Settings |
| `dialogs/small-dialogs` | Add from URL, Remove, Speed Limits, Label, About, messages |
| `dialogs/window` | Frame shared by all dialogs |
| `api.service.ts` | All calls to the client, including uploads |
| `store.service.ts` | Shared state: live data, selection, filter, open dialog |
| `models.ts` | Types of the data |
| `format.ts` | Sizes, speeds, times and status text |
| `dropped-files.ts` | Reads dropped files and folders |
| `icon.component.ts`, `resizable.directive.ts` | Icons, resizable columns |
| `../main.ts`, `../polyfills.ts`, `../browser.d.ts` | Start-up, zone.js, browser types unknown to TypeScript 4.1 |

### Other

| File | Purpose |
|---|---|
| `scripts/start.mjs` | `npm start`: runs the tracker and the clients |
| `Dockerfile`, `scripts/container.sh` | The container for Vercel and its start command |
| `scripts/jenkins.mjs` | `npm run jenkins`: downloads and runs Jenkins |
| `Jenkinsfile` | Steps of the pipeline |
| `jenkins/casc.yaml`, `plugins.txt` | Jenkins settings, job and plugins |
| `vercel.json` | Tells Vercel to build the `Dockerfile` |

On disk, `data/<client>/` contains `shared` (compressed files being shared), `downloads`, `staging`
(browser uploads in progress) and `state` (which pieces are complete).

## Deployment

    git push  ->  GitHub  ->  Jenkins: Install, Build, Test, Deploy, Check  ->  Vercel

Jenkins runs on your own computer, with Node.js 16, and asks GitHub every two minutes for a new commit on
`main`. If a test fails, nothing is deployed and the hosted version stays as it was. Vercel builds the
container from the `Dockerfile`, then the last step waits until the new version answers.

To set it up (Windows):

1. `npm install --global vercel@latest`, then `vercel login`.
2. Choose the password of the hosted version. The user name is `admin`. Without a password it stays closed.

       vercel env add ACCESS_PASSWORD --environment production --project utorrent-clone

3. Fill in the Jenkins and Vercel lines in `.env`.
4. `npm run jenkins` and keep the window open. Open http://localhost:8090, user `admin`. The password is in
   `JENKINS_DIR\secrets\JENKINS_ADMIN_PASSWORD`.

## Security and limits

- A client has no login, so it answers only requests from the same computer. On Vercel the gateway adds the
  password.
- Angular 11 and Node.js 16 no longer receive security updates. `npm audit` therefore reports many findings,
  mostly in the build tools, which are not part of the running application.
- Jenkins runs the code of every commit on `main`, so only trusted people should be able to push there.
- Everything listens on 127.0.0.1. To use two computers, set `BIND_ADDRESS=0.0.0.0` on both, put the
  address of the tracker's computer into `TRACKERS` and `DHT_BOOTSTRAP`, and open ports 6881, 6882, 6969
  and 6970 in the firewall.
- Not implemented: uTP, encrypted connections, router port forwarding, local peer discovery, BitTorrent v2.
- Limits of the free Vercel plan: 2 GB memory, and one connection lasts at most 5 minutes (the page reconnects
  by itself). With several visitors Vercel may start a second container, which has its own data.
