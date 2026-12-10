# Staging

A complete Oizo without a feeder: the application built from this checkout, a real [Frigate](https://frigate.video)
(detection only), an MQTT broker and a fake camera. The camera plays a video of a feeder, or relays a live stream, as an
RTSP stream that Frigate watches like a real one. Use it to try a branch end to end, from Frigate's detection to the
identification and the statistics, before a release.

| Service     | Role                                                                                        |
| ----------- | ------------------------------------------------------------------------------------------- |
| `oizo`      | The application, built from the repository root (not the published image).                  |
| `frigate`   | Frigate, CPU detector, one camera `feeder`. Configuration: `frigate/config.yml`.            |
| `mosquitto` | Anonymous MQTT broker, reachable only inside the compose network.                           |
| `camera`    | [mediamtx](https://github.com/bluenviron/mediamtx) and ffmpeg: `rtsp://camera:8554/feeder`. |

## Running it

```bash
cd dev/staging
cp .env.example .env              # set OIZO_APP_SECRET and OIZO_STAGING_SOURCE_URL
docker compose up -d --build      # again after every change: the image is rebuilt from the code
```

Then open <http://localhost:3300>, create the administrator account and follow the wizard: Frigate
(`http://frigate:5000`) and the broker (`mqtt://mosquitto:1883`) are already filled in, and the camera is `feeder`.
Frigate's own interface is on <http://localhost:5300>. Both ports are bound to 127.0.0.1 only.

Everything is kept in this compose's own volumes (project name `oizo-staging`): `docker compose down -v` starts over.

## The video source

`OIZO_STAGING_SOURCE_URL` says what the camera films. Its kind is guessed from the URL (`OIZO_STAGING_SOURCE_MODE`
forces it):

- **A video file (`loop`)**: a path under `/videos` (the host folder `OIZO_STAGING_VIDEOS_DIR`, `./videos` by
  default, ignored by git) or an http(s) URL. The video is aligned on the clock: the camera starts at the position that
  matches the time of day (`OIZO_STAGING_SOURCE_START` is the time of its first frame), and starts again from the new
  position at its end. With 24 hours of a feeder, the same birds come back at the same time every day, at night too:
  two versions of Oizo can be compared on the same day, and a regression shows in the statistics.
- **A live stream (`live`)**: `rtsp://`, `rtmp://`, `srt://`, an HLS playlist (`.m3u8`) or a YouTube live page,
  relayed as is. Closer to real life, but nothing repeats, and a stream that goes down stops the detections. A YouTube
  page is resolved with [yt-dlp](https://github.com/yt-dlp/yt-dlp) at every start, since its stream addresses expire
  after a few hours; YouTube may refuse servers' addresses (data centres), in which case the camera retries every
  minute and logs it.

The video is not re-encoded: it must be H.264 (audio is dropped). No video is versioned in this repository: use one
you are allowed to use. To prepare a file (H.264, 1280×720, playable from any position):

```bash
ffmpeg -i source.mkv -map 0:v:0 -c:v libx264 -preset veryfast -crf 26 -vf scale=-2:720 -r 15 -g 30 \
  -an -movflags +faststart videos/feeder.mp4
```

A 24-hour video can be recorded from a live stream with the same command and `-t 24:00:00`, ideally starting at
midnight (otherwise set `OIZO_STAGING_SOURCE_START`).

## On Dokploy

Create a Compose application from this repository, with `./dev/staging/compose.yaml` as the compose path and automatic
deployment on push: the application is rebuilt from the branch at every push.

- Environment tab: the variables of `.env.example`, at least `OIZO_APP_SECRET` (its own, never production's) and
  `OIZO_STAGING_SOURCE_URL`, plus `OIZO_AUTH_URL` with the domain's https address.
- Domains tab: service `oizo`, port 3000. The published ports stay bound to 127.0.0.1 and are not needed.
- Video file: outside the deployment folder, which is replaced at every deployment. Either an http(s) URL, or a folder
  on the server (for example `OIZO_STAGING_VIDEOS_DIR=/srv/oizo-staging/videos`).

Frigate's CPU detector at 4 frames per second in 640×360 needs about one core.
