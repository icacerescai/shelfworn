package dev.shelfworn.android

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import java.io.ByteArrayOutputStream
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/** Decode at a reduced resolution before the image can occupy the WebView's memory. */
internal fun decodeCover(source: ByteArray, side: Int): ByteArray? {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(source, 0, source.size, bounds)
    if (!coverDimensionsAllowed(bounds.outWidth, bounds.outHeight)) return null
    var sample = 1
    while (min(bounds.outWidth, bounds.outHeight) / (sample * 2) >= side) sample *= 2
    // Even an unusually long image must not allocate an unbounded bitmap.
    while (max(bounds.outWidth, bounds.outHeight) / sample > 4096) sample *= 2
    while ((bounds.outWidth / sample).toLong() * (bounds.outHeight / sample) > 4_194_304L) sample *= 2
    val bitmap = BitmapFactory.decodeByteArray(source, 0, source.size, BitmapFactory.Options().apply { inSampleSize = sample }) ?: return null
    var reduced = bitmap
    try {
        val scale = min(1.0, side.toDouble() / min(bitmap.width, bitmap.height))
        if (scale < 1) reduced = Bitmap.createScaledBitmap(bitmap, max(1, (bitmap.width * scale).roundToInt()), max(1, (bitmap.height * scale).roundToInt()), true)
        val output = ByteArrayOutputStream()
        @Suppress("DEPRECATION")
        if (!reduced.compress(Bitmap.CompressFormat.WEBP, 85, output)) return null
        return output.toByteArray()
    } finally {
        if (reduced !== bitmap) reduced.recycle()
        bitmap.recycle()
    }
}
