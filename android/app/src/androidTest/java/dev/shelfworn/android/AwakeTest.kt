package dev.shelfworn.android

import android.view.KeyEvent
import android.view.ViewGroup
import android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
import android.webkit.WebView
import androidx.lifecycle.Lifecycle
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.UiDevice
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** What the page asks of the screen, and what the window of the app then asks of Android, which does the rest by itself. */
@RunWith(AndroidJUnit4::class)
class AwakeTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()

    private class Open(val scenario: ActivityScenario<MainActivity>, val asks: (reading: Boolean, disc: Boolean) -> Unit) {
        fun keeps(): Boolean {
            var on = false
            scenario.onActivity { on = it.window.attributes.flags and FLAG_KEEP_SCREEN_ON != 0 }
            return on
        }
        /** It comes to be so: what the page says takes a moment to arrive. */
        fun comes(on: Boolean, what: String) {
            val deadline = System.currentTimeMillis() + 15000
            while (keeps() != on) {
                assertTrue(what, System.currentTimeMillis() < deadline)
                Thread.sleep(50)
            }
        }
        fun limit(ms: Long) = scenario.onActivity { it.readsFor = ms }
    }

    /** The app with its page up, which says nothing of the screen by itself: it has nothing to read and no disc. */
    private fun open(test: Open.() -> Unit) = ActivityScenario.launch(MainActivity::class.java).use { scenario ->
        var web: WebView? = null
        scenario.onActivity { web = (it.findViewById<ViewGroup>(android.R.id.content).getChildAt(0) as ViewGroup).getChildAt(0) as WebView }
        fun js(script: String): String {
            val latch = CountDownLatch(1); var result = ""
            instrumentation.runOnMainSync { web!!.evaluateJavascript(script) { result = it; latch.countDown() } }
            assertTrue(latch.await(10, TimeUnit.SECONDS)); return result
        }
        val deadline = System.currentTimeMillis() + 30000
        while (js("typeof android === 'object' && typeof android.onmessage === 'function'") != "true") {
            assertTrue("the page did not come", System.currentTimeMillis() < deadline)
            Thread.sleep(100)
        }
        var asked = 731000
        Open(scenario) { reading, disc -> js("android.postMessage(JSON.stringify({id:${++asked},do:'awake',reading:$reading,disc:$disc})); true") }.test()
    }

    @Test fun whileSomethingIsReadTheScreenStaysOnAndNoLongerOnceItIsShut() = open {
        assertFalse("on the shelf the phone has its own time", keeps())
        asks(true, false)
        comes(true, "reading does not keep the screen on")
        asks(false, false)
        comes(false, "shutting the reader does not let the screen go")
    }

    @Test fun outOfSightThePhoneHasItsOwnTimeAndBackInSightItStaysOnAgain() = open {
        for (disc in listOf(false, true)) {
            asks(!disc, disc)
            comes(true, "it does not keep the screen on")
            scenario.moveToState(Lifecycle.State.CREATED)
            assertFalse("out of sight it still keeps the screen on", keeps())
            scenario.moveToState(Lifecycle.State.RESUMED)
            comes(true, "back in sight it does not keep it on again")
        }
    }

    @Test fun readingThatNobodyTouchesIsLetGoAndATouchTakesItAgain() = open {
        limit(2500)
        asks(true, false)
        comes(true, "reading does not keep the screen on")
        comes(false, "left alone it is never let go")
        val device = UiDevice.getInstance(instrumentation)
        device.click(8, device.displayHeight / 2)
        comes(true, "a touch does not take it again")
        // A key, a remote or a controller is someone there too: longer than the limit in all, never as long without one.
        repeat(4) {
            Thread.sleep(900)
            instrumentation.sendKeyDownUpSync(KeyEvent.KEYCODE_SHIFT_LEFT)
            assertTrue("let go with someone there", keeps())
        }
        comes(false, "left alone again it is never let go")
    }

    @Test fun aDiscThatSoundsHasNoLimit() = open {
        limit(1000)
        asks(false, true)
        comes(true, "a disc does not keep the screen on")
        Thread.sleep(2500)
        assertTrue("it was let go as if something were read", keeps())
        asks(false, false)
        comes(false, "a disc that stops does not let the screen go")
    }
}
