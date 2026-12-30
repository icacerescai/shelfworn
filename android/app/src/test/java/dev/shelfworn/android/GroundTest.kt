package dev.shelfworn.android

import org.junit.Assert.assertEquals
import org.junit.Test

class GroundTest {
    @Test fun whoNeverChoseHasItDarkAndOnlySystemFollowsThePhone() {
        for (night in listOf(true, false)) {
            assertEquals(false, isLight(null, night))
            assertEquals(false, isLight("dark", night))
            assertEquals(true, isLight("light", night))
            assertEquals(!night, isLight("system", night))
        }
    }

    @Test fun aNewOneBeginsLightAndWhoHadItGoesOnAsItWas() {
        assertEquals("light", startsWith(null, fresh = true))
        assertEquals(null, startsWith(null, fresh = false))
        for (kept in THEMES) for (fresh in listOf(true, false)) assertEquals(kept, startsWith(kept, fresh))
    }
}
