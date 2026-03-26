# macOS LaunchAgent Services

These `.plist` files let you run MusicBrainz Server as macOS background services
via `launchctl`, equivalent to the `systemd` service files used in Docker/Linux.

## Setup

1. Edit each `.plist` file and update `WorkingDirectory` to your checkout path.

2. Copy to `~/Library/LaunchAgents/`:

```bash
cp contrib/macos/*.plist ~/Library/LaunchAgents/
```

3. Load the services:

```bash
launchctl load ~/Library/LaunchAgents/com.musicbrainz.server.plist
launchctl load ~/Library/LaunchAgents/com.musicbrainz.renderer.plist
```

## Usage

```bash
# Start
launchctl start com.musicbrainz.server
launchctl start com.musicbrainz.renderer

# Stop
launchctl stop com.musicbrainz.server
launchctl stop com.musicbrainz.renderer

# Check status
launchctl list | grep musicbrainz

# View logs
tail -f /tmp/musicbrainz-server.log
tail -f /tmp/musicbrainz-renderer.log
```

## Uninstall

```bash
launchctl unload ~/Library/LaunchAgents/com.musicbrainz.server.plist
launchctl unload ~/Library/LaunchAgents/com.musicbrainz.renderer.plist
rm ~/Library/LaunchAgents/com.musicbrainz.*.plist
```

## Alternative: Use Task

If you have [Task](https://taskfile.dev) installed, you can skip launchd and
run the server directly:

```bash
task dev    # Start development server
```
