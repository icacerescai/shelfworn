package dev.shelfworn.android

import org.junit.Assert.*
import org.junit.Test
import java.io.File
import java.nio.file.Files

class CoverCacheTest {
    private fun remove(dir: File) {
        require(dir.canonicalFile.parentFile == File(requireNotNull(System.getProperty("java.io.tmpdir"))).canonicalFile && dir.name.startsWith("covers-"))
        dir.deleteRecursively()
    }
    @Test fun persistsRenewsRepairsAndBounds() {
        val dir = Files.createTempDirectory("covers-").toFile()
        try {
            var made = 0
            fun cache() = CoverCache(dir, 160) { bytes, side -> made++; bytes + side.toString().toByteArray() }
            val first = byteArrayOf(1, 2, 3)
            val changed = byteArrayOf(1, 2, 4) // same size, different picture
            assertArrayEquals(first + "512".toByteArray(), cache().get(first, 512))
            assertArrayEquals(first + "512".toByteArray(), cache().get(first, 512))
            assertEquals(1, made)
            assertArrayEquals(changed + "512".toByteArray(), cache().get(changed, 512))
            assertEquals(2, made)
            val damaged = dir.listFiles()!!.first { it.readBytes().takeLast(6) == (first + "512".toByteArray()).toList() }
            val corrupt = damaged.readBytes()
            corrupt[corrupt.lastIndex] = (corrupt.last().toInt() xor 1).toByte()
            damaged.writeBytes(corrupt)
            assertArrayEquals(first + "512".toByteArray(), cache().get(first, 512))
            assertEquals(3, made)
            damaged.writeBytes(byteArrayOf(1, 2, 3))
            assertArrayEquals(first + "512".toByteArray(), cache().get(first, 512))
            assertEquals(4, made)
            repeat(8) { cache().get(byteArrayOf(it.toByte()), 1024) }
            assertTrue(dir.listFiles()!!.sumOf { it.length() } <= 160)
        } finally { remove(dir) }
    }

    @Test fun rejectedImagesAreNeverKept() {
        val dir = Files.createTempDirectory("covers-bad").toFile()
        try {
            val cache = CoverCache(dir, 1024) { _, _ -> null }
            assertNull(cache.get(byteArrayOf(1), 512))
            assertEquals(0, dir.listFiles()!!.size)
        } finally { remove(dir) }
    }

    @Test fun aChangedMusicFileIsASeparateEntry() {
        val dir = Files.createTempDirectory("covers-music").toFile()
        try {
            var made = 0
            val cache = CoverCache(dir, 1024) { bytes, _ -> made++; bytes }
            cache.get(byteArrayOf(1), 512, "music v1")
            cache.get(byteArrayOf(1), 512, "music v2")
            assertEquals(2, made)
        } finally { remove(dir) }
    }

    @Test fun clearsAbandonedWritesAndShrinksToANewLimit() {
        val dir = Files.createTempDirectory("covers-clean").toFile()
        try {
            val old = CoverCache(dir, 1024) { bytes, _ -> bytes }
            repeat(4) { old.get(byteArrayOf(it.toByte()), 512) }
            dir.resolve("cover-abandoned.new").writeBytes(ByteArray(100))
            CoverCache(dir, 80) { bytes, _ -> bytes }
            assertFalse(dir.resolve("cover-abandoned.new").exists())
            assertTrue(dir.listFiles()!!.sumOf { it.length() } <= 80)
        } finally { remove(dir) }
    }
}
