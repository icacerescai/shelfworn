package dev.shelfworn.android

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.ExifInterface
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.io.ByteArrayOutputStream

@RunWith(AndroidJUnit4::class)
class CoverDecoderTest {
    @Test fun keepsThePhotographsExifOrientation() {
        val cacheDir = InstrumentationRegistry.getInstrumentation().targetContext.cacheDir
        val file = cacheDir.resolve("cover-orientation-test.jpg")
        try {
            val bitmap = Bitmap.createBitmap(20, 30, Bitmap.Config.ARGB_8888)
            file.outputStream().use { bitmap.compress(Bitmap.CompressFormat.JPEG, 95, it) }
            bitmap.recycle()
            ExifInterface(file.absolutePath).apply { setAttribute(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_ROTATE_90.toString()); saveAttributes() }
            val bytes = decodeCover(file.readBytes(), 512)!!
            val result = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)!!
            assertEquals(30, result.width)
            assertEquals(20, result.height)
            result.recycle()
        } finally { file.delete() }
    }

    @Test fun reducedCoverSurvivesRestartAndIsRebuiltAfterDamage() {
        val cacheDir = InstrumentationRegistry.getInstrumentation().targetContext.cacheDir
        val dir = cacheDir.resolve("cover-decoder-test")
        require(dir.canonicalFile.parentFile == cacheDir.canonicalFile && dir.name == "cover-decoder-test")
        dir.deleteRecursively()
        try {
            val bitmap = Bitmap.createBitmap(2048, 2048, Bitmap.Config.ARGB_8888)
            bitmap.eraseColor(0xff336699.toInt())
            val stream = ByteArrayOutputStream()
            bitmap.compress(Bitmap.CompressFormat.PNG, 100, stream)
            bitmap.recycle()
            val original = stream.toByteArray()
            var calls = 0
            fun cache() = CoverCache(dir, 1024 * 1024) { bytes, side -> calls++; decodeCover(bytes, side) }
            val first = cache().get(original, 512)!!
            val image = BitmapFactory.decodeByteArray(first, 0, first.size)!!
            assertEquals(512, image.width)
            assertEquals(512, image.height)
            image.recycle()
            assertArrayEquals(first, cache().get(original, 512))
            assertEquals(1, calls)
            dir.listFiles()!!.single().writeBytes(byteArrayOf(0))
            assertNotNull(cache().get(original, 512))
            assertEquals(2, calls)
            assertNull(cache().get(byteArrayOf(1, 2, 3), 512))
        } finally { dir.deleteRecursively() }
    }
}
