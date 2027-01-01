---
name: verify-shelfworn
description: Opens the real Shelfworn program on Windows with a made-up collection and data of its own, uses it with mouse and keys as a person does, and leaves pictures as proof. Use it before a release, after a change to src/, server/ or desktop/, or whenever somebody asks whether a function of the desktop app works.
---

# Verify Shelfworn

Shelfworn is a 3D shelf of CDs, comics and books. Its main surface is the desktop program (Electron, Windows). This skill drives that one. The site and the Android app have tools of their own: `node web/tools/smoke.mjs` and `node tools/android.mjs`.

All of it goes through one helper, from the root of the repository:

```
node .claude/skills/verify-shelfworn/verify.mjs <command>
```

Below, `verify` means that line.

**What there is to verify** is in `docs/features.md`, when the branch has it: every function, per platform, with the check that covers it. That file is the list. `features/` here holds only how to drive the main ones; do not copy the list here.

## Before you start

- Windows, Node 24, `npm install` done. Nothing has to be built.
- More than 2 GB of free memory. The window opens hidden and silent, but it does use the graphics card.
- Never use it on the program or the data that somebody has installed. `launch` gives the program its own `SHELFWORN_DATA` and `LOCALAPPDATA`; do not take them out.
- One run at a time in each worktree: `launch` refuses a second one. Two worktrees can run side by side.

## Launch

```
verify launch                                # the source, with electron .
verify launch --program <path>/Shelfworn.exe # a built program, such as dist/win-unpacked
verify launch --first                        # stops at the first window, where folders are chosen
```

It makes 12 discs that sound and 23 comics, chooses their folders in the first window as a person does, and waits for the shelf. It is ready when it prints `ready:` with the pid, the port and the folder of the evidence. The first time ever it draws the comics, and takes about a minute; later, 15 to 30 seconds.

## Doctor

```
verify doctor
```

Run it first when something looks wrong. It only looks. It has to say `"ready": true`, `"data": true`, the program you meant in `program`, 12 discs and 23 comics in `state`, and a card: `SwiftShader` in `card` means that the processor draws, and everything is slower. Exit code 1 means that this one is not worth driving.

## Drive

```
verify journey all            # every journey of features/, about a minute and a half
verify journey play read      # only these
verify keys ArrowRight Enter  # real keys, by their puppeteer names
verify click '#play'          # a real click on what matches and is seen
verify click '#views button' Floor
verify text '#menu'           # the words that are seen in it
verify state                  # where the program says it is
verify shot after-the-change  # a picture into the evidence
```

For something with no journey: `keys` or `click`, then `state`, then `shot`. Handles that stay: `#more` (menu), `#views button`, `#media button`, `#play`, `#back`, `#read`, `#note`, and the dialogs `#menu`, `#help`, `#music`. The shelf is drawn in WebGL, so its discs have no element: reach them with the arrows and Enter.

`window.cds` is for looking, not for doing. A proof that calls `cds.show()` or `cds.choose()` proves nothing about the key or the button.

## Evidence

Each run keeps `stages/verify/evidence/<run>/`: `results.txt` with a line for each check, and a picture of each one. Git ignores it.

- **Look at the pictures.** `state` can be right with a black window.
- Take the state before and after what you do, not only the end.
- What is heard cannot be seen: the proof is that `playing` is true and the position goes on.
- Report what you ran, on which program, and what you did not try. A check that says `BAD` is reported, never loosened.
- The pictures show the path of this worktree in the folders window: do not put those in a pull request.

## Clean up

```
verify stop
```

It closes the window as a person does, says `BAD` if the program does not go within 8 seconds, and deletes the data of the run. The evidence stays. It only touches the process it started; never kill `electron.exe` or `Shelfworn.exe` by name.

## When the app changes

Keep the journeys and `features/` true with `/maintain-verification-skill` (pstack).
