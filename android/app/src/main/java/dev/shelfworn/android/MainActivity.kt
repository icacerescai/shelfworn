package dev.shelfworn.android

import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Intent
import android.app.AlertDialog
import android.content.res.Configuration
import android.database.ContentObserver
import android.graphics.Color
import android.graphics.BitmapFactory
import android.media.AudioManager
import android.media.MediaCodecList
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.os.VibrationEffect
import android.os.Vibrator
import android.provider.Settings
import android.util.Base64
import android.view.HapticFeedbackConstants
import android.view.KeyEvent
import android.view.WindowManager
import android.widget.FrameLayout
import android.webkit.ServiceWorkerClient
import android.webkit.ServiceWorkerController
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.Player
import androidx.media3.common.PlaybackException
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.google.common.util.concurrent.MoreExecutors
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.FileNotFoundException
import java.net.HttpURLConnection
import java.util.concurrent.Executors

class MainActivity : ComponentActivity() {
    private val origin = "https://appassets.androidplatform.net"
    private lateinit var web: WebView
    /** Black, and padded by what Android takes of the screen: the page is inside, so nothing of Android's is over it. */
    private lateinit var frame: FrameLayout
    private lateinit var files: MusicFiles
    private var page: JavaScriptReplyProxy? = null
    private var pickerReply: Pair<Int, JavaScriptReplyProxy>? = null
    /** Chosen, and whoever asked is no longer there: with no memory left, Android ends the app behind the picker. For the next page. */
    private var unheard: String? = null
    /** Whether Android ended the last page, or the app with it: swiped away by the person, an app has nothing saved. For the next page. */
    private var returned = false
    private var askedStill = false
    private var controller: MediaController? = null
    /** How thick the black is, on each side. */
    private var strips = Insets.NONE
    private val worker = Executors.newSingleThreadExecutor()
    /** When the page's process died, of late. */
    private var falls = listOf<Long>()
    private val volumeObserver = object : ContentObserver(Handler(Looper.getMainLooper())) {
        override fun onChange(selfChange: Boolean) { emit(JSONObject().put("event", "volume").put("level", volume())) }
    }
    /** Says when there is a connection again. A network can be there and lead nowhere, as a VPN without its phone's own: that it does is said later. */
    private val network = object : ConnectivityManager.NetworkCallback() {
        private var works = false
        override fun onAvailable(network: Network) { works = false; say() }
        override fun onCapabilitiesChanged(network: Network, capabilities: NetworkCapabilities) {
            val now = capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
            if (now && !works) say()
            works = now
        }
        override fun onLost(network: Network) { works = false }
        private fun say() = runOnUiThread { emit(JSONObject().put("event", "connected")) }
    }
    private val onDisc = { it: Deck.Report -> emit(JSONObject().put("event", "scratch").put("trackId", it.song).put("at", it.at).put("tape", if (it.tape.isNaN()) JSONObject.NULL else it.tape).put("rate", it.rate).put("held", it.held).put("on", it.on)) }
    private val updates by lazy { if (BuildConfig.UPDATES_LIST.isEmpty()) null else Updates(this, { deck()?.at() != null || controller?.playWhenReady == true }) { emit(it.put("event", "update")) } }
    private val usage = Usage(addressOn(Build.HARDWARE, BuildConfig.USAGE_ADDRESS, BuildConfig.DEBUG), BuildConfig.USAGE_SITE)
    /** Whether the page before this one fell by itself: the next one tells it. Android also ends a page when it wants the memory, and that is no fault. */
    private var fell = false
    private val latency = if (BuildConfig.DEBUG) Latency { android.widget.Toast.makeText(this, it, android.widget.Toast.LENGTH_LONG).show() } else null
    private val picker = registerForActivityResult(ActivityResultContracts.OpenDocumentTree()) { uri ->
        val pending = pickerReply
        pickerReply = null
        if (pending != null) {
            try { reply(pending.second, pending.first, JSONObject().put("path", if (uri == null) JSONObject.NULL else files.choose(uri)).put("refuses", Build.VERSION.SDK_INT >= Build.VERSION_CODES.R)) }
            catch (_: Exception) { fail(pending.second, pending.first, "failed") }
        } else if (uri != null) try {
            val path = files.choose(uri)
            if (page == null) unheard = path else emit(JSONObject().put("event", "chosen").put("path", path))
        } catch (_: Exception) { }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        // Before there is a WebView: the folder of its own says whether there ever was one.
        val fresh = !java.io.File(applicationInfo.dataDir, "app_webview").exists()
        val theme = startsWith(looks.getString("theme", null), fresh)
        if (theme != null && !looks.contains("theme")) looks.edit().putString("theme", theme).apply()
        // A new one has the whole screen. One that was there keeps what it had.
        if (fresh && fills && !looks.contains("full")) looks.edit().putBoolean("full", true).apply()
        setTheme(if (light()) R.style.AppTheme_Light else R.style.AppTheme)
        super.onCreate(savedInstanceState)
        opensAs(theme)
        returned = savedInstanceState != null
        files = MusicFiles(this)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        frame = FrameLayout(this).apply { setBackgroundColor(Color.BLACK) }
        web = WebView(this)
        frame.addView(web)
        setContentView(frame)
        clearOfAndroid()
        dress()
        fill()
        contentResolver.registerContentObserver(Settings.System.CONTENT_URI, true, volumeObserver)
        getSystemService(ConnectivityManager::class.java).registerDefaultNetworkCallback(network)
        val webVersion = WebView.getCurrentWebViewPackage()?.versionName?.substringBefore('.')?.toIntOrNull() ?: 0
        if (webVersion < 111 || !WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            AlertDialog.Builder(this).setMessage(R.string.webview_update)
                .setPositiveButton(R.string.update) { _, _ ->
                    // A TV may have neither a store nor a browser to say it in.
                    try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=com.google.android.webview"))) }
                    catch (_: ActivityNotFoundException) { android.widget.Toast.makeText(this, R.string.webview_update, android.widget.Toast.LENGTH_LONG).show(); finish() }
                }.setNegativeButton(android.R.string.cancel) { _, _ -> finish() }.show()
            return
        }
        setupWebView()
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() { if (backVibrates) web.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY); emit(JSONObject().put("event", "back")) }
        })
        val future = MediaController.Builder(this, SessionToken(this, ComponentName(this, PlaybackService::class.java))).buildAsync()
        future.addListener({
            if (page != null) deck()?.listener = onDisc
            deck()?.away(!lifecycle.currentState.isAtLeast(androidx.lifecycle.Lifecycle.State.STARTED))
            controller = future.get().also { c ->
                c.addListener(object : Player.Listener {
                    override fun onEvents(player: Player, events: Player.Events) { emitNow() }
                    override fun onPlayerError(error: PlaybackException) {
                        val item = c.currentMediaItem
                        val path = item?.mediaId?.let { songPaths[it] }
                        val what = path?.let(files::trouble) ?: "failed"
                        emit(JSONObject().put("event", "trouble").put("what", what).put("trackId", item?.mediaId ?: ""))
                    }
                })
                emitNow()
            }
        }, MoreExecutors.directExecutor())
    }

    private val looks by lazy { getSharedPreferences("look", MODE_PRIVATE) }
    private fun night() = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES
    private fun light() = isLight(looks.getString("theme", null), night())
    /** What is around the page and behind it, in the theme that was chosen there: a page that is not drawn yet is a hole. */
    @Suppress("DEPRECATION") // From Android 15 the bars have no colour of their own, and the page is seen through them.
    private fun dress() {
        val light = light()
        val ground = getColor(if (light) R.color.ground_light else R.color.ground)
        setTheme(if (light) R.style.AppTheme_Light else R.style.AppTheme) // the WebView tells the page which one it is by this
        window.setBackgroundDrawable(android.graphics.drawable.ColorDrawable(ground))
        web.setBackgroundColor(ground)
        window.statusBarColor = Color.TRANSPARENT
        window.navigationBarColor = Color.TRANSPARENT
        if (android.os.Build.VERSION.SDK_INT >= 29) window.isNavigationBarContrastEnforced = false
        icons()
    }
    /** Dark where they are over a light page, and light on the black. */
    private fun icons() {
        val light = light()
        WindowCompat.getInsetsController(window, web).apply {
            isAppearanceLightStatusBars = light && strips.top == 0
            isAppearanceLightNavigationBars = light && strips.left + strips.right + strips.bottom == 0
        }
    }
    /**
     * Where the page ends. Under the status bar, over the three buttons and clear of a camera in the screen there is a black strip,
     * and the page is inside it. The line of the gestures takes no tap, so the page goes to the glass under it. In full screen only
     * the camera has its strip: the bars that a swipe shows are over the page, which does not move for them.
     */
    private fun clearOfAndroid() = ViewCompat.setOnApplyWindowInsetsListener(frame) { _, wi ->
        val full = full()
        val bars = if (full) 0 else WindowInsetsCompat.Type.statusBars() or WindowInsetsCompat.Type.tappableElement()
        strips = wi.getInsets(WindowInsetsCompat.Type.displayCutout() or bars)
        frame.setPadding(strips.left, strips.top, strips.right, strips.bottom)
        icons()
        if (full && (wi.isVisible(WindowInsetsCompat.Type.statusBars()) || wi.isVisible(WindowInsetsCompat.Type.navigationBars()))) fillSoon(BARS_STAY)
        // What is left for the page to know: the keyboard, counted from where the page ends.
        val keys = wi.getInsets(WindowInsetsCompat.Type.ime())
        WindowInsetsCompat.Builder(wi)
            .setInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout(), Insets.NONE)
            .setDisplayCutout(null)
            .setInsets(WindowInsetsCompat.Type.ime(), Insets.of(0, 0, 0, maxOf(0, keys.bottom - strips.bottom)))
            .build()
    }
    private fun choose(theme: String) {
        require(theme in THEMES)
        looks.edit().putString("theme", theme).apply()
        dress()
        opensAs(theme)
    }
    /** The picture of the next starts, which Android keeps. Before 12 there is none, as it could only be one for everybody: AppTheme.Start. */
    private fun opensAs(theme: String?) {
        if (android.os.Build.VERSION.SDK_INT >= 31) splashScreen.setSplashScreenTheme(when (theme) { "light" -> R.style.AppTheme_Light; "system" -> R.style.AppTheme_System; else -> R.style.AppTheme })
    }

    /** A television has no bars to take away. */
    private val fills by lazy { !packageManager.hasSystemFeature(android.content.pm.PackageManager.FEATURE_LEANBACK) }
    private fun full() = fills && looks.getBoolean("full", false)
    /**
     * Android's bars away, or all as always. A swipe from an edge shows the bars for a moment.
     * From Android 12 on it is this app that takes them away again, and not Android: Android's own way of doing it keeps the first
     * swipe for the bars, and going back with a gesture would take two.
     */
    private fun fill() {
        val full = full()
        if (android.os.Build.VERSION.SDK_INT >= 28) {
            val how = window.attributes
            how.layoutInDisplayCutoutMode = when {
                !full -> WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT
                android.os.Build.VERSION.SDK_INT >= 30 -> WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                else -> WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            }
            window.attributes = how
        }
        WindowCompat.getInsetsController(window, web).apply {
            systemBarsBehavior = if (full && android.os.Build.VERSION.SDK_INT < 31) WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE else WindowInsetsControllerCompat.BEHAVIOR_DEFAULT
            if (full) hide(WindowInsetsCompat.Type.systemBars()) else show(WindowInsetsCompat.Type.systemBars())
        }
    }
    private val fillAgain = Runnable { if (full()) fill() }
    private fun fillSoon(ms: Long) { window.decorView.apply { removeCallbacks(fillAgain); postDelayed(fillAgain, ms) } }
    private fun fill(on: Boolean) {
        looks.edit().putBoolean("full", on).apply()
        window.decorView.removeCallbacks(fillAgain)
        fill()
        ViewCompat.requestApplyInsets(frame)
    }
    /** Another window, as the picker of folders or a warning, can bring the bars with it. */
    override fun onWindowFocusChanged(hasFocus: Boolean) { super.onWindowFocusChanged(hasFocus); if (hasFocus && full()) fillSoon(0) }

    private fun setupWebView() {
        if (BuildConfig.WEB_DEBUG) WebView.setWebContentsDebuggingEnabled(true)
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        web.settings.mediaPlaybackRequiresUserGesture = false
        web.settings.allowFileAccess = false
        web.settings.allowContentAccess = false
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean = !isOrigin(request.url)
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse = intercept(request)
            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                page = null
                returned = true
                fell = detail.didCrash()
                pickerReply = null
                Still.book(false)
                letGo()
                (view.parent as? android.view.ViewGroup)?.removeView(view)
                view.destroy()
                if (isFinishing || isDestroyed) return true
                web = WebView(this@MainActivity)
                frame.addView(web)
                dress()
                // One that dies each time it opens would go on for ever, and take the battery with it.
                val now = SystemClock.elapsedRealtime()
                falls = falls.filter { now - it < 5 * 60_000 } + now
                if (falls.size < 3) setupWebView() else askToTryAgain()
                return true
            }
        }
        ServiceWorkerController.getInstance().setServiceWorkerClient(object : ServiceWorkerClient() {
            override fun shouldInterceptRequest(request: WebResourceRequest): WebResourceResponse = intercept(request)
        })
        WebViewCompat.addWebMessageListener(web, "android", setOf(origin)) { _, message, sourceOrigin, mainFrame, proxy ->
            if (mainFrame && isOrigin(sourceOrigin)) onMessage(message, proxy)
        }
        web.loadUrl("$origin/")
    }

    private fun askToTryAgain() {
        falls = emptyList()
        if (isFinishing || isDestroyed) return
        AlertDialog.Builder(this).setMessage(R.string.fell).setCancelable(false)
            .setPositiveButton(R.string.try_again) { _, _ -> setupWebView() }
            .setNegativeButton(R.string.close) { _, _ -> finish() }.show()
    }

    /** A remote's menu key, or its OK held down. Android keeps the first from the page, and the second reaches it as one more OK. */
    // Lint takes this override of Activity's for a use of the library's own insides.
    @android.annotation.SuppressLint("RestrictedApi")
    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        val ok = event.keyCode == KeyEvent.KEYCODE_DPAD_CENTER || event.keyCode == KeyEvent.KEYCODE_ENTER
        if (event.keyCode != KeyEvent.KEYCODE_MENU && !(ok && event.repeatCount > 0)) return super.dispatchKeyEvent(event)
        if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == (if (ok) 1 else 0)) emit(JSONObject().put("event", "menu"))
        return true
    }
    override fun onResume() { super.onResume(); Still.seen(true); if (askedStill) { askedStill = false; Still.choose(true); emit(JSONObject().put("event", "still").put("on", Still.chosen)) }; emitNow() }
    override fun onPause() { Still.seen(false); super.onPause() }
    override fun onStart() { super.onStart(); deck()?.away(false); awake() }
    override fun onStop() { window.decorView.removeCallbacks(letSleep); letSleep.run(); deck()?.away(true); super.onStop() }
    override fun onConfigurationChanged(newConfig: Configuration) { super.onConfigurationChanged(newConfig); dress(); emit(JSONObject().put("event", "night").put("on", night())); ViewCompat.requestApplyInsets(frame) }
    override fun onDestroy() { Still.clear(); letGo(); deck()?.apply { if (listener === onDisc) listener = null }; contentResolver.unregisterContentObserver(volumeObserver); getSystemService(ConnectivityManager::class.java).unregisterNetworkCallback(network); controller?.release(); worker.shutdown(); web.destroy(); super.onDestroy() }

    private fun isOrigin(uri: Uri) = uri.scheme == "https" && uri.host == "appassets.androidplatform.net" && (uri.port == -1 || uri.port == 443) && uri.userInfo == null
    private fun response(type: String, status: Int, body: ByteArray, headers: Map<String, String> = emptyMap()): WebResourceResponse =
        WebResourceResponse(type, null, status, if (status == 200) "OK" else "Error", headers, ByteArrayInputStream(body))
    private fun json(body: JSONObject, status: Int = 200) = response("application/json", status, body.toString().toByteArray())
    private fun error(status: Int, what: String) = json(JSONObject().put("error", what), status)
    private fun intercept(request: WebResourceRequest): WebResourceResponse {
        if (!isOrigin(request.url) || request.method != "GET") return error(403, "closed")
        val uri = request.url
        return try {
            when (uri.path) {
                "/native/list" -> json(JSONObject().put("entries", files.list(uri.getQueryParameter("path") ?: throw IllegalArgumentException())))
                "/native/stat" -> json(files.resolve(uri.getQueryParameter("path") ?: throw IllegalArgumentException()).json().removeName())
                "/native/file" -> {
                    val path = uri.getQueryParameter("path") ?: throw IllegalArgumentException()
                    val from = uri.getQueryParameter("from")?.toLong() ?: throw IllegalArgumentException()
                    val length = uri.getQueryParameter("length")?.toInt() ?: throw IllegalArgumentException()
                    val (bytes, size) = files.read(path, from, length)
                    response("application/octet-stream", 200, bytes, mapOf("x-size" to size.toString()))
                }
                "/native/ask" -> lookup(uri)
                else -> asset(uri.path ?: "/")
            }
        } catch (_: MusicFiles.StorageAway) { error(503, "away") }
          catch (_: SecurityException) { error(403, "closed") }
          catch (_: FileNotFoundException) { error(404, "gone") }
          catch (_: IllegalArgumentException) { error(400, "bad") }
          catch (_: Exception) { error(500, "failed") }
          // One answer that does not fit now is one that does not come, and not the end of the app.
          catch (_: OutOfMemoryError) { error(503, "full") }
    }
    private fun JSONObject.removeName(): JSONObject { remove("name"); return this }
    private fun asset(path: String): WebResourceResponse {
        val clean = if (path == "/") "/index.html" else path
        if (!clean.startsWith('/') || clean.split('/').any { it == ".." || it == "." }) return error(403, "closed")
        val mime = when (clean.substringAfterLast('.', "")) {
            "html" -> "text/html"; "js", "mjs" -> "text/javascript"; "css" -> "text/css"; "json" -> "application/json"
            "glb" -> "model/gltf-binary"; "woff2" -> "font/woff2"; "svg" -> "image/svg+xml"; "png" -> "image/png"; "wasm" -> "application/wasm"; else -> "application/octet-stream"
        }
        return response(mime, 200, assets.open("web$clean").use { it.readBytes() })
    }
    private fun lookup(query: Uri): WebResourceResponse {
        val target = lookupUrl(query.getQueryParameter("url") ?: throw IllegalArgumentException()) ?: throw IllegalArgumentException()
        val accept = query.getQueryParameter("accept")
        require(accept in listOf("json", "image"))
        var conn: HttpURLConnection? = null
        return try {
            conn = target.openConnection() as HttpURLConnection
            conn.instanceFollowRedirects = false; conn.connectTimeout = 10000; conn.readTimeout = 10000
            conn.setRequestProperty("User-Agent", "Shelfworn/${BuildConfig.VERSION_NAME} ( https://shelfworn.dev )")
            conn.setRequestProperty("Accept", if (accept == "json") "application/json" else "image/*")
            // Nobody could be reached, which is not the same as one answer that does not come.
            try { conn.connect() } catch (_: java.io.IOException) { return error(503, "away") }
            val code = conn.responseCode
            val headers = mutableMapOf("x-status" to code.toString())
            conn.getHeaderField("Location")?.let { headers["x-location"] = it }
            conn.getHeaderField("Retry-After")?.let { headers["x-retry-after"] = it }
            val most = if (target.host.equals("lrclib.net", true)) 2 shl 20 else 12 shl 20
            val end = System.nanoTime() + 30_000_000_000L
            // Nobody reads what a failure says: its status is enough.
            val body = if (code !in 200..299) byteArrayOf() else conn.inputStream.use { readAnswer(it, most, conn.contentLengthLong) {
                val left = (end - System.nanoTime()) / 1_000_000
                if (left <= 0) throw java.io.IOException("answer took too long")
                conn.readTimeout = minOf(10_000L, left).toInt().coerceAtLeast(1)
            } }
            val mime = conn.contentType?.substringBefore(';') ?: "application/octet-stream"
            response(mime, 200, body, headers)
        } catch (_: TooLarge) { response("application/octet-stream", 200, byteArrayOf(), mapOf("x-status" to "413")) }
          catch (_: java.io.IOException) { error(504, "slow") }
          finally { conn?.disconnect() }
    }

    private fun reply(proxy: JavaScriptReplyProxy, id: Int, value: Any) = proxy.postMessage(JSONObject().put("id", id).put("ok", value).toString())
    private fun fail(proxy: JavaScriptReplyProxy, id: Int, error: String) = proxy.postMessage(JSONObject().put("id", id).put("error", error).toString())
    private fun emit(value: JSONObject) { page?.postMessage(value.toString()) }
    private fun emitNow() { emit(now().put("event", "now")) }
    private fun deck(): Deck? = PlaybackService.deck
    /** There is no page now, or another one: nobody holds the disc. */
    private fun letGo() { awake(false, false); deck()?.apply { release(); ready(false) } }
    private fun now(): JSONObject {
        val c = controller
        // Under a hand the disc is what sounds, and the player goes on in silence somewhere else.
        val held = deck()?.at()?.takeIf { c != null && it.index < c.mediaItemCount }
        val song = if (held != null) c?.getMediaItemAt(held.index) else c?.currentMediaItem
        val extra = song?.mediaMetadata?.extras
        // The player may still be on its way to the song the disc is in: what the page said of it does meanwhile.
        val of = c?.duration?.takeIf { it > 0 && song?.mediaId == c.currentMediaItem?.mediaId }?.let { it / 1000.0 } ?: extra?.getDouble("seconds") ?: 0.0
        // Told to sound and not there yet. A song that cannot be read, a refused start and a stop all end it.
        val loading = held == null && c != null && c.playWhenReady && c.playbackState == Player.STATE_BUFFERING && c.playbackSuppressionReason == Player.PLAYBACK_SUPPRESSION_REASON_NONE
        return JSONObject().put("playing", held != null || c?.isPlaying ?: false).put("loading", loading).put("albumId", extra?.getString("albumId") ?: JSONObject.NULL)
            .put("trackId", song?.mediaId ?: JSONObject.NULL).put("at", held?.seconds ?: ((c?.currentPosition ?: 0L) / 1000.0))
            .put("of", of).put("ended", held == null && c?.playbackState == Player.STATE_ENDED)
    }
    /** What the page asks of the screen: on while something is read, and while a disc that sounds is to be seen. */
    private var reads = false
    private var shows = false
    /** Reading, this long with nobody touching anything and they fell asleep: the screen is let go. A disc has no such limit. */
    internal var readsFor = 10 * 60_000L
    private val letSleep = Runnable { window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) }
    /** Android keeps the screen on only while the window that asks is seen: everywhere else the telephone's own time counts. */
    private fun awake(reading: Boolean = reads, disc: Boolean = shows) {
        reads = reading
        shows = disc
        window.decorView.removeCallbacks(letSleep)
        if (!reading && !disc) return letSleep.run()
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        if (!disc) window.decorView.postDelayed(letSleep, readsFor)
    }
    /** A finger, a key, a remote or a controller. */
    override fun onUserInteraction() { super.onUserInteraction(); if (reads) awake() }
    private var lineVersion = 0
    private var playVersion = 0
    private fun onMessage(message: WebMessageCompat, proxy: JavaScriptReplyProxy) {
        var id = -1
        try {
            val data = JSONObject(message.data ?: throw IllegalArgumentException())
            id = data.getInt("id")
            when (data.getString("do")) {
                "hello" -> { page = proxy; letGo(); deck()?.listener = onDisc; reply(proxy, id, JSONObject().put("version", BuildConfig.VERSION_NAME)
                    .put("android", "${android.os.Build.VERSION.RELEASE} (API ${android.os.Build.VERSION.SDK_INT})")
                    .put("formats", formats()).put("stillAvailable", Still.available).put("stillOn", Still.chosen)
                    .put("now", now()).put("volume", volume()).put("night", night()).put("full", if (fills) full() else JSONObject.NULL).put("motor", motorOf(motor.hasVibrator(), motor.hasAmplitudeControl()) ?: JSONObject.NULL).put("chosen", unheard ?: JSONObject.NULL).put("returned", returned)); unheard = null; returned = false }
                "choose" -> choose(id, proxy, if (data.has("at")) files.placeOf(data.getString("at")) else files.firstPlace())
                "roots" -> reply(proxy, id, JSONObject().put("paths", files.chosenRoots()))
                "keep" -> { val paths = data.getJSONArray("paths"); files.keep((0 until paths.length()).map { paths.getString(it) }.toSet()); reply(proxy, id, JSONObject()) }
                "play" -> { lineVersion++; playVersion++; play(data, id, proxy) }
                "line" -> { lineVersion++; line(data, id, proxy) }
                "cancelLine" -> { lineVersion++; reply(proxy, id, JSONObject()) }
                "extend" -> extend(data, id, proxy)
                "artwork" -> { artwork(data); reply(proxy, id, JSONObject()) }
                "pause" -> { player().pause(); reply(proxy, id, JSONObject()) }
                "resume" -> { player().apply { if (playbackState == Player.STATE_IDLE) prepare(); play() }; reply(proxy, id, JSONObject()) }
                "skip" -> { val c = player(); val by = data.getInt("by"); require(by == 1 || by == -1); if (by == 1) c.seekToNextMediaItem() else if (c.currentPosition > 3000) c.seekTo(0) else c.seekToPreviousMediaItem(); reply(proxy, id, JSONObject()) }
                "seek" -> { val at = data.getDouble("at"); require(at.isFinite() && at >= 0); player().seekTo((at * 1000).toLong()); reply(proxy, id, JSONObject()) }
                "ready" -> { player(); deck()?.ready(data.getBoolean("on")); latency?.compare(web); reply(proxy, id, JSONObject()) }
                "grab" -> { player(); latency?.grab(); if (deck()?.grab() == true) reply(proxy, id, JSONObject()) else fail(proxy, id, "failed") }
                "turn" -> { val by = data.getDouble("by"); val at = data.getDouble("at"); require(by.isFinite() && at.isFinite()); deck()?.turn(by, at); latency?.turn(at, deck()?.output); reply(proxy, id, JSONObject()) }
                "release" -> { deck()?.release(data.optBoolean("still"), data.optDouble("rate")); latency?.release(); reply(proxy, id, JSONObject()) }
                "volume" -> { val level = data.getDouble("level"); require(level in 0.0..1.0); val audio = getSystemService(AUDIO_SERVICE) as AudioManager; audio.setStreamVolume(AudioManager.STREAM_MUSIC, (level * audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC)).toInt(), 0); reply(proxy, id, JSONObject()); emit(JSONObject().put("event", "volume").put("level", volume())) }
                "open" -> { val url = data.getString("url"); require(opensOutside(url)); startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))); reply(proxy, id, JSONObject()) }
                "theme" -> { choose(data.getString("theme")); reply(proxy, id, JSONObject()) }
                "full" -> { require(fills); fill(data.getBoolean("on")); reply(proxy, id, JSONObject()) }
                "awake" -> { awake(data.getBoolean("reading"), data.getBoolean("disc")); reply(proxy, id, JSONObject()) }
                "stillBook" -> { Still.book(data.getBoolean("on")); reply(proxy, id, JSONObject()) }
                "still" -> {
                    if (data.getBoolean("on") && Still.available && !getSystemService(android.app.NotificationManager::class.java).isNotificationPolicyAccessGranted) {
                        AlertDialog.Builder(this).setMessage(R.string.still_why).setPositiveButton(android.R.string.ok) { _, _ ->
                            askedStill = true; startActivity(Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS))
                        }.setNegativeButton(android.R.string.cancel, null).show()
                    } else Still.choose(data.getBoolean("on"))
                    reply(proxy, id, JSONObject().put("on", Still.chosen))
                }
                "vibrate" -> { vibrate(data.getInt("ms"), if (data.has("strength")) data.getInt("strength") else null); reply(proxy, id, JSONObject()) }
                "backVibrates" -> { backVibrates = data.getBoolean("on"); reply(proxy, id, JSONObject()) }
                "leave" -> { reply(proxy, id, JSONObject()); moveTaskToBack(true) }
                "update" -> { val u = updates; if (u == null) fail(proxy, id, "bad") else u.ask(data.getString("what")) { reply(proxy, id, it) } }
                "usage" -> if (!usage.there) fail(proxy, id, "bad") else when (data.getString("what")) {
                    "hello" -> { reply(proxy, id, JSONObject().put("country", resources.configuration.locales[0].country).put("fell", fell)); fell = false }
                    "send" -> usage.send(data.getJSONArray("notices")) { how -> runOnUiThread { reply(proxy, id, JSONObject().put("how", how)) } }
                    "stop" -> { usage.stop(); reply(proxy, id, JSONObject()) }
                    else -> fail(proxy, id, "bad")
                }
                else -> fail(proxy, id, "bad")
            }
        } catch (_: org.json.JSONException) { fail(proxy, id, "bad") }
          catch (_: IllegalArgumentException) { fail(proxy, id, "bad") }
          catch (_: Exception) { fail(proxy, id, "failed") }
    }
    /** Opens the system's folder picker, at a folder if one is said. Where there is none, the page is told so at once. */
    private fun choose(id: Int, proxy: JavaScriptReplyProxy, at: Uri?) {
        if (pickerReply != null) throw IllegalStateException()
        val found = packageManager.resolveActivity(Intent(Intent.ACTION_OPEN_DOCUMENT_TREE), 0)?.activityInfo?.packageName
        if (isPicker(found)) try {
            pickerReply = id to proxy
            picker.launch(at)
            return
        } catch (_: ActivityNotFoundException) { pickerReply = null }
        reply(proxy, id, JSONObject().put("path", JSONObject.NULL).put("picker", false))
    }
    @Suppress("DEPRECATION") // The one that came after it, in Android 12, gives this same one.
    private val motor by lazy { getSystemService(VIBRATOR_SERVICE) as Vibrator }
    /** Whether the Back button is felt: not when the person has the vibration off. */
    private var backVibrates = true
    /** As a WebView does it, which is how it was before the page could say how strong: not with the telephone in silence. */
    private fun vibrate(ms: Int, strength: Int?) {
        require(ms in 1..100 && (strength == null || strength in 1..255))
        if ((getSystemService(AUDIO_SERVICE) as AudioManager).ringerMode == AudioManager.RINGER_MODE_SILENT) return
        motor.vibrate(VibrationEffect.createOneShot(ms.toLong(), strength ?: VibrationEffect.DEFAULT_AMPLITUDE))
    }
    private fun player(): MediaController = controller ?: throw IllegalStateException("player not ready")
    private fun formats(): JSONArray {
        val types = MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos.filterNot { it.isEncoder }
            .flatMap { it.supportedTypes.toList() }.map { it.lowercase() }.toSet()
        val result = mutableListOf("WAV")
        for ((format, mime) in listOf("FLAC" to "audio/flac", "ALAC" to "audio/alac", "MP3" to "audio/mpeg", "AAC" to "audio/mp4a-latm", "Vorbis" to "audio/vorbis", "Opus" to "audio/opus")) {
            if (mime in types) result.add(format)
        }
        return JSONArray(result)
    }
    private fun artwork(data: JSONObject) {
        val c = player()
        val albumId = data.getString("albumId")
        val disc = (0 until c.mediaItemCount).filter { c.getMediaItemAt(it).mediaMetadata.extras?.getString("albumId") == albumId }
        if (disc.isEmpty()) return
        val bytes = if (data.isNull("jpeg")) null else Base64.decode(data.getString("jpeg"), Base64.DEFAULT)
        if (bytes != null) {
            val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
            require(options.outMimeType == "image/jpeg" && options.outWidth in 1..512 && options.outHeight in 1..512)
        }
        // To all the songs of the disc that are held: the page may be asleep when the next one starts. In a file, since a
        // hundred copies do not fit in what Android passes from one side to the other.
        val folder = covers(this).apply { mkdirs() }
        val cover = bytes?.let { java.io.File(folder, "${android.os.SystemClock.elapsedRealtimeNanos()}.jpg").apply { writeBytes(it) } }
        for (i in disc) {
            val song = c.getMediaItemAt(i)
            c.replaceMediaItem(i, song.buildUpon().setMediaMetadata(song.mediaMetadata.buildUpon().setArtworkUri(cover?.let { Uri.fromParts(COVER, it.name, null) }).build()).build())
        }
        val used = (0 until c.mediaItemCount).mapNotNull { c.getMediaItemAt(it).mediaMetadata.artworkUri?.schemeSpecificPart }.toSet()
        folder.listFiles()?.filter { it.name !in used && it != cover }?.forEach { it.delete() }
    }
    private fun volume(): Double { val a = getSystemService(AUDIO_SERVICE) as AudioManager; return a.getStreamVolume(AudioManager.STREAM_MUSIC).toDouble() / a.getStreamMaxVolume(AudioManager.STREAM_MUSIC) }
    /** The songs as the player takes them. One that does not say its disc is of `album`. */
    private fun items(tracks: JSONArray, album: JSONObject?): List<MediaItem> {
        val playbackFiles = MusicFiles(applicationContext)
        return (0 until tracks.length()).map { i ->
            val t = tracks.getJSONObject(i)
            val e = playbackFiles.resolve(t.getString("path")); require(!e.dir)
            songPaths[t.getString("id")] = t.getString("path")
            val albumId = if (t.has("albumId")) t.getString("albumId") else album!!.getString("id")
            val extras = Bundle().apply { putString("albumId", albumId); putDouble("seconds", t.optDouble("seconds", 0.0)) }
            val metadata = MediaMetadata.Builder().setTitle(t.getString("title")).setAlbumTitle(if (t.has("album")) t.getString("album") else album!!.getString("title"))
                .setArtist(if (t.has("artist")) t.getString("artist") else album!!.getString("artist")).setExtras(extras).build()
            val clip = MediaItem.ClippingConfiguration.Builder().setStartPositionMs((t.optDouble("from", 0.0) * 1000).toLong())
            if (t.has("to")) clip.setEndPositionMs((t.getDouble("to") * 1000).toLong())
            MediaItem.Builder().setUri(e.uri).setMediaId(t.getString("id")).setMediaMetadata(metadata).setClippingConfiguration(clip.build()).build()
        }
    }
    private fun play(data: JSONObject, id: Int, proxy: JavaScriptReplyProxy) {
        val album = data.getJSONObject("album")
        val tracks = data.getJSONArray("tracks")
        val index = data.getInt("index")
        val at = data.getDouble("at")
        require(index in 0 until tracks.length() && at.isFinite() && at >= 0)
        val paused = data.getBoolean("paused")
        val version = playVersion
        worker.execute {
            try {
                val items = items(tracks, album)
                runOnUiThread { try { require(version == playVersion); val c = player(); c.setMediaItems(items, index, (at * 1000).toLong()); c.prepare(); c.playWhenReady = !paused; emitNow(); reply(proxy, id, JSONObject()) } catch (_: Exception) { fail(proxy, id, "failed") } }
            } catch (_: Exception) { runOnUiThread { fail(proxy, id, "failed") } }
        }
    }
    /** Adds a piece only while the same line and edge are still there. */
    private fun extend(data: JSONObject, id: Int, proxy: JavaScriptReplyProxy) {
        val tracks = data.getJSONArray("tracks")
        val before = data.getBoolean("before")
        val edge = data.getString("edge")
        val version = lineVersion
        require(tracks.length() in 1..40)
        worker.execute {
            try {
                val added = items(tracks, null)
                runOnUiThread { try {
                    val c = player()
                    require(version == lineVersion && c.mediaItemCount > 0)
                    require(c.getMediaItemAt(if (before) 0 else c.mediaItemCount - 1).mediaId == edge)
                    if (before) c.addMediaItems(0, added) else c.addMediaItems(added)
                    reply(proxy, id, JSONObject())
                } catch (_: Exception) { fail(proxy, id, "failed") } }
            } catch (_: Exception) { runOnUiThread { fail(proxy, id, "failed") } }
        }
    }
    /** Another line around the song that sounds: that one is not touched, so it goes on. */
    private fun line(data: JSONObject, id: Int, proxy: JavaScriptReplyProxy) {
        val tracks = data.getJSONArray("tracks")
        val index = data.getInt("index")
        require(index in 0 until tracks.length())
        val version = lineVersion
        worker.execute {
            try {
                val items = items(tracks, null)
                runOnUiThread { try {
                    val c = player()
                    require(version == lineVersion && c.currentMediaItem?.mediaId == items[index].mediaId)
                    c.removeMediaItems(c.currentMediaItemIndex + 1, c.mediaItemCount)
                    c.addMediaItems(items.subList(index + 1, items.size))
                    c.removeMediaItems(0, c.currentMediaItemIndex)
                    c.addMediaItems(0, items.subList(0, index))
                    reply(proxy, id, JSONObject())
                } catch (_: Exception) { fail(proxy, id, "failed") } }
            } catch (_: Exception) { runOnUiThread { fail(proxy, id, "failed") } }
        }
    }
}

/** Milliseconds that the bars stay in full screen, after a swipe that brings them. */
private const val BARS_STAY = 3000L

/** What the page is told of what makes it vibrate: whether it can be told how strong, or only how long; null without one. */
internal fun motorOf(there: Boolean, amplitude: Boolean): String? = if (!there) null else if (amplitude) "strength" else "length"

/** Whether what answers for a folder is a picker. Android TV has stand-ins that only say there is no app for it. */
internal fun isPicker(found: String?): Boolean = found != null && !found.endsWith(".frameworkpackagestubs")

internal class TooLarge : java.io.IOException("answer too large")

/** All of an answer of `most` bytes or fewer. `declared`: how long it says it is, or -1. */
internal fun readAnswer(input: java.io.InputStream, most: Int, declared: Long = -1, beforeRead: () -> Unit = {}): ByteArray {
    if (declared > most) throw TooLarge()
    val out = java.io.ByteArrayOutputStream()
    val buffer = ByteArray(8192)
    while (true) {
        beforeRead()
        val n = input.read(buffer, 0, minOf(buffer.size, most - out.size() + 1))
        if (n < 0) return out.toByteArray()
        if (n > most - out.size()) throw TooLarge()
        out.write(buffer, 0, n)
    }
}
