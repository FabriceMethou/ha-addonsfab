import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../bridge/widget_payload.dart';
import '../../bridge/widget_sync.dart';
import '../../core/format/money.dart';
import '../../core/cache/cached.dart';
import '../../core/net/api_exception.dart';
import '../../core/providers.dart';
import '../../domain/budget_pace.dart';
import '../../domain/models/budget.dart';
import '../../ui/pace_widgets.dart';
import '../../ui/surfaces.dart';
import '../../ui/theme.dart';
import '../../ui/views.dart';
import '../settings/settings_screen.dart';

/// Which month the screen is showing. Held as year and month rather than a
/// DateTime so stepping past a month boundary cannot land on the 31st of a
/// 30-day month.
class VisibleMonth extends Notifier<({int year, int month})> {
  @override
  ({int year, int month}) build() {
    final now = DateTime.now();
    return (year: now.year, month: now.month);
  }

  /// Moves [delta] months, normalising through DateTime so December rolls into
  /// January rather than becoming month 13.
  void step(int delta) {
    final shifted = DateTime(state.year, state.month + delta);
    state = (year: shifted.year, month: shifted.month);
  }
}

final visibleMonthProvider =
    NotifierProvider<VisibleMonth, ({int year, int month})>(VisibleMonth.new);

final budgetsProvider =
    FutureProvider.family<Cached<BudgetVsActual>, ({int year, int month})>(
        (ref, month) async {
  final api = ref.watch(financeApiProvider);
  if (api == null) {
    throw const ApiException(ApiFailure.unknown, 'No server configured.');
  }

  final cached = await withCache(
    store: ref.watch(snapshotStoreProvider),
    key: 'budgets-${month.year}-${month.month}',
    fetch: () => api.budgetVsActual(month.year, month.month),
    encode: (d) => d.toJson(),
    decode: BudgetVsActual.fromJson,
  );

  // Whenever the app has just fetched the month the widget shows, hand it the
  // same figures. Waiting for the widget's own cycle would leave the home
  // screen contradicting the app someone just closed. Skipped on stale data:
  // republishing what the widget already has, with an older timestamp, would
  // make it look like it had just refreshed.
  final now = DateTime.now();
  if (!cached.isStale && month.year == now.year && month.month == now.month) {
    await const WidgetSync().publish(WidgetPayload.from(cached.value, now: now));
  }
  return cached;
});

class BudgetsScreen extends ConsumerWidget {
  const BudgetsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final month = ref.watch(visibleMonthProvider);
    final budgets = ref.watch(budgetsProvider(month));

