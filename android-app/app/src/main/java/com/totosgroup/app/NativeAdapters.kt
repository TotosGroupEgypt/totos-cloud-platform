package com.totosgroup.app

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.text.TextUtils
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.ImageButton
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.PopupMenu
import android.widget.TextView
import android.widget.Toast
import androidx.recyclerview.widget.RecyclerView
import coil.load
import com.google.android.material.button.MaterialButton
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import org.json.JSONObject

data class CardRow(
    val id: String = "",
    val title: String,
    val subtitle: String = "",
    val badge: String = "",
    val badgeColor: Int = Color.parseColor("#F97316"),
    val metaLines: List<String> = emptyList(),
    val imageUrl: String = "",
    val primaryBtnText: String = "",
    val primaryAction: (() -> Unit)? = null,
    val secondaryBtnText: String = "",
    val secondaryAction: (() -> Unit)? = null,
)

class OrderCardAdapter(
    private val context: Context,
    private val onDecision: (orderIdDoc: String, status: String) -> Unit,
    private val onEdit: (order: JSONObject) -> Unit,
) : RecyclerView.Adapter<OrderCardAdapter.VH>() {

    private var items: List<JSONObject> = emptyList()

    fun submit(list: List<JSONObject>) {
        items = list
        notifyDataSetChanged()
    }

    class VH(val root: LinearLayout) : RecyclerView.ViewHolder(root)

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): VH {
        val container = LinearLayout(parent.context).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = RecyclerView.LayoutParams(
                RecyclerView.LayoutParams.MATCH_PARENT,
                RecyclerView.LayoutParams.WRAP_CONTENT
            )
        }
        return VH(container)
    }

    override fun getItemCount(): Int = items.size

    override fun onBindViewHolder(holder: VH, position: Int) {
        val o = items[position]
        val dp = context.resources.displayMetrics.density
        fun Int.dp() = (this * dp).toInt()

        val root = holder.root
        root.removeAllViews()
        root.setPadding(0, 0, 0, 12.dp())

        val card = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(14.dp(), 14.dp(), 14.dp(), 12.dp())
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#121722"))
                cornerRadius = 16f * dp
                setStroke(1.dp(), Color.parseColor("#232C3D"))
            }
        }

        val docId = o.optString("id")
        val orderId = o.optString("orderId")
        val asin = o.optString("asin")
        val status = o.optString("status")
        val qty = o.optInt("qty", 1)
        val shipBy = o.optString("shipBy")
        val opsNotes = o.optString("opsNotes")
        val nameAr = o.optString("nameAr")
        val nameEn = o.optString("nameEn")
        val productName = o.optString("productName")
        val primaryName = nameAr.ifBlank { productName.ifBlank { asin } }
        val secondaryName = if (nameEn.isNotBlank() && nameEn != primaryName) nameEn else ""
        val amazonUrl = o.optString("amazonUrl").ifBlank {
            if (asin.isNotBlank()) "https://www.amazon.eg/dp/$asin" else ""
        }
        val imageUrl = ApiClient.resolveImageUrl(o.optString("imageUrl"), asin)

        // Header: Order ID + Status Pill + 3-dot Menu
        val head = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        val idView = TextView(context).apply {
            text = orderId
            setTextColor(Color.WHITE)
            textSize = 14f
            setTypeface(Typeface.MONOSPACE, Typeface.BOLD)
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }
        val statusPill = TextView(context).apply {
            text = status
            textSize = 11.5f
            setTypeface(Typeface.DEFAULT_BOLD)
            setTextColor(Color.WHITE)
            setPadding(10.dp(), 4.dp(), 10.dp(), 4.dp())
            background = GradientDrawable().apply {
                setColor(statusColor(status))
                cornerRadius = 999f
            }
        }
        val menuBtn = ImageButton(context).apply {
            setImageResource(android.R.drawable.ic_menu_more)
            setColorFilter(Color.parseColor("#CBD5E1"))
            setBackgroundColor(Color.TRANSPARENT)
            layoutParams = LinearLayout.LayoutParams(36.dp(), 36.dp()).apply {
                marginStart = 6.dp()
            }
            setOnClickListener { anchor ->
                val pop = PopupMenu(context, anchor)
                if (amazonUrl.isNotBlank()) {
                    pop.menu.add(0, 1, 0, "🌐 صفحة المنتج على أمازون")
                    pop.menu.add(0, 2, 1, "🔗 نسخ رابط المنتج")
                }
                if (asin.isNotBlank()) pop.menu.add(0, 3, 2, "📋 نسخ رمز ASIN")
                pop.menu.add(0, 4, 3, "📋 نسخ رقم الأوردر")
                pop.menu.add(0, 5, 4, "✏️ تعديل الاسم والملاحظات")
                pop.setOnMenuItemClickListener { item ->
                    when (item.itemId) {
                        1 -> context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(amazonUrl)))
                        2 -> copyToClipboard(context, amazonUrl, "رابط المنتج")
                        3 -> copyToClipboard(context, asin, "ASIN")
                        4 -> copyToClipboard(context, orderId, "رقم الأوردر")
                        5 -> onEdit(o)
                    }
                    true
                }
                pop.show()
            }
        }
        head.addView(idView)
        head.addView(statusPill)
        head.addView(menuBtn)
        card.addView(head)

        // Body: Product Thumbnail (Tap to Zoom) + Arabic/English Names + Meta chips
        val body = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.TOP
            setPadding(0, 10.dp(), 0, 10.dp())
        }

        val thumb = ImageView(context).apply {
            scaleType = ImageView.ScaleType.FIT_CENTER
            setPadding(4.dp(), 4.dp(), 4.dp(), 4.dp())
            background = GradientDrawable().apply {
                setColor(Color.WHITE)
                cornerRadius = 12f * dp
            }
            layoutParams = LinearLayout.LayoutParams(86.dp(), 86.dp()).apply {
                marginEnd = 12.dp()
            }
            if (imageUrl.isNotBlank()) {
                load(imageUrl) { crossfade(true) }
                setOnClickListener { showZoomDialog(context, imageUrl, primaryName, secondaryName, asin, amazonUrl) }
            }
        }

        val info = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }
        val titleAr = TextView(context).apply {
            text = primaryName
            setTextColor(Color.parseColor("#F8FAFC"))
            textSize = 14.5f
            setTypeface(Typeface.DEFAULT_BOLD)
            maxLines = 3
            ellipsize = TextUtils.TruncateAt.END
        }
        info.addView(titleAr)

        if (secondaryName.isNotBlank()) {
            val titleEn = TextView(context).apply {
                text = secondaryName
                setTextColor(Color.parseColor("#94A3B8"))
                textSize = 12.5f
                textDirection = View.TEXT_DIRECTION_LTR
                maxLines = 2
                ellipsize = TextUtils.TruncateAt.END
                setPadding(0, 3.dp(), 0, 0)
            }
            info.addView(titleEn)
        }

        val meta = TextView(context).apply {
            val parts = mutableListOf<String>()
            if (asin.isNotBlank()) parts.add("ASIN: $asin")
            parts.add("الكمية: ×$qty")
            if (shipBy.isNotBlank()) parts.add("الشحن: $shipBy")
            text = parts.joinToString("  •  ")
            setTextColor(Color.parseColor("#F97316"))
            textSize = 12f
            setTypeface(Typeface.DEFAULT_BOLD)
            setPadding(0, 6.dp(), 0, 0)
        }
        info.addView(meta)

        body.addView(thumb)
        body.addView(info)
        card.addView(body)

        if (opsNotes.isNotBlank()) {
            val noteTv = TextView(context).apply {
                text = "📝 $opsNotes"
                setTextColor(Color.parseColor("#CBD5E1"))
                textSize = 12f
                setPadding(10.dp(), 6.dp(), 10.dp(), 6.dp())
                background = GradientDrawable().apply {
                    setColor(Color.parseColor("#1A2130"))
                    cornerRadius = 8f * dp
                }
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { bottomMargin = 8.dp() }
            }
            card.addView(noteTv)
        }

        // Inline Decision Controls
        val actions = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        fun makeActionBtn(label: String, bgHex: String, statusTarget: String): MaterialButton =
            MaterialButton(context).apply {
                text = label
                textSize = 12f
                setTextColor(Color.WHITE)
                setTypeface(Typeface.DEFAULT_BOLD)
                setBackgroundColor(Color.parseColor(bgHex))
                cornerRadius = 10.dp()
                insetTop = 0
                insetBottom = 0
                setPadding(6.dp(), 0, 6.dp(), 0)
                layoutParams = LinearLayout.LayoutParams(0, 40.dp(), 1f).apply {
                    marginEnd = 4.dp()
                    marginStart = 4.dp()
                }
                setOnClickListener { onDecision(docId, statusTarget) }
            }

        actions.addView(makeActionBtn("✓ بالمخزن", "#16A34A", "متوفر بالمخزن"))
        actions.addView(makeActionBtn("🛒 شراء", "#F97316", "مطلوب شراء"))
        actions.addView(makeActionBtn("✕ إلغاء", "#DC2626", "ملغي"))
        card.addView(actions)

        root.addView(card)
    }

    private fun statusColor(st: String): Int = when (st) {
        "مطلوب شراء" -> Color.parseColor("#F97316")
        "متوفر بالمخزن", "تم الاستلام بالمخزن" -> Color.parseColor("#16A34A")
        "تم الشراء" -> Color.parseColor("#0284C7")
        "ملغي" -> Color.parseColor("#DC2626")
        else -> Color.parseColor("#D97706")
    }
}

