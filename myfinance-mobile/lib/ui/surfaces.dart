import 'package:flutter/material.dart';

/// The card every section sits on (1.5.0): opaque under figures, rounded,
/// the same on Home, Budgets and Reports.
class SoftCard extends StatelessWidget {
  const SoftCard({super.key, required this.child, this.onTap, this.padding = const EdgeInsets.all(18)});

  final Widget child;
  final VoidCallback? onTap;
  final EdgeInsetsGeometry padding;

  @override
  Widget build(BuildContext context) => Card(
        margin: EdgeInsets.zero,
        clipBehavior: Clip.antiAlias,
        child: InkWell(onTap: onTap, child: Padding(padding: padding, child: child)),
      );
}

/// A soft track for bars and rings: a faint tint of the text colour rather
/// than a grey block.
Color softTrack(ThemeData theme) =>
    theme.colorScheme.onSurface.withValues(alpha: theme.brightness == Brightness.dark ? 0.09 : 0.07);

/// A rounded bar filled with a gentle gradient of [color], as on the website:
/// pale at the start, full at the end. [fraction] is clamped to 0–1; the
/// figure beside the bar keeps the real number.
class GradientBar extends StatelessWidget {
  const GradientBar({super.key, required this.fraction, required this.color, this.height = 8});

  final double fraction;
  final Color color;
  final double height;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final f = fraction.isNaN ? 0.0 : fraction.clamp(0.0, 1.0);
    return Container(
      height: height,
      decoration: BoxDecoration(color: softTrack(theme), borderRadius: BorderRadius.circular(height)),
      alignment: Alignment.centerLeft,
      child: FractionallySizedBox(
        // A sliver stays visible, so "a little" never reads as "nothing".
        widthFactor: f == 0 ? 0 : f.clamp(0.02, 1.0),
        heightFactor: 1,
        child: DecoratedBox(
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(height),
            gradient: LinearGradient(colors: [color.withValues(alpha: 0.45), color]),
          ),
        ),
      ),
    );
  }
}
