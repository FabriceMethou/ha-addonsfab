import 'package:fl_chart/fl_chart.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';

import '../../core/cache/cached.dart';
import '../../core/format/money.dart';
import '../../core/net/api_exception.dart';
import '../../core/providers.dart';
import '../../domain/budget_pace.dart';
import '../../domain/models/budget.dart';
import '../../domain/models/home.dart';
import '../../domain/models/reports.dart';
import '../../ui/pace_widgets.dart';
import '../../ui/surfaces.dart';
import '../../ui/theme.dart';
import '../../ui/views.dart';
import '../dashboard/dashboard_screen.dart';
import '../review/review_screen.dart';
import '../settings/settings_screen.dart';

/// Everything Home shows, fetched together (one loading state, as on the
/// dashboard). Bills and the yearly return are null on a server older than
/// 2.34 / 2.35: their cards are then left out, not shown empty.
typedef HomeData = ({
  BudgetVsActual budgets,
  MonthlySummary month,
  NetWorth netWorth,
  NetWorthTrend trend,
  UpcomingBills? bills,
  YearlyReturn? yearly,
});

final homeProvider = FutureProvider<Cached<HomeData>>((ref) async {
  final api = ref.watch(financeApiProvider);
  if (api == null) {
    throw const ApiException(ApiFailure.unknown, 'No server configured.');
  }
  final now = DateTime.now();

  return withCache<HomeData>(
    store: ref.watch(snapshotStoreProvider),
    key: 'home',
    fetch: () async {
      final results = await Future.wait<Object?>([
        api.budgetVsActual(now.year, now.month),
        api.monthlySummary(now.year, now.month),
        api.netWorth(),
        api.netWorthTrend(months: 12),
        api.upcomingBills(),
        api.yearlyReturn(),
      ]);
      return (
        budgets: results[0] as BudgetVsActual,
        month: results[1] as MonthlySummary,
        netWorth: results[2] as NetWorth,
        trend: results[3] as NetWorthTrend,
        bills: results[4] as UpcomingBills?,
        yearly: results[5] as YearlyReturn?,
      );
    },
    encode: (d) => {
      'budgets': d.budgets.toJson(),
      'month': d.month.toJson(),
      'netWorth': d.netWorth.toJson(),
      'trend': d.trend.toJson(),
      'bills': d.bills?.toJson(),
      'yearly': d.yearly?.toJson(),
    },
    decode: (j) => (
      budgets: BudgetVsActual.fromJson(j['budgets'] as Map<String, dynamic>),
      month: MonthlySummary.fromJson(j['month'] as Map<String, dynamic>),
      netWorth: NetWorth.fromJson(j['netWorth'] as Map<String, dynamic>),
      trend: NetWorthTrend.fromJson(j['trend'] as Map<String, dynamic>),
      bills: j['bills'] == null ? null : UpcomingBills.fromJson(j['bills'] as Map<String, dynamic>),
      yearly: j['yearly'] == null ? null : YearlyReturn.fromJson(j['yearly'] as Map<String, dynamic>),
    ),
  );
});

/// Home (2.0.0): one big answer — what is left to spend this month and what
/// that makes a day — then the month as a bar with today's notch, what is going
/// well, what needs a look, the next bills, the month, and where you stand.
/// Every figure comes from the server.
class HomeScreen extends ConsumerWidget {
  const HomeScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final theme = Theme.of(context);
    final data = ref.watch(homeProvider);
    final now = DateTime.now();

    return Scaffold(
      appBar: AppBar(
        title: Text(
          DateFormat.MMMMEEEEd().format(now),
          style: theme.textTheme.bodyLarge?.copyWith(color: theme.colorScheme.onSurfaceVariant),
        ),
        actions: const [OpenOnWebsiteButton(path: '/'), SettingsButton()],
      ),
      body: RefreshIndicator(
        onRefresh: () {
          ref.invalidate(waitingPaymentsProvider);
          return ref.refresh(homeProvider.future);
        },
        child: data.when(
          loading: () => const Center(child: CircularProgressIndicator()),
          error: (e, _) => FailureView(error: e, onRetry: () => ref.invalidate(homeProvider)),
          data: (cached) => _Home(
            data: cached.value,
            cached: cached,
            now: now,
            onRetry: () => ref.invalidate(homeProvider),
          ),
        ),
      ),
    );
  }
}

class _Home extends StatelessWidget {
  const _Home({required this.data, required this.cached, required this.now, required this.onRetry});

  final HomeData data;
  final Cached<HomeData> cached;
  final DateTime now;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    final bottom = MediaQuery.paddingOf(context).bottom;
    final budgets = data.budgets;
    final overview = budgets.overview(now);
    final counted = budgets.countedCategories;
    final watch = [
      for (final c in budgets.critical(take: 4))
        if (c.level != BudgetLevel.healthy) c,
    ];
    final onTrack = [
      for (final c in counted)
        if (c.level == BudgetLevel.healthy) c,
    ];
    final bills = data.bills;

