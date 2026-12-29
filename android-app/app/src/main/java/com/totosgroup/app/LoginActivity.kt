package com.totosgroup.app

import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import com.google.android.material.button.MaterialButton
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.OAuthProvider

class LoginActivity : AppCompatActivity() {

    private lateinit var auth: FirebaseAuth
    private lateinit var btnSignIn: MaterialButton
    private lateinit var progress: ProgressBar
    private lateinit var statusText: TextView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.decorView.layoutDirection = View.LAYOUT_DIRECTION_RTL
        auth = FirebaseAuth.getInstance()

        if (auth.currentUser != null) {
            openMain()
            return
        }

        val dp = resources.displayMetrics.density
        fun Int.dp() = (this * dp).toInt()

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(Color.parseColor("#090C12"))
            setPadding(28.dp(), 32.dp(), 28.dp(), 32.dp())
        }

        val card = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            setPadding(24.dp(), 32.dp(), 24.dp(), 28.dp())
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#121722"))
                cornerRadius = 22f * dp
                setStroke(1.dp(), Color.parseColor("#2A3346"))
            }
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            )
        }

        val logo = ImageView(this).apply {
            setImageResource(R.mipmap.ic_launcher)
            layoutParams = LinearLayout.LayoutParams(96.dp(), 96.dp()).apply {
                bottomMargin = 18.dp()
            }
        }

        val title = TextView(this).apply {
            text = "TOTOS GROUP"
            setTextColor(Color.WHITE)
            textSize = 24f
            setTypeface(Typeface.DEFAULT_BOLD)
            letterSpacing = 0.08f
            gravity = Gravity.CENTER
        }

        val subtitle = TextView(this).apply {
            text = "منصة الإدارة والعمليات الموحّدة\nتطبيق الأندرويد الرسمي"
            setTextColor(Color.parseColor("#94A3B8"))
            textSize = 14f
            gravity = Gravity.CENTER
            setPadding(0, 8.dp(), 0, 24.dp())
        }

        btnSignIn = MaterialButton(this).apply {
            text = "تسجيل الدخول بحساب Google"
            setTextColor(Color.WHITE)
            textSize = 15f
            setTypeface(Typeface.DEFAULT_BOLD)
            cornerRadius = 14.dp()
            setBackgroundColor(Color.parseColor("#F97316"))
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                54.dp()
            )
            setOnClickListener { startGoogleSignIn() }
        }

        progress = ProgressBar(this).apply {
            visibility = View.GONE
            layoutParams = LinearLayout.LayoutParams(36.dp(), 36.dp()).apply {
                topMargin = 16.dp()
            }
        }

        statusText = TextView(this).apply {
            setTextColor(Color.parseColor("#F97316"))
            textSize = 13f
            gravity = Gravity.CENTER
            setPadding(0, 14.dp(), 0, 0)
            visibility = View.GONE
        }

        val footer = TextView(this).apply {
            text = "الشركة الأم • متجر أمازون • السكوتر • العقارات • الضيافة"
            setTextColor(Color.parseColor("#64748B"))
            textSize = 12f
            gravity = Gravity.CENTER
            setPadding(0, 22.dp(), 0, 0)
        }

        card.addView(logo)
        card.addView(title)
        card.addView(subtitle)
        card.addView(btnSignIn)
        card.addView(progress)
        card.addView(statusText)
        root.addView(card)
        root.addView(footer)
        setContentView(root)

        // Resume any pending Firebase OAuth redirect result
        auth.pendingAuthResult?.addOnSuccessListener {
            openMain()
        }?.addOnFailureListener { err ->
            showError(err.localizedMessage ?: "تعذر إتمام تسجيل الدخول.")
        }
    }

    private fun startGoogleSignIn() {
        btnSignIn.isEnabled = false
        progress.visibility = View.VISIBLE
        statusText.visibility = View.GONE

        val provider = OAuthProvider.newBuilder("google.com")
            .addCustomParameter("prompt", "select_account")
            .build()

        auth.startActivityForSignInWithProvider(this, provider)
            .addOnSuccessListener {
                Toast.makeText(this, "تم تسجيل الدخول بنجاح ✅", Toast.LENGTH_SHORT).show()
                openMain()
            }
            .addOnFailureListener { err ->
                btnSignIn.isEnabled = true
                progress.visibility = View.GONE
                showError(err.localizedMessage ?: "تعذر تسجيل الدخول بحساب Google.")
            }
    }

    private fun showError(msg: String) {
        statusText.text = msg
        statusText.visibility = View.VISIBLE
        Toast.makeText(this, msg, Toast.LENGTH_LONG).show()
    }

    private fun openMain() {
        startActivity(Intent(this, MainActivity::class.java))
        finish()
    }
}
