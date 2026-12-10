#!/bin/sh
# Publishes OIZO_STAGING_SOURCE_URL on this mediamtx path. mediamtx runs it at startup and again whenever it exits.
#
# Live stream: relayed as is. Video: played once from the position that matches the time of day, so a 24-hour video
# shows the same moment of the day every day; at its end the script exits and starts again from the new position.
set -eu

src="${OIZO_STAGING_SOURCE_URL:?OIZO_STAGING_SOURCE_URL is not set}"
mode="${OIZO_STAGING_SOURCE_MODE:-auto}"
start="${OIZO_STAGING_SOURCE_START:-00:00}"
out="rtsp://127.0.0.1:${RTSP_PORT:-8554}/${MTX_PATH:-feeder}"

# A video platform page (YouTube…): yt-dlp resolves it to the stream's address, which expires after a few hours; it is
# resolved again at every start. Only for live streams: a recorded video is better downloaded once (see README.md).
case "$src" in
  https://www.youtube.com/* | https://youtube.com/* | https://youtu.be/* | https://m.youtube.com/*)
    echo "camera: resolving $src with yt-dlp"
    src="$(yt-dlp --quiet --no-warnings -g -f 'best[protocol^=m3u8][vcodec^=avc1]/best[vcodec^=avc1]' "$src")" || {
      echo "camera: yt-dlp could not resolve the page, trying again in a minute" >&2
      sleep 60
      exit 1
    }
    [ "$mode" = auto ] && mode=live
    ;;
esac

if [ "$mode" = auto ]; then
  case "$src" in
    rtsp://* | rtsps://* | rtmp://* | rtmps://* | srt://* | *.m3u8 | *.m3u8\?*) mode=live ;;
    *) mode=loop ;;
  esac
fi

# Video only, copied: no re-encoding, so the source must be H.264.
output_args="-map 0:v:0 -c copy -an -f rtsp -rtsp_transport tcp"

case "$mode" in
  live)
    input_args=""
    case "$src" in rtsp://* | rtsps://*) input_args="-rtsp_transport tcp" ;; esac
    echo "camera: relaying the live stream"
    # shellcheck disable=SC2086
    exec ffmpeg -hide_banner -loglevel warning $input_args -i "$src" $output_args "$out"
    ;;
  loop)
    duration="$(ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 "$src" || true)"
    # Seconds since the video's first frame, by the clock, modulo the video's length.
    offset="$(date '+%H %M %S' | awk -v start="$start" -v duration="$duration" '{
      split(start, s, ":")
      t = ($1 * 3600 + $2 * 60 + $3) - (s[1] * 3600 + s[2] * 60)
      t = (t % 86400 + 86400) % 86400
      if (duration + 0 > 0) t = t % int(duration)
      printf "%d", t
    }')"
    echo "camera: playing the video from ${offset}s (length: ${duration:-unknown}s)"
    # shellcheck disable=SC2086
    exec ffmpeg -hide_banner -loglevel warning -re -ss "$offset" -i "$src" $output_args "$out"
    ;;
  *)
    echo "camera: unknown OIZO_STAGING_SOURCE_MODE '$mode' (auto, loop or live)" >&2
    sleep 60
    exit 1
    ;;
esac