    return ListView(
      padding: EdgeInsets.fromLTRB(16, 4, 16, 32 + bottom),
      children: [
        if (cached.isStale) StaleBanner(fetchedAt: cached.fetchedAt, onRetry: onRetry),
        const ReviewEntryCard(),
        _Answer(overview: overview, budgets: budgets, now: now),
        if (overview.hasData) ...[
          const SizedBox(height: 20),
          _MonthBar(overview: overview, budgets: budgets),
          if (onTrack.isNotEmpty) ...[
            const SizedBox(height: 12),
            _GoingWell(rows: onTrack, month: data.month),
          ],
          if (watch.isNotEmpty) ...[
            const _Heading('Needs a look'),
            _NeedsALook(rows: watch, currency: budgets.displayCurrency),
          ],
        ],
        if (bills != null) ...[
          const _Heading('Next bills'),
          _Bills(bills: bills),
        ],
        const _Heading('This month'),
        _ThisMonth(month: data.month),
        const SizedBox(height: 12),
        _NetWorthCard(netWorth: data.netWorth, trend: data.trend, yearly: data.yearly),
      ],
    );
  }
}

class _Heading extends StatelessWidget {
  const _Heading(this.text);
  final String text;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.fromLTRB(4, 24, 4, 10),
        child: Text(text, style: Theme.of(context).textTheme.titleMedium),
      );
}

/// The one big answer.
class _Answer extends StatelessWidget {
  const _Answer({required this.overview, required this.budgets, required this.now});
  final BudgetOverview overview;
  final BudgetVsActual budgets;
  final DateTime now;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final muted = theme.colorScheme.onSurfaceVariant;
    final currency = budgets.displayCurrency;
    if (!overview.hasData) {
      return Padding(
        padding: const EdgeInsets.fromLTRB(4, 8, 4, 0),
        child: Text(
          'Set monthly budgets on the website to see here what is left to spend this month.',
          style: theme.textTheme.titleMedium?.copyWith(color: muted, fontWeight: FontWeight.w500),
        ),
      );
    }
    final remaining = overview.remaining;
    final over = remaining < 0;
    // Today still counts: on the last day the whole of what is left is for today.
    final days = daysLeftInMonth(now, budgets.year, budgets.month) + 1;
    final daily = days <= 1
        ? 'All of it for today, the last day of the month'
        : 'About ${formatWholeMoney(remaining / days, currency)} a day for the $days days left';
    return Padding(
      padding: const EdgeInsets.fromLTRB(4, 8, 4, 0),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          FittedBox(
            fit: BoxFit.scaleDown,
            alignment: Alignment.centerLeft,
            child: Text(
              formatMoney(over ? -remaining : remaining, currency),
              style: theme.textTheme.displayMedium?.copyWith(
                fontSize: 56,
                height: 1,
                color: over ? colorForLevel(BudgetLevel.over, theme.brightness) : null,
              ),
            ),
          ),
          const SizedBox(height: 8),
          Text(
            over ? "over this month's budgets" : 'left to spend this month',
            style: theme.textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w500),
          ),
          if (!over) ...[
            const SizedBox(height: 4),
            Text(daily, style: theme.textTheme.bodyLarge?.copyWith(color: muted)),
          ],
        ],
      ),
    );
  }
}

/// The month as one bar: green up to today's even pace, amber past it.
class _MonthBar extends StatelessWidget {
  const _MonthBar({required this.overview, required this.budgets});
  final BudgetOverview overview;
  final BudgetVsActual budgets;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final muted = theme.colorScheme.onSurfaceVariant;
    final currency = budgets.displayCurrency;
    final ahead = overview.aheadOfPace;
    final (verdict, tone) = switch (overview.verdict) {
      PaceVerdict.ahead => ('${formatWholeMoney(ahead, currency)} ahead of an even pace.', SemanticTone.caution),
      PaceVerdict.behind => ('${formatWholeMoney(-ahead, currency)} under an even pace.', SemanticTone.positive),
      PaceVerdict.onPace => ('Right on an even pace.', SemanticTone.positive),
    };
    return SoftCard(
      padding: const EdgeInsets.fromLTRB(18, 16, 18, 16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.baseline,
            textBaseline: TextBaseline.alphabetic,
            children: [
              Expanded(
                child: Text('${DateFormat.MMMM().format(DateTime(budgets.year, budgets.month))} budgets',
                    style: theme.textTheme.titleSmall),
              ),
              Text(
                '${formatWholeMoney(overview.actual, currency)} of ${formatWholeMoney(overview.budget, currency)}',
                style: theme.textTheme.bodyMedium?.copyWith(color: muted),
              ),
            ],
          ),
          const SizedBox(height: 12),
          BudgetStrip(
            fraction: overview.spent,
            pace: overview.pace,
            height: 28,
            daysInMonth: daysInMonth(budgets.year, budgets.month),
          ),
          const SizedBox(height: 6),
          Text.rich(
            TextSpan(children: [
              TextSpan(
                text: verdict,
                style: TextStyle(color: colorForTone(tone, theme.brightness), fontWeight: FontWeight.w700),
              ),
              const TextSpan(text: ' The notch is today'),
            ]),
            style: theme.textTheme.bodyMedium?.copyWith(color: muted),
          ),
          if (overview.droppedAsDuplicate > 0) ...[
            const SizedBox(height: 6),
            Text(
              '${overview.droppedAsDuplicate} budget${overview.droppedAsDuplicate == 1 ? '' : 's'} for everyone '
              'left out of the total, so nothing is counted twice',
              style: theme.textTheme.bodySmall?.copyWith(color: muted),
            ),
          ],
        ],
      ),
    );
  }
}

