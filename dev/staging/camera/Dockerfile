# Fake camera: mediamtx (RTSP server) with ffmpeg, which publishes the staging source on rtsp://camera:8554/feeder.
FROM bluenviron/mediamtx:latest-ffmpeg
# Time zones, for the clock alignment of looped videos; yt-dlp, for live streams given as a YouTube page.
RUN apk add --no-cache tzdata yt-dlp
COPY mediamtx.yml /mediamtx.yml
COPY camera.sh /camera.sh
RUN chmod +x /camera.sh
