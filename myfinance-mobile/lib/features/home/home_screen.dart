import 'package:fl_chart/fl_chart.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/cache/cached.dart';
import '../../core/format/money.dart';
import '../../core/net/api_exception.dart';
import '../../core/providers.dart';
import '../../domain/budget_pace.dart';
import '../../domain/models/budget.dart';
import '../../domain/models/home.dart';
import '../../domain/models/reports.dart';
import '../../ui/pace_widgets.dart';
import '../../ui/theme.dart';
import '../../ui/views.dart';
import '../dashboard/dashboard_screen.dart';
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

/// Home (1.3.0): the answer first — what is left in this month's budgets —
/// then what needs a look, the month, and where you stand. Mirrors the
/// website's new dashboard; every figure comes from the server.
class HomeScreen extends ConsumerWidget {
  const HomeScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final data = ref.watch(homeProvider);
    final now = DateTime.now();

    return Scaffold(
      appBar: AppBar(
        title: Text(formatMonth(now.year, now.month)),
        actions: [
          OpenOnWebsiteButton(path: '/'),
          IconButton(
            icon: const Icon(Icons.settings_outlined),
            tooltip: 'Settings',
            onPressed: () => SettingsScreen.show(context),
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: () => ref.refresh(homeProvider.future),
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
    final watch = [
      for (final c in budgets.critical(take: 4))
        if (c.level != BudgetLevel.healthy) c,
    ];
    final bills = data.bills;

    return ListView(
      padding: EdgeInsets.fromLTRB(14, 6, 14, 24 + bottom),
      children: [
        if (cached.isStale) StaleBanner(fetchedAt: cached.fetchedAt, onRetry: onRetry),
        _LeftToSpend(overview: overview, budgets: budgets, bills: bills, now: now),
        if (overview.hasData) ...[
          const SizedBox(height: 12),
          _NearlyUsed(rows: watch, currency: budgets.displayCurrency, pace: overview.pace),
        ],
        if (bills != null) ...[
          const SizedBox(height: 12),
          _Bills(bills: bills),
        ],
        const SizedBox(height: 12),
        _ThisMonth(month: data.month),
        const SizedBox(height: 12),
        _NetWorthCard(netWorth: data.netWorth, trend: data.trend, yearly: data.yearly),
      ],
    );
  }
}

/// A card with the shape every Home block shares.
class _Block extends StatelessWidget {
  const _Block({required this.child, this.onTap});
  final Widget child;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) => Card(
        margin: EdgeInsets.zero,
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: Padding(padding: const EdgeInsets.all(18), child: child),
        ),
      );
}

class _LeftToSpend extends StatelessWidget {
  const _LeftToSpend({required this.overview, required this.budgets, required this.bills, required this.now});
  final BudgetOverview overview;
  final BudgetVsActual budgets;
  final UpcomingBills? bills;
  final DateTime now;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final muted = theme.colorScheme.onSurfaceVariant;
    final currency = budgets.displayCurrency;
    if (!overview.hasData) {
      return _Block(
        child: Text(
          'Set monthly budgets on the website to see here what is left to spend this month.',
          style: theme.textTheme.bodyMedium?.copyWith(color: muted),
        ),
      );
    }
    final remaining = overview.remaining;
    final days = daysLeftInMonth(now, budgets.year, budgets.month);
    final over = remaining < 0;
    final billsNote = (bills != null && bills!.soonTotal > 0)
        ? ' · ${formatMoney(bills!.soonTotal, bills!.currency)} of bills in the next 30 days'
        : '';
    return _Block(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text("Left in this month's budgets", style: theme.textTheme.bodyMedium?.copyWith(color: muted)),
          const SizedBox(height: 6),
          Text(
            over ? '${formatMoney(-remaining, currency)} over' : formatMoney(remaining, currency),
            style: theme.textTheme.displaySmall?.copyWith(
              color: over ? colorForLevel(BudgetLevel.over, theme.brightness) : null,
            ),
          ),
          const SizedBox(height: 6),
          Text(
            '${days == 0 ? 'Last day of the month' : '$days day${days == 1 ? '' : 's'} to go'}$billsNote',
            style: theme.textTheme.bodySmall?.copyWith(color: muted),
          ),
          const SizedBox(height: 14),
          PacedBar(
            fraction: overview.spent,
            pace: overview.pace,
            level: levelOf(overview.spent * 100),
            height: 10,
          ),
          const SizedBox(height: 8),
          Text(
            '${formatMoney(overview.actual, currency)} spent of ${formatMoney(overview.budget, currency)}. '
            'The tick is where you would be at an even pace.',
            style: theme.textTheme.bodySmall?.copyWith(color: muted),
          ),
        ],
      ),
    );
  }
}

