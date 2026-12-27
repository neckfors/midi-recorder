# <img src="icon.svg" alt="" width="32"> MIDI Recorder

Record your playing on a MIDI keyboard, download it as a `.mid` file, send it to a friend,
and let them watch and hear how you played.

**Open the app: https://neckfors.github.io/midi-recorder/**

## Record

1. Open the app in Chrome, Edge or Firefox on a computer (Safari and iPhone/iPad cannot read MIDI keyboards).
2. Connect the MIDI keyboard with USB and click **Allow** when the browser asks about MIDI.
3. Press the red button, wait for the 5 second countdown in the middle of the screen (amber frame), play
   while the frame glows red (the screen is cleared of earlier notes), and press it again to stop
   (pressing it during the countdown cancels).
4. Press **Download** on the recording in the list and send the file from your downloads folder.

## Your recordings

Every take is kept in the browser automatically and listed below the piano, where you can
**Listen** to it again, **Rename** it, **Download** it as a `.mid` file or **Delete** it (press **Confirm**, which
appears on the same button). The list belongs to that
browser on that computer, and clearing the site data removes it, so download anything you want to keep.

Type a name under **Name new recordings** to get `gardens #1`, `gardens #2` and so on; leave it empty for
`Recording #1`, `Recording #2`. The next number is always one above the highest in the list for that name
(capital letters do not matter), so gaps are not filled. The downloaded file gets the same name.

## Edit a recording

Press **✂ Edit** on a recording. The editing tools appear below the player, and the notes are shown on
the same piano view: scroll over it (or drag the position bar) to move through the recording, and
click a note to select it. Saving makes a new recording (the next number for that name), so the
original is never changed.

- **Timing:** snap notes to the beat (quantize), with adjustable strength. The tempo is guessed from
  your playing; correct it, tap it or move the first beat if the lines do not match. Playing to a
  steady beat gives the best result.
- **Notes:** click a note to move it up or down in pitch or time, or delete it. You can also
  transpose the whole recording.
- **Loudness:** even out uneven playing, and change the volume.
- **Trim:** cut the start or end, and change the speed.

**Undo** (Ctrl+Z) steps back, and **Hear original** plays the recording as it was.

## Watch a recording

Press **Open file** (or drop the file on the page). Notes rise from an 88-key piano as they were
played. You can pause, jump around and pick a playback speed
(0.25× to 1.5×). No keyboard needed.
An opened file is not added to your recordings unless you press **+ Keep in list**.

## Mouse and touch

Click or tap the piano keys to play. Drag to slide across them; clicking lower on a key plays louder.
It is recorded like any other playing.

## Computer keyboard

For testing without a MIDI keyboard: `A` to `'` are the white keys (starting at C), the row above
has the black keys, `Z` and `X` change octave, `Space` is the sustain pedal and `Shift` plays louder.
(On non-US layouts, use the keys in the same positions.)

## Privacy

Your playing and your recordings stay in your browser. Nothing is uploaded.
The piano samples (about 2 MB) come from this site, in [samples/](samples/).

## Credits

Piano sound: [Salamander Grand Piano](https://archive.org/details/SalamanderGrandPianoV3) by
Alexander Holm, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). The MP3 samples in
[samples/](samples/) are the ones distributed by [Tone.js](https://tonejs.github.io/audio/salamander/);
the app pitch-shifts and filters them.

## Running it locally

It is a static page with no build step: serve the folder with any web server. (Opening `index.html`
directly also works, but browsers then block the samples and a simple tone is used.)

## Support

If you like the app, you can support the author on
[PayPal](https://paypal.me/neckfors). Thank you!