class _GoingWell extends StatelessWidget {
  const _GoingWell({required this.rows, required this.month});
  final List<BudgetCategory> rows;
  final MonthlySummary month;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final good = colorForTone(SemanticTone.positive, theme.brightness);
    final names = rows.map((r) => r.typeName).toSet().toList();
    final listed = names.length <= 3
        ? _and(names)
        : '${names.take(2).join(', ')} and ${names.length - 2} more';
    final aside = month.net > 0 ? ' · ${formatWholeMoney(month.net, month.currency)} put aside' : '';
    return SoftCard(
      padding: const EdgeInsets.fromLTRB(14, 12, 14, 12),
      child: Row(children: [
        CircleAvatar(
          radius: 16,
          backgroundColor: fillForTone(SemanticTone.positive, theme.brightness).withValues(alpha: 0.18),
          child: Icon(Icons.check, size: 18, color: good),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('Going well', style: theme.textTheme.titleSmall?.copyWith(color: good, fontWeight: FontWeight.w700)),
            Text('$listed on track$aside',
                style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.onSurfaceVariant)),
          ]),
        ),
      ]),
    );
  }

  static String _and(List<String> names) => names.length <= 1
      ? names.join()
      : '${names.take(names.length - 1).join(', ')} and ${names.last}';
}

class _NeedsALook extends StatelessWidget {
  const _NeedsALook({required this.rows, required this.currency});
  final List<BudgetCategory> rows;
  final String currency;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final muted = theme.colorScheme.onSurfaceVariant;
    Widget tile(BudgetCategory row) => SoftCard(
          padding: const EdgeInsets.all(14),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(
              row.ownerName == null ? row.typeName : '${row.typeName} (${row.ownerName})',
              style: theme.textTheme.bodyMedium?.copyWith(color: muted),
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
            ),
            const SizedBox(height: 4),
            FittedBox(
              fit: BoxFit.scaleDown,
              alignment: Alignment.centerLeft,
              child: Text(
                row.remaining < 0
                    ? '${formatWholeMoney(-row.remaining, currency)} over'
                    : '${formatWholeMoney(row.remaining, currency)} left',
                style: theme.textTheme.titleLarge?.copyWith(color: colorForLevel(row.level, theme.brightness)),
              ),
            ),
            const SizedBox(height: 2),
            Text('${formatPercent(row.percentage)} of ${formatWholeMoney(row.budget, currency)}',
                style: theme.textTheme.bodySmall?.copyWith(color: muted)),
          ]),
        );
    return Column(children: [
      for (var i = 0; i < rows.length; i += 2) ...[
        if (i > 0) const SizedBox(height: 10),
        IntrinsicHeight(
          child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Expanded(child: tile(rows[i])),
            const SizedBox(width: 10),
            Expanded(child: i + 1 < rows.length ? tile(rows[i + 1]) : const SizedBox()),
          ]),
        ),
      ],
    ]);
  }
}

