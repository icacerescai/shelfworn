package dev.shelfworn.android

/** Checks the image header before any bitmap pixels are allocated. */
internal fun coverDimensionsAllowed(width: Int, height: Int): Boolean =
    width in 1..16384 && height in 1..16384 && width.toLong() * height.toLong() <= 50_000_000L
