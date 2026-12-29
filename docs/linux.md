# Mayorly on Linux

Choose x64 for Intel or AMD, arm64 for 64-bit Arm. Use a graphical session with X11 or XWayland.

## Install

- On Ubuntu or Debian, download the matching deb and run `sudo apt install ./Mayorly-*.deb` from a folder with just that version. Launch Mayorly from Applications or run `mayorly`.
- For the AppImage, save it as `~/.local/bin/mayorly` and run `chmod +x ~/.local/bin/mayorly && ~/.local/bin/mayorly`. Keep it somewhere writable. The first launch adds a desktop entry for `mayorly://` links. A fixed name keeps shortcuts working after an update.
- If Ubuntu blocks the AppImage sandbox, install the deb with the line above. It includes an AppArmor profile for Mayorly. Leave sandboxing on.

The pet, panels, timer, account sync, shortcuts and right-click menu work through X11. On Wayland the launcher selects XWayland so the pet can move and stay above other windows. KDE shows the tray icon. GNOME may need an AppIndicator extension. Right-click the tomato for the same menu. Start Mayorly again to show a hidden pet.

## Shortcuts and helpers

On Wayland an X11 shortcut can miss keys while another app has focus. In Settings, Hotkeys, copy the command beside the action. Paste it into a custom shortcut in the desktop's keyboard settings. For example, `mayorly --do=capture` opens Capture even if Mayorly was closed. Use the full executable path if the desktop cannot find it.

Open at login uses XDG autostart. Screen lock follows logind's LockedHint when available. Force mode mutes through pactl or wpctl. A break pauses MPRIS players through gdbus, including music. On a desktop without those tools the break still runs. Calls, full screen apps and other apps' buttons cannot be detected. Use gaming mode to hold ordinary breaks.

Voice can listen locally. Narration, typing in other apps, grabbing a selection and detecting game loading screens have no Linux helper. For prompt switching use the Chrome extension or the Claude Code and Codex hooks. Put node, claude, codex and agy on the desktop session's PATH as needed. Mayorly uses the desktop keyring when available, otherwise a private key file beside the save.

## Updates and builds

Installed copies check GitHub releases at startup and every half hour. The AppImage replaces itself. For the deb, choose Update now and approve the system prompt. An unpacked copy does not update itself.

`linux.yml` builds on a machine of each processor: the tests, the voice's libraries with their paths set by patchelf, both packages taken apart and looked at, and the app started under Xvfb with a session bus of its own. Every release has it built and takes both along, with `latest-linux.yml` and `latest-linux-arm64.yml`, where an installed copy looks for its update ([platforms.md](platforms.md)).
