# Portal MC Server Host

Desktop app for Windows that hosts Minecraft servers from your own PC.

## Download

Get `PortalHostSetup.exe` from the [latest release](https://github.com/Unknown-Guest/Portal-MC-Server-Host/releases/latest) and open it.

If Windows shows "Windows protected your PC", choose **More info**, then **Run anyway**.

## Build

Every change to `main` is tested and built by GitHub Actions. To build on your own Windows PC, install Node.js and run `BUILD.bat`.

Raise `version` in `package.json` to publish a new release; otherwise the current release's installer is replaced.