class _NearlyUsed extends StatelessWidget {
  const _NearlyUsed({required this.rows, required this.currency, required this.pace});
  final List<BudgetCategory> rows;
  final String currency;
  final double pace;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return _Block(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('Budgets nearly used', style: theme.textTheme.titleMedium),
          const SizedBox(height: 10),
          if (rows.isEmpty)
            Row(children: [
              Icon(Icons.check_circle_outline, color: colorForTone(SemanticTone.positive, theme.brightness), size: 20),
              const SizedBox(width: 8),
              Expanded(child: Text('All budgets are on track.', style: theme.textTheme.bodyMedium)),
            ])
          else
            for (final row in rows) ...[
              Row(
                children: [
                  Expanded(
                    child: Text(
                      row.ownerName == null ? row.typeName : '${row.typeName} (${row.ownerName})',
                      style: theme.textTheme.bodyMedium,
                    ),
                  ),
                  Text(
                    formatPercent(row.percentage),
                    style: theme.textTheme.bodyMedium?.copyWith(
                      color: colorForLevel(row.level, theme.brightness),
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 6),
              PacedBar(fraction: row.percentage / 100, pace: pace, level: row.level),
              const SizedBox(height: 4),
              Text(
                row.remaining < 0
                    ? '${formatMoney(-row.remaining, currency)} over'
                    : '${formatMoney(row.remaining, currency)} left',
                style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.onSurfaceVariant),
              ),
              const SizedBox(height: 10),
            ],
        ],
      ),
    );
  }
}

class _Bills extends StatelessWidget {
  const _Bills({required this.bills});
  final UpcomingBills bills;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final muted = theme.colorScheme.onSurfaceVariant;
    final soon = bills.soon.take(5).toList();
    return _Block(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('Bills coming up', style: theme.textTheme.titleMedium),
          const SizedBox(height: 10),
          if (soon.isEmpty)
            Text(
              'No regular bills found yet. A shop paid every month for about the same amount shows up here after three payments.',
              style: theme.textTheme.bodyMedium?.copyWith(color: muted),
            )
          else
            for (final bill in soon)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 5),
                child: Row(
                  children: [
                    _DayBadge(date: bill.dueDate),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(bill.payee, style: theme.textTheme.bodyMedium),
                          Text(
                            bill.late ? 'Usually paid by now, not seen yet' : bill.category,
                            style: theme.textTheme.bodySmall?.copyWith(
                              color: bill.late ? colorForTone(SemanticTone.caution, theme.brightness) : muted,
                            ),
                          ),
                        ],
                      ),
                    ),
                    Text(formatMoney(bill.amount, bills.currency),
                        style: theme.textTheme.bodyMedium?.copyWith(fontWeight: FontWeight.w600)),
                  ],
                ),
              ),
          const SizedBox(height: 4),
          Text('Found from what you paid in past months.', style: theme.textTheme.bodySmall?.copyWith(color: muted)),
        ],
      ),
    );
  }
}

class _DayBadge extends StatelessWidget {
  const _DayBadge({required this.date});
  final String date;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final day = DateTime.tryParse(date);
    const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
    return Container(
      width: 44,
      padding: const EdgeInsets.symmetric(vertical: 4),
      decoration: BoxDecoration(
        color: theme.colorScheme.onSurface.withValues(alpha: 0.06),
        borderRadius: BorderRadius.circular(12),
      ),
      child: Column(children: [
        Text(day == null ? '' : months[day.month - 1],
            style: theme.textTheme.labelSmall?.copyWith(color: theme.colorScheme.onSurfaceVariant)),
        Text(day == null ? '?' : '${day.day}', style: theme.textTheme.titleMedium),
      ]),
    );
  }
}

class _ThisMonth extends StatelessWidget {
  const _ThisMonth({required this.month});
  final MonthlySummary month;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    Widget tile(String label, double value, {SemanticTone? tone}) => Expanded(
          child: _Block(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(label, style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.onSurfaceVariant)),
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
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(4, 4, 4, 8),
          child: Text('This month', style: theme.textTheme.titleMedium),
        ),
        Row(children: [
          tile('Money in', month.income, tone: SemanticTone.positive),
          const SizedBox(width: 10),
          tile('Spent', month.expenses),
        ]),
        const SizedBox(height: 10),
        Row(children: [
          tile(month.net >= 0 ? 'Put aside' : 'Overspent by', month.net.abs(),
              tone: month.net >= 0 ? null : SemanticTone.negative),
        ]),
      ],
    );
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
    final accent = theme.colorScheme.primary;
    final points = trend.trend;
    final growth = yearly?.yearlyPct;
    return _Block(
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
                      color: accent,
                      barWidth: 2,
                      dotData: const FlDotData(show: false),
                      belowBarData: BarAreaData(
                        show: true,
                        gradient: LinearGradient(
                          begin: Alignment.topCenter,
                          end: Alignment.bottomCenter,
                          colors: [accent.withValues(alpha: 0.22), accent.withValues(alpha: 0)],
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ],
          const SizedBox(height: 8),
          Row(children: [
            Text('Assets, debts and each of you', style: theme.textTheme.bodySmall?.copyWith(color: accent)),
            const SizedBox(width: 4),
            Icon(Icons.arrow_forward, size: 14, color: accent),
          ]),
        ],
      ),
    );
  }
}
