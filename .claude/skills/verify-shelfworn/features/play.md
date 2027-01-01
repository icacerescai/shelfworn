# Play a disc

A disc comes to the hand, its lid opens, and its tracks play. It goes on playing when it is put back.

## Sub-features

- `play-out`: take a disc out and put it back.
- `play-lid`: open and close the lid.
- `play-sound`: play, pause, next, before.

## How to get to it (user POV)

- Click the disc in the middle, or press Enter. Again, and the lid opens.
- The button Play, Space, or a click on a track.
- `.` and `,` for the next track and the one before.
- Escape closes the lid, and then puts it back.

## Driving it with verify

Preconditions: 12 discs in `state`.

- **All of it.** `verify journey play`. Seven lines that say `ok`.
- **With keys only.** `verify keys Home Enter`, wait a second, `verify keys Enter`, and `verify keys Space`. `out` has a title, `lid` is 1, `playing` is true.
- **Two CDs.** `verify keys Home`, then Right up to `Record 3`, and open it. The picture has two discs and two columns of tracks.
- **Proof.** `play-the-song-goes-on` in `results.txt`, and `play-the-button-plays.png` with the button saying Pause.

## Gotchas

- With the lid open, Left and Right move 5 seconds in the song, not along the shelf.
- The disc takes about a second to come. A key pressed before that can be lost.
- It is muted while it is hidden: nobody hears it, and it does play.
