// Unreachable in Android WebView (ENVIRONMENT_IS_NODE is false); satisfies esbuild for Emscripten's Node branch.
export const createRequire = () => {
  throw new Error('node:module unavailable on Android')
}
