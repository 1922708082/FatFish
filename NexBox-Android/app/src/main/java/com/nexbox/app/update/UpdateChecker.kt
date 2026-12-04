package com.nexbox.app.update

import com.nexbox.app.BuildConfig
import com.nexbox.app.data.NetworkModule
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import okhttp3.Request
import java.io.IOException

/**
 * 安卓端更新检查：走小肥鱼官网 `GET /api/android/latest`。
 *
 * 服务端返回 `{ok:true,data:{version,changelog,apkUrl,apkUrls,sha256}}`，
 * APK 放在官网静态目录，国内下载不依赖 GitHub。
 */
object UpdateChecker {

    private const val API_URL = "https://www.muyaa.top/api/android/latest"

    @Serializable
    private data class LatestEnvelope(
        val ok: Boolean = false,
        val data: LatestData? = null,
    )

    @Serializable
    private data class LatestData(
        val version: String = "",
        val changelog: String = "",
        val apkUrl: String = "",
        val apkUrls: List<String> = emptyList(),
    )

    /** 检查结果：只留 UI 需要的字段 */
    data class UpdateInfo(
        val version: String,
        val changelog: String,
        val apkUrls: List<String>,
    )

    /**
     * 拉取官网最新安卓版本；没有可用版本时返回 null，
     * 网络 / 解析异常原样抛出，由调用方决定静默还是弹窗提示。
     */
    suspend fun fetchLatest(): UpdateInfo? = withContext(Dispatchers.IO) {
        val req = Request.Builder().url(API_URL).build()
        NetworkModule.client.newCall(req).execute().use { resp ->
            if (!resp.isSuccessful) throw IOException("更新服务响应异常：HTTP ${resp.code}")
            val payload = resp.body?.string() ?: throw IOException("更新服务响应为空")
            val data = NetworkModule.json
                .decodeFromString(LatestEnvelope.serializer(), payload)
                .data
                ?: return@withContext null
            // 三路下载源（GitHub / Gitee / AtomGit）由服务端下发，优先用 apkUrls
            val urls = data.apkUrls.filter { it.isNotBlank() }.ifEmpty { listOf(data.apkUrl) }
            if (data.version.isBlank() || urls.none { it.isNotBlank() }) return@withContext null
            UpdateInfo(
                version = cleanVersion(data.version),
                changelog = data.changelog.trim().ifEmpty { "暂无更新日志" },
                apkUrls = urls,
            )
        }
    }

    /** [latest] 是否比当前版本新；tag 兼容 android-v1.0.2 / v1.0.1 / 1.0.0 三种写法 */
    fun isNewer(latest: String, current: String = BuildConfig.VERSION_NAME): Boolean {
        val l = parseVersion(latest) ?: return false
        val c = parseVersion(current) ?: return false
        for (i in 0 until maxOf(l.size, c.size)) {
            val a = l.getOrElse(i) { 0 }
            val b = c.getOrElse(i) { 0 }
            if (a != b) return a > b
        }
        return false
    }

    /** 去掉 android-v / boxad- / box- / v 前缀，仅用于展示与比较 */
    fun cleanVersion(tag: String): String =
        tag.trim()
            .removePrefix("android-v")
            .removePrefix("boxad-")
            .removePrefix("box-")
            .removePrefix("v")
            .removePrefix("V")

    /** "v1.0.2" → [1,0,2]；解析失败返回 null（比较时视为不更新，不弹窗） */
    private fun parseVersion(raw: String): List<Int>? {
        val cleaned = cleanVersion(raw)
        if (cleaned.isEmpty()) return null
        val segments = cleaned.split('.').map { seg -> seg.takeWhile { it.isDigit() } }
        if (segments.any { it.isEmpty() }) return null
        return segments.map { it.toInt() }
    }
}
