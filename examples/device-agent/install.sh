#!/bin/sh
# Installs Oizo's device agent as a systemd service on this machine, or updates it. See README.md.
#
#   sudo sh install.sh <broker address> [identifier] [name]
#   sudo sh install.sh mqtt://192.168.1.10:1883 feeder-camera "Feeder camera"
#
# Run again without arguments, it updates the script and keeps the settings.
set -eu

# Where the agent's files are downloaded from when they are not next to this script.
: "${OIZO_AGENT_SOURCE:=https://raw.githubusercontent.com/robinsimonklein/oizo/main/examples/device-agent}"
# For packaging and tests: files go under this folder, and nothing is installed or started.
: "${DESTDIR:=}"

url=${1:-}
id=${2:-}
name=${3:-}
env_file="$DESTDIR/etc/oizo-agent.env"

fail() {
  echo "oizo-agent: $1" >&2
  exit 1
}

[ -n "$DESTDIR" ] || [ "$(id -u)" = 0 ] || fail "run this as root, for example with sudo"
[ -n "$url" ] || [ -f "$env_file" ] ||
  fail "give the broker's address, for example: install.sh mqtt://192.168.1.10:1883 feeder-camera \"Feeder camera\""
case "$url" in
  '' | mqtt://* | mqtts://*) ;;
  *) fail "the broker's address starts with mqtt:// or mqtts://" ;;
esac
case "$url$id$name" in
  *\"* | *\\* | *'
'*) fail "the address, the identifier and the name cannot hold a quote, a backslash or a line break" ;;
esac

if [ -z "$DESTDIR" ]; then
  command -v systemctl >/dev/null || fail "systemd was not found: run oizo-agent.sh your own way (see README.md)"
  if ! command -v mosquitto_pub >/dev/null; then
    command -v apt-get >/dev/null || fail "install mosquitto_pub (package mosquitto-clients) first"
    apt-get update -qq
    apt-get install -y -qq mosquitto-clients
  fi
fi

# A file of the agent: the one next to this script, otherwise downloaded.
here=$(dirname "$0")
place() {
  target="$DESTDIR$2"
  mkdir -p "$(dirname "$target")"
  if [ -f "$here/$1" ]; then
    cp "$here/$1" "$target.new"
  elif command -v curl >/dev/null; then
    curl -fsSL "$OIZO_AGENT_SOURCE/$1" -o "$target.new"
  elif command -v wget >/dev/null; then
    wget -q "$OIZO_AGENT_SOURCE/$1" -O "$target.new"
  else
    fail "curl or wget is needed to download $1"
  fi
  chmod "$3" "$target.new"
  mv "$target.new" "$target"
}
place oizo-agent.sh /usr/local/bin/oizo-agent.sh 755
place oizo-agent.service /etc/systemd/system/oizo-agent.service 644

# The settings may hold the broker's password: readable by root only.
if [ -n "$url" ]; then
  mkdir -p "$(dirname "$env_file")"
  (
    umask 077
    {
      printf 'OIZO_AGENT_MQTT_URL="%s"\n' "$url"
      [ -z "$id" ] || printf 'OIZO_AGENT_ID="%s"\n' "$id"
      [ -z "$name" ] || printf 'OIZO_AGENT_NAME="%s"\n' "$name"
    } >"$env_file"
  )
fi

if [ -z "$DESTDIR" ]; then
  systemctl daemon-reload
  systemctl enable --quiet oizo-agent
  systemctl restart oizo-agent
  echo "oizo-agent is running: this machine shows up in Oizo, under System, within a few seconds."
  echo "Its settings are in $env_file, its logs in: journalctl -u oizo-agent"
fi
