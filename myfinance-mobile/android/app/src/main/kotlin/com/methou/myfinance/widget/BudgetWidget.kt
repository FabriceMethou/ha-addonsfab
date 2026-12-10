package com.methou.myfinance.widget

import android.content.Context
import android.content.res.Configuration
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.LocalContext
import androidx.glance.LocalSize
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.SizeMode
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.provideContent
import androidx.glance.background
import androidx.glance.action.clickable
import androidx.glance.currentState
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.layout.size
import androidx.glance.layout.width
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import androidx.glance.unit.ColorProvider
// The theme-aware factory lives in androidx.glance.color and returns the type
// above; the same-named one in androidx.glance.unit takes a single colour and
// cannot follow the launcher's theme. Aliased so both can be used here.
import androidx.glance.color.ColorProvider as dayNightColor
import com.methou.myfinance.MainActivity
import com.methou.myfinance.R
import es.antonborri.home_widget.HomeWidgetGlanceState
import es.antonborri.home_widget.HomeWidgetGlanceStateDefinition
import es.antonborri.home_widget.actionStartActivity

/**
 * The widget's colours, for its two looks (1.4.0): frosted (default) and
 * plain. Severity keeps its meaning in both — green under, amber from 80 %,
 * red from 100 % — only the shades change so they stay readable.
 *
 * Each is held as a day/night pair rather than only as a [ColorProvider],
 * because the ring is a Canvas bitmap and Canvas wants a resolved ARGB int. A
 * ColorProvider cannot be unwrapped outside composition, so the pair is the
 * single source and both forms are derived from it.
 *
 * [glass] is set from the stored choice before each draw (see provideGlance).
 * One choice per phone, so a plain field is enough.
 */
private object WidgetColors {
    var glass: Boolean = true

    // Plain (2.0.0): the app's paper by day and walnut by night, ink text,
    // leaf green, amber and red as in the app.
    private val backgroundPair = Color(0xFFFBF8F2) to Color(0xFF1D1915)
    private val onBackgroundPair = Color(0xFF2B2723) to Color(0xFFF1EBE2)
    private val mutedPair = Color(0xFF6A645A) to Color(0xFFABA296)
    private val trackPair = Color(0xFFE8E2D8) to Color(0xFF2E2924)
    private val healthyPair = Color(0xFF22774A) to Color(0xFF7AD3A3)
    private val closePair = Color(0xFF8A5A10) to Color(0xFFE6B65E)
    private val overPair = Color(0xFFB4483C) to Color(0xFFEF8F84)

    // Glass: white text over the wallpaper, day and night alike, and lighter
    // severity shades that read on a see-through card.
    private val glassText = Color(0xFFFFFFFF).let { it to it }
    private val glassMuted = Color(0xD1FFFFFF).let { it to it }
    private val glassTrack = Color(0x38FFFFFF).let { it to it }
    private val glassHealthy = Color(0xFFA6F0C6).let { it to it }
    private val glassClose = Color(0xFFFFD98A).let { it to it }
    private val glassOver = Color(0xFFFFB3AA).let { it to it }

    val background get() = backgroundPair.provider()
    val onBackground get() = (if (glass) glassText else onBackgroundPair).provider()
    val muted get() = (if (glass) glassMuted else mutedPair).provider()
    val track get() = (if (glass) glassTrack else trackPair).provider()

    fun forLevel(level: String): ColorProvider = levelPair(level).provider()

    fun levelArgb(level: String, night: Boolean): Int = levelPair(level).argb(night)

    fun trackArgb(night: Boolean): Int = (if (glass) glassTrack else trackPair).argb(night)

    fun onBackgroundArgb(night: Boolean): Int = (if (glass) glassText else onBackgroundPair).argb(night)

    private fun levelPair(level: String): Pair<Color, Color> = when (level) {
        "over" -> if (glass) glassOver else overPair
        "close" -> if (glass) glassClose else closePair
        else -> if (glass) glassHealthy else healthyPair
    }

