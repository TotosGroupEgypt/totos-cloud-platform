package com.totosgroup.app

import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.text.Editable
import android.text.TextWatcher
import android.view.Gravity
import android.view.Menu
import android.view.View
import android.view.ViewGroup
import android.widget.EditText
import android.widget.HorizontalScrollView
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.GravityCompat
import androidx.drawerlayout.widget.DrawerLayout
import androidx.lifecycle.lifecycleScope
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import com.google.android.material.appbar.MaterialToolbar
import com.google.android.material.bottomnavigation.BottomNavigationView
import com.google.android.material.chip.Chip
import com.google.android.material.chip.ChipGroup
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import com.google.android.material.navigation.NavigationView
import com.google.firebase.auth.FirebaseAuth
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

class MainActivity : AppCompatActivity() {

    private lateinit var drawer: DrawerLayout
    private lateinit var toolbar: MaterialToolbar
    private lateinit var swipeRefresh: SwipeRefreshLayout
    private lateinit var recycler: RecyclerView
    private lateinit var chipScroll: HorizontalScrollView
    private lateinit var chipGroup: ChipGroup
    private lateinit var searchInput: EditText
    private lateinit var statusBarText: TextView
    private lateinit var navView: NavigationView
    private lateinit var bottomNav: BottomNavigationView

    private lateinit var orderAdapter: OrderCardAdapter
    private lateinit var cardAdapter: UniversalCardAdapter

    private var currentScreen = "home"
    private var opsFilter = "قيد المراجعة"
    private var searchQuery = ""
    private var cachedOrders: List<JSONObject> = emptyList()
    private var cachedCards: List<CardRow> = emptyList()
    private var bootstrapData: JSONObject? = null

    private val opsFilters = listOf(
        "قيد المراجعة",
        "مطلوب شراء",
        "تم الشراء",
        "متوفر بالمخزن",
        "تم الاستلام بالمخزن",
        "ملغي",
        "الكل"
    )

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.decorView.layoutDirection = View.LAYOUT_DIRECTION_RTL

        if (FirebaseAuth.getInstance().currentUser == null) {
            startActivity(Intent(this, LoginActivity::class.java))
            finish()
            return
        }

        orderAdapter = OrderCardAdapter(
            context = this,
            onDecision = { docId, nextStatus -> submitOrderDecision(docId, nextStatus) },
            onEdit = { order -> openEditOrderDialog(order) }
        )
        cardAdapter = UniversalCardAdapter(this)

