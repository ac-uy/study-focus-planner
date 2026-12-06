package app.studyplanner

import android.annotation.SuppressLint
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.MediaStore
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.webkit.CookieManager
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import android.window.OnBackInvokedDispatcher
import java.io.File

/**
 * A thin shell around the study planner web app. It opens only the planner's own
 * site and its Cognito login page; every other address is refused, so the app
 * cannot be used as a general browser. The web app recognises the shell by the
 * "StudyPlannerApp/<version>" user agent and applies the "app" feature flags.
 */
class MainActivity : Activity() {

    private companion object {
        const val REQ_FILE = 1
        const val MAX_PHOTO_AGE_MS = 24 * 60 * 60 * 1000L
    }

    private lateinit var root: FrameLayout
    private lateinit var web: WebView
    private lateinit var offline: LinearLayout

    private val siteHost: String = Uri.parse(BuildConfig.SITE_URL).host.orEmpty()
    private val allowedHosts = setOf(siteHost, BuildConfig.AUTH_HOST)

    private var pendingChooser: ValueCallback<Array<Uri>>? = null
    private var cameraFile: File? = null
    private var failedUrl: String? = null
    private var customView: View? = null
    private var customViewCallback: WebChromeClient.CustomViewCallback? = null

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)

        root = FrameLayout(this).apply { setBackgroundColor(Color.WHITE) }
        web = WebView(this)
        offline = buildOfflineView()
        root.addView(web, FrameLayout.LayoutParams(MATCH, MATCH))
        root.addView(offline, FrameLayout.LayoutParams(MATCH, MATCH))
        setContentView(root)
        applyInsets()

        with(web.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
            setSupportMultipleWindows(false)
            userAgentString = "$userAgentString StudyPlannerApp/${BuildConfig.VERSION_NAME}"
        }
        CookieManager.getInstance().setAcceptCookie(true)
        web.webViewClient = Client()
        web.webChromeClient = Chrome()

        if (savedInstanceState == null || web.restoreState(savedInstanceState) == null) {
            web.loadUrl(BuildConfig.SITE_URL)
        }
        registerBack()
        cleanOldPhotos()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        web.saveState(outState)
    }

    override fun onDestroy() {
        pendingChooser?.onReceiveValue(null)
        pendingChooser = null
        web.destroy()
        super.onDestroy()
    }

    // ----- navigation lock -----

    private fun allowed(uri: Uri): Boolean = uri.scheme == "https" && uri.host in allowedHosts

    private inner class Client : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            if (!request.isForMainFrame) return false // the YouTube player and other frames stay inside the page
            if (allowed(request.url)) return false
            Toast.makeText(this@MainActivity, R.string.blocked, Toast.LENGTH_SHORT).show()
            return true
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (!request.isForMainFrame) return
            failedUrl = request.url.toString()
            offline.visibility = View.VISIBLE
        }

        override fun onPageFinished(view: WebView, url: String) {
            if (failedUrl == null) offline.visibility = View.GONE
        }
    }

    private fun buildOfflineView(): LinearLayout = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        gravity = Gravity.CENTER
        setBackgroundColor(Color.WHITE)
        visibility = View.GONE
        isClickable = true
        val pad = (24 * resources.displayMetrics.density).toInt()
        setPadding(pad, pad, pad, pad)
        addView(TextView(context).apply {
            setText(R.string.offline)
            textSize = 18f
            gravity = Gravity.CENTER
            setTextColor(Color.DKGRAY)
        })
        addView(Button(context).apply {
            setText(R.string.retry)
            setOnClickListener {
                val url = failedUrl ?: BuildConfig.SITE_URL
                failedUrl = null
                web.loadUrl(url)
            }
        })
    }

    // ----- back button -----

    /** Goes back inside the planner; never back into the login pages. */
    private fun goBack(): Boolean {
        if (customView != null) {
            customViewCallback?.onCustomViewHidden()
            return true
        }
        val list = web.copyBackForwardList()
        val prev = list.getItemAtIndex(list.currentIndex - 1) ?: return false
        if (Uri.parse(prev.url).host != siteHost) return false
        web.goBack()
        return true
    }

    private fun registerBack() {
        if (Build.VERSION.SDK_INT >= 33) {
            onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT) {
                if (!goBack()) moveTaskToBack(true)
            }
        }
    }

    @Deprecated("Used only before Android 13")
    override fun onBackPressed() {
        if (!goBack()) moveTaskToBack(true)
    }

    // ----- edge-to-edge -----

    private fun applyInsets() {
        if (Build.VERSION.SDK_INT < 30) return // older versions fit the system bars themselves
        if (Build.VERSION.SDK_INT < 35) {
            @Suppress("DEPRECATION")
            window.setDecorFitsSystemWindows(false) // edge-to-edge is the default from Android 15
        }
        root.setOnApplyWindowInsetsListener { v, insets ->
            val i = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.ime() or WindowInsets.Type.displayCutout())
            v.setPadding(i.left, i.top, i.right, i.bottom)
            WindowInsets.CONSUMED
        }
    }

    // ----- camera and files -----

    private inner class Chrome : WebChromeClient() {
        override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
            pendingChooser?.onReceiveValue(null)
            pendingChooser = callback
            val types = params.acceptTypes.flatMap { it.split(',') }.map { it.trim() }.filter { it.contains('/') }
            val imagesOk = types.isEmpty() || types.any { it.startsWith("image/") }
            val camera = if (imagesOk) cameraIntent() else null
            val intent = if (params.isCaptureEnabled && camera != null) {
                camera
            } else {
                val pick = Intent(Intent.ACTION_GET_CONTENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = types.singleOrNull() ?: "*/*"
                    if (types.size > 1) putExtra(Intent.EXTRA_MIME_TYPES, types.toTypedArray())
                    if (params.mode == FileChooserParams.MODE_OPEN_MULTIPLE) putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                }
                Intent.createChooser(pick, getString(R.string.choose)).apply {
                    if (camera != null) putExtra(Intent.EXTRA_INITIAL_INTENTS, arrayOf(camera))
                }
            }
            try {
                @Suppress("DEPRECATION")
                startActivityForResult(intent, REQ_FILE)
            } catch (e: ActivityNotFoundException) {
                pendingChooser = null
                callback.onReceiveValue(null)
                Toast.makeText(this@MainActivity, R.string.no_app, Toast.LENGTH_SHORT).show()
            }
            return true
        }

        override fun onShowCustomView(view: View, callback: CustomViewCallback) {
            if (customView != null) {
                callback.onCustomViewHidden()
                return
            }
            customView = view
            customViewCallback = callback
            root.addView(view, FrameLayout.LayoutParams(MATCH, MATCH))
            web.visibility = View.GONE
        }

        override fun onHideCustomView() {
            customView?.let { root.removeView(it) }
            customView = null
            customViewCallback = null
            web.visibility = View.VISIBLE
        }
    }

    /** A full-size camera photo written to the app's private cache (see PhotoProvider). */
    private fun cameraIntent(): Intent? {
        val base = Intent(MediaStore.ACTION_IMAGE_CAPTURE)
        if (base.resolveActivity(packageManager) == null) return null
        val file = File(PhotoProvider.dir(this), "photo-${System.currentTimeMillis()}.jpg")
        cameraFile = file
        val uri = PhotoProvider.uriFor(this, file.name)
        return base.apply {
            putExtra(MediaStore.EXTRA_OUTPUT, uri)
            clipData = ClipData.newRawUri("", uri)
            addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
    }

    @Deprecated("Plain Activity result API, no AndroidX dependency")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode != REQ_FILE) {
            @Suppress("DEPRECATION")
            super.onActivityResult(requestCode, resultCode, data)
            return
        }
        val callback = pendingChooser ?: return
        pendingChooser = null
        val photo = cameraFile
        cameraFile = null
        if (resultCode != RESULT_OK) {
            callback.onReceiveValue(null)
            return
        }
        val uris = LinkedHashSet<Uri>()
        data?.clipData?.let { clip -> for (i in 0 until clip.itemCount) clip.getItemAt(i).uri?.let(uris::add) }
        data?.data?.let(uris::add)
        if (photo != null) {
            val photoUri = PhotoProvider.uriFor(this, photo.name)
            if (photo.length() > 0) uris.add(photoUri) else uris.remove(photoUri)
        }
        callback.onReceiveValue(if (uris.isEmpty()) null else uris.toTypedArray())
    }

    private fun cleanOldPhotos() {
        val cutoff = System.currentTimeMillis() - MAX_PHOTO_AGE_MS
        PhotoProvider.dir(this).listFiles()?.forEach { if (it.lastModified() < cutoff) it.delete() }
    }
}

private const val MATCH = ViewGroup.LayoutParams.MATCH_PARENT
