package com.totosgroup.app

import com.google.firebase.auth.FirebaseAuth
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

object ApiClient {
    const val BASE_URL = "https://totos-group-erp.cloud.run"
    private val JSON_MEDIA = "application/json; charset=utf-8".toMediaType()

    private val client = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(25, TimeUnit.SECONDS)
        .writeTimeout(20, TimeUnit.SECONDS)
        .build()

    private suspend fun getIdToken(): String = suspendCancellableCoroutine { cont ->
        val user = FirebaseAuth.getInstance().currentUser
        if (user == null) {
            cont.resumeWithException(IllegalStateException("يجب تسجيل الدخول أولاً."))
            return@suspendCancellableCoroutine
        }
        user.getIdToken(false)
            .addOnSuccessListener { result ->
                val tok = result.token
                if (tok.isNullOrBlank()) {
                    cont.resumeWithException(IllegalStateException("تعذر الحصول على رمز الجلسة."))
                } else {
                    cont.resume(tok)
                }
            }
            .addOnFailureListener { err -> cont.resumeWithException(err) }
    }

    suspend fun request(method: String, path: String, body: JSONObject? = null): JSONObject {
        val token = getIdToken()
        return withContext(Dispatchers.IO) {
            val builder = Request.Builder()
                .url("$BASE_URL$path")
                .header("Authorization", "Bearer $token")
                .header("Accept", "application/json")
            val reqBody = body?.toString()?.toRequestBody(JSON_MEDIA)
            when (method) {
                "POST" -> builder.post(reqBody ?: "{}".toRequestBody(JSON_MEDIA))
                "PATCH" -> builder.patch(reqBody ?: "{}".toRequestBody(JSON_MEDIA))
                "DELETE" -> builder.delete(reqBody)
                else -> builder.get()
            }
            client.newCall(builder.build()).execute().use { res ->
                val raw = res.body?.string().orEmpty()
                val json = try {
                    JSONObject(raw)
                } catch (_: Exception) {
                    JSONObject().put("success", false).put("error", "استجابة غير صالحة (${res.code})")
                }
                if (!res.isSuccessful || json.optBoolean("success", true).not()) {
                    val msg = json.optString("error").ifBlank { "خطأ من الخادم (${res.code})" }
                    throw IllegalStateException(msg)
                }
                json
            }
        }
    }

    suspend fun get(path: String): JSONObject = request("GET", path)
    suspend fun post(path: String, body: JSONObject): JSONObject = request("POST", path, body)
    suspend fun patch(path: String, body: JSONObject): JSONObject = request("PATCH", path, body)

    fun resolveImageUrl(raw: String, asin: String): String {
        val trimmed = raw.trim()
        return when {
            trimmed.startsWith("https://") -> trimmed
            trimmed.startsWith("/") -> "$BASE_URL$trimmed"
            asin.isNotBlank() -> "$BASE_URL/api/amazon/image/$asin"
            else -> ""
        }
    }
}
