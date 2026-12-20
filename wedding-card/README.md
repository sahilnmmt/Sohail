# Wedding card intro animation

`make_intro.py` renders a 7-second intro animation in Python (Pillow + numpy, encoded with ffmpeg) and embeds it in the wedding invitation.

When a guest taps the wax seal, the envelope opens and the intro plays full screen: sparkles and rose petals, a gold ring that draws itself, interlocked rings, the couple's names, "are getting married" and the date, then a light burst into the card. A **Skip** button lets guests jump straight to the card.

```
python3 make_intro.py                  # invitation_source.html -> wedding_invitation.html (+ intro.mp4)
python3 make_intro.py --preview 2 4 6  # save PNG stills at those seconds, without rendering the video
```

- The names, date and theme colour come from the invitation's embedded config (`embedded-wedding-config`). After changing them in the source, run the script again to bake them into the video.
- The video is embedded in the HTML as base64, so `wedding_invitation.html` is a single file you can share. The "Guest Copy" download keeps the intro.
- Fonts: Great Vibes and Cormorant Garamond (SIL Open Font License, see `fonts/OFL.txt`).