    private fun Pair<Color, Color>.provider() = dayNightColor(day = first, night = second)

    private fun Pair<Color, Color>.argb(night: Boolean) =
        (if (night) second else first).toArgb()
}

/** The widget's look, stored by the app (lib/bridge/widget_style.dart). */
private const val STYLE_KEY = "widget_style"

/**
 * Whether the launcher is currently drawing in dark mode.
 *
 * Read from the configuration rather than through Glance's own helper, which
 * is not exposed to callers outside the library.
 */
@Composable
private fun isNightMode(): Boolean {
    val config = LocalContext.current.resources.configuration
    return (config.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
        Configuration.UI_MODE_NIGHT_YES
}

/** Breakpoints the launcher picks between as the widget is resized. */
private val SMALL = DpSize(120.dp, 120.dp)
private val WIDE = DpSize(250.dp, 120.dp)
private val TALL = DpSize(250.dp, 250.dp)

/**
 * How many children a Glance container can hold.
 *
 * Glance draws into RemoteViews, whose containers are prebuilt layouts with a
 * fixed number of slots. Past the tenth child it drops the rest and only logs
 * it — the widget still draws, missing content, which on a budget screen reads
 * as "you have no other categories" rather than as a fault. Every container
 * built from a list has to count its children against this.
 */
private const val MAX_CONTAINER_CHILDREN = 10

class BudgetWidget : GlanceAppWidget() {

    override val stateDefinition = HomeWidgetGlanceStateDefinition()

    override val sizeMode = SizeMode.Responsive(setOf(SMALL, WIDE, TALL))

    override suspend fun provideGlance(context: Context, id: GlanceId) {
        provideContent {
            val prefs = currentState<HomeWidgetGlanceState>().preferences
            val payload = BudgetPayload.parse(prefs.getString(BudgetPayload.STORAGE_KEY, null))
            // Frosted unless Plain was chosen in the app's settings (stored as "solid").
            WidgetColors.glass = prefs.getString(STYLE_KEY, "glass") != "solid"
            WidgetBody(payload)
        }
    }
}

@Composable
private fun WidgetBody(payload: BudgetPayload?) {
    val context = LocalContext.current
    val size = LocalSize.current

    val surface = if (WidgetColors.glass) {
        // Day and night variants in res/drawable(-night)/widget_glass.xml.
        GlanceModifier.background(ImageProvider(R.drawable.widget_glass))
    } else {
        GlanceModifier.background(WidgetColors.background)
    }
    Column(
        modifier = GlanceModifier
            .fillMaxSize()
            .then(surface)
            .cornerRadius(28.dp)
            .padding(14.dp)
            .clickable(actionStartActivity<MainActivity>(context)),
    ) {
        when {
            // Either nothing has synced yet, or the snapshot was written by a
            // newer version of the app than this widget understands.
            payload == null -> Placeholder("Open MyFinance to set up the widget.")
            !payload.hasData -> Placeholder("No budgets for ${payload.monthLabel}.")
            size.height >= TALL.height -> TallLayout(payload)
            size.width >= WIDE.width -> WideLayout(payload)
            else -> SmallLayout(payload)
        }
    }
}

@Composable
private fun Placeholder(message: String) {
    Box(
        modifier = GlanceModifier.fillMaxSize(),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            message,
            style = TextStyle(color = WidgetColors.muted, fontSize = 13.sp),
        )
    }
}

/** 2x2: the one number worth having at a glance. */
@Composable
private fun SmallLayout(payload: BudgetPayload) {
    Header(payload, compact = true)
    Spacer(GlanceModifier.height(6.dp))
    Text(
        payload.remainingLabel,
        style = TextStyle(
            color = WidgetColors.onBackground,
            fontSize = 20.sp,
            fontWeight = FontWeight.Bold,
        ),
        maxLines = 1,
    )
    Text(
        payload.daysLeftLabel,
        style = TextStyle(color = WidgetColors.muted, fontSize = 11.sp),
        maxLines = 1,
    )
    Spacer(GlanceModifier.height(8.dp))
    PacedBar(
        fraction = payload.spentFraction,
        pace = payload.paceFraction,
        color = WidgetColors.forLevel(levelForOverall(payload)),
        availableWidth = LocalSize.current.width.value - 24f,
    )
}