class _Bills extends StatelessWidget {
  const _Bills({required this.bills});
  final UpcomingBills bills;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final muted = theme.colorScheme.onSurfaceVariant;
    final soon = bills.soon.take(6).toList();
    if (soon.isEmpty) {
      return Padding(
        padding: const EdgeInsets.symmetric(horizontal: 4),
        child: Text(
          'No regular bills found yet. A shop paid every month for about the same amount shows up here after three payments.',
          style: theme.textTheme.bodyMedium?.copyWith(color: muted),
        ),
      );
    }
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        clipBehavior: Clip.none,
        child: Row(children: [
          for (final bill in soon) ...[
            SizedBox(
              width: 140,
              child: SoftCard(
                padding: const EdgeInsets.fromLTRB(14, 12, 14, 12),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(
                    bill.late ? 'Usually paid by now' : _day(bill.dueDate),
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: bill.late ? colorForTone(SemanticTone.caution, theme.brightness) : muted,
                    ),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
                  const SizedBox(height: 2),
                  Text(bill.payee, style: theme.textTheme.titleSmall, maxLines: 1, overflow: TextOverflow.ellipsis),
                  const SizedBox(height: 6),
                  Text(formatMoney(bill.amount, bills.currency), style: theme.textTheme.bodyLarge),
                ]),
              ),
            ),
            const SizedBox(width: 10),
          ],
        ]),
      ),
      Padding(
        padding: const EdgeInsets.fromLTRB(4, 8, 4, 0),
        child: Text('Found from what you paid in past months', style: theme.textTheme.bodySmall?.copyWith(color: muted)),
      ),
    ]);
  }

  static String _day(String iso) {
    final d = DateTime.tryParse(iso);
    return d == null ? iso : DateFormat('EEE d').format(d);
  }
}

class _ThisMonth extends StatelessWidget {
  const _ThisMonth({required this.month});
  final MonthlySummary month;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    Widget tile(String label, double value, {SemanticTone? tone}) => Expanded(
          child: SoftCard(
            padding: const EdgeInsets.all(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(label, style: theme.textTheme.bodyMedium?.copyWith(color: theme.colorScheme.onSurfaceVariant)),
                const SizedBox(height: 4),
                FittedBox(
                  fit: BoxFit.scaleDown,
                  alignment: Alignment.centerLeft,
                  child: Text(
                    formatMoney(value, month.currency),
                    style: theme.textTheme.titleLarge?.copyWith(
                      color: tone == null ? null : colorForTone(tone, theme.brightness),
                    ),
                  ),
                ),
              ],
            ),
          ),
        );
    return Column(children: [
      Row(children: [
        tile('Money in', month.income, tone: SemanticTone.positive),
        const SizedBox(width: 10),
        tile('Spent', month.expenses),
      ]),
      const SizedBox(height: 10),
      Row(children: [
        tile(month.net >= 0 ? 'Put aside' : 'Overspent by', month.net.abs(),
            tone: month.net >= 0 ? SemanticTone.positive : SemanticTone.negative),
      ]),
    ]);
  }
}

class _NetWorthCard extends StatelessWidget {
  const _NetWorthCard({required this.netWorth, required this.trend, required this.yearly});
  final NetWorth netWorth;
  final NetWorthTrend trend;
  final YearlyReturn? yearly;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final muted = theme.colorScheme.onSurfaceVariant;
    final ink = theme.colorScheme.onSurface;
    final points = trend.trend;
    final growth = yearly?.yearlyPct;
    return SoftCard(
      onTap: () => Navigator.of(context).push(
        MaterialPageRoute<void>(builder: (_) => const DashboardScreen()),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('What you own, minus debts', style: theme.textTheme.bodyMedium?.copyWith(color: muted)),
          const SizedBox(height: 4),
          Text(formatMoney(netWorth.netWorth, netWorth.currency), style: theme.textTheme.headlineSmall),
          if (growth != null)
            Text(
              'Investments ${growth >= 0 ? 'growing' : 'losing'} ${growth.abs().toStringAsFixed(1)}% a year',
              style: theme.textTheme.bodySmall?.copyWith(
                color: colorForTone(growth >= 0 ? SemanticTone.positive : SemanticTone.negative, theme.brightness),
              ),
            ),
          if (points.length > 1) ...[
            const SizedBox(height: 12),
            SizedBox(
              height: 80,
              child: LineChart(
                LineChartData(
                  minY: trend.minimum,
                  gridData: const FlGridData(show: false),
                  titlesData: const FlTitlesData(show: false),
                  borderData: FlBorderData(show: false),
                  lineTouchData: const LineTouchData(enabled: false),
                  lineBarsData: [
                    LineChartBarData(
                      spots: [
                        for (var i = 0; i < points.length; i++) FlSpot(i.toDouble(), points[i].netWorth),
                      ],
                      isCurved: true,
                      preventCurveOverShooting: true,
                      color: ink,
                      barWidth: 2,
                      dotData: const FlDotData(show: false),
                      belowBarData: BarAreaData(show: true, color: ink.withValues(alpha: 0.06)),
                    ),
                  ],
                ),
              ),
            ),
          ],
          const SizedBox(height: 8),
          Row(children: [
            Text('Assets, debts and each of you',
                style: theme.textTheme.bodyMedium?.copyWith(fontWeight: FontWeight.w700)),
            const SizedBox(width: 4),
            Icon(Icons.arrow_forward, size: 16, color: ink),
          ]),
        ],
      ),
    );
  }
}
