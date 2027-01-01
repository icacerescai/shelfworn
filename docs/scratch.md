# The disc under a hand

Open the case of the disc that plays, hold the disc and turn it: the music goes where the hand takes it. Hold it still and it is silent. Let go and it goes on from there. It goes through the whole disc, from song to song both ways, and stops softly only at its two ends. On the PC with the mouse, on a telephone with a finger. Not with AIMP, which only takes orders.

## What the hand does

| | |
| --- | --- |
| On the disc, up to its rim | It is held and turned. A tap pauses: up to 5 pixels and 160 ms with a mouse, 12 and 300 with a finger |
| In the hole in the middle | Nothing, as beside the disc: there half a turn would be a hair's breadth |
| Round the disc, and on the case | Nothing: an open case stays in its place. Zoomed in, the picture goes with the hand. How far the song is has its line in the bar |
| A second finger | The disc is let go, and the two zoom |

One turn is 1.8 seconds, as on a record at 33⅓. Clockwise is forward. On a telephone the finger feels a short tick where it turns back, unless the system asks for less motion.

## The numbers

They are in [`src/dj-feel.js`](../src/dj-feel.js), and both players use them.

- The disc is where the hand is, with no spring in between. What the sound follows is smoothed over 3 ms, and so is the silence under a still hand.
- A movement is spread over the time since the one before, up to 24 ms and on Android from 4, and the disc never goes faster than eight times its speed. On the PC each one is heard 16 ms later than it could be, as they come up to 13 ms late by turns: without that, an even hand sounded at between 0.4 and 1.9 times its speed.
- Let go, the disc goes on as fast as the hand went. One that was thrown slides first, with a time constant of 0.32 s, and between −0.25 and 1.6 times its speed the platter catches it, with one of 0.075 s.
- A pause leaves nothing of a throw: what comes after it is plain music.
- When the case opens, the disc takes a quarter of a second to turn as fast as a record.
- Less than 0.006 radians does not move a disc that was just touched, nor less than 0.0035 one that is held.
- Between the middle and a third of the way out, the hand turns it less than it moves itself.

## What a player gives the page

`src/players/player.js` has the types.

- `grab()`: whether it could be taken. Then `turn(deltaSeconds, atMilliseconds)`, in seconds of music, signed, with the time of the event, and `release(still, rate)`. `rate` is how fast the hand went as it lifted, by the time of its events, and the disc goes on from it, on the PC and on Android. Without it, it goes on from the speed that is heard at that moment. `still` is for a hand that was taken away and did not lift, as when a second finger comes: the disc is not thrown.
- `position()` has `rate`, signed, and `scratching`, which lasts until the music is as before. Also `tapeAt`, seconds that go on over the end of a song, for the picture of the disc, and `session`, which changes when something else takes the disc to another place: then the hand has lost it.
- `ready(on)`, if it has it, says that the disc can be reached, so that a grab is heard at once.

The picture follows what is heard, and not the hand: a picture that was not drawn in time cannot leave them apart.

On the PC, [`src/players/reel.js`](../src/players/reel.js) does it on the audio thread. [`src/players/feeder.js`](../src/players/feeder.js) keeps music decoded on both sides of the needle, about 20 seconds behind and 12 ahead, through pauses and over the ends of the songs. To go back it decodes a block at a time from a little before it, and drops what is too much to the sample. If the hand is faster than that, the disc brakes, and goes on when there is more. On Android the app does it: see [android.md](android.md#the-disc-under-a-hand).

## To check it

- `node --test test/reel.test.mjs test/scratch-sample.test.mjs test/dj-feel.test.mjs`: pitch, order, silence, jumps and the numbers above, with no browser.
- `node tools/scratch.mjs`: the page of the PC in a hidden browser, with the mouse. A turn is 1.8 seconds, it comes back to where it was, it goes on by itself, and beside it nothing moves.
- `node tools/listen.mjs`: made-up songs against what is heard of them, also backwards past a pause and to another song. It needs ffmpeg.
- `node tools/rewind.mjs`: a whole disc pulled back through four songs, in mp3 and flac, up to eight times as fast; `--quick` does only the fastest. It needs ffmpeg.
- `node tools/android.mjs`: the page of the telephone, with fingers.
- The tests of the app, in `android/`, are in [android.md](android.md#the-disc-under-a-hand).

At 48 kHz, Chrome with no sound said it waits 10 ms before it hands the music over. What the speakers add was not measured.
