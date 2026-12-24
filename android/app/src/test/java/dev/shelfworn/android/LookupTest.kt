package dev.shelfworn.android

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertThrows
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.IOException

class LookupTest {
    @Test fun readsAnAnswerOnlyUpToItsCeiling() {
        assertArrayEquals(byteArrayOf(1, 2, 3), readAnswer(ByteArrayInputStream(byteArrayOf(1, 2, 3)), 3))
        assertThrows(IOException::class.java) { readAnswer(ByteArrayInputStream(ByteArray(4)), 3) }
    }
}
