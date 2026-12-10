import 'package:flutter/material.dart';

import '../../bridge/widget_style.dart';

/// Settings: how the home-screen widget looks. A property of this phone.
class WidgetStyleTile extends StatefulWidget {
  const WidgetStyleTile({super.key});

  @override
  State<WidgetStyleTile> createState() => _WidgetStyleTileState();
}

class _WidgetStyleTileState extends State<WidgetStyleTile> {
  WidgetStyle? _style;

  @override
  void initState() {
    super.initState();
    WidgetStyle.read().then((style) {
      if (mounted) setState(() => _style = style);
    }).catchError((Object _) {
      if (mounted) setState(() => _style = WidgetStyle.glass);
    });
  }

  Future<void> _pick(WidgetStyle style) async {
    setState(() => _style = style);
    try {
      await style.apply();
    } catch (_) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('The widget will change at its next refresh')),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final style = _style;
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(children: [
            Icon(Icons.widgets_outlined, color: theme.colorScheme.onSurfaceVariant),
            const SizedBox(width: 16),
            Expanded(child: Text('Home-screen widget', style: theme.textTheme.bodyLarge)),
          ]),
          const SizedBox(height: 10),
          if (style != null)
            SegmentedButton<WidgetStyle>(
              segments: const [
                ButtonSegment(value: WidgetStyle.glass, label: Text('Frosted')),
                ButtonSegment(value: WidgetStyle.solid, label: Text('Plain')),
              ],
              selected: {style},
              onSelectionChanged: (picked) => _pick(picked.first),
              showSelectedIcon: false,
            ),
          const SizedBox(height: 6),
          Text(
            style == WidgetStyle.solid
                ? 'A plain paper card: easy to read on any wallpaper.'
                : 'See-through, with a bright edge. On a very light wallpaper, Plain is easier to read.',
            style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.onSurfaceVariant),
          ),
        ],
      ),
    );
  }
}