        buildUi()
        loadBootstrapAndScreen("home")
    }

    private fun buildUi() {
        val dp = resources.displayMetrics.density
        fun Int.dp() = (this * dp).toInt()

        drawer = DrawerLayout(this).apply {
            setBackgroundColor(Color.parseColor("#090C12"))
        }

        val mainCol = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = DrawerLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        }

        toolbar = MaterialToolbar(this).apply {
            setBackgroundColor(Color.parseColor("#0E1117"))
            setTitleTextColor(Color.WHITE)
            setSubtitleTextColor(Color.parseColor("#F97316"))
            title = "الرئيسية والملخص"
            subtitle = "Totos Group"
            setNavigationIcon(android.R.drawable.ic_menu_sort_by_size)
            setNavigationOnClickListener { drawer.openDrawer(GravityCompat.START) }
            menu.add(0, 901, 0, "تحديث").setShowAsAction(android.view.MenuItem.SHOW_AS_ACTION_IF_ROOM)
            menu.add(0, 902, 1, "خروج").setShowAsAction(android.view.MenuItem.SHOW_AS_ACTION_NEVER)
            setOnMenuItemClickListener { item ->
                when (item.itemId) {
                    901 -> loadScreen(currentScreen)
                    902 -> {
                        FirebaseAuth.getInstance().signOut()
                        startActivity(Intent(this@MainActivity, LoginActivity::class.java))
                        finish()
                    }
                }
                true
            }
        }
        mainCol.addView(toolbar)

        // Search Bar
        searchInput = EditText(this).apply {
            hint = "بحث برقم الأوردر أو ASIN أو الاسم..."
            setHintTextColor(Color.parseColor("#64748B"))
            setTextColor(Color.WHITE)
            textSize = 13.5f
            setSingleLine(true)
            setPadding(14.dp(), 10.dp(), 14.dp(), 10.dp())
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#121722"))
                cornerRadius = 12f * dp
                setStroke(1.dp(), Color.parseColor("#232C3D"))
            }
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { setMargins(12.dp(), 8.dp(), 12.dp(), 4.dp()) }
            addTextChangedListener(object : TextWatcher {
                override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
                override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {
                    searchQuery = s?.toString()?.trim().orEmpty()
                    applyCurrentFilter()
                }
                override fun afterTextChanged(s: Editable?) {}
            })
        }
        mainCol.addView(searchInput)

        // Filter Chips Bar (Orders / Mgmt2027)
        chipGroup = ChipGroup(this).apply {
            isSingleSelection = true
            isSingleLine = true
            setPadding(12.dp(), 4.dp(), 12.dp(), 4.dp())
        }
        chipScroll = HorizontalScrollView(this).apply {
            isHorizontalScrollBarEnabled = false
            addView(chipGroup)
            visibility = View.GONE
        }
        mainCol.addView(chipScroll)

        // Native Pull-to-Refresh + RecyclerView
        recycler = RecyclerView(this).apply {
            layoutManager = LinearLayoutManager(this@MainActivity)
            setPadding(12.dp(), 8.dp(), 12.dp(), 12.dp())
            clipToPadding = false
            adapter = cardAdapter
        }
        swipeRefresh = SwipeRefreshLayout(this).apply {
            setColorSchemeColors(Color.parseColor("#F97316"))
            setProgressBackgroundColorSchemeColor(Color.parseColor("#121722"))
            addView(recycler)
            setOnRefreshListener { loadScreen(currentScreen) }
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                0,
                1f
            )
        }
        mainCol.addView(swipeRefresh)

        // Native Executive Status Bar Strip
        statusBarText = TextView(this).apply {
            text = "● متصل  |  Totos Group v4.0 Native"
            setTextColor(Color.parseColor("#CBD5E1"))
            textSize = 11.5f
            setTypeface(Typeface.DEFAULT_BOLD)
            setBackgroundColor(Color.parseColor("#121722"))
            setPadding(14.dp(), 7.dp(), 14.dp(), 7.dp())
        }
        mainCol.addView(statusBarText)

        // Native Bottom Navigation Bar
        bottomNav = BottomNavigationView(this).apply {
            setBackgroundColor(Color.parseColor("#0E1117"))
            menu.add(0, 101, 0, "الرئيسية").setIcon(android.R.drawable.ic_menu_compass)
            menu.add(0, 102, 1, "طلبات أمازون").setIcon(android.R.drawable.ic_menu_agenda)
            menu.add(0, 103, 2, "المشتريات").setIcon(android.R.drawable.ic_menu_add)
            menu.add(0, 104, 3, "السكوتر").setIcon(android.R.drawable.ic_menu_directions)
            menu.add(0, 105, 4, "الأقسام").setIcon(android.R.drawable.ic_menu_more)
            setOnItemSelectedListener { item ->
                when (item.itemId) {
                    101 -> loadScreen("home")
                    102 -> loadScreen("ops")
                    103 -> loadScreen("shopping")
                    104 -> loadScreen("scooter_fleet")
                    105 -> {
                        drawer.openDrawer(GravityCompat.START)
                        return@setOnItemSelectedListener false
                    }
                }
                true
            }
        }
        mainCol.addView(bottomNav)
        drawer.addView(mainCol)

        // Unified Grouped Navigation Drawer for ALL 5 Divisions
        navView = NavigationView(this).apply {
            setBackgroundColor(Color.parseColor("#0E1117"))
            layoutParams = DrawerLayout.LayoutParams(
                (290 * dp).toInt(),
                ViewGroup.LayoutParams.MATCH_PARENT,
                GravityCompat.START
            )
            addHeaderView(buildDrawerHeader())
            populateDrawerMenu(menu)
            setNavigationItemSelectedListener { item ->
                drawer.closeDrawer(GravityCompat.START)
                val target = item.intent?.getStringExtra("screen") ?: return@setNavigationItemSelectedListener false
                loadScreen(target)
                true
            }
        }
        drawer.addView(navView)
        setContentView(drawer)
    }

    private fun buildDrawerHeader(): View {
        val dp = resources.displayMetrics.density
        fun Int.dp() = (this * dp).toInt()
        val u = FirebaseAuth.getInstance().currentUser
        return LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundColor(Color.parseColor("#161B26"))
            setPadding(16.dp(), 40.dp(), 16.dp(), 18.dp())
            addView(ImageView(this@MainActivity).apply {
                setImageResource(R.mipmap.ic_launcher)
                layoutParams = LinearLayout.LayoutParams(52.dp(), 52.dp()).apply { marginEnd = 12.dp() }
            })
            addView(LinearLayout(this@MainActivity).apply {
                orientation = LinearLayout.VERTICAL
                addView(TextView(this@MainActivity).apply {
                    text = "TOTOS GROUP"
                    setTextColor(Color.WHITE)
                    textSize = 16f
                    setTypeface(Typeface.DEFAULT_BOLD)
                })
                addView(TextView(this@MainActivity).apply {
                    text = u?.email ?: "منصة الإدارة الموحّدة"
                    setTextColor(Color.parseColor("#94A3B8"))
                    textSize = 12f
                })
            })
        }
    }

    private fun populateDrawerMenu(menu: Menu) {
        fun addGroup(title: String, items: List<Pair<String, String>>) {
            val sub = menu.addSubMenu(title)
            items.forEachIndexed { idx, (screen, label) ->
                sub.add(Menu.NONE, idx + 1, idx, label).setIntent(Intent().putExtra("screen", screen))
            }
        }
        addGroup("الشركة الأم", listOf(
            "home" to "الرئيسية والملخص",
            "hr" to "الموارد البشرية (HR)",
            "admin" to "الإدارة والتدقيق"
        ))
        addGroup("متجر أمازون", listOf(
            "ops" to "طلبات أمازون والتشغيل",
            "shopping" to "قائمة فريق المشتريات",
            "custody" to "العهدة والريسيتات",
            "receiving" to "الاستلام الصباحي",
            "warehouse" to "المخزن والباركود",
            "pickup" to "PickUp اليومي",
            "mgmt2027" to "نظام الإدارة 2027"
        ))
        addGroup("توتوس سكوتر", listOf(
            "scooter_fleet" to "الأسطول وحالة الزيت",
            "scooter_fuel" to "سجل البنزين",
            "scooter_maintenance" to "الصيانة وتغيير الزيت",
            "scooter_parts" to "كتالوج قطع الغيار"
        ))
        addGroup("توتوس للعقارات", listOf(
            "property_units" to "الوحدات العقارية",
            "property_contracts" to "العقود والمستأجرون",
            "property_rents" to "تحصيل الإيجارات"
        ))
        addGroup("توتوس للضيافة", listOf(
            "lodge_units" to "الوحدات والجاهزية",
            "lodge_bookings" to "الحجوزات والإقامة",
            "lodge_expenses" to "مصروفات التشغيل"
        ))
    }

    private fun loadBootstrapAndScreen(screen: String) {
        lifecycleScope.launch {
            try {
                bootstrapData = ApiClient.get("/api/bootstrap")
                updateStatusBar()
            } catch (err: Exception) {
                Toast.makeText(this@MainActivity, err.message ?: "تعذر الاتصال", Toast.LENGTH_LONG).show()
            }
            loadScreen(screen)
        }
    }

    private fun updateStatusBar() {
        val b = bootstrapData ?: return
        val user = b.optJSONObject("user")
        val kpis = b.optJSONObject("kpis")
        val team = user?.optString("team").orEmpty().ifBlank { "USER" }
        val today = b.optString("today")
        val pending = kpis?.optInt("pendingOrders", 0) ?: 0
        val alerts = kpis?.optInt("scooterAlerts", 0) ?: 0
        statusBarText.text = "● متصل  |  $team  |  طلبات معلقة: $pending  |  تنبيهات: $alerts  |  $today"
    }

    private fun loadScreen(screen: String) {
        currentScreen = screen
        searchQuery = ""
        searchInput.setText("")
        chipScroll.visibility = View.GONE
        searchInput.visibility = if (screen == "home" || screen == "pickup") View.GONE else View.VISIBLE
        swipeRefresh.isRefreshing = true

        lifecycleScope.launch {
            try {
                when (screen) {
                    "home" -> renderHome()
                    "ops" -> renderAmazonOrders()
                    "shopping" -> renderShopping()
                    "receiving" -> renderReceiving()
                    "custody" -> renderCustody()
                    "warehouse" -> renderWarehouse()
                    "pickup" -> renderPickup()
                    "mgmt2027" -> renderMgmt2027()
                    "scooter_fleet" -> renderScooter("/api/scooter/overview", "fleet", "أسطول السكوتر")
                    "scooter_fuel" -> renderScooter("/api/scooter/overview", "fuel", "سجل البنزين")
                    "scooter_maintenance" -> renderScooter("/api/scooter/overview", "maintenance", "الصيانة والزيت")
                    "scooter_parts" -> renderScooter("/api/scooter/overview", "parts", "قطع الغيار")
                    "property_units" -> renderProperty("units", "الوحدات العقارية")
                    "property_contracts" -> renderProperty("contracts", "العقود والمستأجرون")
                    "property_rents" -> renderProperty("rents", "تحصيل الإيجارات")
                    "lodge_units" -> renderLodge("units", "وحدات الضيافة")
                    "lodge_bookings" -> renderLodge("bookings", "حجوزات الضيافة")
                    "lodge_expenses" -> renderLodge("expenses", "مصروفات الضيافة")
                    "hr" -> renderHr()
                    "admin" -> renderAdmin()
                    else -> renderHome()
                }
            } catch (err: Exception) {
                recycler.adapter = cardAdapter
                cardAdapter.submit(listOf(CardRow(title = "تنبيه", subtitle = err.message ?: "حدث خطأ غير متوقع", badge = "خطأ", badgeColor = Color.parseColor("#DC2626"))))
            } finally {
                swipeRefresh.isRefreshing = false
            }
        }
    }

    private suspend fun renderHome() {
        toolbar.title = "الرئيسية والملخص"
        toolbar.subtitle = "Totos Group (الشركة الأم)"
        val b = ApiClient.get("/api/bootstrap")
        bootstrapData = b
        updateStatusBar()
        val k = b.optJSONObject("kpis") ?: JSONObject()
        val rows = listOf(
            CardRow(title = "طلبات أمازون قيد المراجعة", subtitle = "تحتاج قرار تشغيل (بالمخزن / شراء)", badge = "${k.optInt("pendingOrders")}", badgeColor = Color.parseColor("#F97316"), primaryBtnText = "فتح الطلبات", primaryAction = { loadScreen("ops") }),
            CardRow(title = "أصناف مطلوبة للشراء", subtitle = "قائمة فريق المشتريات", badge = "${k.optInt("purchaseNeeded")}", badgeColor = Color.parseColor("#D97706"), primaryBtnText = "فتح المشتريات", primaryAction = { loadScreen("shopping") }),
            CardRow(title = "رصيد العهدة المفتوحة", subtitle = "العهدة النقدية الحالية لفريق المشتريات", badge = "${k.optInt("custodyBalance")} ج.م", badgeColor = Color.parseColor("#16A34A"), primaryBtnText = "عرض العهدة", primaryAction = { loadScreen("custody") }),
            CardRow(title = "مطالبات Safe-T المفتوحة", subtitle = "نظام الإدارة 2027", badge = "${k.optInt("openSafeT")}", badgeColor = Color.parseColor("#0284C7"), primaryBtnText = "الإدارة 2027", primaryAction = { loadScreen("mgmt2027") }),
            CardRow(title = "أسطول السكوتر النشط", subtitle = "تنبيهات الزيت والتراخيص: ${k.optInt("scooterAlerts")}", badge = "${k.optInt("scooterActive")}", badgeColor = Color.parseColor("#F97316"), primaryBtnText = "فتح السكوتر", primaryAction = { loadScreen("scooter_fleet") }),
            CardRow(title = "العقارات المؤجرة / الإجمالي", subtitle = "توتوس للعقارات", badge = "${k.optInt("propertyOccupied")} / ${k.optInt("propertyTotal")}", badgeColor = Color.parseColor("#16A34A"), primaryBtnText = "الوحدات", primaryAction = { loadScreen("property_units") }),
            CardRow(title = "وحدات الضيافة الجاهزة", subtitle = "حجوزات نشطة: ${k.optInt("lodgeActiveBookings")}", badge = "${k.optInt("lodgeReady")}", badgeColor = Color.parseColor("#0284C7"), primaryBtnText = "الضيافة", primaryAction = { loadScreen("lodge_units") }),
        )
        recycler.adapter = cardAdapter
        cachedCards = rows
        cardAdapter.submit(rows)
    }

    private suspend fun renderAmazonOrders() {
        toolbar.title = "طلبات أمازون والتشغيل"
        toolbar.subtitle = "Totos Amazon Store"
        val res = ApiClient.get("/api/amazon/orders")
        cachedOrders = jsonArrayToList(res.optJSONArray("orders"))
        recycler.adapter = orderAdapter
        buildOrderFilterChips()
        chipScroll.visibility = View.VISIBLE
        applyCurrentFilter()
    }

    private fun buildOrderFilterChips() {
        chipGroup.removeAllViews()
        val counts = mutableMapOf<String, Int>("الكل" to cachedOrders.size)
        cachedOrders.forEach { o ->
            val st = o.optString("status")
            counts[st] = (counts[st] ?: 0) + 1
        }
        opsFilters.forEach { f ->
            val chip = Chip(this).apply {
                text = "$f (${counts[f] ?: 0})"
                isCheckable = true
                isChecked = opsFilter == f
                setTextColor(Color.WHITE)
                setChipBackgroundColorResource(if (isChecked) R.color.totos_orange else R.color.totos_surface)
                setOnClickListener {
                    opsFilter = f
                    buildOrderFilterChips()
                    applyCurrentFilter()
                }
            }
            chipGroup.addView(chip)
        }
    }

    private fun applyCurrentFilter() {
        val q = searchQuery.lowercase()
        if (currentScreen == "ops") {
            val filtered = cachedOrders.filter { o ->
                val matchStatus = opsFilter == "الكل" || o.optString("status") == opsFilter
                val matchQ = q.isBlank() ||
                    o.optString("orderId").lowercase().contains(q) ||
                    o.optString("asin").lowercase().contains(q) ||
                    o.optString("productName").lowercase().contains(q) ||
                    o.optString("nameAr").lowercase().contains(q) ||
                    o.optString("nameEn").lowercase().contains(q)
                matchStatus && matchQ
            }
            if (filtered.isEmpty()) {
                recycler.adapter = cardAdapter
                cardAdapter.submit(listOf(CardRow(
                    title = if (opsFilter == "قيد المراجعة") "لا توجد طلبات قيد المراجعة حالياً ✅" else "لا توجد طلبات مطابقة",
                    subtitle = "يمكنك اختيار تبويب حالة آخر من الأعلى."
                )))
            } else {
                recycler.adapter = orderAdapter
                orderAdapter.submit(filtered)
            }
        } else {
            val filtered = if (q.isBlank()) cachedCards else cachedCards.filter {
                it.title.lowercase().contains(q) ||
                    it.subtitle.lowercase().contains(q) ||
                    it.metaLines.any { m -> m.lowercase().contains(q) }
            }
            recycler.adapter = cardAdapter
            cardAdapter.submit(filtered.ifEmpty { listOf(CardRow(title = "لا توجد نتائج مطابقة للبحث.")) })
        }
    }

    private fun submitOrderDecision(docId: String, nextStatus: String) {
        lifecycleScope.launch {
            try {
                ApiClient.patch("/api/amazon/orders/$docId/decision", JSONObject().put("status", nextStatus))
                Toast.makeText(this@MainActivity, "تم تحويل الحالة إلى $nextStatus ✅", Toast.LENGTH_SHORT).show()
                loadScreen("ops")
            } catch (err: Exception) {
                Toast.makeText(this@MainActivity, err.message ?: "تعذر التحديث", Toast.LENGTH_LONG).show()
            }
        }
    }

    private fun openEditOrderDialog(order: JSONObject) {
        val dp = resources.displayMetrics.density
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding((18 * dp).toInt(), (12 * dp).toInt(), (18 * dp).toInt(), (8 * dp).toInt())
        }
        val inAr = EditText(this).apply { hint = "اسم المنتج (بالعربية)"; setText(order.optString("nameAr")) }
        val inEn = EditText(this).apply { hint = "Product Name (English)"; setText(order.optString("nameEn")) }
        val inNotes = EditText(this).apply { hint = "ملاحظات التشغيل"; setText(order.optString("opsNotes")) }
        box.addView(inAr); box.addView(inEn); box.addView(inNotes)
        MaterialAlertDialogBuilder(this)
            .setTitle("تعديل الطلب ${order.optString("orderId")}")
            .setView(box)
            .setNegativeButton("إلغاء", null)
            .setPositiveButton("حفظ") { _, _ ->
                lifecycleScope.launch {
                    try {
                        val body = JSONObject()
                            .put("nameAr", inAr.text.toString().trim())
                            .put("nameEn", inEn.text.toString().trim())
                            .put("opsNotes", inNotes.text.toString().trim())
                        ApiClient.patch("/api/amazon/orders/${order.optString("id")}/decision", body)
                        Toast.makeText(this@MainActivity, "تم حفظ التعديلات ✅", Toast.LENGTH_SHORT).show()
                        loadScreen("ops")
                    } catch (err: Exception) {
                        Toast.makeText(this@MainActivity, err.message ?: "فشل الحفظ", Toast.LENGTH_LONG).show()
                    }
                }
            }
            .show()
    }

    private suspend fun renderShopping() {
        toolbar.title = "قائمة فريق المشتريات"
        toolbar.subtitle = "Totos Amazon Store"
        val res = ApiClient.get("/api/amazon/orders")
        val list = jsonArrayToList(res.optJSONArray("shoppingList"))
        val rows = list.map { it ->
            val asin = it.optString("asin")
            val qty = it.optInt("totalQty", 1)
            CardRow(
                title = it.optString("nameAr").ifBlank { it.optString("productName") },
                subtitle = it.optString("nameEn"),
                badge = "×$qty",
                imageUrl = ApiClient.resolveImageUrl(it.optString("imageUrl"), asin),
                metaLines = listOf("ASIN: $asin  •  المتجر: ${it.optString("preferredStore")}"),
                primaryBtnText = "✓ تم الشراء",
                primaryAction = {
                    lifecycleScope.launch {
                        try {
                            ApiClient.post("/api/amazon/shopping/purchase", JSONObject().put("asin", asin).put("qty", qty))
                            Toast.makeText(this@MainActivity, "تم تأكيد الشراء ✅", Toast.LENGTH_SHORT).show()
                            loadScreen("shopping")
                        } catch (e: Exception) {
                            Toast.makeText(this@MainActivity, e.message, Toast.LENGTH_LONG).show()
                        }
                    }
                }
            )
        }
        submitSimpleCards(rows, "قائمة فريق المشتريات فارغة حالياً ✅")
    }

    private suspend fun renderReceiving() {
        toolbar.title = "الاستلام الصباحي"
        toolbar.subtitle = "Totos Amazon Store"
        val res = ApiClient.get("/api/amazon/orders")
        val list = jsonArrayToList(res.optJSONArray("receivingList"))
        val rows = list.map { o ->
            val id = o.optString("id")
            CardRow(
                title = o.optString("nameAr").ifBlank { o.optString("productName") },
                subtitle = o.optString("orderId"),
                badge = "×${o.optInt("qty", 1)}",
                imageUrl = ApiClient.resolveImageUrl(o.optString("imageUrl"), o.optString("asin")),
                primaryBtnText = "✓ استلام سليم",
                primaryAction = { submitOrderDecision(id, "تم الاستلام بالمخزن") },
                secondaryBtnText = "↩ إرجاع للشراء",
                secondaryAction = { submitOrderDecision(id, "مطلوب شراء") }
            )
        }
        submitSimpleCards(rows, "لا توجد طلبات بانتظار الاستلام ✅")
    }

    private suspend fun renderCustody() {
        toolbar.title = "العهدة والريسيتات"
        toolbar.subtitle = "Totos Amazon Store"
        val res = ApiClient.get("/api/amazon/custody")
        val shifts = jsonArrayToList(res.optJSONArray("shifts"))
        val rows = shifts.map { s ->
            CardRow(
                title = "${s.optString("custodyCode")} — ${s.optString("officerName")}",
                subtitle = "طريقة التحويل: ${s.optString("paymentMethod")}",
                badge = s.optString("status"),
                badgeColor = if (s.optString("status") == "مفتوحة / جارية") Color.parseColor("#16A34A") else Color.parseColor("#64748B"),
                metaLines = listOf("المستلم: ${s.optDouble("cashReceived")} ج.م  •  المصروف: ${s.optDouble("totalSpent")} ج.م  •  المتبقي: ${s.optDouble("remainingBalance")} ج.م")
            )
        }
        submitSimpleCards(rows, "لا توجد عهد مسجّلة.")
    }

    private suspend fun renderWarehouse() {
        toolbar.title = "المخزن والباركود"
        toolbar.subtitle = "Totos Amazon Store"
        val res = ApiClient.get("/api/amazon/warehouse")
        val prods = jsonArrayToList(res.optJSONArray("products"))
        val rows = prods.map { p ->
            CardRow(
                title = p.optString("nameAr").ifBlank { p.optString("sku") },
                subtitle = p.optString("nameEn"),
                badge = "${p.optInt("stock")} (${p.optString("status")})",
                badgeColor = if (p.optString("status") == "متوفر") Color.parseColor("#16A34A") else Color.parseColor("#DC2626"),
                metaLines = listOf("SKU: ${p.optString("sku")}  •  الرف: ${p.optString("shelf")}  •  ASIN: ${p.optString("asin")}")
            )
        }
        submitSimpleCards(rows, "المخزن فارغ.")
    }

    private suspend fun renderPickup() {
        toolbar.title = "PickUp اليومي"
        toolbar.subtitle = "Totos Amazon Store"
        val res = ApiClient.get("/api/amazon/mgmt2027")
        val p = res.optJSONObject("todayPickup") ?: JSONObject()
        val isFri = res.optBoolean("isFriday", false)
        val rows = listOf(
            CardRow(
                title = if (isFri) "يوم الجمعة — إجازة رسمية (Day Off)" else "OTP اليوم: ${p.optString("otp").ifBlank { "—" }}",
                subtitle = "التاريخ: ${res.optString("today")}",
                badge = p.optString("status", "Pending"),
                metaLines = listOf(
                    "عدد الأوردرات الممسوحة: ${p.optJSONArray("ordersScanned")?.length() ?: 0}",
                    "المرتجعات: ${p.optInt("returnsCount", 0)}"
                )
            )
        )
        submitSimpleCards(rows, "")
    }

    private suspend fun renderMgmt2027() {
        toolbar.title = "نظام الإدارة 2027"
        toolbar.subtitle = "Safe-T & Tasks & Returns"
        val res = ApiClient.get("/api/amazon/mgmt2027")
        val tabs = res.optJSONObject("tabs") ?: JSONObject()
        val rows = mutableListOf<CardRow>()
        listOf("safet" to "Safe-T", "task_calendar" to "مهمة", "returns" to "مرتجع", "deduction" to "خصم").forEach { (key, tag) ->
            jsonArrayToList(tabs.optJSONArray(key)).take(20).forEach { r ->
                rows.add(CardRow(
                    title = r.optString("title").ifBlank { r.optString("orderId") },
                    subtitle = "$tag  •  ${r.optString("orderId")}",
                    badge = r.optString("status"),
                    metaLines = listOf("التاريخ: ${r.optString("date")}  •  ${r.optString("note")}")
                ))
            }
        }
        submitSimpleCards(rows, "لا توجد سجلات في الإدارة 2027.")
    }

    private suspend fun renderScooter(path: String, key: String, title: String) {
        toolbar.title = title
        toolbar.subtitle = "Totos Scooter"
        val res = ApiClient.get(path)
        val list = jsonArrayToList(res.optJSONArray(key))
        val rows = list.map { r ->
            CardRow(
                title = r.optString("code").ifBlank { r.optString("name").ifBlank { r.optString("scooterCode") } },
                subtitle = r.optString("model").ifBlank { r.optString("station").ifBlank { r.optString("category") } },
                badge = r.optString("status").ifBlank { r.optString("date") },
                metaLines = listOfNotNull(
                    r.optString("driverName").takeIf { it.isNotBlank() }?.let { "السائق: $it" },
                    r.optDouble("currentOdometer", -1.0).takeIf { it >= 0 }?.let { "العداد: ${it.toInt()} كم  •  الزيت: ${r.optString("oilStatus")}" },
                    r.optDouble("paidAmount", -1.0).takeIf { it > 0 }?.let { "المدفوع: $it ج.م  •  ${r.optDouble("liters")} لتر" },
                    r.optDouble("totalCost", -1.0).takeIf { it > 0 }?.let { "التكلفة: $it ج.م  •  ${r.optString("description")}" },
                    r.optDouble("unitPrice", -1.0).takeIf { it > 0 }?.let { "السعر: $it ج.م  •  الكمية: ${r.optInt("qty")}" }
                )
            )
        }
        submitSimpleCards(rows, "لا توجد بيانات مسجّلة.")
    }

    private suspend fun renderProperty(key: String, title: String) {
        toolbar.title = title
        toolbar.subtitle = "Totos Property"
        val res = ApiClient.get("/api/property/overview")
        val list = jsonArrayToList(res.optJSONArray(key))
        val rows = list.map { r ->
            CardRow(
                title = r.optString("name").ifBlank { r.optString("tenantName").ifBlank { r.optString("unitCode") } },
                subtitle = r.optString("unitCode"),
                badge = r.optString("status"),
                metaLines = listOfNotNull(
                    r.optString("address").takeIf { it.isNotBlank() },
                    r.optDouble("monthlyRent", -1.0).takeIf { it > 0 }?.let { "الإيجار الشهري: $it ج.م" },
                    r.optDouble("amountDue", -1.0).takeIf { it > 0 }?.let { "المستحق: $it  •  المدفوع: ${r.optDouble("amountPaid")}" }
                )
            )
        }
        submitSimpleCards(rows, "لا توجد سجلات عقارية بعد.")
    }

    private suspend fun renderLodge(key: String, title: String) {
        toolbar.title = title
        toolbar.subtitle = "Totos Lodge"
        val res = ApiClient.get("/api/lodge/overview")
        val list = jsonArrayToList(res.optJSONArray(key))
        val rows = list.map { r ->
            CardRow(
                title = r.optString("name").ifBlank { r.optString("guestName").ifBlank { r.optString("category") } },
                subtitle = r.optString("unitCode"),
                badge = r.optString("readinessStatus").ifBlank { r.optString("status").ifBlank { r.optString("date") } },
                metaLines = listOfNotNull(
                    r.optString("checkIn").takeIf { it.isNotBlank() }?.let { "${r.optString("checkIn")} → ${r.optString("checkOut")}" },
                    r.optDouble("totalAmount", -1.0).takeIf { it > 0 }?.let { "الإجمالي: $it ج.م  •  المتبقي: ${r.optDouble("remainingAmount")} ج.م" },
                    r.optDouble("amount", -1.0).takeIf { it > 0 }?.let { "المبلغ: $it ج.م  •  ${r.optString("description")}" }
                )
            )
        }
        submitSimpleCards(rows, "لا توجد سجلات ضيافة بعد.")
    }

    private suspend fun renderHr() {
        toolbar.title = "الموارد البشرية (HR)"
        toolbar.subtitle = "Totos Group"
        val res = ApiClient.get("/api/hr/overview")
        val emps = jsonArrayToList(res.optJSONArray("employees"))
        val rows = emps.map { e ->
            CardRow(
                title = "${e.optString("fullName")} (${e.optString("empCode")})",
                subtitle = e.optString("jobTitle"),
                badge = e.optString("status"),
                metaLines = listOf("القطاع: ${e.optString("division")}  •  الهاتف: ${e.optString("phone")}")
            )
        }
        submitSimpleCards(rows, "لا يوجد موظفون مسجّلون.")
    }

    private suspend fun renderAdmin() {
        toolbar.title = "الإدارة والصلاحيات"
        toolbar.subtitle = "Totos Group"
        val res = ApiClient.get("/api/admin/users")
        val users = jsonArrayToList(res.optJSONArray("users"))
        val rows = users.map { u ->
            CardRow(
                title = u.optString("name").ifBlank { u.optString("email") },
                subtitle = u.optString("email"),
                badge = "${u.optString("team")} • ${u.optString("status")}",
                badgeColor = if (u.optString("status") == "active") Color.parseColor("#16A34A") else Color.parseColor("#D97706")
            )
        }
        submitSimpleCards(rows, "لا يوجد مستخدمون.")
    }

    private fun submitSimpleCards(rows: List<CardRow>, emptyMsg: String) {
        recycler.adapter = cardAdapter
        cachedCards = rows
        cardAdapter.submit(if (rows.isEmpty() && emptyMsg.isNotBlank()) listOf(CardRow(title = emptyMsg)) else rows)
    }

    private fun jsonArrayToList(arr: JSONArray?): List<JSONObject> {
        if (arr == null) return emptyList()
        return List(arr.length()) { i -> arr.optJSONObject(i) ?: JSONObject() }
    }
}
