#!/bin/sh
# Publishes this machine's state (processor, memory, storage, temperature) on an MQTT broker, for Oizo's "System"
# screen. Needs a Linux system and `mosquitto_pub` (package `mosquitto-clients`). See README.md.
set -eu

# Address of the broker Oizo listens to: mqtt://host:1883, mqtt://user:password@host:1883, or mqtts:// for TLS.
: "${OIZO_AGENT_MQTT_URL:?set OIZO_AGENT_MQTT_URL, for example mqtt://192.168.1.10:1883}"
# Identifier of this device: letters, digits, "-" and "_". Defaults to the host name.
OIZO_AGENT_ID=$(printf '%s' "${OIZO_AGENT_ID:-$(hostname)}" | tr -c 'A-Za-z0-9_-' '-' | cut -c 1-64)
# Name shown in Oizo. Defaults to the identifier.
OIZO_AGENT_NAME=$(printf '%s' "${OIZO_AGENT_NAME:-$OIZO_AGENT_ID}" | tr -d '"\\' | cut -c 1-60)
# Seconds between two reports. Oizo keeps one a minute, and shows a device offline after three minutes of silence.
: "${OIZO_AGENT_INTERVAL:=60}"
# The disk to watch, as any folder on it. Empty: no disk is reported.
: "${OIZO_AGENT_DISK=/}"

topic="oizo/devices/$OIZO_AGENT_ID"

# Processor time since start-up: "<busy> <total>", all cores together.
cpu_times() {
  awk '/^cpu / { idle = $5 + $6; total = 0; for (i = 2; i <= 9; i++) total += $i; print total - idle, total }' /proc/stat
}

# The hottest thermal sensor, in °C, or nothing on a machine without one.
temperature() {
  cat /sys/class/thermal/thermal_zone*/temp 2>/dev/null |
    awk '$1 > 0 && $1 < 150000 && $1 > max { max = $1 } END { if (max) printf "%.1f", max / 1000 }'
}

report() {
  cpu=$(echo "$1 $2" | awk '{ total = $4 - $2; if (total > 0) printf "%.1f", ($3 - $1) * 100 / total }')
  memory=$(awk '
    /^MemTotal:/ { total = $2 }
    /^MemAvailable:/ { available = $2 }
    END { if (total) printf "{\"used\":%.0f,\"total\":%.0f}", (total - available) * 1024, total * 1024 }
  ' /proc/meminfo)
  disk=
  [ -z "$OIZO_AGENT_DISK" ] || disk=$(df -Pk "$OIZO_AGENT_DISK" 2>/dev/null |
    awk 'NR == 2 && $2 > 0 { printf "{\"used\":%.0f,\"total\":%.0f}", $3 * 1024, $2 * 1024 }')
  heat=$(temperature)
  uptime=$(awk '{ printf "%.0f", $1 }' /proc/uptime)

  printf '{"name":"%s"' "$OIZO_AGENT_NAME"
  [ -n "$cpu" ] && printf ',"cpu":%s' "$cpu"
  [ -n "$memory" ] && printf ',"memory":%s' "$memory"
  [ -n "$disk" ] && printf ',"disk":%s' "$disk"
  [ -n "$heat" ] && printf ',"temperature":%s' "$heat"
  [ -n "$uptime" ] && printf ',"uptime":%s' "$uptime"
  printf '}'
}

previous=$(cpu_times)
# A first report soon after the start, then one per interval.
sleep 5
while :; do
  current=$(cpu_times)
  # A broker that does not answer is tried again at the next report.
  mosquitto_pub -L "${OIZO_AGENT_MQTT_URL%/}/$topic" -m "$(report "$previous" "$current")" ||
    echo "oizo-agent: could not publish on $topic" >&2
  previous=$current
  sleep "$OIZO_AGENT_INTERVAL"
done
