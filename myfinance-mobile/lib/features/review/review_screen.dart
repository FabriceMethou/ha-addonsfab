import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/format/money.dart';
import '../../core/net/api_exception.dart';
import '../../core/providers.dart';
import '../../domain/models/proposal.dart';
import '../../ui/surfaces.dart';
import '../../ui/views.dart';

/// The payments waiting for review. Live only, never cached: a decision must
/// be taken on what the server has now. Null on a server without the review.
final waitingPaymentsProvider = FutureProvider<List<PaymentProposal>?>((ref) async {
  final api = ref.watch(reviewApiProvider);
  if (api == null) return null;
  return api.waiting();
});

/// "To review" (2.1.0): accept a payment as the server suggests it, mark it
/// already entered, or skip it. Changing a suggestion is done on the website.
class ReviewScreen extends ConsumerWidget {
  const ReviewScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final data = ref.watch(waitingPaymentsProvider);
    return Scaffold(
      appBar: AppBar(
        title: const Text('To review'),
        actions: const [OpenOnWebsiteButton(path: '/phone-payments')],
      ),
      body: RefreshIndicator(
        onRefresh: () => ref.refresh(waitingPaymentsProvider.future),
        child: data.when(
          loading: () => const Center(child: CircularProgressIndicator()),
          error: (e, _) => FailureView(error: e, onRetry: () => ref.invalidate(waitingPaymentsProvider)),
          data: (list) => list == null || list.isEmpty
              ? const EmptyView(
                  icon: Icons.check_circle_outline,
                  title: 'Nothing to review',
                  detail: 'Payments your phone sees show up here.',
                )
              : ListView(
                  padding: EdgeInsets.fromLTRB(16, 8, 16, 32 + MediaQuery.paddingOf(context).bottom),
                  children: [
                    for (final p in list) ...[
                      _ProposalCard(proposal: p),
                      const SizedBox(height: 12),
                    ],
                  ],
                ),
        ),
      ),
    );
  }
}

class _ProposalCard extends ConsumerStatefulWidget {
  const _ProposalCard({required this.proposal});
  final PaymentProposal proposal;

  @override
  ConsumerState<_ProposalCard> createState() => _ProposalCardState();
}

class _ProposalCardState extends ConsumerState<_ProposalCard> {
  bool _busy = false;

  Future<void> _act(Future<String> Function(int id) action) async {
    setState(() => _busy = true);
    final messenger = ScaffoldMessenger.of(context);
    try {
      final message = await action(widget.proposal.id);
      messenger.showSnackBar(SnackBar(content: Text(message)));
      ref.invalidate(waitingPaymentsProvider);
    } on ApiException catch (e) {
      messenger.showSnackBar(SnackBar(content: Text(e.message)));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final api = ref.watch(reviewApiProvider);
    final theme = Theme.of(context);
    final p = widget.proposal;
    // shortcut: Trade Republic and Google Wallet report euros (a foreign
    // payment comes with its euro amount); a non-euro app would need the
    // proposal's currency from the server.
    final amount = p.amount == null ? '—' : formatMoney(p.isMoneyOut ? -p.amount! : p.amount!, 'EUR');
    final muted = theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.onSurfaceVariant);

    return SoftCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(child: Text(p.payee ?? 'Not understood', style: theme.textTheme.titleMedium)),
              Text(amount, style: theme.textTheme.titleMedium),
            ],
          ),
          const SizedBox(height: 4),
          Text(
            [
              if (p.date != null) formatDate(p.date!),
              p.app,
              if (p.categoryName != null) p.categoryName!,
            ].join(' · '),
            style: muted,
          ),
          if (p.possibleDuplicate) ...[
            const SizedBox(height: 6),
            Text('Maybe already entered: the same amount is in the app around that day.', style: muted),
          ],
          if (!p.ready) ...[
            const SizedBox(height: 6),
            Text('Something is still to choose: finish it on the website.', style: muted),
          ],
          const SizedBox(height: 12),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              if (p.ready)
                FilledButton(
                  onPressed: _busy || api == null ? null : () => _act(api.accept),
                  child: const Text('Accept'),
                ),
              OutlinedButton(
                onPressed: _busy || api == null ? null : () => _act(api.already),
                child: const Text('Already entered'),
              ),
              TextButton(
                onPressed: _busy || api == null ? null : () => _act(api.skip),
                child: const Text('Skip'),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

/// On Home: how many payments wait, opening [ReviewScreen]. Nothing when none
/// wait, offline, or on a server without the review.
class ReviewEntryCard extends ConsumerWidget {
  const ReviewEntryCard({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final count = ref.watch(waitingPaymentsProvider).value?.length ?? 0;
    if (count == 0) return const SizedBox.shrink();
    final theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: SoftCard(
        onTap: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const ReviewScreen())),
        child: Row(
          children: [
            const Icon(Icons.receipt_long_outlined),
            const SizedBox(width: 12),
            Expanded(
              child: Text(
                count == 1 ? '1 payment to review' : '$count payments to review',
                style: theme.textTheme.titleMedium,
              ),
            ),
            const Icon(Icons.chevron_right),
          ],
        ),
      ),
    );
  }
}
