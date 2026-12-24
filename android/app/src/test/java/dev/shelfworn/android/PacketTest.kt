package dev.shelfworn.android

import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException

class PacketTest {
    @Test fun holdsLargeFramesButRejectsPacketsThatCannotFit() {
        val most = 32 * 1024 * 1024
        assertTrue(packetRoom(0, 2 * 1024 * 1024, 65536) >= 2 * 1024 * 1024)
        assertEquals(most, packetRoom(most - 1, 1, most))
        assertThrows(IOException::class.java) { packetRoom(most, 1, most) }
        assertThrows(IOException::class.java) { packetRoom(1, Int.MAX_VALUE, most) }
        assertThrows(IOException::class.java) { packetRoom(0, -1, most) }
    }
}
