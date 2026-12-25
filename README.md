# Portal MC Server Host

Desktop app for Windows that hosts Minecraft servers from your own PC.

## Download

Get `PortalHostSetup.exe` from the [latest release](https://github.com/Unknown-Guest/Portal-MC-Server-Host/releases/latest) and open it.

If Windows shows "Windows protected your PC", choose **More info**, then **Run anyway**.

## Remote access

In Portal Host, open **Remote access**, turn it on and set a password. It is always `https`, using a certificate the app makes on your PC, so the browser warns once: choose **Advanced**, then continue.

For use away from home, also turn on **Outside your network** (password of 12 characters or more). Portal Host asks your router to open the port; if the router refuses, forward that TCP port to the PC yourself. Allow Portal Host if Windows Firewall asks. The PC has to stay on with Portal Host running.

## Build

Every change to `main` is tested and built by GitHub Actions. To build on your own Windows PC, install Node.js and run `BUILD.bat`.

Raise `version` in `package.json` to publish a new release; otherwise the current release's installer is replaced.
