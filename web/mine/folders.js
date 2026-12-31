// Whether this browser can be given a folder. Every iPhone and iPad browser has had the field for one in its pages long
// before it could choose a folder with it, which it can from iOS 18.4: only the version tells them apart.
export function choosesFolders(agent = navigator.userAgent, touches = navigator.maxTouchPoints) {
  // An iPad that asks for the pages of a computer says it is a Mac.
  if (!/\((iPhone|iPad|iPod)\b/.test(agent) && !(/\(Macintosh\b/.test(agent) && touches > 1)) return true
  const [, major, minor] = / OS (\d+)_(\d+)/.exec(agent) ?? /Version\/(\d+)\.(\d+)/.exec(agent) ?? []
  return !major || Number(major) > 18 || (Number(major) === 18 && Number(minor) >= 4)
}
