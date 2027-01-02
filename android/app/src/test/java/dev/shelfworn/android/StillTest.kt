package dev.shelfworn.android

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class StillTest {
    @Test fun onlyChosenAndPermittedWhilePlayingOrReading() {
        assertFalse(stillWanted(false, true, true, true, true))
        assertFalse(stillWanted(true, false, true, true, true))
        assertFalse(stillWanted(true, true, false, false, true))
        assertFalse(stillWanted(true, true, false, true, false))
        assertTrue(stillWanted(true, true, true, false, false))
        assertTrue(stillWanted(true, true, false, true, true))
    }
}
