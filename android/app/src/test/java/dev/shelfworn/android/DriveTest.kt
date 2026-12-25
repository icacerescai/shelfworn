package dev.shelfworn.android

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class DriveTest {
    @Test fun knowsWhichSongsAreOnTheDriveThatIsGoing() {
        assertTrue(onDrive("C989-1E1C:Music/a.flac", "C989-1E1C"))
        assertTrue(onDrive("c989-1e1c:a.flac", "C989-1E1C"))
        assertFalse(onDrive("primary:Music/a.flac", "C989-1E1C"))
        assertFalse(onDrive("1111-2222:a.flac", "C989-1E1C"))
        assertFalse(onDrive("C989-1E1C:a.flac", null))
    }
}