class UniversalCardAdapter(private val context: Context) : RecyclerView.Adapter<UniversalCardAdapter.VH>() {

    private var items: List<CardRow> = emptyList()

    fun submit(list: List<CardRow>) {
        items = list
        notifyDataSetChanged()
    }

    class VH(val root: LinearLayout) : RecyclerView.ViewHolder(root)

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): VH {
        val root = LinearLayout(parent.context).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = RecyclerView.LayoutParams(
                RecyclerView.LayoutParams.MATCH_PARENT,
                RecyclerView.LayoutParams.WRAP_CONTENT
            )
        }
        return VH(root)
    }

    override fun getItemCount(): Int = items.size

    override fun onBindViewHolder(holder: VH, position: Int) {
        val row = items[position]
        val dp = context.resources.displayMetrics.density
        fun Int.dp() = (this * dp).toInt()

        val root = holder.root
        root.removeAllViews()
        root.setPadding(0, 0, 0, 10.dp())

        val card = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(14.dp(), 13.dp(), 14.dp(), 13.dp())
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#121722"))
                cornerRadius = 15f * dp
                setStroke(1.dp(), Color.parseColor("#232C3D"))
            }
        }

        val top = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }

        if (row.imageUrl.isNotBlank()) {
            val img = ImageView(context).apply {
                scaleType = ImageView.ScaleType.FIT_CENTER
                setPadding(3.dp(), 3.dp(), 3.dp(), 3.dp())
                background = GradientDrawable().apply {
                    setColor(Color.WHITE)
                    cornerRadius = 10f * dp
                }
                layoutParams = LinearLayout.LayoutParams(54.dp(), 54.dp()).apply {
                    marginEnd = 10.dp()
                }
                load(row.imageUrl) { crossfade(true) }
                setOnClickListener { showZoomDialog(context, row.imageUrl, row.title, row.subtitle, "", "") }
            }
            top.addView(img)
        }

        val textCol = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }
        textCol.addView(TextView(context).apply {
            text = row.title
            setTextColor(Color.WHITE)
            textSize = 14.5f
            setTypeface(Typeface.DEFAULT_BOLD)
        })
        if (row.subtitle.isNotBlank()) {
            textCol.addView(TextView(context).apply {
                text = row.subtitle
                setTextColor(Color.parseColor("#94A3B8"))
                textSize = 12.5f
                setPadding(0, 2.dp(), 0, 0)
            })
        }
        top.addView(textCol)

        if (row.badge.isNotBlank()) {
            top.addView(TextView(context).apply {
                text = row.badge
                textSize = 11.5f
                setTextColor(Color.WHITE)
                setTypeface(Typeface.DEFAULT_BOLD)
                setPadding(10.dp(), 4.dp(), 10.dp(), 4.dp())
                background = GradientDrawable().apply {
                    setColor(row.badgeColor)
                    cornerRadius = 999f
                }
            })
        }
        card.addView(top)

        row.metaLines.forEach { line ->
            card.addView(TextView(context).apply {
                text = line
                setTextColor(Color.parseColor("#CBD5E1"))
                textSize = 12.5f
                setPadding(0, 5.dp(), 0, 0)
            })
        }

        if (row.primaryAction != null || row.secondaryAction != null) {
            val btnRow = LinearLayout(context).apply {
                orientation = LinearLayout.HORIZONTAL
                setPadding(0, 10.dp(), 0, 0)
            }
            row.primaryAction?.let { act ->
                btnRow.addView(MaterialButton(context).apply {
                    text = row.primaryBtnText
                    textSize = 12.5f
                    setTextColor(Color.WHITE)
                    setBackgroundColor(Color.parseColor("#F97316"))
                    cornerRadius = 10.dp()
                    layoutParams = LinearLayout.LayoutParams(0, 40.dp(), 1f).apply { marginEnd = 6.dp() }
                    setOnClickListener { act() }
                })
            }
            row.secondaryAction?.let { act ->
                btnRow.addView(MaterialButton(context).apply {
                    text = row.secondaryBtnText
                    textSize = 12.5f
                    setTextColor(Color.WHITE)
                    setBackgroundColor(Color.parseColor("#334155"))
                    cornerRadius = 10.dp()
                    layoutParams = LinearLayout.LayoutParams(0, 40.dp(), 1f)
                    setOnClickListener { act() }
                })
            }
            card.addView(btnRow)
        }

        root.addView(card)
    }
}

