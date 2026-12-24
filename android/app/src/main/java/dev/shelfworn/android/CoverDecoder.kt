package dev.shelfworn.android

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.ExifInterface
import java.io.ByteArrayInputStream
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
    var oriented: Bitmap? = null
    try {
        val scale = min(1.0, side.toDouble() / min(bitmap.width, bitmap.height))
        if (scale < 1) reduced = Bitmap.createScaledBitmap(bitmap, max(1, (bitmap.width * scale).roundToInt()), max(1, (bitmap.height * scale).roundToInt()), true)
        val orientation = try { ExifInterface(ByteArrayInputStream(source)).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL) }
        catch (_: Exception) { ExifInterface.ORIENTATION_NORMAL }
        val matrix = Matrix()
        when (orientation) {
            ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> matrix.setScale(-1f, 1f)
            ExifInterface.ORIENTATION_ROTATE_180 -> matrix.setRotate(180f)
            ExifInterface.ORIENTATION_FLIP_VERTICAL -> matrix.setScale(1f, -1f)
            ExifInterface.ORIENTATION_TRANSPOSE -> { matrix.setRotate(90f); matrix.postScale(-1f, 1f) }
            ExifInterface.ORIENTATION_ROTATE_90 -> matrix.setRotate(90f)
            ExifInterface.ORIENTATION_TRANSVERSE -> { matrix.setRotate(270f); matrix.postScale(-1f, 1f) }
            ExifInterface.ORIENTATION_ROTATE_270 -> matrix.setRotate(270f)
        }
        if (!matrix.isIdentity) oriented = Bitmap.createBitmap(reduced, 0, 0, reduced.width, reduced.height, matrix, true)
        val output = ByteArrayOutputStream()
        @Suppress("DEPRECATION")
        if (!(oriented ?: reduced).compress(Bitmap.CompressFormat.WEBP, 85, output)) return null
        return output.toByteArray()
    } finally {
        if (oriented != null && oriented !== reduced) oriented.recycle()
        if (reduced !== bitmap) reduced.recycle()
        bitmap.recycle()
    }
}
