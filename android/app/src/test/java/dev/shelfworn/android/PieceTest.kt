package dev.shelfworn.android

import org.junit.Assert.*
import org.junit.Test
import java.io.File
import java.io.FileInputStream
import java.io.RandomAccessFile

class PieceTest {
    private fun <T> withFile(size: Long, what: (File) -> T): T {
        val file = File.createTempFile("piece", ".cbz")
        try {
            RandomAccessFile(file, "rw").use { it.setLength(size); it.seek(size - 3); it.write(byteArrayOf(7, 8, 9)) }
            return what(file)
        } finally { file.delete() }
    }
    private fun read(file: File, from: Long, length: Int, said: Long = file.length()) = FileInputStream(file).use { piece(it, said, from, length) }

    @Test fun `a piece is what was asked for, and less only at the end`() = withFile(5000) { file ->
        assertEquals(100, read(file, 0, 100).size)
        assertArrayEquals(byteArrayOf(7, 8, 9), read(file, 4997, 100))
        assertEquals(0, read(file, 6000, 100).size)
        assertEquals("the file is shorter than it was said", 5000, read(file, 0, 8000, 9000).size)
    }
    @Test fun `a piece of a volume of 600 MB is in memory once`() = withFile(600L shl 20) { file ->
        val thread = Thread.currentThread().threadId()
        val memory = java.lang.management.ManagementFactory.getThreadMXBean() as com.sun.management.ThreadMXBean
        read(file, 0, 1000)
        val before = memory.getThreadAllocatedBytes(thread)
        assertEquals(2 shl 20, read(file, 300L shl 20, 2 shl 20).size)
        val took = memory.getThreadAllocatedBytes(thread) - before
        assertTrue("it took $took", took < (2 shl 20) + (100 shl 10))
    }
}
