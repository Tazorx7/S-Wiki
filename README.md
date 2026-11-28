# S-Wiki

A tiny hotkey utility: select a screen region, ask an optional question, and get the answer in your terminal and clipboard. No server, no UI, no npm packages. If you have per-key RGB hardware, it can also flash the answer's letter (A/B/C/D) through OpenRGB instead of showing an overlay.

## Install

1. Node.js 20.12+ (check with `node -v`). No `npm install` needed.
2. Copy `.env.example` to `.env` and add your Gemini API key from [AI Studio](https://aistudio.google.com/app/apikey).
3. Make the command available on your PATH:
   - Linux/macOS: `chmod +x screen-ask.js` and symlink it, e.g. `ln -s "$PWD/screen-ask.js" ~/.local/bin/screen-ask`
   - Windows: put this folder on your PATH and call `screen-ask.cmd` (or make a shortcut to it).

## Use

```sh
screen-ask                       # ask about the selected region
screen-ask "what does this say?" # with a question
screen-ask --setup-keys          # map A/B/C/D to your RGB keys (optional)
```

The answer is printed and copied to the clipboard. Screenshots are deleted immediately after the request; nothing is stored.

Set `GEMINI_MODEL=auto` in `.env` to try `gemini-4-hydrogen`, then `gemini-3.8-flash`, then `gemini-3.5-flash-lite`, using the first one your key can access. The chosen model is cached in `.model-cache`; delete that file to re-probe. Quota and key errors are never treated as "model unavailable".

## Hotkey setup (one-time)

Bind the `screen-ask` command in your desktop environment — no in-app hotkey listener is needed (and Wayland does not allow one):

- **GNOME:** Settings → Keyboard → Keyboard Shortcuts → Custom Shortcut → command `screen-ask`.
- **KDE Plasma:** System Settings → Shortcuts → Custom Shortcuts → Add Command.
- **Hyprland:** `bind = $mod, S, exec, screen-ask`.
- **macOS:** System Settings → Keyboard → Keyboard Shortcuts → Services, or use Shortcuts.app with a "Run Shell Script" action calling `/path/to/screen-ask`.
- **Windows:** create a shortcut to `screen-ask.cmd` and assign a shortcut key in its Properties.

## Region capture

- **Wayland:** `slurp` + `grim` for region selection if available; otherwise the xdg-desktop-portal helper (`python3` + `python3-gi`, already on GNOME) captures the real screen automatically — no manual screenshots; then `gnome-screenshot -a`, then full-screen `ffmpeg -f x11grab` (X11-only, black for native Wayland windows).
- **X11:** `scrot -s`.
- **macOS:** built-in `screencapture -i`.
- **Windows:** built-in PowerShell + .NET selection form (`lib/capture-windows.ps1`).

Clipboard copy uses `wl-copy` (Wayland), `xclip` (X11), `pbcopy` (macOS) or `clip.exe` (Windows). If the copy tool is missing, the answer is still printed.

## OpenRGB key flashing (optional)

Requires OpenRGB running with its **SDK server enabled**, and a keyboard that exposes **individual LEDs**. Run `screen-ask --setup-keys`: it lists every LED and asks which `device:index` corresponds to A, B, C and D, saving the map in `config.json`. When an answer contains a choice letter, that key flashes green briefly and its previous color is restored. If OpenRGB is unavailable or the keyboard is zone-only, you get a one-line warning and the normal output.

## Privacy

Screenshots and your question are sent to Google's Gemini API. The API key stays in your local `.env` and is sent only to Google over HTTPS. No history is kept.

## Tests

```sh
node --test
```
