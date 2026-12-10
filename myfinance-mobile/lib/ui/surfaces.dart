import 'dart:math' as math;
import 'dart:ui';

import 'package:flutter/material.dart';

import 'theme.dart';

/// The card every section sits on (2.0.0): frosted paper over the counter.
/// The blur sits behind the card only; its text and figures stay solid ink.
class SoftCard extends StatelessWidget {
  const SoftCard({super.key, required this.child, this.onTap, this.padding = const EdgeInsets.all(18)});

  final Widget child;
  final VoidCallback? onTap;
  final EdgeInsetsGeometry padding;

  @override
  Widget build(BuildContext context) => ClipRRect(
        borderRadius: BorderRadius.circular(18),
        child: BackdropFilter.grouped(
          filter: ImageFilter.blur(sigmaX: 18, sigmaY: 18),
          child: Card(
            margin: EdgeInsets.zero,
            clipBehavior: Clip.antiAlias,
            child: InkWell(onTap: onTap, child: Padding(padding: padding, child: child)),
          ),
        ),
      );
}

/// A bar's empty track: a faint tint of the ink.
Color softTrack(ThemeData theme) => theme.colorScheme.onSurface.withValues(alpha: 0.08);

/// A rounded bar filled with one solid [color]. [fraction] is clamped to 0–1;
/// the figure beside the bar keeps the real number.
class FillBar extends StatelessWidget {
  const FillBar({super.key, required this.fraction, required this.color, this.height = 8});

  final double fraction;
  final Color color;
  final double height;

  @override
  Widget build(BuildContext context) {
    final f = fraction.isNaN ? 0.0 : fraction.clamp(0.0, 1.0);
    return Container(
      height: height,
      decoration: BoxDecoration(color: softTrack(Theme.of(context)), borderRadius: BorderRadius.circular(height)),
      alignment: Alignment.centerLeft,
      clipBehavior: Clip.antiAlias,
      child: FractionallySizedBox(
        // A sliver stays visible, so "a little" never reads as "nothing".
        widthFactor: f == 0 ? 0 : f.clamp(0.02, 1.0),
        heightFactor: 1,
        child: ColoredBox(color: color),
      ),
    );
  }
}

/// The counter every page lies on: a warm gradient with a banknote, a bank
/// card and two coins, soft enough to read over, there so the frosted cards
/// have something to blur. Painted once behind the whole app (app.dart).
class CounterBackdrop extends StatelessWidget {
  const CounterBackdrop({super.key});

  @override
  Widget build(BuildContext context) => RepaintBoundary(
        child: CustomPaint(
          painter: _CounterPainter(Theme.of(context).brightness == Brightness.dark),
          size: Size.infinite,
        ),
      );
}

class _CounterPainter extends CustomPainter {
  const _CounterPainter(this.night);
  final bool night;

  // Each object's tone, and the shared shade it fades to, by day and night.
  Color get _cardTone => night ? const Color(0xFF2E271F) : const Color(0xFFEEDFC6);
  Color get _noteTone => night ? const Color(0xFF2B241C) : const Color(0xFFEAD8BA);
  Color get _coinTone => night ? const Color(0xFF30281F) : const Color(0xFFECDCC0);
  Color get _shade => night ? const Color(0xFF201B15) : const Color(0xFFE2CFAE);
  Color get _line => night ? const Color(0x1FFFE6BE) : const Color(0x38785A28);
  Color get _shadow => night ? const Color(0x66000000) : const Color(0x1F463214);

  @override
  void paint(Canvas canvas, Size size) {
    final counter = night ? AppColors.darkCounter : AppColors.lightCounter;
    canvas.drawRect(
      Offset.zero & size,
      Paint()..shader = LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: counter)
          .createShader(Offset.zero & size),
    );
    // Laid out on a 390-wide phone, as in the mockups, and scaled to the screen.
    final k = size.width / 390;
    canvas.save();
    canvas.scale(k);
    _card(canvas, const Offset(200, 52), -12);
    _note(canvas, const Offset(-110, 330), 9, _noteTone);
    _coin(canvas, const Offset(280, 560), 96);
    _coin(canvas, const Offset(222, 640), 72);
    _note(canvas, const Offset(150, 700), -8, _coinTone);
    canvas.restore();
  }

  /// Draws [inner] on a rotated rounded object whose top-left is [at].
  void _object(Canvas canvas, Offset at, Size s, double degrees, Color tone, double radius, void Function(Paint line) inner) {
    canvas.save();
    canvas.translate(at.dx + s.width / 2, at.dy + s.height / 2);
    canvas.rotate(degrees * math.pi / 180);
    canvas.translate(-s.width / 2, -s.height / 2);
    final shape = RRect.fromRectAndRadius(Offset.zero & s, Radius.circular(radius));
    canvas.drawRRect(
      shape.shift(const Offset(0, 18)),
      Paint()
        ..color = _shadow
        ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 20),
    );
    canvas.drawRRect(
      shape,
      Paint()
        ..shader = LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [tone, _shade])
            .createShader(Offset.zero & s),
    );
    inner(Paint()
      ..color = _line
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.5);
    canvas.restore();
  }

  void _note(Canvas canvas, Offset at, double degrees, Color tone) {
    const s = Size(300, 150);
    _object(canvas, at, s, degrees, tone, 10, (line) {
      canvas.drawRRect(RRect.fromRectAndRadius(const Rect.fromLTWH(8, 8, 284, 134), const Radius.circular(8)), line);
      final thin = Paint()
        ..color = _line
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1;
      for (var i = 0; i < 10; i++) {
        final y = 30.0 + i * 9;
        canvas.drawPath(
          Path()
            ..moveTo(14, y)
            ..cubicTo(70, y - 12, 130, y + 12, 190, y),
          thin,
        );
      }
      canvas.drawCircle(const Offset(238, 75), 38, line);
      canvas.drawCircle(const Offset(238, 75), 28, thin);
    });
  }

  void _card(Canvas canvas, Offset at, double degrees) {
    const s = Size(250, 158);
    _object(canvas, at, s, degrees, _cardTone, 16, (line) {
      canvas.drawRRect(RRect.fromRectAndRadius(const Rect.fromLTWH(24, 44, 40, 30), const Radius.circular(6)), line);
      final thin = Paint()
        ..color = _line
        ..strokeWidth = 1;
      canvas.drawLine(const Offset(24, 59), const Offset(64, 59), thin);
      canvas.drawLine(const Offset(44, 44), const Offset(44, 74), thin);
      for (var i = 0; i < 12; i++) {
        canvas.drawCircle(Offset(28.0 + i * 14, 112), 2.5, Paint()..color = _line);
      }
    });
  }

  void _coin(Canvas canvas, Offset at, double d) {
    _object(canvas, at, Size(d, d), 0, _coinTone, d / 2, (line) {
      final c = Offset(d / 2, d / 2);
      canvas.drawCircle(c, d / 2 - 8, line);
      canvas.drawCircle(
        c,
        d / 2 - 14,
        Paint()
          ..color = _line
          ..style = PaintingStyle.stroke
          ..strokeWidth = 1,
      );
    });
  }

  @override
  bool shouldRepaint(_CounterPainter old) => old.night != night;
}
