import 'package:flutter/material.dart';

import '../domain/budget_pace.dart';

/// The phone's own look (2.0.0): paper and ink on a warm counter by day, cream
/// on dark walnut by night, frosted cards, the rounded Nunito typeface.
/// Colour only where it means something: leaf green going well, amber worth a
/// look, red over.
abstract final class AppColors {
  /// The counter the cards lie on, top to bottom (see CounterBackdrop).
  static const lightCounter = [Color(0xFFF8F4EC), Color(0xFFEFE6D7)];
  static const darkCounter = [Color(0xFF1D1915), Color(0xFF12100D)];

  /// Opaque page colour, for sheets and dialogs that cover the counter.
  static const lightPage = Color(0xFFF6F2EA);
  static const darkPage = Color(0xFF171411);

  /// Ink: text and the one accent. Soft, never pure black or white.
  static const lightInk = Color(0xFF2B2723);
  static const lightMuted = Color(0xFF6A645A);
  static const darkInk = Color(0xFFF1EBE2);
  static const darkMuted = Color(0xFFABA296);

  /// Frosted paper: a card's fill and its light edge.
  static const lightGlass = Color(0x80FFFDF8);
  static const lightGlassEdge = Color(0xBFFFFFFF);
  static const darkGlass = Color(0x8C2C261F);
  static const darkGlassEdge = Color(0x1AFFF0DC);

  /// Leaf green: a bar's fill, and the darker shade for text.
  static const goodFill = Color(0xFF4DB37E);
  static const goodText = Color(0xFF22774A);
  static const goodFillNight = Color(0xFF5CC48E);
  static const goodTextNight = Color(0xFF7AD3A3);

  /// Amber: worth a look.
  static const watchFill = Color(0xFFC98A1E);
  static const watchText = Color(0xFF8A5A10);
  static const watchFillNight = Color(0xFFD49A34);
  static const watchTextNight = Color(0xFFE6B65E);

  /// Red: over.
  static const over = Color(0xFFB4483C);
  static const overNight = Color(0xFFEF8F84);
}

/// Whether a figure is good news, worth watching, or bad news.
///
/// Kept separate from [BudgetLevel]: a budget's severity is defined by
/// thresholds against a limit, while a net worth or a month's balance is simply
/// positive or negative. Colouring both through one enum would imply a budget
/// where there is none.
enum SemanticTone { positive, caution, negative }

/// The text colour for a tone, picked for the current brightness.
Color colorForTone(SemanticTone tone, Brightness brightness) {
  final day = brightness == Brightness.light;
  return switch (tone) {
    SemanticTone.positive => day ? AppColors.goodText : AppColors.goodTextNight,
    SemanticTone.caution => day ? AppColors.watchText : AppColors.watchTextNight,
    SemanticTone.negative => day ? AppColors.over : AppColors.overNight,
  };
}

/// The fill colour for a tone: lighter than the text shade, for bars.
Color fillForTone(SemanticTone tone, Brightness brightness) {
  final day = brightness == Brightness.light;
  return switch (tone) {
    SemanticTone.positive => day ? AppColors.goodFill : AppColors.goodFillNight,
    SemanticTone.caution => day ? AppColors.watchFill : AppColors.watchFillNight,
    SemanticTone.negative => day ? AppColors.over : AppColors.overNight,
  };
}

SemanticTone toneOf(BudgetLevel level) => switch (level) {
      BudgetLevel.healthy => SemanticTone.positive,
      BudgetLevel.close => SemanticTone.caution,
      BudgetLevel.over => SemanticTone.negative,
    };

/// The text colour for a budget severity.
Color colorForLevel(BudgetLevel level, Brightness brightness) =>
    colorForTone(toneOf(level), brightness);

/// Equal-width digits: amounts in a list line up, so the eye can compare them.
const tabularFigures = [FontFeature.tabularFigures()];

ThemeData buildLightTheme() => _build(Brightness.light);

ThemeData buildDarkTheme() => _build(Brightness.dark);

