# Shelfworn on Linux

A first trial: nothing of it is published. `npm run linux`, on a Linux, makes the two files in `dist/`, and `.github/workflows/linux.yml` makes them and uses them for each pull request that can break them.

## The two files

- **`Shelfworn-Linux.AppImage`** is the one that needs no installing: one file, for any distribution of 64 bits. It is made executable (`chmod +x`, or *Properties*, *Permissions*) and opened. What it knows stays in the home, as with the other one, and not beside the file.
- **`Shelfworn-Linux.deb`** is for Debian 13, Ubuntu and their family: `sudo apt install ./Shelfworn-Linux.deb`. It brings what it needs, is in the menu with its icon, and `sudo apt remove shelfworn` takes it away. What it knows stays in the home.

What a person has to do, besides:

- **FUSE.** An AppImage is a small disk that is mounted. This one brings its own library, so `libfuse2` is not needed, but the system has to have `fusermount3`, of the package `fuse3`. Without it, `APPIMAGE_EXTRACT_AND_RUN=1 ./Shelfworn-Linux.AppImage` opens it all the same, slower.
- **The sandbox.** Chromium closes its pages in a sandbox that needs *user namespaces*. Debian 13 lets any program make them, so there is nothing to do. Ubuntu, from 24.04, lets only the programs it knows: the .deb says that it is one of them, and an AppImage cannot, so there **it opens without that sandbox**, and does not say so. That is how electron-builder makes them. On those systems, use the .deb.

## Paths

An id is made of a path, and covers, wear and reading places hang from ids. Until now every path followed the rules of Windows, on Android too: capitals do not count and `\` parts folders. On Linux `Album` and `album` are two folders, and `\` can be part of a name.

- `rulesOf` in `server/library/model.mjs` says whose rules a path follows. Those of Linux are only for a path that begins with `/` while the program runs on Linux. All the rest goes on as it was, so no id changes on Windows nor on Android. `test/linux.test.mjs` has ids made by the code before this one, and fails if they move.
- On Linux an id is made of the path as it is, with its capitals and its accents. Nobody has ids there yet, so there is nothing to carry over. A disk that is taken from Windows to Linux has other ids there.
- What people write on Windows is still understood: a `.cue` that names its file with other capitals, or a folder `scans` instead of `Scans`.
- Not solved: a name that is not UTF-8, from a very old disk, is not seen.

`desktop/portable.mjs` is only for the portable of Windows and is not used on Linux.

## Where things are

- What it knows: `$XDG_DATA_HOME/shelfworn`, usually `~/.local/share/shelfworn`. Chromium's own caches are in there too, in `window/`.
- The pages of large comics, while they are open: `$XDG_CACHE_HOME/shelfworn`. Not `/tmp`, which on Debian 13 is memory.
- The music and the documents: as `~/.config/user-dirs.dirs` says, so `~/Música` in Spanish. The first time it also offers the folders named like music in the home and on the disks of `/media`, `/run/media` and `/mnt`.

## Updates, for later

Today a Shelfworn on Linux does not look for a newer one: there is no button and no request. The signed list can serve it without another format: `Kind` and `NAMES` in `desktop/update-list.mjs` would have two more, `appimage` and `deb`, and `tools/sign-update.mjs` would add the size and SHA-256 of both files under the same signature. The versions there are now take from the list only the file of their own kind, so they would go on as they are. For the AppImage, `updater.mjs` would do what it does with the portable: download beside, look at the SHA-256, put it in one step over the file that `$APPIMAGE` names, keep it executable and open it. Where that file cannot be written, it says so. For the .deb the program would only say that there is a newer one and open its page, because to install it takes the password of the administrator, and that belongs to `apt`; a repository of our own, signed, would be the good way if many people use it. The keys do not change.
