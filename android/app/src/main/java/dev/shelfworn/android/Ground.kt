package dev.shelfworn.android

/** The themes of the page, by its own names: src/theme.js. */
internal val THEMES = setOf("system", "light", "dark")

/** Who had it before 0.5.3 and never chose has it dark, as it always was. */
internal fun isLight(theme: String?, night: Boolean) = theme == "light" || (theme == "system" && !night)

/** What it begins with: what was chosen; the light one where it was just installed, as public/theme-start.js has it; null for who had it and never chose. */
internal fun startsWith(kept: String?, fresh: Boolean) = kept ?: if (fresh) "light" else null