ThemeData _build(Brightness brightness) {
  final day = brightness == Brightness.light;
  final ink = day ? AppColors.lightInk : AppColors.darkInk;
  final muted = day ? AppColors.lightMuted : AppColors.darkMuted;
  final page = day ? AppColors.lightPage : AppColors.darkPage;
  final scheme = ColorScheme.fromSeed(seedColor: ink, brightness: brightness).copyWith(
    primary: ink,
    onPrimary: page,
    secondary: ink,
    onSecondary: page,
    secondaryContainer: ink.withValues(alpha: 0.10),
    onSecondaryContainer: ink,
    surface: page,
    surfaceContainerLowest: page,
    surfaceContainerLow: page,
    surfaceContainer: page,
    surfaceContainerHigh: page,
    surfaceContainerHighest: ink.withValues(alpha: 0.06),
    onSurface: ink,
    onSurfaceVariant: muted,
    outline: muted,
    outlineVariant: ink.withValues(alpha: 0.12),
    error: day ? AppColors.over : AppColors.overNight,
    surfaceTint: Colors.transparent,
  );

  final base = ThemeData(useMaterial3: true, colorScheme: scheme, fontFamily: 'Nunito');
  TextStyle? figures(TextStyle? s, [FontWeight weight = FontWeight.w600]) =>
      s?.copyWith(fontWeight: weight, fontFeatures: tabularFigures);
  // Semi-bold at most; size and colour carry the hierarchy.
  final text = base.textTheme
      .apply(bodyColor: ink, displayColor: ink)
      .copyWith(
        displayMedium: figures(base.textTheme.displayMedium),
        displaySmall: figures(base.textTheme.displaySmall),
        headlineMedium: figures(base.textTheme.headlineMedium),
        headlineSmall: figures(base.textTheme.headlineSmall),
        titleLarge: figures(base.textTheme.titleLarge),
        titleMedium: figures(base.textTheme.titleMedium),
        titleSmall: figures(base.textTheme.titleSmall),
        bodyLarge: figures(base.textTheme.bodyLarge, FontWeight.w500),
        bodyMedium: figures(base.textTheme.bodyMedium, FontWeight.w500),
        bodySmall: figures(base.textTheme.bodySmall, FontWeight.w500),
      );

  return base.copyWith(
    // The counter (CounterBackdrop, under every page) shows through.
    scaffoldBackgroundColor: Colors.transparent,
    textTheme: text,
    appBarTheme: AppBarTheme(
      backgroundColor: Colors.transparent,
      surfaceTintColor: Colors.transparent,
      scrolledUnderElevation: 0,
      centerTitle: false,
      foregroundColor: ink,
      // Sized here: the text theme only gets its sizes later, in Theme.of.
      titleTextStyle: TextStyle(fontFamily: 'Nunito', fontSize: 28, fontWeight: FontWeight.w600, color: ink),
    ),
    // The tab bar is frosted over a blur (HomeShell). The chosen tab is ink
    // and semi-bold, the others muted: no coloured pill.
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: day ? const Color(0x8CFAF6EE) : const Color(0x9E181512),
      surfaceTintColor: Colors.transparent,
      elevation: 0,
      indicatorColor: ink.withValues(alpha: 0.08),
      iconTheme: WidgetStateProperty.resolveWith(
        (s) => IconThemeData(color: s.contains(WidgetState.selected) ? ink : muted),
      ),
      labelTextStyle: WidgetStateProperty.resolveWith(
        (s) => text.labelMedium?.copyWith(
          color: s.contains(WidgetState.selected) ? ink : muted,
          fontWeight: s.contains(WidgetState.selected) ? FontWeight.w700 : FontWeight.w500,
        ),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(14)),
      filled: true,
      fillColor: day ? AppColors.lightGlass : AppColors.darkGlass,
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: ink,
        foregroundColor: page,
        minimumSize: const Size.fromHeight(52),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
        textStyle: const TextStyle(fontFamily: 'Nunito', fontSize: 16, fontWeight: FontWeight.w700),
      ),
    ),
    chipTheme: base.chipTheme.copyWith(
      backgroundColor: Colors.transparent,
      selectedColor: ink,
      checkmarkColor: page,
      side: BorderSide(color: ink.withValues(alpha: 0.16)),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
      labelStyle: WidgetStateTextStyle.resolveWith(
        (s) => (text.bodyMedium ?? const TextStyle()).copyWith(color: s.contains(WidgetState.selected) ? page : ink),
      ),
    ),
    // Frosted paper; SoftCard adds the blur behind it.
    cardTheme: CardThemeData(
      elevation: 0,
      color: day ? AppColors.lightGlass : AppColors.darkGlass,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(18),
        side: BorderSide(color: day ? AppColors.lightGlassEdge : AppColors.darkGlassEdge),
      ),
    ),
    dividerTheme: DividerThemeData(color: ink.withValues(alpha: 0.08), space: 1),
    progressIndicatorTheme: ProgressIndicatorThemeData(color: ink),
    // Sheets and dialogs cover the counter, so they are opaque paper.
    bottomSheetTheme: BottomSheetThemeData(
      showDragHandle: true,
      backgroundColor: page,
      modalBackgroundColor: page,
      surfaceTintColor: Colors.transparent,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(28))),
    ),
    dialogTheme: DialogThemeData(backgroundColor: page, surfaceTintColor: Colors.transparent),
    snackBarTheme: SnackBarThemeData(
      backgroundColor: ink,
      contentTextStyle: text.bodyMedium?.copyWith(color: page),
      behavior: SnackBarBehavior.floating,
    ),
  );
}
