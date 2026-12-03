import 'package:flutter/material.dart';

import '../domain/budget_pace.dart';

/// Colours taken from the website, so a category that reads as trouble in the
/// browser reads the same on the phone.
///
/// The website is dark-only, so its exact values work there but not on a light
/// background. The light variants below are darkened until they carry enough
/// contrast against white while staying recognisably the same hue.
abstract final class AppColors {
  /// The new look's accent (website `styles/new-look.css`, 1.3.0). A solid
  /// button keeps white text readable on it in both themes.
  static const primary = Color(0xFF3F68CF);

  /// Under budget, money in, a good change.
  static const healthy = Color(0xFF7ACFA4);
  static const healthyOnLight = Color(0xFF2A7D5D);

  /// Approaching the limit (from 80 %).
  static const close = Color(0xFFE7C16E);
  static const closeOnLight = Color(0xFF8E5B12);

  /// At or past the limit (from 100 %).
  static const over = Color(0xFFEE9A92);
  static const overOnLight = Color(0xFFB5473C);

  /// Page and card backgrounds of the new look.
  static const lightBackground = Color(0xFFEEF1F6);
  static const lightCard = Color(0xFFFFFFFF);
  static const darkBackground = Color(0xFF0B0F17);
  static const darkSurface = Color(0xFF171C25);

  /// Text, softer than black and white.
  static const lightText = Color(0xFF273142);
  static const lightMuted = Color(0xFF566173);
  static const darkText = Color(0xFFDDE2EA);
  static const darkMuted = Color(0xFFA3ACBA);
}

/// Whether a figure is good news, worth watching, or bad news.
///
/// Kept separate from [BudgetLevel]: a budget's severity is defined by
/// thresholds against a limit, while a net worth or a month's balance is simply
/// positive or negative. Colouring both through one enum would imply a budget
/// where there is none.
enum SemanticTone { positive, caution, negative }

/// The colour for a tone, picked for the current brightness.
Color colorForTone(SemanticTone tone, Brightness brightness) {
  final light = brightness == Brightness.light;
  return switch (tone) {
    SemanticTone.positive =>
      light ? AppColors.healthyOnLight : AppColors.healthy,
    SemanticTone.caution => light ? AppColors.closeOnLight : AppColors.close,
    SemanticTone.negative => light ? AppColors.overOnLight : AppColors.over,
  };
}

/// The colour for a budget severity.
Color colorForLevel(BudgetLevel level, Brightness brightness) =>
    colorForTone(
      switch (level) {
        BudgetLevel.healthy => SemanticTone.positive,
        BudgetLevel.close => SemanticTone.caution,
        BudgetLevel.over => SemanticTone.negative,
      },
      brightness,
    );

ThemeData buildLightTheme() {
  final scheme = ColorScheme.fromSeed(
    seedColor: AppColors.primary,
    brightness: Brightness.light,
  ).copyWith(
    primary: AppColors.primary,
    surface: AppColors.lightBackground,
    surfaceContainerLow: AppColors.lightCard,
    surfaceContainer: AppColors.lightCard,
    onSurface: AppColors.lightText,
    onSurfaceVariant: AppColors.lightMuted,
    error: AppColors.overOnLight,
  );
  return _base(scheme);
}

ThemeData buildDarkTheme() {
  final scheme = ColorScheme.fromSeed(
    seedColor: AppColors.primary,
    brightness: Brightness.dark,
  ).copyWith(
    // A softer blue for text and icons on the dark background; solid buttons
    // keep the darker one (see _base) so white text stays readable.
    primary: const Color(0xFF9BBCF3),
    onPrimary: const Color(0xFF0B1220),
    surface: AppColors.darkBackground,
    surfaceContainerLow: AppColors.darkSurface,
    surfaceContainer: AppColors.darkSurface,
    onSurface: AppColors.darkText,
    onSurfaceVariant: AppColors.darkMuted,
    error: AppColors.over,
  );
  return _base(scheme);
}

/// Equal-width digits: amounts in a list line up, so the eye can compare them.
const tabularFigures = [FontFeature.tabularFigures()];

ThemeData _base(ColorScheme scheme) {
  final base = ThemeData(useMaterial3: true, colorScheme: scheme);
  // Semi-bold at most, as on the website's new look.
  final text = base.textTheme.apply(
    bodyColor: scheme.onSurface,
    displayColor: scheme.onSurface,
  ).copyWith(
    displaySmall: base.textTheme.displaySmall?.copyWith(fontWeight: FontWeight.w600, fontFeatures: tabularFigures),
    headlineMedium: base.textTheme.headlineMedium?.copyWith(fontWeight: FontWeight.w600, fontFeatures: tabularFigures),
    headlineSmall: base.textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w600, fontFeatures: tabularFigures),
    titleLarge: base.textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w600, fontFeatures: tabularFigures),
    titleMedium: base.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w600, fontFeatures: tabularFigures),
    bodyLarge: base.textTheme.bodyLarge?.copyWith(fontFeatures: tabularFigures),
    bodyMedium: base.textTheme.bodyMedium?.copyWith(fontFeatures: tabularFigures),
  );
  final dark = scheme.brightness == Brightness.dark;
  return base.copyWith(
    scaffoldBackgroundColor: scheme.surface,
    textTheme: text,
    appBarTheme: AppBarTheme(
      backgroundColor: scheme.surface,
      surfaceTintColor: Colors.transparent,
      scrolledUnderElevation: 0,
      centerTitle: false,
      titleTextStyle: text.titleLarge,
    ),
    // The tab bar is drawn see-through over a blur (HomeShell).
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: (dark ? const Color(0xFF10141C) : Colors.white).withValues(alpha: 0.72),
      surfaceTintColor: Colors.transparent,
      elevation: 0,
      indicatorColor: AppColors.primary.withValues(alpha: dark ? 0.24 : 0.14),
      labelTextStyle: WidgetStatePropertyAll(text.labelMedium),
    ),
    inputDecorationTheme: InputDecorationTheme(
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(14)),
      filled: true,
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: AppColors.primary,
        foregroundColor: Colors.white,
        minimumSize: const Size.fromHeight(52),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
        textStyle: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
      ),
    ),
    // Opaque under every figure (PLAN.md): legibility first, and no blur
    // above a scrolling list.
    cardTheme: CardThemeData(
      elevation: 0,
      color: scheme.surfaceContainer,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(24),
        side: BorderSide(color: scheme.outlineVariant.withValues(alpha: dark ? 0.25 : 0.35)),
      ),
    ),
    bottomSheetTheme: const BottomSheetThemeData(
      showDragHandle: true,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(30))),
    ),
  );
}