    return Scaffold(
      appBar: AppBar(
        title: const Text('Budgets'),
        actions: [
          const OpenOnWebsiteButton(path: '/budgets'),
          const SettingsButton(),
        ],
      ),
      body: Column(
        children: [
          _MonthBar(month: month),
          Expanded(
            child: RefreshIndicator(
              onRefresh: () => ref.refresh(budgetsProvider(month).future),
              child: budgets.when(
                loading: () => const Center(child: CircularProgressIndicator()),
                error: (e, _) => FailureView(
                  error: e,
                  onRetry: () => ref.invalidate(budgetsProvider(month)),
                ),
                data: (cached) => _BudgetList(
                  data: cached.value,
                  cached: cached,
                  onRetry: () => ref.invalidate(budgetsProvider(month)),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }

}

class _MonthBar extends ConsumerWidget {
  const _MonthBar({required this.month});
  final ({int year, int month}) month;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final theme = Theme.of(context);
    final now = DateTime.now();
    final isCurrent = month.year == now.year && month.month == now.month;

    return Padding(
      padding: const EdgeInsets.fromLTRB(8, 0, 8, 4),
      child: Row(
        children: [
          IconButton(
            icon: const Icon(Icons.chevron_left),
            tooltip: 'Previous month',
            onPressed: () => _step(ref, -1),
          ),
          Expanded(
            child: Center(
              child: Text(
                formatMonth(month.year, month.month),
                style: theme.textTheme.titleMedium,
              ),
            ),
          ),
          IconButton(
            icon: const Icon(Icons.chevron_right),
            tooltip: 'Next month',
            // There is nothing to show past the current month: budgets are
            // compared against spending, and the future has none.
            onPressed: isCurrent ? null : () => _step(ref, 1),
          ),
        ],
      ),
    );
  }

  void _step(WidgetRef ref, int delta) =>
      ref.read(visibleMonthProvider.notifier).step(delta);
}

class _BudgetList extends StatelessWidget {
  const _BudgetList({
    required this.data,
    required this.cached,
    required this.onRetry,
  });
  final BudgetVsActual data;
  final Cached<BudgetVsActual> cached;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final overview = data.overview(DateTime.now());

    if (!overview.hasData) {
      return ListView(
        padding: const EdgeInsets.all(24),
        children: [
          const SizedBox(height: 40),
          Icon(Icons.pie_chart_outline,
              size: 40, color: theme.colorScheme.outline),
          const SizedBox(height: 16),
          Text(
            'Nothing budgeted for ${formatMonth(data.year, data.month)}.',
            textAlign: TextAlign.center,
            style: theme.textTheme.titleMedium,
          ),
          const SizedBox(height: 6),
          Text(
            'Budgets are created on the website.',
            textAlign: TextAlign.center,
            style: theme.textTheme.bodyMedium
                ?.copyWith(color: theme.colorScheme.onSurfaceVariant),
          ),
        ],
      );
    }

    final categories = data.countedCategories
      ..sort((a, b) => b.percentage.compareTo(a.percentage));

    return ListView(
      // Room for the frosted tab bar the list scrolls under.
      padding: EdgeInsets.fromLTRB(16, 0, 16, 32 + MediaQuery.paddingOf(context).bottom),
      children: [
        if (cached.isStale)
          StaleBanner(fetchedAt: cached.fetchedAt, onRetry: onRetry),
        _Summary(data: data, overview: overview, categories: categories),
        for (final category in categories) ...[
          _CategoryTile(
            category: category,
            pace: overview.pace,
            currency: data.displayCurrency,
            converted: data.isConverted(category),
          ),
          const SizedBox(height: 10),
        ],
      ],
    );
  }
}

/// The month in one sentence (2.0.0): how much is used against how much of
/// the month is gone, how many budgets are on track.
class _Summary extends StatelessWidget {
  const _Summary({required this.data, required this.overview, required this.categories});
  final BudgetVsActual data;
  final BudgetOverview overview;
  final List<BudgetCategory> categories;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final muted = theme.colorScheme.onSurfaceVariant;
    final currency = data.displayCurrency;
    final monthOver = overview.pace >= 1;
    final onTrack = categories.where((c) => c.level == BudgetLevel.healthy).length;
    final words = ['No budget is', 'One budget is', 'Two budgets are', 'Three budgets are', 'Four budgets are', 'Five budgets are'];
    final onTrackText = onTrack < words.length ? words[onTrack] : '$onTrack budgets are';
    final remaining = overview.remaining;

    return Padding(
      padding: const EdgeInsets.fromLTRB(4, 4, 4, 14),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text.rich(
          TextSpan(children: [
            TextSpan(
              text: monthOver
                  ? '${formatPercent(overview.spent * 100)} used. '
                  : '${formatPercent(overview.spent * 100)} used, with ${formatPercent(overview.pace * 100)} of the month gone. ',
            ),
            if (onTrack > 0)
              TextSpan(
                text: '$onTrackText on track. ',
                style: TextStyle(color: colorForTone(SemanticTone.positive, theme.brightness)),
              ),
            if (!monthOver)
              TextSpan(
                text: 'The notch on each bar is today',
                style: TextStyle(color: muted, fontWeight: FontWeight.w500),
              ),
          ]),
          style: theme.textTheme.titleLarge?.copyWith(height: 1.35),
        ),
        const SizedBox(height: 6),
        Text(
          remaining >= 0
              ? '${formatMoney(overview.actual, currency)} spent of ${formatMoney(overview.budget, currency)}, ${formatMoney(remaining, currency)} left'
              : '${formatMoney(overview.actual, currency)} spent of ${formatMoney(overview.budget, currency)}, ${formatMoney(-remaining, currency)} over',
          style: theme.textTheme.bodyMedium?.copyWith(color: muted),
        ),
        if (overview.droppedAsDuplicate > 0)
          Padding(
            padding: const EdgeInsets.only(top: 6),
            child: Text(
              // Surfaced rather than hidden: the totals above exclude these,
              // and an unexplained gap between this screen and the website
              // would be worse than a line of explanation.
              '${overview.droppedAsDuplicate} '
              '${overview.droppedAsDuplicate == 1 ? 'budget' : 'budgets'} for everyone '
              'left out of the total, so nothing is counted twice',
              style: theme.textTheme.bodySmall?.copyWith(color: muted),
            ),
          ),
      ]),
    );
  }
}

class _CategoryTile extends StatelessWidget {
  const _CategoryTile({
    required this.category,
    required this.pace,
    required this.currency,
    required this.converted,
  });

  final BudgetCategory category;
  final double pace;
  final String currency;
  final bool converted;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final muted = theme.colorScheme.onSurfaceVariant;
    final remaining = category.remaining;

    return SoftCard(
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 10),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.baseline,
            textBaseline: TextBaseline.alphabetic,
            children: [
              if (category.icon.isNotEmpty) ...[
                Text(category.icon, style: const TextStyle(fontSize: 16)),
                const SizedBox(width: 8),
              ],
              Expanded(
                child: Text(
                  category.ownerName == null ? category.typeName : '${category.typeName} · ${category.ownerName}',
                  style: theme.textTheme.titleSmall,
                  overflow: TextOverflow.ellipsis,
                ),
              ),
              Text(
                remaining < 0 ? '${formatMoney(-remaining, currency)} over' : '${formatMoney(remaining, currency)} left',
                style: theme.textTheme.titleMedium?.copyWith(color: colorForLevel(category.level, theme.brightness)),
              ),
            ],
          ),
          const SizedBox(height: 10),
          BudgetStrip(fraction: category.percentage / 100, pace: pace),
          DefaultTextStyle(
            style: theme.textTheme.bodySmall!.copyWith(color: muted),
            child: Row(
              children: [
                Expanded(
                  child: Text(
                    '${formatMoney(category.actual, currency)} of ${formatMoney(category.budget, currency)}'
                    // The stored limit is in another currency; showing only
                    // the converted figure would look wrong to whoever set it.
                    '${converted ? ' (${formatMoney(category.budgetOriginal, category.budgetCurrency)} budgeted)' : ''}',
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
                Text(formatPercent(category.percentage)),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
