import 'dart:math' as math;

import 'package:flutter/material.dart';

import 'surfaces.dart';
import 'theme.dart';

/// The parts of a budget bar, as shares of the bar's length (2.0.0).
///
/// Green up to today's even pace, amber for what was spent beyond it, the
/// whole bar red once over. So a bar turns amber exactly where spending runs
/// ahead of the month, and the notch under it marks today.
({double green, double amber, double red}) stripParts(double fraction, double pace) {
  final f = fraction.isNaN ? 0.0 : fraction.clamp(0.0, 1.0);
  if (fraction >= 1) return (green: 0, amber: 0, red: 1);
  final p = pace.clamp(0.0, 1.0);
  final green = math.min(f, p);
  return (green: green, amber: f - green, red: 0);
}

/// A budget bar with a notch under it for today.
class BudgetStrip extends StatelessWidget {
  const BudgetStrip({
    super.key,
    required this.fraction,
    required this.pace,
    this.height = 10,
    this.daysInMonth,
  });

  /// Share of the limit used. May exceed 1; the bar fills, the label beside
  /// it keeps the real number.
  final double fraction;

  /// Share of the month gone.
  final double pace;

  final double height;

  /// When set, a ruler of the month's days runs under the bar (Home).
  final int? daysInMonth;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final b = theme.brightness;
    final parts = stripParts(fraction, pace);
    final ink = theme.colorScheme.onSurface;
    // No notch once the month is over or not started: there is no today on it.
    final showNotch = pace > 0 && pace < 1;

    return LayoutBuilder(builder: (context, constraints) {
      final w = constraints.maxWidth;
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Container(
            height: height,
            decoration: BoxDecoration(color: softTrack(theme), borderRadius: BorderRadius.circular(height / 2)),
            clipBehavior: Clip.antiAlias,
            child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              if (parts.green > 0) SizedBox(width: w * math.max(parts.green, 0.02), child: ColoredBox(color: fillForTone(SemanticTone.positive, b))),
              if (parts.amber > 0) SizedBox(width: w * parts.amber, child: ColoredBox(color: fillForTone(SemanticTone.caution, b))),
              if (parts.red > 0) Expanded(child: ColoredBox(color: fillForTone(SemanticTone.negative, b))),
            ]),
          ),
          SizedBox(
            height: 8,
            child: showNotch
                ? Stack(clipBehavior: Clip.none, children: [
                    Positioned(
                      left: (w * pace - 5).clamp(0.0, math.max(0.0, w - 10)),
                      top: 2,
                      child: CustomPaint(size: const Size(10, 6), painter: _NotchPainter(ink)),
                    ),
                  ])
                : null,
          ),
          if (daysInMonth != null) _DayRuler(days: daysInMonth!, width: w),
        ],
      );
    });
  }
}

class _NotchPainter extends CustomPainter {
  const _NotchPainter(this.color);
  final Color color;

  @override
  void paint(Canvas canvas, Size size) => canvas.drawPath(
        Path()
          ..moveTo(size.width / 2, 0)
          ..lineTo(size.width, size.height)
          ..lineTo(0, size.height)
          ..close(),
        Paint()..color = color,
      );

  @override
  bool shouldRepaint(_NotchPainter old) => old.color != color;
}

/// Days 1, 8, 15, 22 and 29 under the bar, so the notch reads as a date.
class _DayRuler extends StatelessWidget {
  const _DayRuler({required this.days, required this.width});
  final int days;
  final double width;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final muted = theme.colorScheme.onSurfaceVariant;
    final style = theme.textTheme.labelSmall?.copyWith(color: muted, fontFeatures: tabularFigures);
    // Day d starts at (d - 1) / days of the month.
    double at(int day) => width * (day - 1) / days;
    const marks = [1, 8, 15, 22, 29];
    return SizedBox(
      height: 24,
      child: Stack(clipBehavior: Clip.none, children: [
        for (final d in marks)
          if (d <= days) ...[
            Positioned(left: at(d), top: 0, child: Container(width: 1, height: 6, color: muted.withValues(alpha: 0.6))),
            Positioned(
              left: (at(d) - 14).clamp(-2.0, width - 26),
              top: 8,
              width: 28,
              child: Text('$d', textAlign: d == 1 ? TextAlign.left : TextAlign.center, style: style),
            ),
          ],
      ]),
    );
  }
}
