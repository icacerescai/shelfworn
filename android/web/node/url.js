// Unreachable in Android WebView (ENVIRONMENT_IS_NODE is false); satisfies esbuild for Emscripten's Node branch.
export const fileURLToPath = (/** @type {string | URL} */ u) => String(u)