fun copyToClipboard(context: Context, text: String, label: String) {
    val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
    cm.setPrimaryClip(ClipData.newPlainText(label, text))
    Toast.makeText(context, "تم نسخ $label ✅", Toast.LENGTH_SHORT).show()
}

fun showZoomDialog(
    context: Context,
    imageUrl: String,
    titleAr: String,
    titleEn: String,
    asin: String,
    amazonUrl: String
) {
    val dp = context.resources.displayMetrics.density
    val box = LinearLayout(context).apply {
        orientation = LinearLayout.VERTICAL
        setPadding((16 * dp).toInt(), (16 * dp).toInt(), (16 * dp).toInt(), (8 * dp).toInt())
    }
    val img = ImageView(context).apply {
        scaleType = ImageView.ScaleType.FIT_CENTER
        setBackgroundColor(Color.WHITE)
        layoutParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            (320 * dp).toInt()
        )
        load(imageUrl) { crossfade(true) }
    }
    box.addView(img)
    if (titleEn.isNotBlank()) {
        box.addView(TextView(context).apply {
            text = titleEn
            setTextColor(Color.parseColor("#CBD5E1"))
            textSize = 13f
            textDirection = View.TEXT_DIRECTION_LTR
            setPadding(0, (10 * dp).toInt(), 0, 0)
        })
    }
    val builder = MaterialAlertDialogBuilder(context)
        .setTitle(titleAr.ifBlank { asin })
        .setView(box)
        .setNegativeButton("إغلاق", null)
    if (amazonUrl.isNotBlank()) {
        builder.setPositiveButton("فتح على أمازون") { _, _ ->
            context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(amazonUrl)))
        }
    }
    builder.show()
}