/** 4x2: the ring and the verdict, no category list. */
@Composable
private fun WideLayout(payload: BudgetPayload) {
    Header(payload, compact = false)
    Spacer(GlanceModifier.height(8.dp))
    Row(verticalAlignment = Alignment.CenterVertically) {
        Ring(payload, sizeDp = 68)
        Spacer(GlanceModifier.width(12.dp))
        Column {
            Text(
                payload.amountLabel,
                style = TextStyle(
                    color = WidgetColors.onBackground,
                    fontSize = 18.sp,
                    fontWeight = FontWeight.Bold,
                ),
                maxLines = 1,
            )
            Text(
                payload.ofLabel,
                style = TextStyle(color = WidgetColors.muted, fontSize = 12.sp),
                maxLines = 1,
            )
            Spacer(GlanceModifier.height(4.dp))
            Text(
                payload.verdictLabel,
                style = TextStyle(
                    color = WidgetColors.forLevel(levelForOverall(payload)),
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Medium,
                ),
                maxLines = 2,
            )
        }
    }
}

/** 4x4: the full picture, worst categories first. */
@Composable
private fun TallLayout(payload: BudgetPayload) {
    WideLayout(payload)
    Spacer(GlanceModifier.height(10.dp))
    val barWidth = LocalSize.current.width.value - 24f

    // Each category gets a container of its own. Emitted straight into the
    // enclosing column, its four parts would be counted individually against
    // MAX_CONTAINER_CHILDREN: with the header and the ring row already taking
    // four slots, the fifth category's rows fell off the end and the launcher
    // drew a month that looked like it had two categories.
    Column(modifier = GlanceModifier.fillMaxWidth()) {
        for (category in payload.categories.take(MAX_CONTAINER_CHILDREN)) {
            Column(modifier = GlanceModifier.fillMaxWidth()) {
                Row(
                    modifier = GlanceModifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        category.name,
                        style = TextStyle(color = WidgetColors.onBackground, fontSize = 12.sp),
                        maxLines = 1,
                        modifier = GlanceModifier.defaultWeight(),
                    )
                    Text(
                        category.pctLabel,
                        style = TextStyle(
                            color = WidgetColors.forLevel(category.level),
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold,
                        ),
                        maxLines = 1,
                    )
                }
                Spacer(GlanceModifier.height(3.dp))
                PacedBar(
                    fraction = category.fraction,
                    pace = payload.paceFraction,
                    color = WidgetColors.forLevel(category.level),
                    availableWidth = barWidth,
                )
                Spacer(GlanceModifier.height(7.dp))
            }
        }
    }
}

