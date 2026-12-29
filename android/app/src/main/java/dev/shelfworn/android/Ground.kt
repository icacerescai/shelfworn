package dev.shelfworn.android

/** The themes of the page, by its own names: src/theme.js. */
internal val THEMES = setOf("system", "light", "dark")

/** Who never chose has it dark, as it always was. */
internal fun isLight(theme: String?, night: Boolean) = theme == "light" || (theme == "system" && !night)
