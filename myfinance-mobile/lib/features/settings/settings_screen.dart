import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../bridge/app_update.dart';
import '../../core/providers.dart';
import '../lock/app_lock.dart';
import '../update/update_prompt.dart';
import 'payment_capture_tile.dart';
import 'widget_style_tile.dart';

/// The few things worth changing on the phone.
///
/// Everything else — currencies, categories, budgets — belongs to the website,
/// which owns the data. This holds only what is a property of *this device*,
/// including whether it sends its payment notifications.
///
/// Opened from the round button at the top right of every tab (2.0.0; a tab
/// of its own in 1.6.0, a bottom sheet before). It scrolls: as a sheet it grew
/// taller than the screen and "Check for updates" could not be reached.
class SettingsScreen extends ConsumerWidget {
  const SettingsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final theme = Theme.of(context);
    final session = ref.watch(sessionProvider).value;
    final lock = ref.watch(lockSettingsProvider);

    Widget section(String title) => Padding(
          padding: const EdgeInsets.fromLTRB(20, 24, 20, 6),
          child: Text(
            title,
            style: theme.textTheme.labelLarge?.copyWith(color: theme.colorScheme.primary),
          ),
        );

    return Scaffold(
      appBar: AppBar(title: const Text('Settings')),
      body: ListView(
        padding: EdgeInsets.only(bottom: 24 + MediaQuery.paddingOf(context).bottom),
        children: [
          section('This phone'),
          FutureBuilder<bool>(
            future: LockSettings.isSupported(),
            builder: (context, snapshot) {
              final supported = snapshot.data;
              // Until the device has answered, show the switch rather than
              // flashing a "not available" line that then disappears.
              if (supported == false) {
                return const ListTile(
                  leading: Icon(Icons.lock_outline),
                  title: Text('Lock with biometrics'),
                  subtitle: Text(
                    'This device has no fingerprint, face unlock or screen lock '
                    'set up.',
                  ),
                  enabled: false,
                );
              }
              return SwitchListTile(
                secondary: const Icon(Icons.lock_outline),
                title: const Text('Lock with biometrics'),
                subtitle: const Text(
                  'Ask to unlock when the app has been in the background for '
                  'more than 30 seconds.',
                ),
                value: lock.value ?? false,
                onChanged: lock.isLoading
                    ? null
                    : (v) => ref.read(lockSettingsProvider.notifier).setEnabled(v),
              );
            },
          ),
          const PaymentCaptureTile(),
          const WidgetStyleTile(),

          section('App'),
          FutureBuilder<int>(
            future: const AppUpdate().installedVersionCode().catchError((Object _) => 0),
            builder: (context, snapshot) {
              final build = snapshot.data ?? 0;
              return ListTile(
                leading: const Icon(Icons.system_update_outlined),
                title: const Text('Check for updates'),
                subtitle: Text(
                  '${build > 0 ? 'Installed: build $build. ' : ''}New versions come from your server.',
                ),
                onTap: () => offerUpdate(context),
              );
            },
          ),

          section('Account'),
          ListTile(
            leading: const Icon(Icons.dns_outlined),
            title: const Text('Server'),
            subtitle: Text(session?.baseUrl ?? 'Not configured'),
          ),
          ListTile(
            leading: const Icon(Icons.person_outline),
            title: const Text('Signed in as'),
            subtitle: Text(session?.user?.username ?? 'Unknown'),
          ),
          ListTile(
            leading: Icon(Icons.logout, color: theme.colorScheme.error),
            title: Text('Sign out', style: TextStyle(color: theme.colorScheme.error)),
            subtitle: const Text(
                'Disconnects this phone (its access key is revoked). '
                'Keeps the server address for next time.'),
            // A tab, not a pushed page: nothing to close first.
            onTap: () => ref.read(sessionProvider.notifier).signOut(),
          ),
        ],
      ),
    );
  }
}

/// The round button at the top right of every tab that opens Settings.
class SettingsButton extends StatelessWidget {
  const SettingsButton({super.key});

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.only(right: 12, left: 4),
      child: IconButton.outlined(
        tooltip: 'Settings',
        style: IconButton.styleFrom(
          backgroundColor: theme.cardTheme.color,
          side: BorderSide(color: theme.colorScheme.outlineVariant),
          foregroundColor: theme.colorScheme.onSurfaceVariant,
        ),
        icon: const Icon(Icons.person_outline),
        onPressed: () => Navigator.of(context).push(
          MaterialPageRoute<void>(builder: (_) => const SettingsScreen()),
        ),
      ),
    );
  }
}