@Composable
private fun Header(payload: BudgetPayload, compact: Boolean) {
    // Computed here rather than read from the payload: an age written at sync
    // time would say "just now" for ever. See RelativeAge.
    val age = RelativeAge.format(payload.syncedAtIso)

    Row(
        modifier = GlanceModifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            if (compact) payload.spentPctLabel else payload.monthLabel.uppercase(),
            style = TextStyle(
                color = WidgetColors.muted,
                fontSize = 10.sp,
                fontWeight = FontWeight.Medium,
            ),
            maxLines = 1,
            modifier = GlanceModifier.defaultWeight(),
        )

        when {
            // A lapsed session is the one case worth asking for an action: no
            // amount of retrying will fix it, and refreshing cannot help.
            payload.isSignedOut -> Text(
                "Tap to sign in",
                style = TextStyle(
                    color = WidgetColors.forLevel("close"),
                    fontSize = 10.sp,
                ),
                maxLines = 1,
            )

            else -> {
                // Age first, then the button. Shown whether or not the last
                // fetch got through: figures that are three hours old are three
                // hours old either way, and only saying so when something broke
                // would make silence mean "current" — which it does not.
                if (age != null) {
                    Text(
                        age,
                        style = TextStyle(
                            color = if (payload.isStale) {
                                WidgetColors.forLevel("close")
                            } else {
                                WidgetColors.muted
                            },
                            fontSize = 10.sp,
                        ),
                        maxLines = 1,
                    )
                    Spacer(GlanceModifier.width(6.dp))
                }
                Text(
                    "↻",
                    style = TextStyle(color = WidgetColors.muted, fontSize = 13.sp),
                    maxLines = 1,
                    modifier = GlanceModifier.clickable(actionRunCallback<RefreshAction>()),
                )
            }
        }
    }
}

@Composable
private fun Ring(payload: BudgetPayload, sizeDp: Int) {
    val density = LocalContext.current.resources.displayMetrics.density
    val px = (sizeDp * density).toInt()
    val isNight = isNightMode()

    Box(contentAlignment = Alignment.Center, modifier = GlanceModifier.size(sizeDp.dp)) {
        Image(
            provider = ImageProvider(
                RingBitmap.draw(
                    sizePx = px,
                    spent = payload.spentFraction,
                    pace = payload.paceFraction,
                    arcColor = WidgetColors.levelArgb(levelForOverall(payload), isNight),
                    trackColor = WidgetColors.trackArgb(isNight),
                    tickColor = WidgetColors.onBackgroundArgb(isNight),
                )
            ),
            contentDescription = "${payload.spentPctLabel} of budget spent",
            modifier = GlanceModifier.size(sizeDp.dp),
        )
        Text(
            payload.spentPctLabel,
            style = TextStyle(
                color = WidgetColors.onBackground,
                fontSize = 15.sp,
                fontWeight = FontWeight.Bold,
            ),
            maxLines = 1,
        )
    }
}

/**
 * A progress bar with a tick showing how far through the month we are.
 *
 * Built by hand rather than with Glance's LinearProgressIndicator, which has no
 * way to mark a second position — and the second mark is the whole point.
 */
@Composable
private fun PacedBar(
    fraction: Float,
    pace: Float,
    color: ColorProvider,
    availableWidth: Float,
) {
    val width = availableWidth.coerceAtLeast(1f)
    val fillWidth = (width * fraction.coerceIn(0f, 1f)).dp
    val tickOffset = (width * pace.coerceIn(0f, 1f)).coerceAtMost(width - 2f).dp

    Box(modifier = GlanceModifier.fillMaxWidth().height(10.dp)) {
        // Track
        Box(
            modifier = GlanceModifier
                .fillMaxWidth()
                .height(6.dp)
                .padding(top = 2.dp)
                .background(WidgetColors.track)
                .cornerRadius(3.dp),
        ) {}
        // Spent
        Box(
            modifier = GlanceModifier
                .width(fillWidth)
                .height(6.dp)
                .padding(top = 2.dp)
                .background(color)
                .cornerRadius(3.dp),
        ) {}
        // Pace marker
        Box(modifier = GlanceModifier.padding(start = tickOffset)) {
            Box(
                modifier = GlanceModifier
                    .width(2.dp)
                    .height(10.dp)
                    .background(WidgetColors.onBackground),
            ) {}
        }
    }
}

/** Severity of the month as a whole, on the same thresholds as a category. */
private fun levelForOverall(payload: BudgetPayload): String = when {
    payload.spentFraction >= 1.0f -> "over"
    payload.spentFraction >= 0.8f -> "close"
    // Spending ahead of the month is worth flagging even while under the limit:
    // that is the situation the pace tick exists to reveal.
    payload.verdict == "ahead" -> "close"
    else -> "healthy"
}
