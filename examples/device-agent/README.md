# Device agent

Oizo's "System" screen shows the server it runs on and Frigate's machine by itself. Any other machine (the computer
holding the camera, or Frigate's host for its processor temperature, which Frigate does not report) shows up there
once it publishes its measurements on the MQTT broker Oizo listens to.

`oizo-agent.sh` does it for a Linux machine: every minute it reads the processor, the memory, a disk, the temperature
and the time since start-up from `/proc` and `/sys`, and publishes them. It needs a POSIX shell, `awk`, `df` and
`mosquitto_pub`.

## Installing it

### In one command

On the device (Raspberry Pi OS, Debian, Ubuntu, or any Linux with systemd), with the address of the broker Oizo
listens to, an identifier and a name for the device:

```bash
curl -fsSL https://raw.githubusercontent.com/robinsimonklein/oizo/main/examples/device-agent/install.sh |
  sudo sh -s -- mqtt://192.168.1.10:1883 feeder-camera "Feeder camera"
```

`install.sh` installs `mosquitto-clients` when it is missing (with `apt`), puts the script in `/usr/local/bin`, its
settings in `/etc/oizo-agent.env` (readable by root only: the address may hold the broker's password) and starts the
`oizo-agent` service. The device appears in Oizo within a few seconds, under System. Run again without arguments, it
updates the script and keeps the settings. Read it before running it, as any script piped into a root shell; from a
checkout of this repository, `sudo sh install.sh …` does the same with the files next to it.

`journalctl -u oizo-agent` shows what goes wrong. To remove it:

```bash
sudo systemctl disable --now oizo-agent
sudo rm /usr/local/bin/oizo-agent.sh /etc/systemd/system/oizo-agent.service /etc/oizo-agent.env
```

### In a container

On a machine that already runs Docker, such as Frigate's, nothing needs to be installed on the host: copy
`oizo-agent.sh` next to the compose file and add the service of [`compose.yaml`](compose.yaml) to it, with
`OIZO_AGENT_MQTT_URL` and `OIZO_AGENT_ID` in its `.env`. A container reads the host's processor, memory and
temperature; it reports no disk unless a folder of the host is mounted for it (Frigate already reports its own).

### By hand

```bash
sudo apt install mosquitto-clients
sudo install -m 755 oizo-agent.sh /usr/local/bin/oizo-agent.sh
sudo install -m 644 oizo-agent.service /etc/systemd/system/oizo-agent.service
sudo install -m 600 /dev/null /etc/oizo-agent.env
sudoedit /etc/oizo-agent.env        # see the settings below
sudo systemctl enable --now oizo-agent
```

## Settings

| Variable              | Default        | Meaning                                                                                      |
| --------------------- | -------------- | -------------------------------------------------------------------------------------------- |
| `OIZO_AGENT_MQTT_URL` | required       | The broker: `mqtt://host:1883`, `mqtt://user:password@host:1883`, or `mqtts://` for TLS      |
| `OIZO_AGENT_ID`       | the host name  | Identifier of the device, the last level of its topic: letters, digits, `-` and `_`          |
| `OIZO_AGENT_NAME`     | the identifier | Name shown in Oizo                                                                           |
| `OIZO_AGENT_INTERVAL` | `60`           | Seconds between two reports. Oizo keeps one a minute, and shows a device offline after three |
| `OIZO_AGENT_DISK`     | `/`            | The disk to watch, as any folder on it. Empty: none                                          |

For example, in `/etc/oizo-agent.env`:

```bash
OIZO_AGENT_MQTT_URL=mqtt://192.168.1.10:1883
OIZO_AGENT_ID=feeder-camera
OIZO_AGENT_NAME=Feeder camera
```

On the broker, the agent's account needs write access to `oizo/devices/#`, and Oizo's account read access to it.

## The message

Anything can stand in for the script (Telegraf, a Home Assistant automation, another language): publish a JSON object
on `oizo/devices/<id>`, at least every three minutes for the device to stay online.

```json
{
  "name": "Feeder camera",
  "cpu": 23.5,
  "memory": { "used": 232448000, "total": 437248000 },
  "disk": { "used": 4123456789, "total": 31268536320 },
  "temperature": 48.3,
  "uptime": 123457,
  "metrics": { "fan_rpm": 2400 }
}
```

| Field         | Unit                                                                 |
| ------------- | -------------------------------------------------------------------- |
| `name`        | Text, 60 characters at most. Defaults to the identifier              |
| `cpu`         | Percentage of the whole machine, all cores together, from 0 to 100   |
| `memory`      | Bytes in use and in total (what the system can free at once is free) |
| `disk`        | Bytes in use and in total                                            |
| `temperature` | °C                                                                   |
| `uptime`      | Seconds since start-up                                               |
| `metrics`     | Your own measures: `{ "<name>": <number> }`, 12 at most (see below)  |

`metrics` names are lowercase letters, digits, `.`, `_` and `-`, 32 characters at most, starting with a letter. Each one
is kept over time like the others and gets a chart of its own on the screen, titled by its name.

Every field is optional: a device gives what it has, and Oizo shows only that. Other fields are ignored. A message
that is not valid (a figure out of range, more than 4096 bytes) is ignored as a whole. The identifiers `oizo` and
`frigate` are taken, and Oizo follows 32 such devices at most.
