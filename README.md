# Wave: camera party games for a TV browser

The phone is the camera. It turns each picture into 64 by 36 dots plus a motion map (1,440 bytes) and sends
that to the TV over your home Wi-Fi. The TV only draws. No video, AI model, account or cloud server.

![Two players waving at the game menu](demo/menu.jpg)

## Run it

You need a computer with Node.js 18 or newer, on the same Wi-Fi as the TV and the phone.

    npm install
    npm start

1. Open the `http://...:8080` address it prints in the TV browser. Press OK once for full screen.
2. Scan the code with a phone. The browser warns about the certificate once, because your computer made it. Continue.
3. Tap Start camera, stand the phone sideways under the TV with its screen facing you, and step back.
4. Hold a wave over a game.

The server window lists each device when it gets through. If the TV says it cannot find the server and nothing is
listed, the computer's firewall is blocking it. On Windows, run this in PowerShell as administrator:

    Get-NetFirewallRule -DisplayName "*node*" | Where-Object { $_.Direction -eq "Inbound" -and $_.Action -eq "Block" } | Disable-NetFirewallRule
    New-NetFirewallRule -DisplayName "Wave TV games" -Direction Inbound -Protocol TCP -LocalPort 8080,8443 -RemoteAddress LocalSubnet -Action Allow

The first line turns off any old rule that blocks Node. The second lets in only devices on your own network.
A VPN on the computer can also block them, so try pausing it.
If the computer has several network addresses and it picks the wrong one, choose it yourself:

- Windows PowerShell: `$env:HOST="192.168.1.20"; npm start`
- Mac or Linux: `HOST=192.168.1.20 npm start`

## Players

- One phone: one or two people side by side. Choose on the phone.
- Two to four phones: one person each. Each phone gets its own strip of the TV.

## If it feels slow

Press the bottom right corner of the TV page (or `d` on a keyboard) to see the timing.

| You see | Meaning | Try |
|---|---|---|
| TV draws under 30 fps | The TV is the limit | Restart the TV, close its other apps, or use a laptop on HDMI |
| Phone and back over 60 ms | Wi-Fi is the limit | Use 5 GHz, or a network cable to the TV or computer |
| Phone thinks over 15 ms | The phone is the limit | Use a newer phone, and turn off battery saver |
| All good, but still late | The TV's picture processing | Turn off motion smoothing, or use HDMI with Game Mode |

## Files

- `server.js`: serves both pages and passes pictures from phone to TV. If the TV falls behind, old pictures are dropped and the newest is sent.
- `public/phone.html`, `public/eye.js`: camera, shrinking, motion.
- `public/tv.html`, `public/engine.js`: the games. Keep this code to 2015-level JavaScript so old TVs can run it.
- `demo/index.html`: a playable page with a cartoon player, using the same `eye.js` and `engine.js`. Serve the whole folder to open it.

## Status

Tested in desktop Chromium with a simulated camera. Not yet tested on a real Samsung TV or a real phone.
The font is Lilita One, under the SIL Open Font License (`public/lilita-LICENSE.txt`).
