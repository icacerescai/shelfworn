package dev.shelfworn.android

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.DocumentsContract
import androidx.activity.result.contract.ActivityResultContracts
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.StaleObjectException
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.Until
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.util.regex.Pattern

/**
 * The permission of a folder, with Android's own storage and picker. It needs no page, so it also runs where the WebView is
 * too old for one, as on an emulator of Android 11.
 */
@RunWith(AndroidJUnit4::class)
class PermissionTest {
    private val context = InstrumentationRegistry.getInstrumentation().targetContext
    private val device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
    private val prefs = context.getSharedPreferences("folders", Context.MODE_PRIVATE)
    private fun asked(what: String) = InstrumentationRegistry.getArguments().getString(what) == "true"
    private fun kept(tree: Uri) = context.contentResolver.persistedUriPermissions.any { it.uri == tree && it.isReadPermission }

    private fun press(what: String) {
        val where = By.text(Pattern.compile("(?i)$what"))
        val deadline = System.currentTimeMillis() + 20000
        while (System.currentTimeMillis() < deadline) try {
            device.wait(Until.findObject(where), 2000)?.let { it.click(); return }
        } catch (_: StaleObjectException) { }
        fail("The picker did not offer: $what")
    }
    /** Through the picker, as a person does. @return what the app calls the folder, and what Android does */
    private fun choose(scenario: ActivityScenario<MainActivity>, files: MusicFiles, at: Uri): Pair<String, Uri> {
        var chosen: Pair<String, Uri>? = null
        scenario.onActivity { activity ->
            activity.activityResultRegistry.register("test", ActivityResultContracts.OpenDocumentTree()) { uri -> chosen = files.choose(uri!!) to uri }.launch(at)
        }
        press("use this folder")
        press("allow")
        val deadline = System.currentTimeMillis() + 15000
        while (chosen == null && System.currentTimeMillis() < deadline) Thread.sleep(100)
        return chosen ?: throw AssertionError("The picker did not come back")
    }

    @Test fun aFolderChosenAgainIsKeptForGoodAgain() {
        val old = prefs.getString("roots", "{}")
        prefs.edit().putString("roots", "{}").commit()
        device.executeShellCommand("mkdir -p /sdcard/Music/Permission/Inside")
        val files = MusicFiles(context)
        val at = DocumentsContract.buildDocumentUri("com.android.externalstorage.documents", "primary:Music/Permission")
        try {
            ActivityScenario.launch(MainActivity::class.java).use { scenario ->
                val (path, tree) = choose(scenario, files, at)
                assertTrue("It was not kept the first time", kept(tree))
                assertEquals(1, files.list(path).length())
                assertNull(files.trouble(path))

                // Android forgets it, as it does when Files renames the folder, and the app still has it in its list.
                context.contentResolver.releasePersistableUriPermission(tree, Intent.FLAG_GRANT_READ_URI_PERMISSION)
                assertFalse(kept(tree))
                assertEquals(path to tree, choose(scenario, files, files.placeOf(path)!!))
                assertTrue("Chosen again, it goes when the app ends", kept(tree))
            }
        } finally { if (!asked("leave")) { files.keep(emptySet()); prefs.edit().putString("roots", old).commit() } }
    }

    /** After the other one with `leave`, and whatever was done to the telephone in between. */
    @Test fun whatWasChosenBeforeIsStillKept() {
        assumeTrue(asked("before"))
        val roots = JSONObject(prefs.getString("roots", "{}")!!)
        assertEquals(1, roots.length())
        val path = roots.keys().next()
        assertTrue("Android holds nothing for $path", kept(Uri.parse(roots.getString(path))))
        assertEquals(1, MusicFiles(context).list(path).length())
    }
}
