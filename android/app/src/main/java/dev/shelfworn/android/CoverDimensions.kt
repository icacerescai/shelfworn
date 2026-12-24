package dev.shelfworn.android

/** Checks the image header before any bitmap pixels are allocated. */
internal fun coverDimensionsAllowed(width: Int, height: Int): Boolean =
    width in 1..16384 && height in 1..16384 && width.toLong() * height.toLong() <= 50_000_000L

/** An old tag offset must not be used after its source file has changed. */
internal fun coverSourceCurrent(indexedSize: Long, indexedMtime: Long, size: Long, mtime: Long): Boolean =
    indexedSize == size && (indexedMtime == 0L || indexedMtime == mtime)
