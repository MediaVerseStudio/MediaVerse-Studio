# Android Auto head-unit profiles

Profiles for Google's Desktop Head Unit (DHU, SDK package `extras;google;auto`) covering common car screen sizes.
Android Auto only projects at 800×480, 1280×720 or 1920×1080; a screen of another shape gets the nearest size with
margins (`marginheight`/`marginwidth`), and a denser panel gets a higher `dpi`.

| Profile | Screen | Projected as | Input |
| --- | --- | --- | --- |
| `800x480-6.5in-knob.ini` | 6.5" 800×480 | 800×480, dpi 144 | touch + knob |
| `800x480-8in-knob.ini` | 8" 800×480 | 800×480, dpi 117 | touch + knob |
| `1280x640-9.2in.ini` | 9.2" 1280×640 | 1280×720 with 80 px margin | touch |
| `1280x680-9.2in.ini` | 9.2" 1280×680 | 1280×720 with 40 px margin | touch |
| `1280x542-10in-ultrawide.ini` | 10" ultrawide 1280×542 | 1280×720 with 178 px margin | touch |
| `1280x720-10in.ini` | 10" 1280×720 | 1280×720, dpi 147 | touch |
| `1920x1200-11.4in.ini` | 11.4" 1920×1200 | 1920×1080, dpi 199 | touch |
| `1920x1080-13.1in.ini` | 13.1" 1920×1080 | 1920×1080, dpi 168 | touch |
| `1920x1080-dense.ini` | small, dense 1080p screen | 1920×1080, dpi 240 | touch |

Run (phone on USB, Android Auto developer mode on, **Start head unit server** chosen in its menu):

```powershell
adb forward tcp:5277 tcp:5277
& "$env:LOCALAPPDATA\Android\Sdk\extras\google\auto\desktop-head-unit.exe" -c tools\android-auto\800x480-8in-knob.ini
```

The DHU console takes `tap x y`, `dpad rotate left|right`, `dpad click`, `keycode media_next` and `screenshot file.png`.
2560×1440 projection did not connect with DHU 2.0 in testing, so larger panels are modelled at 1080p.

Checked on 2026-12-18 (Android Auto 18.1): the car root shows Artists, Albums, Playlists and More (Folders, Genres,
Songs) on every profile; browsing, a 6,000-song list, playback, the steering-wheel keys and the knob all work. Covers
are sized for the 1080p screens (Now Playing 800 px, tiles 512 px, song rows 192 px); the phone draws the car's
screen, so larger covers cost the phone, not the car.
