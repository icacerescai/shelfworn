package dev.shelfworn.android

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.FileNotFoundException
import java.io.IOException

class SongTest {
    /** A player's error goes to every app that reads the session, with the words of what caused it. */
    @Test fun aSongThatCannotBeReadIsNotNamedByItsError() {
        val named = "content://com.android.externalstorage.documents/tree/primary%3AMusic/document/primary%3AMusic%2Fsong.flac"
        for (e in listOf(FileNotFoundException("open failed: $named"), IOException("cannot read $named"), SecurityException("Permission Denial: $named"))) {
            val said = generateSequence<Throwable>(quietly(e)) { it.cause }.toList()
            assertFalse(said.joinToString(), said.any { "Music" in it.toString() })
            // A file that is not there is still told apart: it is not tried again.
            assertTrue(e !is FileNotFoundException || said.any { it is FileNotFoundException })
        }
    }
}
