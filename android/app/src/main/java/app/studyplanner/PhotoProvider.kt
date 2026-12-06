package app.studyplanner

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.database.MatrixCursor
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import java.io.File
import java.io.FileNotFoundException

/**
 * Serves camera photos from the app's private cache, so the system camera app can
 * write a full-size photo without the app needing storage or camera permissions and
 * without the photo landing in the phone's gallery. Not exported: access is only
 * through per-URI grants given to the camera app.
 */
class PhotoProvider : ContentProvider() {

    companion object {
        private val SAFE_NAME = Regex("^[A-Za-z0-9._-]{1,64}$")

        fun dir(context: Context): File = File(context.cacheDir, "photos").apply { mkdirs() }

        fun uriFor(context: Context, name: String): Uri =
            Uri.Builder().scheme("content").authority(context.packageName + ".photos").appendPath(name).build()
    }

    private fun fileFor(uri: Uri): File {
        val name = uri.lastPathSegment
        if (name == null || !SAFE_NAME.matches(name) || uri.pathSegments.size != 1) throw FileNotFoundException(uri.toString())
        return File(dir(context!!), name)
    }

    override fun onCreate(): Boolean = true

    override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor =
        ParcelFileDescriptor.open(fileFor(uri), ParcelFileDescriptor.parseMode(mode))

    override fun getType(uri: Uri): String = "image/jpeg"

    override fun query(uri: Uri, projection: Array<out String>?, selection: String?, selectionArgs: Array<out String>?, sortOrder: String?): Cursor {
        val f = fileFor(uri)
        val cols = projection ?: arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE)
        return MatrixCursor(cols).apply {
            addRow(cols.map { c ->
                when (c) {
                    OpenableColumns.DISPLAY_NAME -> f.name
                    OpenableColumns.SIZE -> f.length()
                    else -> null
                }
            }.toTypedArray<Any?>())
        }
    }

    override fun insert(uri: Uri, values: ContentValues?): Uri? = null
    override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?): Int = 0
    override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<out String>?): Int = 0
}
