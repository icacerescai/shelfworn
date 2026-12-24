package dev.shelfworn.android

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertThrows
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.IOException
import java.io.InputStream

class LookupTest {
    @Test fun readsAnAnswerOnlyUpToItsCeiling() {
        assertArrayEquals(byteArrayOf(1, 2, 3), readAnswer(ByteArrayInputStream(byteArrayOf(1, 2, 3)), 3))
        assertThrows(IOException::class.java) { readAnswer(ByteArrayInputStream(ByteArray(4)), 3) }
    }

    /** Too long is not the same as no connection: the page asks again for the second one, and holds up the rest meanwhile. */
    @Test fun saysAnAnswerOverItsCeilingIsTooLarge() {
        assertThrows(TooLarge::class.java) { readAnswer(ByteArrayInputStream(ByteArray(4)), 3) }
        val unread = object : InputStream() { override fun read(): Int = throw AssertionError("it was read") }
        assertThrows(TooLarge::class.java) { readAnswer(unread, 3, declared = 4) }
    }
}
