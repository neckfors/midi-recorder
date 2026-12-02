# MIDI Recorder

Record your playing on a MIDI keyboard, save it as a `.mid` file, send it to a friend,
and let them watch and hear how you played.

**Open the app: https://neckfors.github.io/midi-recorder/**

## Record

1. Open the app in Chrome, Edge or Firefox on a computer (Safari and iPhone/iPad cannot read MIDI keyboards).
2. Connect the MIDI keyboard with USB and click **Allow** when the browser asks about MIDI.
3. Press the red button, wait for the 5 second countdown, play, and press it again to stop
   (pressing it during the countdown cancels).
4. Press **Save .mid file** and send the file from your downloads folder.

## Watch a recording

Press **Open file** (or drop the file on the page). Notes rise from an 88-key piano as they were
played. You can pause, jump around and slow it down. No keyboard needed.

## Computer keyboard

For testing without a MIDI keyboard: `A` to `'` are the white keys (starting at C), the row above
has the black keys, `Z` and `X` change octave, `Space` is the sustain pedal and `Shift` plays louder.
(On non-US layouts, use the keys in the same positions.)

## Privacy

Everything stays in your browser. Nothing is uploaded.

## Running it locally

It is a static page with no build step: open `index.html`, or serve the folder with any web server.
