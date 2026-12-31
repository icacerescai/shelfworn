package dev.shelfworn.android

import androidx.media3.common.Player
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class RepeatTest {
    @Test fun thePagesChoiceIsThePlayersOwn() {
        assertEquals(Player.REPEAT_MODE_OFF, repeatMode("off"))
        assertEquals(Player.REPEAT_MODE_ALL, repeatMode("disc"))
        assertEquals(Player.REPEAT_MODE_ONE, repeatMode("song"))
        assertThrows(IllegalArgumentException::class.java) { repeatMode("all") }
    }

    @Test fun aDiscThatRepeatsAndCannotBeReadStops() {
        assertTrue(mayGoOn(Player.REPEAT_MODE_ALL, "b", setOf("a")))
        assertFalse(mayGoOn(Player.REPEAT_MODE_ALL, "a", setOf("a", "b")))
        assertTrue("without repeat the next one is tried, as before", mayGoOn(Player.REPEAT_MODE_OFF, "a", setOf("a")))
    }
}
